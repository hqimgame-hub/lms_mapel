'use server';

import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { ensureAiGradingTables } from '@/lib/auto-migrate';
import { decryptApiKey } from '@/lib/ai/crypto';
import { extractFromBuffer } from '@/lib/ai/extractors';
import { enqueueAndRunAiReview } from '@/lib/ai/grading-runner';
import { extractRubricFromDocument } from '@/lib/ai/provider';
import {
    isValidAiProvider,
    PROVIDER_CATALOG,
    RubricCriterion,
    RubricSchema,
} from '@/lib/ai/schemas';
import { normalizeRubricStructure } from '@/lib/ai/scoring';
import { runSimilarityCheckForAssignment } from '@/lib/ai/similarity';
import { notifyUsers } from '@/lib/notifications';
import { revalidatePath } from 'next/cache';

const MAX_RUBRIC_FILE_SIZE = 4 * 1024 * 1024; // 4MB Vercel Serverless payload limit

/**
 * Parse Once: teacher uploads DOCX/PDF rubric/LKPD/answer key OR pastes free text.
 * Returns structured criteria draft for teacher review (does NOT auto-save).
 */
export async function parseRubricDocument(formData: FormData): Promise<{
    success: boolean;
    message?: string;
    criteria?: RubricCriterion[];
    notes?: string;
    sourceName?: string;
}> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const setting = await prisma.teacherAiSetting.findUnique({
        where: { teacherId: session.user.id },
    });

    if (!setting || !setting.isEnabled || !isValidAiProvider(setting.provider)) {
        return {
            success: false,
            message: 'Asisten Penilaian AI belum aktif. Silakan masukkan API Key Anda terlebih dahulu di menu Asisten Penilaian AI.',
        };
    }

    const assignmentTitle = String(formData.get('assignmentTitle') || '').trim();
    const rawText = String(formData.get('rawText') || '').trim();
    const file = formData.get('file') as File | null;

    if ((!file || file.size === 0) && !rawText) {
        return { success: false, message: 'Unggah file .docx/.pdf atau tempel teks rubrik & kunci jawaban terlebih dahulu.' };
    }

    let textContent: string | null = rawText || null;
    let fileBuffer: Buffer | null = null;
    let fileMimeType: string | null = null;
    let sourceName = 'Teks Manual';

    const providerMeta = PROVIDER_CATALOG[setting.provider];

    if (file && file.size > 0) {
        if (file.size > MAX_RUBRIC_FILE_SIZE) {
            return { success: false, message: 'Ukuran file rubrik & kunci jawaban maksimal 4 MB.' };
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        const extracted = await extractFromBuffer(
            buffer,
            file.type || 'application/octet-stream',
            file.name,
            providerMeta.supportsNativePdf
        );

        if (extracted.status !== 'OK') {
            return {
                success: false,
                message: extracted.errorMessage || 'File rubrik & kunci jawaban tidak dapat dibaca.',
            };
        }

        textContent = [rawText, extracted.text].filter(Boolean).join('\n\n') || null;
        fileBuffer = extracted.attachmentBuffer || null;
        fileMimeType = extracted.attachmentMimeType || null;
        sourceName = file.name;
    }

    try {
        const apiKey = decryptApiKey(setting.apiKeyEncrypted);
        const result = await extractRubricFromDocument({
            config: {
                provider: setting.provider,
                model: setting.model,
                apiKey,
                customBaseUrl: setting.customBaseUrl,
            },
            assignmentTitle,
            textContent,
            fileBuffer,
            fileMimeType,
        });

        return {
            success: true,
            criteria: result.criteria,
            notes: result.notes,
            sourceName,
            message: `Berhasil mengekstrak ${result.criteria.length} kriteria. Silakan tinjau sebelum menyimpan.`,
        };
    } catch (err: unknown) {
        console.error('[parseRubricDocument] Error:', err);
        return {
            success: false,
            message: err instanceof Error ? err.message : 'Gagal mengekstrak rubrik & kunci jawaban dengan AI.',
        };
    }
}

