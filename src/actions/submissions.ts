'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { notifyUsers } from "@/lib/notifications";
import { z } from "zod";
import { after } from "next/server";
import { enqueueAndRunAiReview } from "@/lib/ai/grading-runner";
import { parseDriveLink } from "@/lib/drive";
import { ensureAiGradingTables } from "@/lib/auto-migrate";

const SubmissionSchema = z.object({
    assignmentId: z.string(),
    content: z.string().optional(),
    fileUrl: z.string().optional().nullable(),
    fileName: z.string().optional().nullable(),
    driveFileId: z.string().optional().nullable(),
    fileMimeType: z.string().optional().nullable(),
    action: z.enum(['DRAFT', 'SUBMIT']).optional().default('SUBMIT'),
});

export async function saveSubmission(prevState: any, formData: FormData) {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'STUDENT') {
        return { message: "Unauthorized", success: false, tempFileName: null };
    }

    const rawAction = formData.get('action');
    const data = {
        assignmentId: formData.get('assignmentId'),
        content: formData.get('content'),
        fileUrl: formData.get('fileUrl'),
        fileName: formData.get('fileName'),
        driveFileId: formData.get('driveFileId'),
        fileMimeType: formData.get('fileMimeType'),
        action: (rawAction === 'DRAFT' || rawAction === 'SUBMIT') ? rawAction : 'SUBMIT',
    };

    const validated = SubmissionSchema.safeParse(data);

    if (!validated.success) {
        return { message: "Invalid input", errors: validated.error.flatten().fieldErrors, success: false, tempFileName: null };
    }

    const { assignmentId, content, fileUrl, fileName, driveFileId, fileMimeType, action } = validated.data;
    const studentId = session.user.id;

    // Handle Backup File Upload
    const backupFile = formData.get('backupFile') as File | null;
    let tempFileBase64: string | undefined = undefined;
    let tempFileName: string | undefined = undefined;

    if (backupFile && backupFile.size > 0) {
        if (backupFile.size > 4 * 1024 * 1024) { // 4MB Limit
            return { message: "File backup terlalu besar (Maks 4MB)", success: false, tempFileName: null };
        }

        try {
            const buffer = Buffer.from(await backupFile.arrayBuffer());
            tempFileBase64 = `data:${backupFile.type};base64,${buffer.toString('base64')}`;
            tempFileName = backupFile.name;
        } catch (error) {
            console.error("Error processing backup file:", error);
            return { message: "Gagal memproses file backup", success: false, tempFileName: null };
        }
    }

    try {
        await ensureAiGradingTables();
        // Check if already submitted finalized
        const existing = await prisma.submission.findUnique({
            where: {
                studentId_assignmentId: { studentId, assignmentId }
            }
        });

        if (existing?.status === 'SUBMITTED' || existing?.status === 'GRADED') {
            return {
                message: "Tugas sudah berhasil diserahkan sebelumnya.",
                success: true,
                status: existing.status,
                tempFileName: existing.tempFileName ?? null
            };
        }

        const status = action === 'SUBMIT' ? 'SUBMITTED' : 'DRAFT';
        const submittedAt = action === 'SUBMIT' ? new Date() : null;

        // Logic for Link Submission
        let finalFileUrl = fileUrl !== undefined ? fileUrl : existing?.fileUrl;
        let finalFileName = fileName !== undefined ? fileName : existing?.fileName;

        // Ensure URL is valid if provided
        if (finalFileUrl && !finalFileUrl.startsWith('http')) {
            // Basic sanitation/validation could go here
        }

        const shouldUseNewTempFile = tempFileBase64 !== undefined;

        const cleanDriveFileId = driveFileId?.trim() || parseDriveLink(finalFileUrl).id || existing?.driveFileId || null;
        const cleanMimeType = fileMimeType?.trim() || existing?.fileMimeType || null;
        const hasText = Boolean(content && content.trim().length > 0);
        const hasFile = Boolean(finalFileUrl && finalFileUrl.trim().length > 0);
        const parsedFinalLink = parseDriveLink(finalFileUrl);
        const sourceType = hasText && hasFile
            ? 'MIXED'
            : hasFile
                ? (driveFileId?.trim() ? 'DRIVE_UPLOAD' : (parsedFinalLink.kind === 'OTHER' || parsedFinalLink.kind === 'CANVA' ? 'EXTERNAL_LINK' : 'DRIVE_LINK'))
                : 'TEXT';

        const savedSubmission = await prisma.submission.upsert({
            where: {
                studentId_assignmentId: { studentId, assignmentId }
            },
            create: {
                studentId,
                assignmentId,
                content: content || '',
                fileUrl: finalFileUrl || null,
                fileName: finalFileName || null,
                driveFileId: cleanDriveFileId,
                fileMimeType: cleanMimeType,
                sourceType,
                status,
                submittedAt,
                // @ts-ignore: Prisms types might not update instantly in IDE cache
                tempFile: tempFileBase64 || null,
                tempFileName: tempFileName || null
            },
            update: {
                content: content || '',
                fileUrl: finalFileUrl,
                fileName: finalFileName,
                driveFileId: cleanDriveFileId,
                fileMimeType: cleanMimeType,
                sourceType,
                status,
                submittedAt: submittedAt || existing?.submittedAt,
                // Only update tempFile if a new one is uploaded
                ...(shouldUseNewTempFile ? {
                    tempFile: tempFileBase64,
                    tempFileName: tempFileName
                } : {})
            }
        });

        // Trigger non-blocking AI review + similarity check after student receives instant success response.
        if (action === 'SUBMIT') {
            try {
                after(async () => {
                    await enqueueAndRunAiReview(savedSubmission.id);
                });
            } catch (afterErr) {
                console.warn("[saveSubmission] Non-critical after() warning:", afterErr);
            }
        }

        // Revalidation should not fail the user's submission if DB write succeeded
        try {
            revalidatePath(`/student/assignments/${assignmentId}`);
            revalidatePath(`/student`);
            if (action === 'SUBMIT') {
                revalidatePath(`/student/assignments`);
                revalidatePath(`/teacher/assignments/${assignmentId}`);
            }
        } catch (revErr) {
            console.warn("[saveSubmission] Non-critical revalidatePath warning:", revErr);
        }

        const msg = action === 'SUBMIT'
            ? "Tugas berhasil diserahkan!"
            : (tempFileName ? "Draft & Backup File berhasil disimpan!" : "Draft berhasil disimpan!");

        // Fetch saved tempFileName safely to return to client
        let savedTempFileName = tempFileName ?? null;
        if (!shouldUseNewTempFile) {
            try {
                const draft = await prisma.submission.findUnique({
                    where: { studentId_assignmentId: { studentId, assignmentId } },
                    select: { tempFileName: true }
                });
                savedTempFileName = draft?.tempFileName ?? null;
            } catch (fetchErr) {
                console.warn("[saveSubmission] Non-critical draft name fetch warning:", fetchErr);
            }
        }

        return {
            message: msg,
            success: true,
            status,
            tempFileName: savedTempFileName ?? null,
        };

    } catch (e) {
        console.error(e);
        return { message: "Gagal menyimpan submission", success: false, tempFileName: null };
    }
}

