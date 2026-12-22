'use server';

import crypto from 'crypto';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { ensureNotificationTables } from '@/lib/auto-migrate';
import { notifyUsers } from '@/lib/notifications';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

export type NotificationItemDTO = {
    id: string;
    title: string;
    message: string;
    type: string;
    link: string | null;
    isRead: boolean;
    createdAt: string;
};

export type SentAnnouncementDTO = {
    batchKey: string;
    title: string;
    message: string;
    link: string | null;
    createdAt: string;
    totalRecipients: number;
    readCount: number;
};

export type AnnouncementContextDTO = {
    classes: { id: string; name: string }[];
    students: { id: string; name: string; nisn: string; classId: string; className: string }[];
    assignments: { id: string; title: string; classId: string; className: string; subjectName: string }[];
};

export async function getMyNotifications(limit = 30): Promise<{
    notifications: NotificationItemDTO[];
    unreadCount: number;
}> {
    const session = await auth();
    if (!session?.user?.id) {
        return { notifications: [], unreadCount: 0 };
    }

    try {
        await ensureNotificationTables();
        const [items, unreadCount] = await Promise.all([
            prisma.notification.findMany({
                where: { userId: session.user.id },
                orderBy: { createdAt: 'desc' },
                take: limit,
                select: {
                    id: true,
                    title: true,
                    message: true,
                    type: true,
                    link: true,
                    isRead: true,
                    createdAt: true,
                },
            }),
            prisma.notification.count({
                where: { userId: session.user.id, isRead: false },
            }),
        ]);

        return {
            notifications: items.map((item) => ({
                ...item,
                createdAt: item.createdAt.toISOString(),
            })),
            unreadCount,
        };
    } catch (error) {
        console.error('[getMyNotifications] Error:', error);
        return { notifications: [], unreadCount: 0 };
    }
}

export async function getStudentDashboardFeed(): Promise<{
    unreadNotifications: NotificationItemDTO[];
    recentAnnouncements: NotificationItemDTO[];
}> {
    const session = await auth();
    if (!session?.user?.id) {
        return { unreadNotifications: [], recentAnnouncements: [] };
    }

    try {
        await ensureNotificationTables();
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const [unread, announcements] = await Promise.all([
            prisma.notification.findMany({
                where: {
                    userId: session.user.id,
                    isRead: false,
                    type: { not: 'ANNOUNCEMENT' },
                },
                orderBy: { createdAt: 'desc' },
                take: 6,
                select: {
                    id: true,
                    title: true,
                    message: true,
                    type: true,
                    link: true,
                    isRead: true,
                    createdAt: true,
                },
            }),
            prisma.notification.findMany({
                where: {
                    userId: session.user.id,
                    type: 'ANNOUNCEMENT',
                    isRead: false,
                    createdAt: { gte: since },
                },
                orderBy: { createdAt: 'desc' },
                take: 4,
                select: {
                    id: true,
                    title: true,
                    message: true,
                    type: true,
                    link: true,
                    isRead: true,
                    createdAt: true,
                },
            }),
        ]);

        return {
            unreadNotifications: unread.map((n) => ({
                ...n,
                createdAt: n.createdAt.toISOString(),
            })),
            recentAnnouncements: announcements.map((a) => ({
                ...a,
                createdAt: a.createdAt.toISOString(),
            })),
        };
    } catch (error) {
        console.error('[getStudentDashboardFeed] Error:', error);
        return { unreadNotifications: [], recentAnnouncements: [] };
    }
}

export async function markNotificationAsRead(notificationId: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false };

    try {
        await ensureNotificationTables();
        await prisma.notification.updateMany({
            where: { id: notificationId, userId: session.user.id },
            data: { isRead: true },
        });
        return { success: true };
    } catch (error) {
        console.error('[markNotificationAsRead] Error:', error);
        return { success: false };
    }
}

export async function markAllNotificationsAsRead() {
    const session = await auth();
    if (!session?.user?.id) return { success: false };

    try {
        await ensureNotificationTables();
        await prisma.notification.updateMany({
            where: { userId: session.user.id, isRead: false },
            data: { isRead: true },
        });
        return { success: true };
    } catch (error) {
        console.error('[markAllNotificationsAsRead] Error:', error);
        return { success: false };
    }
}

