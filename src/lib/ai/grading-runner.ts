import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { ensureAiGradingTables } from '@/lib/auto-migrate';
import { decryptApiKey, sha256Hex } from './crypto';
import { extractSubmissionContent } from './extractors';
import { AiProviderError, gradeSubmissionWithAi } from './provider';
import {
    isValidAiProvider,
    PROVIDER_CATALOG,
    RubricSchema,
} from './schemas';
import { computeTextHash, runSimilarityCheckForAssignment } from './similarity';

export interface RunAiReviewOptions {
    force?: boolean;
    skipSimilarity?: boolean;
}

export interface RunAiReviewOutcome {
    submissionId: string;
    status: string;
    skipped?: boolean;
    message?: string;
}

const PROCESSING_LOCK_MS = 2 * 60 * 1000; // Prevent duplicate concurrent runs within 2 minutes

/**
 * Orchestrates content extraction, cross-class similarity check, and AI draft grading.
 * NEVER throws outward to break student submission flows.
 * NEVER writes to Submission.grade or sets Submission.status = 'GRADED'.
 */
export async function enqueueAndRunAiReview(
    submissionId: string,
    options: RunAiReviewOptions = {}
): Promise<RunAiReviewOutcome> {
    try {
        await ensureAiGradingTables();

        const submission = await prisma.submission.findUnique({
            where: { id: submissionId },
            include: {
                aiReview: true,
                assignment: {
                    include: {
                        course: {
                            include: {
                                teacher: {
                                    include: { aiSetting: true },
                                },
                            },
                        },
                    },
                },
            },
        });

        if (!submission) {
            return { submissionId, status: 'NOT_FOUND', message: 'Submission tidak ditemukan.' };
        }

        if (submission.status !== 'SUBMITTED' && submission.status !== 'GRADED') {
            return { submissionId, status: 'SKIPPED', skipped: true, message: 'Tugas belum diserahkan.' };
        }

        const assignment = submission.assignment;
        const aiSetting = assignment.course?.teacher?.aiSetting;
        const hasActiveAiKey = Boolean(
            aiSetting &&
                aiSetting.isEnabled &&
                aiSetting.apiKeyEncrypted &&
                isValidAiProvider(aiSetting.provider)
        );
        const provider = hasActiveAiKey && isValidAiProvider(aiSetting!.provider) ? aiSetting!.provider : 'GEMINI';
        const supportsNativePdf = PROVIDER_CATALOG[provider].supportsNativePdf;

        // Avoid double processing if another worker is actively running it
        if (
            !options.force &&
            submission.aiReview?.status === 'PROCESSING' &&
            Date.now() - submission.aiReview.updatedAt.getTime() < PROCESSING_LOCK_MS
        ) {
            return { submissionId, status: 'PROCESSING', skipped: true, message: 'Sedang diproses.' };
        }

        // Mark AI review PENDING/PROCESSING only when assignment has AI review enabled & teacher key is ready
        const parsedRubric = RubricSchema.safeParse(assignment.aiRubricJson);
        const shouldRunAi = Boolean(assignment.aiReviewEnabled && parsedRubric.success && hasActiveAiKey);

        // Extract text/file content (needed for both similarity check AND AI grading)
        const extraction = await extractSubmissionContent({
            content: submission.content,
            fileUrl: submission.fileUrl,
            fileName: submission.fileName,
            driveFileId: submission.driveFileId,
            fileMimeType: submission.fileMimeType,
            supportsNativePdf: shouldRunAi ? supportsNativePdf : true,
        });

        // Cache extracted text & drive metadata for reuse in future similarity checks
        const cleanText = extraction.text?.trim() || '';
        const textHash = cleanText ? computeTextHash(cleanText) : null;

        await prisma.submission.update({
            where: { id: submissionId },
            data: {
                ...(extraction.resolvedDriveFileId && !submission.driveFileId
                    ? { driveFileId: extraction.resolvedDriveFileId }
                    : {}),
                ...(extraction.resolvedMimeType && !submission.fileMimeType
                    ? { fileMimeType: extraction.resolvedMimeType }
                    : {}),
                ...(cleanText ? { extractedText: cleanText.slice(0, 120000), extractedTextHash: textHash } : {}),
            },
        });

        // Always run fast local similarity check across parallel classes (works even without AI key!)
        if (!options.skipSimilarity && cleanText) {
            try {
                await runSimilarityCheckForAssignment(assignment.id);
            } catch (simErr) {
                console.warn('[enqueueAndRunAiReview] Similarity check warning:', simErr);
            }
        }

        if (!shouldRunAi || !parsedRubric.success || !aiSetting) {
            return {
                submissionId,
                status: 'SIMILARITY_ONLY',
                skipped: true,
                message: !assignment.aiReviewEnabled
                    ? 'Asisten Penilaian AI tidak diaktifkan pada tugas ini.'
                    : !parsedRubric.success
                        ? 'Rubrik & Kunci Jawaban belum dikonfigurasi.'
                        : 'API Key AI guru belum aktif di menu Asisten Penilaian AI.',
            };
        }

        // Handle extraction failures honestly (never guess a grade!)
        if (extraction.status !== 'OK') {
            await prisma.submissionAiReview.upsert({
                where: { submissionId },
                create: {
                    submissionId,
                    status: extraction.status,
                    sourceSummary: extraction.sourceSummary,
                    errorMessage: extraction.errorMessage || 'Konten tidak dapat dibaca otomatis.',
                    flagsJson: extraction.extraFlags as unknown as Prisma.InputJsonValue,
                    attemptCount: 1,
                    reviewedAt: new Date(),
                },
                update: {
                    status: extraction.status,
                    sourceSummary: extraction.sourceSummary,
                    errorMessage: extraction.errorMessage || 'Konten tidak dapat dibaca otomatis.',
                    flagsJson: extraction.extraFlags as unknown as Prisma.InputJsonValue,
                    attemptCount: { increment: 1 },
                    reviewedAt: new Date(),
                },
            });
            return { submissionId, status: extraction.status, message: extraction.errorMessage };
        }

        // Compute content + rubric hash to avoid redundant paid API calls
        const inputHash = sha256Hex(
            JSON.stringify({
                text: cleanText.slice(0, 80000),
                fileId: extraction.resolvedDriveFileId || submission.driveFileId || submission.fileUrl || '',
                rubricUpdatedAt: assignment.aiRubricUpdatedAt?.toISOString() || '',
                rubric: parsedRubric.data,
                notes: assignment.aiGradingNotes || '',
                provider: aiSetting!.provider,
                model: aiSetting!.model,
            })
        );

        if (
            !options.force &&
            submission.aiReview?.status === 'DONE' &&
            submission.aiReview.inputHash === inputHash
        ) {
            return { submissionId, status: 'DONE', skipped: true, message: 'Sudah diperiksa AI (konten tidak berubah).' };
        }

        // Set PROCESSING state
        await prisma.submissionAiReview.upsert({
            where: { submissionId },
            create: {
                submissionId,
                status: 'PROCESSING',
                sourceSummary: extraction.sourceSummary,
                inputHash,
                attemptCount: 1,
            },
            update: {
                status: 'PROCESSING',
                sourceSummary: extraction.sourceSummary,
                errorMessage: null,
                inputHash,
                attemptCount: { increment: 1 },
            },
        });

        const apiKey = decryptApiKey(aiSetting!.apiKeyEncrypted);
        const result = await gradeSubmissionWithAi({
            config: {
                provider,
                model: aiSetting!.model,
                apiKey,
                customBaseUrl: aiSetting!.customBaseUrl,
            },
            assignmentTitle: assignment.title,
            assignmentDescription: assignment.description,
            rubric: parsedRubric.data,
            gradingNotes: assignment.aiGradingNotes,
            studentText: cleanText || null,
            attachmentBuffer: extraction.attachmentBuffer,
            attachmentMimeType: extraction.attachmentMimeType,
            extraFlags: extraction.extraFlags,
        });

        await prisma.submissionAiReview.update({
            where: { submissionId },
            data: {
                status: 'DONE',
                suggestedGrade: result.computedGrade,
                suggestedFeedback: result.suggestedFeedback,
                breakdownJson: result.breakdown as unknown as Prisma.InputJsonValue,
                confidence: result.confidence,
                flagsJson: result.flags as unknown as Prisma.InputJsonValue,
                sourceSummary: extraction.sourceSummary,
                errorMessage: null,
                modelUsed: `${provider}:${result.modelUsed}`,
                inputHash,
                reviewedAt: new Date(),
            },
        });

        return { submissionId, status: 'DONE' };
    } catch (err: unknown) {
        const isAiErr = err instanceof AiProviderError;
        const status = isAiErr && err.code === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'FAILED';
        const message =
            err instanceof Error
                ? err.message
                : 'Terjadi kesalahan saat menjalankan Asisten Penilaian AI.';

        console.error('[enqueueAndRunAiReview] Error:', submissionId, message);

        try {
            await prisma.submissionAiReview.upsert({
                where: { submissionId },
                create: {
                    submissionId,
                    status,
                    errorMessage: message,
                    attemptCount: 1,
                    reviewedAt: new Date(),
                },
                update: {
                    status,
                    errorMessage: message,
                    attemptCount: { increment: 1 },
                    reviewedAt: new Date(),
                },
            });
        } catch (dbErr) {
            console.error('[enqueueAndRunAiReview] Failed to record error status:', dbErr);
        }

        return { submissionId, status, message };
    }
}
