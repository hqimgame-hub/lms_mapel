'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "next/navigation";
import { ActionState } from "./types";
import { notifyCourseStudents } from "@/lib/notifications";
import { ensureAiGradingTables } from "@/lib/auto-migrate";
import { auth } from "@/auth";
import crypto from "crypto";

const AssignmentSchema = z.object({
    title: z.string().min(3, "Title too short"),
    description: z.string().optional(),
    dueDate: z.string().transform((str) => new Date(str)),
    courseIds: z.array(z.string()).min(1, "Pilih setidaknya satu kelas"),
    type: z.enum(['ONLINE', 'OFFLINE']).default('ONLINE'),
    published: z.boolean().default(true),
    attachmentUrl: z.string().optional().nullable(),
    enableDriveUpload: z.boolean().default(false),
    driveFolderUrl: z.string().optional().nullable(),
});

export async function createAssignment(prevState: any, formData: FormData) {
    const data = {
        title: formData.get('title'),
        description: formData.get('description'),
        dueDate: formData.get('dueDate'),
        courseIds: formData.getAll('courseIds'),
        type: formData.get('type') || 'ONLINE',
        published: formData.get('published') === 'on',
        attachmentUrl: formData.get('attachmentUrl'),
        enableDriveUpload: formData.get('enableDriveUpload') === 'on',
        driveFolderUrl: formData.get('driveFolderUrl'),
    };

    const validated = AssignmentSchema.safeParse(data);

    if (!validated.success) {
        return { success: false, message: "Data tidak valid", errors: validated.error.flatten().fieldErrors };
    }

    try {
        await ensureAiGradingTables();
        // Create assignments for all selected courses with a shared group ID for cross-class similarity detection
        const assignmentGroupId = crypto.randomUUID();
        const createdAssignments = await Promise.all(validated.data.courseIds.map(courseId =>
            prisma.assignment.create({
                data: {
                    title: validated.data.title,
                    description: validated.data.description || null,
                    dueDate: validated.data.dueDate,
                    courseId: courseId,
                    type: validated.data.type,
                    published: validated.data.published,
                    attachmentUrl: validated.data.attachmentUrl || null,
                    enableDriveUpload: validated.data.enableDriveUpload,
                    driveFolderUrl: validated.data.driveFolderUrl || null,
                    assignmentGroupId,
                },
                include: {
                    course: {
                        select: {
                            subject: { select: { name: true } }
                        }
                    }
                }
            })
        ));

        if (validated.data.published) {
            const dueStr = validated.data.dueDate.toLocaleString('id-ID', {
                timeZone: 'Asia/Jakarta',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
            });
            await Promise.all(
                createdAssignments.map((assignment) =>
                    notifyCourseStudents({
                        courseId: assignment.courseId,
                        title: `Tugas Baru (${assignment.course?.subject?.name || 'Mapel'})`,
                        message: `"${assignment.title}" • Tenggat: ${dueStr} WIB`,
                        type: 'ASSIGNMENT_NEW',
                        link: `/student/assignments/${assignment.id}`,
                    })
                )
            );
        }

        // Revalidate all affected course pages
        validated.data.courseIds.forEach(id => revalidatePath(`/teacher/courses/${id}`));
        revalidatePath('/teacher/assignments');
        revalidatePath('/student');
        revalidatePath('/student/assignments');

        return { message: "Tugas berhasil dibagikan ke kelas terpilih!", success: true, errors: undefined };
    } catch (e) {
        console.error(e);
        return { message: "Gagal membuat tugas", success: false, errors: undefined };
    }
}

