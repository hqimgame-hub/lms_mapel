'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { ActionState } from "./types";
import { notifyCourseStudents } from "@/lib/notifications";
import { auth } from "@/auth";

export async function createMaterial(prevState: ActionState, formData: FormData): Promise<ActionState> {
    const title = formData.get('title') as string;
    const description = formData.get('description') as string;
    const courseIds = formData.getAll('courseIds') as string[];
    const published = formData.get('published') === 'on'; // Checkbox value

    // Get all content items (format: contentItems[0][type], contentItems[0][content], etc.)
    const contentItems: { type: string; content: string }[] = [];
    let index = 0;
    while (formData.has(`contentItems[${index}][type]`)) {
        const type = formData.get(`contentItems[${index}][type]`) as string;
        const content = formData.get(`contentItems[${index}][content]`) as string;
        if (type && content) {
            contentItems.push({ type, content });
        }
        index++;
    }

    if (!title || courseIds.length === 0 || contentItems.length === 0) {
        return { message: "Harap isi judul, pilih minimal satu kelas, dan tambahkan minimal satu konten", success: false, errors: undefined };
    }

    try {
        const createdMaterials = await Promise.all(courseIds.map(courseId =>
            prisma.material.create({
                data: {
                    title,
                    description,
                    courseId,
                    published,
                    contents: {
                        create: contentItems.map((item, idx) => ({
                            type: item.type,
                            content: item.content,
                            order: idx
                        }))
                    }
                },
                include: {
                    course: { select: { subject: { select: { name: true } } } }
                }
            })
        ));

        if (published) {
            await Promise.all(
                createdMaterials.map((mat) =>
                    notifyCourseStudents({
                        courseId: mat.courseId,
                        title: `Materi Baru (${mat.course?.subject?.name || 'Mapel'})`,
                        message: `Materi "${mat.title}" telah dibagikan oleh guru.`,
                        type: 'MATERIAL_NEW',
                        link: `/student/courses/${mat.courseId}`,
                    })
                )
            );
        }

        courseIds.forEach(id => revalidatePath(`/teacher/courses/${id}`));
        revalidatePath('/teacher/materials');
        revalidatePath('/student');
        revalidatePath('/student/courses');
        return { message: "Materi berhasil dibagikan!", success: true, errors: undefined };
    } catch (error) {
        console.error(error);
        return { message: "Gagal membagikan materi", success: false, errors: undefined };
    }
}

export async function updateMaterial(prevState: ActionState, formData: FormData): Promise<ActionState> {
    const id = formData.get('id') as string;
    const title = formData.get('title') as string;
    const description = formData.get('description') as string;
    const courseId = formData.get('courseId') as string;
    const published = formData.get('published') === 'on';

    // Get all content items
    const contentItems: { type: string; content: string }[] = [];
    let index = 0;
    while (formData.has(`contentItems[${index}][type]`)) {
        const type = formData.get(`contentItems[${index}][type]`) as string;
        const content = formData.get(`contentItems[${index}][content]`) as string;
        if (type && content) {
            contentItems.push({ type, content });
        }
        index++;
    }

    if (!title || contentItems.length === 0) {
        return { message: "Harap isi judul dan tambahkan minimal satu konten", success: false, errors: undefined };
    }

    try {
        await prisma.material.update({
            where: { id },
            data: {
                title,
                description,
                published,
                contents: {
                    deleteMany: {}, // Delete all existing content items
                    create: contentItems.map((item, idx) => ({
                        type: item.type,
                        content: item.content,
                        order: idx
                    }))
                }
            }
        });

        revalidatePath(`/teacher/courses/${courseId}`);
        revalidatePath('/teacher/materials');
        return { message: "Materi berhasil diperbarui!", success: true, errors: undefined };
    } catch (error) {
        console.error(error);
        return { message: "Gagal memperbarui materi", success: false, errors: undefined };
    }
}

export async function deleteMaterial(id: string, courseId: string) {
    try {
        await prisma.material.delete({ where: { id } });
        revalidatePath(`/teacher/courses/${courseId}`);
        revalidatePath('/teacher/materials');
        revalidatePath('/student');
        revalidatePath('/student/courses');
        return { message: "Materi berhasil dihapus!", success: true };
    } catch (error) {
        return { message: "Gagal menghapus materi", success: false };
    }
}

export async function deleteMaterialsBulk(ids: string[]) {
    try {
        const session = await auth();
        const userId = session?.user?.id;
        const role = session?.user?.role;

        if (!userId) {
            return { success: false, message: "Sesi tidak valid. Silakan login kembali.", deletedCount: 0 };
        }

        const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
        if (uniqueIds.length === 0) {
            return { success: false, message: "Pilih minimal satu materi untuk dihapus.", deletedCount: 0 };
        }

        const whereClause = role === 'ADMIN'
            ? { id: { in: uniqueIds } }
            : { id: { in: uniqueIds }, course: { teacherId: userId } };

        const targetMaterials = await prisma.material.findMany({
            where: whereClause,
            select: { id: true, courseId: true }
        });

        if (targetMaterials.length === 0) {
            return { success: false, message: "Tidak ada materi valid yang dapat dihapus.", deletedCount: 0 };
        }

        const validIds = targetMaterials.map((m) => m.id);
        const affectedCourseIds = Array.from(new Set(targetMaterials.map((m) => m.courseId)));

        const deleted = await prisma.material.deleteMany({
            where: { id: { in: validIds } }
        });

        affectedCourseIds.forEach((courseId) => revalidatePath(`/teacher/courses/${courseId}`));
        revalidatePath('/teacher/materials');
        revalidatePath('/student');
        revalidatePath('/student/courses');

        return {
            success: true,
            message: `${deleted.count} materi berhasil dihapus!`,
            deletedCount: deleted.count
        };
    } catch (error) {
        console.error("Bulk delete materials error:", error);
        return {
            success: false,
            message: "Gagal menghapus materi terpilih.",
            deletedCount: 0
        };
    }
}
