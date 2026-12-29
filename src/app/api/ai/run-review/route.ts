import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { ensureAiGradingTables } from '@/lib/auto-migrate';
import { enqueueAndRunAiReview } from '@/lib/ai/grading-runner';
import { runSimilarityCheckForAssignment } from '@/lib/ai/similarity';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Processes a small batch (1-2 submissions) per call so teacher UI can drive progress
 * across an entire class without hitting Vercel serverless timeouts.
 */
export async function POST(req: NextRequest) {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    try {
        await ensureAiGradingTables();
        const body = await req.json();
        const assignmentId = String(body?.assignmentId || '').trim();
        const submissionIds = Array.isArray(body?.submissionIds)
            ? body.submissionIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 3)
            : [];
        const force = Boolean(body?.force);
        const runSimilarityAtEnd = Boolean(body?.runSimilarity);

        if (!assignmentId || submissionIds.length === 0) {
            return NextResponse.json({ success: false, error: 'Parameter tidak lengkap.' }, { status: 400 });
        }

        const assignment = await prisma.assignment.findUnique({
            where: { id: assignmentId },
            select: { id: true, course: { select: { teacherId: true } } },
        });

        if (!assignment || assignment.course.teacherId !== session.user.id) {
            return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
        }

        const allowedSubs = await prisma.submission.findMany({
            where: { id: { in: submissionIds }, assignmentId },
            select: { id: true },
        });

        const results = [];
        for (const s of allowedSubs) {
            const outcome = await enqueueAndRunAiReview(s.id, { force, skipSimilarity: true });
            results.push(outcome);
        }

        let similarityResult = null;
        if (runSimilarityAtEnd) {
            similarityResult = await runSimilarityCheckForAssignment(assignmentId);
        }

        return NextResponse.json({
            success: true,
            results,
            similarityResult,
        });
    } catch (err: unknown) {
        console.error('[POST /api/ai/run-review] error:', err);
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : 'Internal error' },
            { status: 500 }
        );
    }
}