const PushSubscriptionSchema = z.object({
    endpoint: z.string().url(),
    keys: z.object({
        p256dh: z.string().min(1),
        auth: z.string().min(1),
    }),
    userAgent: z.string().optional(),
});

export async function savePushSubscription(input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
}): Promise<{ success: boolean; message?: string }> {
    const session = await auth();
    if (!session?.user?.id) {
        return { success: false, message: 'Unauthorized' };
    }

    const parsed = PushSubscriptionSchema.safeParse(input);
    if (!parsed.success) {
        return { success: false, message: 'Data subscription browser tidak valid.' };
    }

    try {
        await ensureNotificationTables();
        await prisma.pushSubscription.upsert({
            where: { endpoint: parsed.data.endpoint },
            update: {
                userId: session.user.id,
                p256dh: parsed.data.keys.p256dh,
                auth: parsed.data.keys.auth,
                userAgent: parsed.data.userAgent || null,
            },
            create: {
                userId: session.user.id,
                endpoint: parsed.data.endpoint,
                p256dh: parsed.data.keys.p256dh,
                auth: parsed.data.keys.auth,
                userAgent: parsed.data.userAgent || null,
            },
        });
        return { success: true };
    } catch (error) {
        console.error('[savePushSubscription] Error:', error);
        return { success: false, message: 'Gagal menyimpan langganan notifikasi perangkat.' };
    }
}

export async function deletePushSubscription(endpoint: string): Promise<{ success: boolean }> {
    const session = await auth();
    if (!session?.user?.id || !endpoint) return { success: false };

    try {
        await ensureNotificationTables();
        await prisma.pushSubscription.deleteMany({
            where: { endpoint, userId: session.user.id },
        });
        return { success: true };
    } catch (error) {
        console.error('[deletePushSubscription] Error:', error);
        return { success: false };
    }
}

export async function sendTestPushNotification(): Promise<{ success: boolean; message: string }> {
    const session = await auth();
    if (!session?.user?.id) {
        return { success: false, message: 'Silakan login terlebih dahulu.' };
    }

    const res = await notifyUsers({
        userIds: [session.user.id],
        title: 'Tes Notifikasi LMS Berhasil!',
        message: 'Perangkat Anda sudah siap menerima info tugas baru, nilai, dan pengumuman.',
        type: 'ANNOUNCEMENT',
        link: session.user.role === 'STUDENT' ? '/student' : '/dashboard',
        sendPush: true,
        uniqueTag: true,
    });

    if (!res.vapidConfigured) {
        return {
            success: false,
            message: 'Kunci VAPID server (VAPID_PRIVATE_KEY) belum terpasang di Environment Variables.',
        };
    }

    if (res.subscriptionCount === 0) {
        return {
            success: false,
            message: 'Perangkat ini belum terdaftar di server. Klik "Matikan" lalu "Aktifkan" ulang.',
        };
    }

    if (res.pushSentCount > 0) {
        return {
            success: true,
            message: `Terkirim ke ${res.pushSentCount} perangkat! Cek bilah atas layar jika pop-up tidak mengambang saat tab dibuka.`,
        };
    }

    const errDetail = res.pushErrors[0] || 'Push ditolak oleh layanan browser';
    return {
        success: false,
        message: `Gagal kirim push (${errDetail}). Periksa kecocokan VAPID_PRIVATE_KEY & NEXT_PUBLIC_VAPID_PUBLIC_KEY di Vercel lalu Redeploy.`,
    };
}

const AnnouncementSchema = z.object({
    title: z.string().trim().min(3, 'Judul pengumuman minimal 3 karakter').max(120, 'Judul maksimal 120 karakter'),
    message: z.string().trim().min(5, 'Isi pengumuman minimal 5 karakter').max(600, 'Isi pengumuman maksimal 600 karakter'),
    targetMode: z.enum(['CLASS', 'STUDENTS', 'ASSIGNMENT', 'ALL']).optional(),
    classIds: z.array(z.string()).default([]),
    studentIds: z.array(z.string()).default([]),
    assignmentId: z.string().optional(),
    assignmentAudience: z.enum(['ALL', 'UNSUBMITTED', 'SELECTED']).default('ALL'),
    sendToAllStudents: z.boolean().default(false),
});