export async function getDraftFile(assignmentId: string) {
    const session = await auth();
    if (!session?.user?.id) return { error: "Unauthorized" };

    const submission = await prisma.submission.findUnique({
        where: {
            studentId_assignmentId: {
                studentId: session.user.id,
                assignmentId
            }
        },
        select: {
            tempFile: true,
            tempFileName: true
        }
    });

    if (!submission?.tempFile) return { error: "No draft file found" };

    return {
        file: submission.tempFile,
        name: submission.tempFileName
    };
}

export async function returnSubmission(submissionId: string, assignmentId: string, prevState: any, formData: FormData) {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { message: "Unauthorized", success: false };
    }

    const feedback = formData.get('feedback')?.toString().trim() || null;

    try {
        console.log(`Returning submission ${submissionId} for assignment ${assignmentId}`);

        const updated = await prisma.submission.update({
            where: { id: submissionId },
            data: {
                status: 'RETURNED',
                submittedAt: null,
                grade: null,
                feedback: feedback, // Simpan pesan guru (null jika kosong)
            },
            select: {
                id: true,
                studentId: true,
                assignment: {
                    select: {
                        id: true,
                        title: true,
                        course: {
                            select: {
                                subject: { select: { name: true } }
                            }
                        }
                    }
                }
            }
        });

        await notifyUsers({
            userIds: [updated.studentId],
            title: `Tugas Dikembalikan (${updated.assignment?.course?.subject?.name || 'Mapel'})`,
            message: `"${updated.assignment.title}" dikembalikan untuk diperbaiki${feedback ? `: ${feedback}` : '.'}`,
            type: 'ASSIGNMENT_RETURNED',
            link: `/student/assignments/${updated.assignment.id}`,
        });

        // Record teacher action on AI review if one existed (non-critical)
        try {
            await prisma.submissionAiReview.updateMany({
                where: { submissionId },
                data: { teacherAction: 'RETURNED' },
            });
        } catch {
            // Non-critical
        }

        console.log(`Successfully updated submission status to RETURNED for ${updated.id}`);

        // Revalidate all possible paths
        revalidatePath(`/teacher/assignments/${assignmentId}`);
        revalidatePath(`/student/assignments/${assignmentId}`);
        revalidatePath(`/student/assignments`);
        revalidatePath(`/student/courses`);

        return {
            message: "Tugas berhasil dikembalikan ke siswa.",
            success: true
        };
    } catch (e) {
        console.error("Error in returnSubmission:", e);
        return { message: "Gagal mengembalikan tugas. Silakan coba lagi.", success: false };
    }
}

export async function cancelReturnSubmission(submissionId: string, assignmentId: string) {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { message: "Unauthorized", success: false };
    }

    try {
        console.log(`Canceling return for submission ${submissionId} for assignment ${assignmentId}`);

        const updated = await prisma.submission.update({
            where: { id: submissionId },
            data: {
                status: 'SUBMITTED',
                submittedAt: new Date(),
            }
        });

        console.log(`Successfully updated submission status back to SUBMITTED for ${updated.id}`);

        // Revalidate all possible paths
        revalidatePath(`/teacher/assignments/${assignmentId}`);
        revalidatePath(`/student/assignments/${assignmentId}`);
        revalidatePath(`/student/assignments`);
        revalidatePath(`/student/courses`);

        return {
            message: "Pengembalian tugas dibatalkan. Status tugas kembali diserahkan.",
            success: true
        };
    } catch (e) {
        console.error("Error in cancelReturnSubmission:", e);
        return { message: "Gagal membatalkan pengembalian tugas. Silakan coba lagi.", success: false };
    }
}
