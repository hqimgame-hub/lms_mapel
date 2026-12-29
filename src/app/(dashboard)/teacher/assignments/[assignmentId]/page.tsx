import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { notFound } from "next/navigation";
import { OfflineGradingGrid } from "@/components/teacher/OfflineGradingGrid";
import { SendAnnouncementButton } from "@/components/notifications/SendAnnouncementModal";
import { RubricEditor } from "@/components/teacher/RubricEditor";
import { GradingTableClient, type GradingRowData } from "@/components/teacher/GradingTableClient";
import { ensureAiGradingTables } from "@/lib/auto-migrate";
import { isValidAiProvider, PROVIDER_CATALOG, type AiBreakdownItem, type RubricCriterion, type SimilarityMatch } from "@/lib/ai/schemas";
import Link from "next/link";
import { format } from "date-fns";
import { AlertTriangle } from "lucide-react";

export default async function AssignmentGradingPage({ params }: { params: Promise<{ assignmentId: string }> }) {
    try {
        await ensureAiGradingTables();
        const { assignmentId } = await params;
        const session = await auth();

        const assignment = await prisma.assignment.findUnique({
            where: { id: assignmentId },
            include: {
                course: {
                    include: {
                        teacher: {
                            include: { aiSetting: true },
                        },
                        class: {
                            include: {
                                students: {
                                    include: {
                                        user: true
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        if (!assignment) return notFound();
        if (assignment.course.teacherId !== session?.user?.id) {
            return <div className="p-8 text-red-500">Unauthorized Access</div>;
        }

        // Fetch all submissions for this assignment including AI review & similarity flags
        const submissions = await prisma.submission.findMany({
            where: { assignmentId },
            include: {
                student: true,
                aiReview: true,
                similarity: true,
            },
        });

        const submissionMap = new Map(submissions.map(s => [s.studentId, s]));

        const students = (assignment.course?.class?.students || [])
            .map(e => e.user)
            .filter(Boolean)
            .sort((a, b) => (a?.name || '').localeCompare(b?.name || ''));

        const submittedCount = submissions.filter(s => s.status === 'SUBMITTED' || s.status === 'GRADED').length;
        const unsubmittedCount = Math.max(0, students.length - submittedCount);

        const aiSetting = assignment.course.teacher.aiSetting;
        const hasActiveAiKey = Boolean(
            aiSetting && aiSetting.isEnabled && aiSetting.apiKeyEncrypted && isValidAiProvider(aiSetting.provider)
        );
        const aiProviderLabel =
            aiSetting && isValidAiProvider(aiSetting.provider)
                ? `${PROVIDER_CATALOG[aiSetting.provider].label} (${aiSetting.model})`
                : null;

        const initialCriteria: RubricCriterion[] = Array.isArray(assignment.aiRubricJson)
            ? (assignment.aiRubricJson as unknown as RubricCriterion[])
            : [];

        const rows: GradingRowData[] = students.map(student => {
            const sub = submissionMap.get(student.id);
            return {
                student: {
                    id: student.id,
                    name: student.name,
                    username: student.username,
                },
                submission: sub
                    ? {
                          id: sub.id,
                          status: sub.status,
                          content: sub.content,
                          fileUrl: sub.fileUrl,
                          fileName: sub.fileName,
                          submittedAt: sub.submittedAt ? sub.submittedAt.toISOString() : null,
                          grade: sub.grade,
                          feedback: sub.feedback,
                          teacherTag: sub.teacherTag,
                          teacherNote: sub.teacherNote,
                          aiReview: sub.aiReview
                              ? {
                                    id: sub.aiReview.id,
                                    status: sub.aiReview.status,
                                    suggestedGrade: sub.aiReview.suggestedGrade,
                                    suggestedFeedback: sub.aiReview.suggestedFeedback,
                                    breakdownJson: Array.isArray(sub.aiReview.breakdownJson)
                                        ? (sub.aiReview.breakdownJson as unknown as AiBreakdownItem[])
                                        : null,
                                    confidence: sub.aiReview.confidence,
                                    flagsJson: Array.isArray(sub.aiReview.flagsJson)
                                        ? (sub.aiReview.flagsJson as unknown as string[])
                                        : null,
                                    sourceSummary: sub.aiReview.sourceSummary,
                                    errorMessage: sub.aiReview.errorMessage,
                                    modelUsed: sub.aiReview.modelUsed,
                                    teacherAction: sub.aiReview.teacherAction,
                                }
                              : null,
                          similarity: sub.similarity
                              ? {
                                    topSimilarityPct: sub.similarity.topSimilarityPct,
                                    isFlagged: sub.similarity.isFlagged,
                                    matchesJson: Array.isArray(sub.similarity.matchesJson)
                                        ? (sub.similarity.matchesJson as unknown as SimilarityMatch[])
                                        : null,
                                }
                              : null,
                      }
                    : null,
            };
        });

        return (
            <div className="space-y-6 max-w-7xl mx-auto">
                <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm transition-all">
                    <Link href={`/teacher/courses/${assignment.courseId}`} className="text-xs font-black uppercase tracking-widest text-primary hover:text-blue-700 mb-4 inline-flex items-center gap-2">
                        <span className="text-lg">←</span> Kembali ke Kursus
                    </Link>
                    <div className="flex flex-col md:flex-row justify-between items-start gap-6">
                        <div className="space-y-2">
                            <h1 className="text-3xl md:text-4xl font-black text-slate-800 dark:text-white tracking-tight leading-tight">{assignment.title}</h1>
                            <p className="text-slate-500 dark:text-slate-400 font-medium max-w-2xl leading-relaxed">{assignment.description}</p>
                            <div className="pt-2 flex flex-wrap items-center gap-2">
                                <SendAnnouncementButton
                                    role="TEACHER"
                                    triggerVariant="compact"
                                    buttonLabel="Kirim Pengumuman / Ingatkan Tugas"
                                    presetAssignment={{
                                        id: assignment.id,
                                        title: assignment.title,
                                        className: assignment.course.class.name,
                                        unsubmittedCount,
                                        students: students.map(s => ({
                                            id: s.id,
                                            name: s.name,
                                            nisn: s.username,
                                        })),
                                    }}
                                />
                                {(assignment as any).type !== 'OFFLINE' && (
                                    <RubricEditor
                                        assignmentId={assignment.id}
                                        assignmentTitle={assignment.title}
                                        initialEnabled={assignment.aiReviewEnabled}
                                        initialCriteria={initialCriteria}
                                        initialSourceName={assignment.aiRubricSourceName}
                                        initialGradingNotes={assignment.aiGradingNotes}
                                        initialSimilarityThreshold={assignment.similarityThreshold}
                                        hasActiveAiKey={hasActiveAiKey}
                                        aiProviderLabel={aiProviderLabel}
                                    />
                                )}
                            </div>
                        </div>
                        <div className="flex flex-col items-start md:items-end p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800/50 min-w-[200px]">
                            <div className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">Tenggat Waktu</div>
                            <div className="font-black text-slate-800 dark:text-slate-200">{format(new Date(assignment.dueDate), 'PPP')}</div>
                        </div>
                    </div>
                </div>

                {/* Offline vs Online Grading */}
                {(assignment as any).type === 'OFFLINE' ? (
                    <OfflineGradingGrid
                        assignmentId={assignment.id}
                        students={students}
                        initialSubmissions={submissions}
                    />
                ) : (
                    <GradingTableClient
                        assignmentId={assignment.id}
                        assignmentTitle={assignment.title}
                        classNameLabel={assignment.course.class.name}
                        dueDateIso={assignment.dueDate.toISOString()}
                        aiEnabled={assignment.aiReviewEnabled && initialCriteria.length > 0}
                        hasActiveAiKey={hasActiveAiKey}
                        similarityThreshold={assignment.similarityThreshold}
                        rows={rows}
                    />
                )}
            </div>
        );
    } catch (error: any) {
        if (error?.digest === 'DYNAMIC_SERVER_USAGE' || error?.digest?.startsWith('NEXT_') || error?.message?.includes('NEXT_')) {
            throw error;
        }
        console.error("CRITICAL ERROR IN AssignmentGradingPage:", error);
        return (
            <div className="p-8 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 rounded-3xl max-w-4xl mx-auto space-y-4 my-8">
                <div className="flex items-center gap-3 text-red-600 dark:text-red-400 font-bold">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h2 className="text-xl font-black">Gagal Memuat Halaman Penilaian</h2>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 font-semibold">
                    Detail Error: <span className="font-mono text-red-600 dark:text-red-400">{error?.message || String(error)}</span>
                </p>
                {error?.stack && (
                    <pre className="p-4 bg-white dark:bg-slate-900 border border-red-100 dark:border-red-950 rounded-xl text-xs font-mono text-red-500 overflow-x-auto whitespace-pre-wrap">
                        {error.stack}
                    </pre>
                )}
            </div>
        );
    }
}