export type SendAnnouncementInput = {
    title: string;
    message: string;
    targetMode?: 'CLASS' | 'STUDENTS' | 'ASSIGNMENT' | 'ALL';
    classIds?: string[];
    studentIds?: string[];
    assignmentId?: string;
    assignmentAudience?: 'ALL' | 'UNSUBMITTED' | 'SELECTED';
    sendToAllStudents?: boolean;
};

export async function sendAnnouncement(
    input: SendAnnouncementInput
): Promise<{ success: boolean; message: string; recipientCount?: number }> {
    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return { success: false, message: 'Akses ditolak.' };
    }

    const parsed = AnnouncementSchema.safeParse(input);
    if (!parsed.success) {
        return {
            success: false,
            message: parsed.error.issues[0]?.message || 'Data pengumuman tidak valid.',
        };
    }

    const {
        title,
        message,
        classIds,
        studentIds,
        assignmentId,
        assignmentAudience,
        sendToAllStudents,
    } = parsed.data;

    const isTeacher = session.user.role === 'TEACHER';
    const resolvedMode =
        parsed.data.targetMode ??
        (sendToAllStudents && !isTeacher ? 'ALL' : assignmentId ? 'ASSIGNMENT' : studentIds.length > 0 ? 'STUDENTS' : 'CLASS');

    try {
        let targetUserIds: string[] = [];
        let targetLink = '/student';
        let finalTitle = `Pengumuman: ${title}`;

        if (resolvedMode === 'ALL') {
            if (isTeacher) {
                return { success: false, message: 'Hanya Admin yang dapat mengirim ke seluruh sekolah.' };
            }
            const allStudents = await prisma.user.findMany({
                where: { role: 'STUDENT' },
                select: { id: true },
            });
            targetUserIds = allStudents.map((s) => s.id);
        } else if (resolvedMode === 'CLASS') {
            if (classIds.length === 0) {
                return { success: false, message: 'Pilih minimal satu kelas tujuan.' };
            }

            let authorizedClassIds = classIds;
            if (isTeacher) {
                const taught = await prisma.course.findMany({
                    where: { teacherId: session.user.id, classId: { in: classIds } },
                    select: { classId: true },
                });
                authorizedClassIds = Array.from(new Set(taught.map((c) => c.classId)));
                if (authorizedClassIds.length === 0) {
                    return { success: false, message: 'Anda tidak memiliki akses ke kelas yang dipilih.' };
                }
            }

            const enrollments = await prisma.enrollment.findMany({
                where: { classId: { in: authorizedClassIds } },
                select: { userId: true },
            });
            targetUserIds = Array.from(new Set(enrollments.map((e) => e.userId)));
        } else if (resolvedMode === 'STUDENTS') {
            if (studentIds.length === 0) {
                return { success: false, message: 'Pilih minimal satu siswa tujuan.' };
            }

            if (isTeacher) {
                const validEnrollments = await prisma.enrollment.findMany({
                    where: {
                        userId: { in: studentIds },
                        class: { courses: { some: { teacherId: session.user.id } } },
                    },
                    select: { userId: true },
                });
                targetUserIds = Array.from(new Set(validEnrollments.map((e) => e.userId)));
                if (targetUserIds.length === 0) {
                    return { success: false, message: 'Siswa yang dipilih tidak berada di kelas yang Anda ampu.' };
                }
            } else {
                const validStudents = await prisma.user.findMany({
                    where: { id: { in: studentIds }, role: 'STUDENT' },
                    select: { id: true },
                });
                targetUserIds = validStudents.map((s) => s.id);
            }
        } else if (resolvedMode === 'ASSIGNMENT') {
            if (!assignmentId) {
                return { success: false, message: 'Pilih tugas yang terkait.' };
            }

            const assignment = await prisma.assignment.findUnique({
                where: { id: assignmentId },
                select: {
                    id: true,
                    title: true,
                    course: {
                        select: {
                            teacherId: true,
                            class: {
                                select: {
                                    students: { select: { userId: true } },
                                },
                            },
                        },
                    },
                    submissions: {
                        where: { status: { in: ['SUBMITTED', 'GRADED'] } },
                        select: { studentId: true },
                    },
                },
            });

            if (!assignment) {
                return { success: false, message: 'Tugas tidak ditemukan.' };
            }

            if (isTeacher && assignment.course.teacherId !== session.user.id) {
                return { success: false, message: 'Anda tidak memiliki akses ke tugas ini.' };
            }

            const enrolledIds = assignment.course.class.students.map((s) => s.userId);
            const enrolledSet = new Set(enrolledIds);

            if (assignmentAudience === 'UNSUBMITTED') {
                const submittedSet = new Set(assignment.submissions.map((s) => s.studentId));
                targetUserIds = enrolledIds.filter((id) => !submittedSet.has(id));
                if (targetUserIds.length === 0) {
                    return { success: false, message: 'Semua siswa pada tugas ini sudah mengumpulkan!' };
                }
            } else if (assignmentAudience === 'SELECTED') {
                targetUserIds = studentIds.filter((id) => enrolledSet.has(id));
                if (targetUserIds.length === 0) {
                    return { success: false, message: 'Pilih minimal satu siswa pada kelas tugas ini.' };
                }
            } else {
                targetUserIds = enrolledIds;
            }

            targetLink = `/student/assignments/${assignment.id}`;
            finalTitle = `Pengumuman (${assignment.title}): ${title}`;
        }

        if (targetUserIds.length === 0) {
            return { success: false, message: 'Tidak ada siswa tujuan yang ditemukan.' };
        }

        const senderPrefix = session.user.name ? `${session.user.name}: ` : '';
        const batchKey = crypto.randomUUID();
        const res = await notifyUsers({
            userIds: targetUserIds,
            senderId: session.user.id,
            batchKey,
            title: finalTitle,
            message: `${senderPrefix}${message}`,
            type: 'ANNOUNCEMENT',
            link: targetLink,
            sendPush: true,
        });

        revalidatePath('/student');
        return {
            success: true,
            recipientCount: res.inAppCount,
            message: `Pengumuman berhasil dikirim ke ${res.inAppCount} siswa (${res.pushSentCount} push perangkat terkirim).`,
        };
    } catch (error) {
        console.error('[sendAnnouncement] Error:', error);
        return { success: false, message: 'Gagal mengirim pengumuman.' };
    }
}

