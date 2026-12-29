import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { notFound, redirect } from "next/navigation";
import { SubmissionForm } from "@/components/student/SubmissionForm";
import { format } from "date-fns";
import Link from "next/link";
import { MessageSquareQuote } from "lucide-react";
import { ensureAiGradingTables } from "@/lib/auto-migrate";

export default async function StudentAssignmentPage({ params }: { params: Promise<{ assignmentId: string }> }) {
    const { assignmentId } = await params;
    const session = await auth();

    if (!session?.user?.id || session.user.role !== 'STUDENT') {
        redirect('/login');
    }

    await ensureAiGradingTables();

    const assignment = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        include: {
            course: {
                include: {
                    teacher: true,
                    subject: true
                }
            }
        }
    });

    if (!assignment) return notFound();

    // Fetch existing submission
    const submission = await prisma.submission.findUnique({
        where: {
            studentId_assignmentId: {
                studentId: session?.user?.id!,
                assignmentId
            }
        },
        select: {
            id: true,
            status: true,
            grade: true,
            feedback: true,
            content: true,
            fileUrl: true,
            fileName: true,
            tempFileName: true
        }
    });

    return (
        <div className="max-w-4xl mx-auto space-y-6">
            <Link href={`/student/courses/${assignment.courseId}`} className="text-sm text-blue-600 hover:underline">
                &larr; Kembali ke Kursus
            </Link>

            <div className="bg-white dark:bg-slate-900 p-8 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm transition-colors">
                <div className="flex justify-between items-start mb-6">
                    <div>
                        <h1 className="text-3xl font-bold text-slate-900 dark:text-white mb-2">{assignment.title}</h1>
                        <div className="flex gap-2 text-sm text-slate-500 dark:text-slate-400">
                            <span>{assignment.course?.subject?.name ?? 'Mata Pelajaran'}</span>
                            <span>•</span>
                            <span>{assignment.course?.teacher?.name ?? 'Guru Pengajar'}</span>
                        </div>
                    </div>
                    <div className="text-right">
                        <div className="text-sm text-slate-500 dark:text-slate-400 mb-1 font-bold uppercase tracking-widest text-[10px]">Tenggat Waktu</div>
                        <div className={`font-semibold ${new Date() > new Date(assignment.dueDate) ? 'text-red-600' : 'text-slate-900 dark:text-white'}`}>
                            {format(assignment.dueDate, 'PPP p')}
                        </div>
                    </div>
                </div>

                <div className="prose dark:prose-invert max-w-none text-slate-700 dark:text-slate-300 mb-8 border-b dark:border-slate-800 pb-8 transition-colors">
                    {assignment.description || <p className="italic text-slate-400 dark:text-slate-500">Tidak ada instruksi.</p>}

                    {assignment.attachmentUrl && (
                        <div className="mt-4 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800">
                            <h4 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2">Lampiran Guru</h4>
                            <a
                                href={assignment.attachmentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 text-primary font-bold hover:underline"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-link"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
                                Buka Lampiran / Materi
                            </a>
                        </div>
                    )}
                </div>

                {/* Grade Display */}
                {submission?.status === 'GRADED' && (
                    <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-2xl p-6 mb-8 flex items-start gap-4 transition-colors">
                        <div className="bg-white dark:bg-slate-800 p-3 rounded-full border border-emerald-100 dark:border-emerald-500/20 shadow-sm">
                            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">{submission.grade}/100</div>
                        </div>
                        <div>
                            <div className="font-bold text-emerald-800 dark:text-emerald-300 mb-1 uppercase tracking-widest text-[10px]">Dinilai</div>
                            <p className="text-emerald-700 dark:text-emerald-400 text-sm">{submission.feedback || "Kerja bagus!"}</p>
                        </div>
                    </div>
                )}

                {/* Catatan Guru saat tugas dikembalikan */}
                {submission?.status === 'RETURNED' && (
                    <div className="bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 rounded-2xl p-6 mb-8 flex items-start gap-4 transition-colors">
                        <div className="bg-white dark:bg-slate-800 p-3 rounded-full border border-orange-100 dark:border-orange-500/20 shadow-sm text-orange-500 dark:text-orange-400">
                            <MessageSquareQuote size={20} />
                        </div>
                        <div>
                            <div className="font-bold text-orange-800 dark:text-orange-300 mb-1 uppercase tracking-widest text-[10px]">Tugas Dikembalikan oleh Guru</div>
                            <p className="text-orange-700 dark:text-orange-400 text-sm">
                                {submission.feedback
                                    ? submission.feedback
                                    : "Guru mengembalikan tugasmu. Silakan perbaiki dan kumpulkan kembali."}
                            </p>
                        </div>
                    </div>
                )}

                {assignment.type === 'OFFLINE' ? (
                    <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-2xl p-6 text-center mt-8">
                        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-800 text-blue-600 dark:text-blue-300 mb-4">
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-2">Penilaian Langsung oleh Guru</h3>
                        <p className="text-slate-600 dark:text-slate-400 text-sm max-w-md mx-auto">
                            Tugas ini dinilai secara langsung (misalnya: tugas di buku tulis tertulis atau praktik/presentasi di kelas). Anda tidak perlu mengunggah file apa pun di sistem ini.
                        </p>
                    </div>
                ) : (
                    <SubmissionForm
                        assignmentId={assignment.id}
                        dueDate={assignment.dueDate}
                        initialContent={submission?.content}
                        initialFileUrl={submission?.fileUrl}
                        initialFileName={submission?.fileName}
                        initialTempFileName={submission?.tempFileName}
                        status={submission?.status}
                        enableDriveUpload={assignment.enableDriveUpload}
                        aiReviewEnabled={assignment.aiReviewEnabled}
                    />
                )}
            </div>
        </div>
    );
}
