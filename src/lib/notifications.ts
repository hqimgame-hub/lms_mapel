import { setVapidDetails, sendNotification } from 'web-push';
import { prisma } from './prisma';
import { ensureNotificationTables } from './auto-migrate';

export type NotificationType =
    | 'ASSIGNMENT_NEW'
    | 'ASSIGNMENT_GRADED'
    | 'ASSIGNMENT_RETURNED'
    | 'ASSIGNMENT_REMINDER'
    | 'MATERIAL_NEW'
    | 'EXAM_NEW'
    | 'EXAM_REMINDER'
    | 'ANNOUNCEMENT';

export interface NotifyUsersPayload {
    userIds: string[];
    title: string;
    message: string;
    type: NotificationType;
    link?: string | null;
    sendPush?: boolean;
}

let vapidInitialized = false;

function configureWebPush(): boolean {
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@lms-sekolah.sch.id';

    if (!publicKey || !privateKey) {
        return false;
    }

    if (!vapidInitialized) {
        setVapidDetails(subject, publicKey, privateKey);
        vapidInitialized = true;
    }
    return true;
}

/**
 * Menyimpan notifikasi In-App ke database dan mengirim Web Push ke perangkat pengguna yang mengizinkan.
 * Aman terhadap kegagalan parsial dan otomatis membersihkan subscription browser yang kadaluarsa.
 */
export async function notifyUsers(payload: NotifyUsersPayload): Promise<{
    inAppCount: number;
    pushSentCount: number;
}> {
    const uniqueUserIds = Array.from(new Set(payload.userIds.filter(Boolean)));
    if (uniqueUserIds.length === 0) {
        return { inAppCount: 0, pushSentCount: 0 };
    }

    try {
        await ensureNotificationTables();

        // 1. Simpan ke database untuk In-App Notification Bell
        const data = uniqueUserIds.map((userId) => ({
            userId,
            title: payload.title,
            message: payload.message,
            type: payload.type,
            link: payload.link ?? null,
        }));

        await prisma.notification.createMany({ data });

        // 2. Kirim Web Push (jika diminta dan VAPID key tersedia)
        let pushSentCount = 0;
        if (payload.sendPush !== false && configureWebPush()) {
            const subscriptions = await prisma.pushSubscription.findMany({
                where: { userId: { in: uniqueUserIds } },
                select: { id: true, endpoint: true, p256dh: true, auth: true },
            });

            if (subscriptions.length > 0) {
                const pushBody = JSON.stringify({
                    title: payload.title,
                    body: payload.message,
                    url: payload.link || '/student',
                    tag: `${payload.type}-${payload.link || 'general'}`,
                });

                const expiredIds: string[] = [];
                const CHUNK = 25;

                for (let i = 0; i < subscriptions.length; i += CHUNK) {
                    const batch = subscriptions.slice(i, i + CHUNK);
                    const results = await Promise.allSettled(
                        batch.map((sub) =>
                            sendNotification(
                                {
                                    endpoint: sub.endpoint,
                                    keys: {
                                        p256dh: sub.p256dh,
                                        auth: sub.auth,
                                    },
                                },
                                pushBody
                            )
                        )
                    );

                    results.forEach((res, idx) => {
                        if (res.status === 'fulfilled') {
                            pushSentCount++;
                        } else {
                            const statusCode = (res.reason as { statusCode?: number })?.statusCode;
                            if (statusCode === 404 || statusCode === 410) {
                                expiredIds.push(batch[idx].id);
                            } else {
                                console.warn('[WebPush] Gagal kirim ke endpoint:', statusCode || res.reason);
                            }
                        }
                    });
                }

                if (expiredIds.length > 0) {
                    await prisma.pushSubscription.deleteMany({
                        where: { id: { in: expiredIds } },
                    });
                }
            }
        }

        return { inAppCount: uniqueUserIds.length, pushSentCount };
    } catch (error) {
        console.error('[notifyUsers] Gagal memproses notifikasi:', error);
        return { inAppCount: 0, pushSentCount: 0 };
    }
}

/**
 * Mengirim notifikasi ke seluruh siswa yang terdaftar pada satu courseId.
 */
export async function notifyCourseStudents(params: {
    courseId: string;
    title: string;
    message: string;
    type: NotificationType;
    link?: string | null;
}) {
    try {
        const course = await prisma.course.findUnique({
            where: { id: params.courseId },
            select: {
                class: {
                    select: {
                        students: {
                            select: { userId: true },
                        },
                    },
                },
            },
        });

        const studentIds = course?.class?.students.map((s) => s.userId) ?? [];
        if (studentIds.length === 0) return { inAppCount: 0, pushSentCount: 0 };

        return notifyUsers({
            userIds: studentIds,
            title: params.title,
            message: params.message,
            type: params.type,
            link: params.link,
        });
    } catch (error) {
        console.error('[notifyCourseStudents] Error:', error);
        return { inAppCount: 0, pushSentCount: 0 };
    }
}
