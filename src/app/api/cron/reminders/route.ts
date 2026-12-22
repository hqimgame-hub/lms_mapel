import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { ensureNotificationTables } from '@/lib/auto-migrate';
import { notifyUsers } from '@/lib/notifications';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function verifyAuthorized(req: NextRequest): Promise<boolean> {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
        return true;
    }

    const userAgent = req.headers.get('user-agent');
    const cronSchedule = req.headers.get('x-vercel-cron-schedule');
    const vercelCronHeader = req.headers.get('x-vercel-cron');

    if (
        userAgent === 'vercel-cron/1.0' ||
        Boolean(cronSchedule) ||
        vercelCronHeader === '1'
    ) {
        return true;
    }

    try {
        const session = await auth();
        if (session?.user?.role === 'ADMIN') {
            return true;
        }
    } catch (e) {
        console.warn('Could not verify session in reminders cron route:', e);
    }

    return false;
}

function getJakartaDayBounds(now: Date) {
    // UTC+7 (Asia/Jakarta)
    const offsetMs = 7 * 60 * 60 * 1000;
    const wibNow = new Date(now.getTime() + offsetMs);
    const y = wibNow.getUTCFullYear();
    const m = wibNow.getUTCMonth();
    const d = wibNow.getUTCDate();

    const startUtc = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - offsetMs);
    const endUtc = new Date(Date.UTC(y, m, d, 23, 59, 59, 999) - offsetMs);
    return { startUtc, endUtc };
}

export async function GET(req: NextRequest) {
    const isAuthorized = await verifyAuthorized(req);
    if (!isAuthorized) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    try {
        await ensureNotificationTables();
        const now = new Date();
        const windowEnd = new Date(now.getTime() + 36 * 60 * 60 * 1000);
        const { startUtc: todayStart, endUtc: todayEnd } = getJakartaDayBounds(now);

        let assignmentNotifications = 0;
        let examNotifications = 0;
        let pushTotal = 0;

        // 1. Pengingat Tugas yang tenggatnya <= 36 jam lagi dan belum dikumpulkan siswa
        const upcomingAssignments = await prisma.assignment.findMany({
            where: {
                published: true,
                dueDate: {
                    gte: now,
                    lte: windowEnd,
                },
            },
            select: {
                id: true,
                title: true,
                dueDate: true,
                course: {
                    select: {
                        subject: { select: { name: true } },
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

        for (const assignment of upcomingAssignments) {
            const submittedIds = new Set(assignment.submissions.map((s) => s.studentId));
            const enrolledIds = assignment.course?.class?.students.map((s) => s.userId) ?? [];
            const pendingIds = enrolledIds.filter((id) => !submittedIds.has(id));
            if (pendingIds.length === 0) continue;

            const link = `/student/assignments/${assignment.id}`;
            const alreadyReminded = await prisma.notification.findMany({
                where: {
                    userId: { in: pendingIds },
                    type: 'ASSIGNMENT_REMINDER',
                    link,
                },
                select: { userId: true },
            });
            const remindedSet = new Set(alreadyReminded.map((n) => n.userId));
            const targetIds = pendingIds.filter((id) => !remindedSet.has(id));
            if (targetIds.length === 0) continue;

            const dueStr = assignment.dueDate.toLocaleString('id-ID', {
                timeZone: 'Asia/Jakarta',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
            });
            const subjectName = assignment.course?.subject?.name || 'Mata Pelajaran';

            const res = await notifyUsers({
                userIds: targetIds,
                title: `Pengingat Tugas (${subjectName})`,
                message: `"${assignment.title}" akan berakhir ${dueStr} WIB. Segera kumpulkan sebelum tenggat!`,
                type: 'ASSIGNMENT_REMINDER',
                link,
                sendPush: true,
            });
            assignmentNotifications += res.inAppCount;
            pushTotal += res.pushSentCount;
        }

        // 2. Pengingat Ujian yang dijadwalkan hari ini (WIB)
        const todayExams = await prisma.exam.findMany({
            where: {
                published: true,
                OR: [
                    { startTime: { gte: todayStart, lte: todayEnd } },
                    { AND: [{ startTime: null }, { endTime: { gte: todayStart, lte: todayEnd } }] },
                ],
            },
            select: {
                id: true,
                title: true,
                courseId: true,
                startTime: true,
                course: {
                    select: {
                        subject: { select: { name: true } },
                        class: {
                            select: {
                                students: { select: { userId: true } },
                            },
                        },
                    },
                },
            },
        });

        for (const exam of todayExams) {
            const enrolledIds = exam.course?.class?.students.map((s) => s.userId) ?? [];
            if (enrolledIds.length === 0) continue;

            const link = `/student/courses/${exam.courseId}`;
            const alreadyRemindedToday = await prisma.notification.findMany({
                where: {
                    userId: { in: enrolledIds },
                    type: 'EXAM_REMINDER',
                    link,
                    createdAt: { gte: todayStart },
                },
                select: { userId: true },
            });
            const remindedSet = new Set(alreadyRemindedToday.map((n) => n.userId));
            const targetIds = enrolledIds.filter((id) => !remindedSet.has(id));
            if (targetIds.length === 0) continue;

            const subjectName = exam.course?.subject?.name || 'Mata Pelajaran';
            const timeInfo = exam.startTime
                ? ` mulai pukul ${exam.startTime.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })} WIB`
                : ' hari ini';

            const res = await notifyUsers({
                userIds: targetIds,
                title: `Pengingat Ujian (${subjectName})`,
                message: `Ujian "${exam.title}" dijadwalkan${timeInfo}. Persiapkan diri Anda!`,
                type: 'EXAM_REMINDER',
                link,
                sendPush: true,
            });
            examNotifications += res.inAppCount;
            pushTotal += res.pushSentCount;
        }

        // 3. Auto-prune notifikasi lama (> 90 hari) agar database tetap ramping
        const retentionCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        const pruned = await prisma.notification.deleteMany({
            where: { createdAt: { lt: retentionCutoff } },
        });

        return NextResponse.json({
            success: true,
            message: 'Pengingat otomatis berhasil diproses.',
            assignmentNotifications,
            examNotifications,
            pushTotal,
            prunedOldNotifications: pruned.count,
        });
    } catch (error: unknown) {
        console.error('[CRON REMINDERS ERROR]', error);
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ success: false, error: msg }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    return GET(req);
}
