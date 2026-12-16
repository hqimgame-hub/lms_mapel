'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { notifyUsers } from "@/lib/notifications";

export async function saveOfflineGrades(assignmentId: string, grades: { studentId: string, grade: number | null, feedback: string }[]) {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { message: "Unauthorized", success: false };
    }

    try {
        const [assignmentInfo, existingSubs] = await Promise.all([
            prisma.assignment.findUnique({
                where: { id: assignmentId },
                select: {
                    title: true,
                    course: { select: { subject: { select: { name: true } } } }
                }
            }),
            prisma.submission.findMany({
                where: {
                    assignmentId,
                    studentId: { in: grades.map((g) => g.studentId) }
                },
                select: { studentId: true, grade: true }
            })
        ]);

        const prevGradeMap = new Map(existingSubs.map((s) => [s.studentId, s.grade]));

        await prisma.$transaction(
            grades.map((gradeData) => {
                return prisma.submission.upsert({
                    where: {
                        studentId_assignmentId: {
                            studentId: gradeData.studentId,
                            assignmentId: assignmentId
                        }
                    },
                    update: {
                        grade: gradeData.grade,
                        feedback: gradeData.feedback,
                        status: 'GRADED',
                        submittedAt: new Date(),
                    },
                    create: {
                        studentId: gradeData.studentId,
                        assignmentId: assignmentId,
                        grade: gradeData.grade,
                        feedback: gradeData.feedback,
                        status: 'GRADED',
                        submittedAt: new Date(),
                        content: '',
                    }
                });
            })
        );

        const changedGrades = grades.filter(
            (g) => g.grade !== null && prevGradeMap.get(g.studentId) !== g.grade
        );
        if (changedGrades.length > 0 && assignmentInfo) {
            const subjectName = assignmentInfo.course?.subject?.name || 'Mapel';
            await Promise.all(
                changedGrades.map((g) =>
                    notifyUsers({
                        userIds: [g.studentId],
                        title: `Tugas Dinilai (${subjectName})`,
                        message: `Nilai untuk "${assignmentInfo.title}": ${g.grade}${g.feedback?.trim() ? ` • Catatan: ${g.feedback.trim()}` : ''}`,
                        type: 'ASSIGNMENT_GRADED',
                        link: `/student/assignments/${assignmentId}`,
                    })
                )
            );
        }

        revalidatePath(`/teacher/assignments/${assignmentId}`);
        revalidatePath(`/student/assignments/${assignmentId}`);
        revalidatePath(`/student/courses`);

        return { message: "Nilai berhasil disimpan!", success: true };
    } catch (e) {
        console.error(e);
        return { message: "Gagal menyimpan nilai", success: false };
    }
}
