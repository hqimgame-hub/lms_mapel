'use server';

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

export async function getMyNotifications(limit = 20): Promise<{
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
    recentAnnouncements: { id: string; title: string; message: string; createdAt: string }[];
}> {
    const session = await auth();
    if (!session?.user?.id) {
        return { unreadNotifications: [], recentAnnouncements: [] };
    }

    try {
        await ensureNotificationTables();
        const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
        const [unread, announcements] = await Promise.all([
            prisma.notification.findMany({
                where: {
                    userId: session.user.id,
                    isRead: false,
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
                    createdAt: { gte: since },
                },
                orderBy: { createdAt: 'desc' },
                take: 3,
                select: {
                    id: true,
                    title: true,
                    message: true,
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
    classIds: z.array(z.string()).default([]),
    sendToAllStudents: z.boolean().default(false),
});

export async function sendAnnouncement(input: {
    title: string;
    message: string;
    classIds: string[];
    sendToAllStudents?: boolean;
}): Promise<{ success: boolean; message: string; recipientCount?: number }> {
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

    const { title, message, classIds, sendToAllStudents } = parsed.data;
    const isTeacher = session.user.role === 'TEACHER';

    try {
        let targetUserIds: string[] = [];

        if (!isTeacher && sendToAllStudents) {
            const allStudents = await prisma.user.findMany({
                where: { role: 'STUDENT' },
                select: { id: true },
            });
            targetUserIds = allStudents.map((s) => s.id);
        } else {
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
        }

        if (targetUserIds.length === 0) {
            return { success: false, message: 'Belum ada siswa terdaftar di kelas tujuan.' };
        }

        const senderPrefix = session.user.name ? `${session.user.name}: ` : '';
        const res = await notifyUsers({
            userIds: targetUserIds,
            title: `Pengumuman: ${title}`,
            message: `${senderPrefix}${message}`,
            type: 'ANNOUNCEMENT',
            link: '/student',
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