/**
 * Mengambil konteks kelas, siswa, dan tugas yang boleh ditarget oleh Guru/Admin dalam modal pengumuman.
 */
export async function getAnnouncementContext(): Promise<AnnouncementContextDTO> {
    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return { classes: [], students: [], assignments: [] };
    }

    const isTeacher = session.user.role === 'TEACHER';

    try {
        const classesRaw = await prisma.class.findMany({
            where: isTeacher ? { courses: { some: { teacherId: session.user.id } } } : undefined,
            orderBy: { name: 'asc' },
            select: {
                id: true,
                name: true,
                students: {
                    select: {
                        user: {
                            select: { id: true, name: true, username: true, role: true },
                        },
                    },
                    orderBy: { user: { name: 'asc' } },
                },
            },
        });

        const assignmentsRaw = await prisma.assignment.findMany({
            where: {
                published: true,
                ...(isTeacher ? { course: { teacherId: session.user.id } } : {}),
            },
            orderBy: { dueDate: 'desc' },
            take: 60,
            select: {
                id: true,
                title: true,
                course: {
                    select: {
                        class: { select: { id: true, name: true } },
                        subject: { select: { name: true } },
                    },
                },
            },
        });

        const classes = classesRaw.map((c) => ({ id: c.id, name: c.name }));
        const students: AnnouncementContextDTO['students'] = [];
        for (const cls of classesRaw) {
            for (const enr of cls.students) {
                if (enr.user && enr.user.role === 'STUDENT') {
                    students.push({
                        id: enr.user.id,
                        name: enr.user.name,
                        nisn: enr.user.username,
                        classId: cls.id,
                        className: cls.name,
                    });
                }
            }
        }

        const assignments = assignmentsRaw.map((a) => ({
            id: a.id,
            title: a.title,
            classId: a.course.class.id,
            className: a.course.class.name,
            subjectName: a.course.subject.name,
        }));

        return { classes, students, assignments };
    } catch (error) {
        console.error('[getAnnouncementContext] Error:', error);
        return { classes: [], students: [], assignments: [] };
    }
}