export async function saveAssignmentRubric(params: {
    assignmentId: string;
    aiReviewEnabled: boolean;
    criteria: RubricCriterion[];
    sourceName?: string | null;
    gradingNotes?: string | null;
    similarityThreshold?: number;
}): Promise<{ success: boolean; message: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const assignment = await prisma.assignment.findUnique({
        where: { id: params.assignmentId },
        select: {
            id: true,
            course: { select: { teacherId: true } },
        },
    });

    if (!assignment) {
        return { success: false, message: 'Tugas tidak ditemukan.' };
    }
    if (assignment.course.teacherId !== session.user.id) {
        return { success: false, message: 'Anda tidak memiliki izin mengubah tugas ini.' };
    }

    let normalizedCriteria: RubricCriterion[] = [];
    if (params.criteria.length > 0) {
        const validated = RubricSchema.safeParse(params.criteria);
        if (!validated.success) {
            return {
                success: false,
                message: validated.error.issues[0]?.message || 'Rubrik & Kunci Jawaban belum lengkap.',
            };
        }
        normalizedCriteria = normalizeRubricStructure(validated.data);
    } else if (params.aiReviewEnabled) {
        return {
            success: false,
            message: 'Minimal harus ada 1 kriteria penilaian saat Asisten Penilaian AI aktif.',
        };
    }

    const threshold = Math.max(50, Math.min(100, Math.round(params.similarityThreshold ?? 80)));

    try {
        await prisma.assignment.update({
            where: { id: params.assignmentId },
            data: {
                aiReviewEnabled: params.aiReviewEnabled,
                aiRubricJson: normalizedCriteria.length > 0 ? (normalizedCriteria as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
                aiRubricSourceName: params.sourceName || null,
                aiGradingNotes: params.gradingNotes?.trim() || null,
                aiRubricUpdatedAt: new Date(),
                similarityThreshold: threshold,
            },
        });

        revalidatePath(`/teacher/assignments/${params.assignmentId}`);
        revalidatePath('/teacher/assignments');
        return {
            success: true,
            message: 'Pengaturan Asisten Penilaian AI & Rubrik berhasil disimpan.',
        };
    } catch (err) {
        console.error('[saveAssignmentRubric] Error:', err);
        return { success: false, message: 'Gagal menyimpan rubrik & kunci jawaban tugas.' };
    }
}

export async function triggerAiReviewForSubmission(
    submissionId: string,
    assignmentId: string,
    force = true
): Promise<{ success: boolean; status: string; message: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, status: 'UNAUTHORIZED', message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const sub = await prisma.submission.findUnique({
        where: { id: submissionId },
        select: {
            id: true,
            assignmentId: true,
            assignment: { select: { course: { select: { teacherId: true } } } },
        },
    });

    if (!sub || sub.assignmentId !== assignmentId) {
        return { success: false, status: 'NOT_FOUND', message: 'Pengumpulan tidak ditemukan.' };
    }
    if (sub.assignment.course.teacherId !== session.user.id) {
        return { success: false, status: 'FORBIDDEN', message: 'Akses ditolak.' };
    }

    const res = await enqueueAndRunAiReview(submissionId, { force });
    revalidatePath(`/teacher/assignments/${assignmentId}`);

    if (res.status === 'DONE') {
        return { success: true, status: 'DONE', message: 'Saran penilaian awal AI selesai!' };
    }
    if (res.status === 'NEEDS_ACCESS' || res.status === 'UNSUPPORTED') {
        return { success: false, status: res.status, message: res.message || 'Perlu tinjauan manual.' };
    }
    if (res.skipped) {
        return { success: false, status: res.status, message: res.message || 'Dilewati.' };
    }
    return { success: false, status: res.status, message: res.message || 'Asisten Penilaian AI gagal memproses.' };
}

export async function rerunSimilarityCheck(assignmentId: string): Promise<{
    success: boolean;
    message: string;
    checkedCount?: number;
    flaggedCount?: number;
}> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const assignment = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        select: { id: true, course: { select: { teacherId: true } } },
    });

    if (!assignment || assignment.course.teacherId !== session.user.id) {
        return { success: false, message: 'Akses ditolak.' };
    }

    try {
        const res = await runSimilarityCheckForAssignment(assignmentId);
        revalidatePath(`/teacher/assignments/${assignmentId}`);
        return {
            success: true,
            checkedCount: res.checkedCount,
            flaggedCount: res.flaggedCount,
            message: `Pengecekan selesai (${res.checkedCount} jawaban teks dibandingkan, ${res.flaggedCount} terindikasi mirip ≥ ${res.threshold}%).`,
        };
    } catch (err) {
        console.error('[rerunSimilarityCheck] Error:', err);
        return { success: false, message: 'Gagal menjalankan pengecekan kemiripan.' };
    }
}