export async function updateAssignment(prevState: ActionState, formData: FormData): Promise<ActionState> {
    const id = formData.get('id') as string;
    const data = {
        title: formData.get('title'),
        description: formData.get('description'),
        dueDate: formData.get('dueDate'),
        courseIds: [formData.get('courseId') as string],
        type: formData.get('type') || 'ONLINE',
        published: formData.get('published') === 'on',
        attachmentUrl: formData.get('attachmentUrl'),
        enableDriveUpload: formData.get('enableDriveUpload') === 'on',
        driveFolderUrl: formData.get('driveFolderUrl'),
    };

    const validated = AssignmentSchema.safeParse(data);

    if (!validated.success) {
        return { success: false, message: "Data tidak valid", errors: validated.error.flatten().fieldErrors };
    }

    try {
        const existing = await prisma.assignment.findUnique({
            where: { id },
            select: {
                published: true,
                courseId: true,
                course: { select: { subject: { select: { name: true } } } }
            }
        });

        await prisma.assignment.update({
            where: { id },
            data: {
                title: validated.data.title,
                description: validated.data.description || null,
                dueDate: validated.data.dueDate,
                type: validated.data.type,
                published: validated.data.published,
                attachmentUrl: validated.data.attachmentUrl || null,
                enableDriveUpload: validated.data.enableDriveUpload,
                driveFolderUrl: validated.data.driveFolderUrl || null,
            }
        });

        if (existing && !existing.published && validated.data.published) {
            const dueStr = validated.data.dueDate.toLocaleString('id-ID', {
                timeZone: 'Asia/Jakarta',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
            });
            await notifyCourseStudents({
                courseId: existing.courseId,
                title: `Tugas Baru (${existing.course?.subject?.name || 'Mapel'})`,
                message: `"${validated.data.title}" • Tenggat: ${dueStr} WIB`,
                type: 'ASSIGNMENT_NEW',
                link: `/student/assignments/${id}`,
            });
        }

        revalidatePath(`/teacher/courses/${data.courseIds[0]}`);
        revalidatePath(`/teacher/assignments/${id}`);
        revalidatePath('/teacher/assignments');
        revalidatePath('/student');
        revalidatePath('/student/assignments');

        return { message: "Tugas berhasil diperbarui!", success: true, errors: undefined };
    } catch (e) {
        console.error(e);
        return { message: "Gagal memperbarui tugas", success: false, errors: undefined };
    }
}

export async function deleteAssignment(id: string, courseId: string) {
    try {
        await prisma.assignment.delete({
            where: { id }
        });
        revalidatePath(`/teacher/courses/${courseId}`);
        revalidatePath('/teacher/assignments');
        revalidatePath('/teacher/grading');
        revalidatePath('/teacher/recap');
        revalidatePath('/student');
        revalidatePath('/student/assignments');
        return { success: true, message: "Assignment deleted successfully", errors: undefined };
    } catch (e) {
        return { success: false, message: "Failed to delete assignment", errors: undefined };
    }
}

export async function deleteAssignmentsBulk(ids: string[]) {
    try {
        const session = await auth();
        const userId = session?.user?.id;
        const role = session?.user?.role;

        if (!userId) {
            return { success: false, message: "Sesi tidak valid. Silakan login kembali.", deletedCount: 0 };
        }

        const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
        if (uniqueIds.length === 0) {
            return { success: false, message: "Pilih minimal satu tugas untuk dihapus.", deletedCount: 0 };
        }

        const whereClause = role === 'ADMIN'
            ? { id: { in: uniqueIds } }
            : { id: { in: uniqueIds }, course: { teacherId: userId } };

        const targetAssignments = await prisma.assignment.findMany({
            where: whereClause,
            select: { id: true, courseId: true }
        });

        if (targetAssignments.length === 0) {
            return { success: false, message: "Tidak ada tugas valid yang dapat dihapus.", deletedCount: 0 };
        }

        const validIds = targetAssignments.map((a) => a.id);
        const affectedCourseIds = Array.from(new Set(targetAssignments.map((a) => a.courseId)));

        const deleted = await prisma.assignment.deleteMany({
            where: { id: { in: validIds } }
        });

        affectedCourseIds.forEach((courseId) => revalidatePath(`/teacher/courses/${courseId}`));
        revalidatePath('/teacher/assignments');
        revalidatePath('/teacher/grading');
        revalidatePath('/teacher/recap');
        revalidatePath('/student');
        revalidatePath('/student/assignments');
        revalidatePath('/student/courses');

        return {
            success: true,
            message: `${deleted.count} tugas berhasil dihapus!`,
            deletedCount: deleted.count
        };
    } catch (e) {
        console.error("Bulk delete assignments error:", e);
        return {
            success: false,
            message: "Gagal menghapus tugas terpilih.",
            deletedCount: 0
        };
    }
}