export async function getMySentAnnouncements(limit = 15): Promise<SentAnnouncementDTO[]> {
    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return [];
    }

    try {
        await ensureNotificationTables();

        // Backfill otomatis pengumuman lama (sebelum kolom senderId/batchKey ada) berdasarkan awalan "Nama Pengirim: "
        const senderName =
            session.user.name?.trim() ||
            (
                await prisma.user.findUnique({
                    where: { id: session.user.id },
                    select: { name: true },
                })
            )?.name?.trim();

        if (senderName) {
            const legacyRows = await prisma.notification.findMany({
                where: {
                    type: 'ANNOUNCEMENT',
                    senderId: null,
                    title: { startsWith: 'Pengumuman:' },
                    message: { startsWith: `${senderName}: ` },
                },
                select: {
                    id: true,
                    title: true,
                    message: true,
                    createdAt: true,
                },
            });

            if (legacyRows.length > 0) {
                const legacyGroups = new Map<string, string[]>();
                for (const row of legacyRows) {
                    const bucket = Math.floor(row.createdAt.getTime() / 5000);
                    const key = `${row.title}||${row.message}||${bucket}`;
                    const list = legacyGroups.get(key);
                    if (list) list.push(row.id);
                    else legacyGroups.set(key, [row.id]);
                }

                await Promise.all(
                    Array.from(legacyGroups.values()).map((ids) =>
                        prisma.notification.updateMany({
                            where: { id: { in: ids }, senderId: null },
                            data: {
                                senderId: session.user.id,
                                batchKey: crypto.randomUUID(),
                            },
                        })
                    )
                );
            }
        }

        const rows = await prisma.notification.findMany({
            where: {
                senderId: session.user.id,
                batchKey: { not: null },
            },
            orderBy: { createdAt: 'desc' },
            take: 500,
            select: {
                batchKey: true,
                title: true,
                message: true,
                link: true,
                isRead: true,
                createdAt: true,
            },
        });

        const grouped = new Map<string, SentAnnouncementDTO>();
        for (const r of rows) {
            if (!r.batchKey) continue;
            const existing = grouped.get(r.batchKey);
            if (!existing) {
                grouped.set(r.batchKey, {
                    batchKey: r.batchKey,
                    title: r.title,
                    message: r.message,
                    link: r.link,
                    createdAt: r.createdAt.toISOString(),
                    totalRecipients: 1,
                    readCount: r.isRead ? 1 : 0,
                });
            } else {
                existing.totalRecipients++;
                if (r.isRead) existing.readCount++;
            }
        }

        return Array.from(grouped.values()).slice(0, limit);
    } catch (error) {
        console.error('[getMySentAnnouncements] Error:', error);
        return [];
    }
}

export async function recallAnnouncement(batchKey: string): Promise<{
    success: boolean;
    message: string;
}> {
    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return { success: false, message: 'Akses ditolak.' };
    }

    if (!batchKey) {
        return { success: false, message: 'Identitas pengumuman tidak valid.' };
    }

    try {
        await ensureNotificationTables();
        const res = await prisma.notification.deleteMany({
            where:
                session.user.role === 'ADMIN'
                    ? { batchKey }
                    : { batchKey, senderId: session.user.id },
        });

        if (res.count === 0) {
            return { success: false, message: 'Pengumuman tidak ditemukan atau sudah ditarik.' };
        }

        revalidatePath('/student');
        return {
            success: true,
            message: `Pengumuman berhasil ditarik dari ${res.count} kotak masuk siswa.`,
        };
    } catch (error) {
        console.error('[recallAnnouncement] Error:', error);
        return { success: false, message: 'Gagal menarik pengumuman.' };
    }
}