/**
 * Bulk approve ONLY safe AI draft reviews (DONE, HIGH/MEDIUM confidence, NOT similarity-flagged).
 */
export async function bulkApproveAiReviews(
    assignmentId: string,
    submissionIds: string[]
): Promise<{ success: boolean; approvedCount: number; skippedCount: number; message: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, approvedCount: 0, skippedCount: 0, message: 'Akses ditolak.' };
    }

    if (!submissionIds || submissionIds.length === 0) {
        return { success: false, approvedCount: 0, skippedCount: 0, message: 'Tidak ada siswa yang dipilih.' };
    }

    await ensureAiGradingTables();

    const assignment = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        select: {
            id: true,
            title: true,
            course: {
                select: {
                    teacherId: true,
                    subject: { select: { name: true } },
                },
            },
        },
    });

    if (!assignment || assignment.course.teacherId !== session.user.id) {
        return { success: false, approvedCount: 0, skippedCount: 0, message: 'Akses ditolak.' };
    }

    const candidates = await prisma.submission.findMany({
        where: {
            id: { in: submissionIds },
            assignmentId,
            status: 'SUBMITTED',
        },
        include: {
            aiReview: true,
            similarity: true,
        },
    });

    const eligible = candidates.filter(
        (sub) =>
            sub.aiReview?.status === 'DONE' &&
            sub.aiReview.suggestedGrade !== null &&
            sub.aiReview.suggestedGrade !== undefined &&
            sub.aiReview.confidence !== 'LOW' &&
            !sub.similarity?.isFlagged
    );

    const skippedCount = submissionIds.length - eligible.length;

    if (eligible.length === 0) {
        return {
            success: false,
            approvedCount: 0,
            skippedCount,
            message: 'Tidak ada draf AI yang memenuhi syarat persetujuan massal aman (keyakinan tinggi/sedang & tidak mirip ≥ 80%).',
        };
    }

    try {
        await prisma.$transaction(
            eligible.flatMap((sub) => [
                prisma.submission.update({
                    where: { id: sub.id },
                    data: {
                        grade: sub.aiReview!.suggestedGrade,
                        feedback: sub.aiReview!.suggestedFeedback?.trim() || null,
                        status: 'GRADED',
                    },
                }),
                prisma.submissionAiReview.update({
                    where: { submissionId: sub.id },
                    data: { teacherAction: 'APPROVED_AS_IS' },
                }),
            ])
        );

        // Notify approved students (best-effort)
        const subjectName = assignment.course?.subject?.name || 'Mapel';
        await Promise.allSettled(
            eligible.map((sub) =>
                notifyUsers({
                    userIds: [sub.studentId],
                    title: `Tugas Dinilai (${subjectName})`,
                    message: `Nilai untuk "${assignment.title}": ${sub.aiReview!.suggestedGrade}${sub.aiReview!.suggestedFeedback?.trim() ? ` • Catatan: ${sub.aiReview!.suggestedFeedback.trim()}` : ''}`,
                    type: 'ASSIGNMENT_GRADED',
                    link: `/student/assignments/${assignment.id}`,
                })
            )
        );

        revalidatePath(`/teacher/assignments/${assignmentId}`);
        revalidatePath('/teacher/recap');

        return {
            success: true,
            approvedCount: eligible.length,
            skippedCount,
            message:
                skippedCount > 0
                    ? `${eligible.length} nilai berhasil disetujui. ${skippedCount} dilewati karena perlu ditinjau manual.`
                    : `${eligible.length} nilai berhasil disetujui dan dikirim ke siswa.`,
        };
    } catch (err) {
        console.error('[bulkApproveAiReviews] Error:', err);
        return {
            success: false,
            approvedCount: 0,
            skippedCount,
            message: 'Gagal menyetujui nilai massal.',
        };
    }
}
