import { getSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import {
    ClipboardList,
    CheckCircle,
    Clock,
    AlertCircle,
    BookOpen,
    ArrowRight,
    RotateCcw,
    Megaphone
} from "lucide-react";
import Link from "next/link";
import { getActiveTutorials } from "@/actions/tutorials";
import { TutorialButton } from "@/components/tutorial/TutorialButton";
import { PushPromptBanner } from "@/components/notifications/PushPromptBanner";
import { getRecentAnnouncements } from "@/actions/notifications";

export default async function StudentDashboardPage() {
    const session = await getSession();

    if (!session?.user || session.user.role !== 'STUDENT') {
        return redirect('/login');
    }

    // 1. Fetch enrollment first to identify student's class
    let enrollment: any = null;
    try {
        enrollment = await prisma.enrollment.findFirst({
            where: { userId: session.user.id },
            include: { class: true }
        });
    } catch (err) {
        console.error('[STUDENT DASHBOARD ERROR] Gagal memuat data pendaftaran siswa:', err);
        throw err;
    }

    if (!enrollment) {
        return (
            <div className="flex flex-col items-center justify-center h-[60vh] text-center gap-4">
                <div className="bg-amber-50 dark:bg-amber-500/10 p-6 rounded-full text-amber-500">
                    <AlertCircle size={48} />
                </div>
                <h1 className="text-2xl font-black text-slate-800 dark:text-slate-200">Belum Terdaftar di Kelas</h1>
                <p className="text-slate-500 dark:text-slate-400 max-w-md">Silakan hubungi admin atau pastikan Anda sudah memilih kelas saat mendaftar.</p>
            </div>
        );
    }

    const currentClass = enrollment.class;
    const student = { name: session.user.name || 'Siswa' };

    // 2. Fetch assignments, submissions (excluding heavy tempFile), tutorials, and recent announcements in parallel
    const [rawAssignments, rawSubmissions, tutorials, recentAnnouncements] = await Promise.all([
        prisma.assignment.findMany({
            where: {
                published: true,
                course: { classId: currentClass.id }
            },
            select: {
                id: true,
                title: true,
                dueDate: true,
                course: {
                    select: {
                        subject: { select: { name: true } }
                    }
                }
            }
        }),
        prisma.submission.findMany({
            where: { studentId: session.user.id },
            select: {
                assignmentId: true,
                status: true,
                content: true,
                fileUrl: true,
                tempFileName: true,
            }
        }),
        getActiveTutorials('DASHBOARD'),
        getRecentAnnouncements(3, 3),
    ]);

    const submissionMap = new Map(rawSubmissions.map(s => [s.assignmentId, s]));
    const allAssignments = rawAssignments.map(a => {
        const sub = submissionMap.get(a.id);
        return {
            id: a.id,
            title: a.title,
            dueDate: a.dueDate,
            subject: a.course?.subject?.name ?? 'Mata Pelajaran',
            submissions: sub ? [sub] : []
        };
    });

    const isRealDraft = (sub: any) => {
        return sub?.status === 'DRAFT' && (sub.content || sub.fileUrl || sub.tempFileName);
    };

    const isDone = (sub: any) => {
        return sub?.status === 'SUBMITTED' || sub?.status === 'GRADED';
    };

    const stats = {
        todo: allAssignments.filter(a => a.submissions.length === 0 || (a.submissions[0]?.status === 'DRAFT' && !isRealDraft(a.submissions[0]))).length,
        draft: allAssignments.filter(a => a.submissions.length > 0 && (isRealDraft(a.submissions[0]) && a.submissions[0].status !== 'RETURNED')).length,
        returned: allAssignments.filter(a => a.submissions.length > 0 && a.submissions[0].status === 'RETURNED').length,
        done: allAssignments.filter(a => a.submissions.length > 0 && isDone(a.submissions[0])).length,
    };

    const upcomingAssignments = allAssignments
        .filter(a => a.submissions.length === 0 || (a.submissions[0]?.status === 'DRAFT' && !isRealDraft(a.submissions[0])) || isRealDraft(a.submissions[0]))
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        .slice(0, 5);

    return (
        <div className="flex flex-col gap-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex flex-col gap-2">
                    <h1 className="text-3xl font-black text-slate-800 dark:text-white tracking-tight">Halo, {student.name}!</h1>
                    <p className="text-slate-500 dark:text-slate-400 font-medium">Selamat datang di dashboard {currentClass.name}. Cek progres belajarmu hari ini.</p>
                </div>
            </div>

            {/* Push Notification Opt-in Banner */}
            <PushPromptBanner />

            {/* Recent Announcements */}
            {recentAnnouncements.length > 0 && (
                <div className="bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/20 rounded-[1.75rem] p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sky-700 dark:text-sky-300">
                        <Megaphone size={18} />
                        <h2 className="text-sm font-black uppercase tracking-wider">Pengumuman Terbaru</h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {recentAnnouncements.map((ann) => (
                            <div
                                key={ann.id}
                                className="bg-white/90 dark:bg-slate-900/80 border border-sky-100 dark:border-sky-500/20 rounded-2xl p-4 space-y-1"
                            >
                                <p className="text-xs font-black text-slate-800 dark:text-white line-clamp-1">
                                    {ann.title.replace(/^Pengumuman:\s*/i, '')}
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                                    {ann.message}
                                </p>
                                <p className="text-[10px] text-slate-400 font-medium pt-1">
                                    {new Date(ann.createdAt).toLocaleDateString('id-ID', {
                                        day: 'numeric',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Tutorial Banner (Card Variant) */}
            {tutorials.length > 0 && (
                <TutorialButton topics={tutorials} variant="card" />
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] shadow-sm border border-slate-100 dark:border-slate-800 flex items-center gap-5 hover:shadow-md transition-shadow group">
                    <div className="bg-blue-50 dark:bg-blue-500/10 p-4 rounded-2xl text-blue-500 group-hover:scale-110 transition-transform">
                        <ClipboardList size={28} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Belum Selesai</p>
                        <h3 className="text-3xl font-black text-slate-800 dark:text-slate-200">{stats.todo}</h3>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] shadow-sm border border-slate-100 dark:border-slate-800 flex items-center gap-5 hover:shadow-md transition-shadow group">
                    <div className="bg-amber-50 dark:bg-amber-500/10 p-4 rounded-2xl text-amber-500 group-hover:scale-110 transition-transform">
                        <Clock size={28} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Draft Tugas</p>
                        <h3 className="text-3xl font-black text-slate-800 dark:text-slate-200">{stats.draft}</h3>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] shadow-sm border border-slate-100 dark:border-slate-800 flex items-center gap-5 hover:shadow-md transition-shadow group">
                    <div className="bg-red-50 dark:bg-red-500/10 p-4 rounded-2xl text-red-500 group-hover:scale-110 transition-transform">
                        <RotateCcw size={28} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Dikembalikan</p>
                        <h3 className="text-3xl font-black text-slate-800 dark:text-slate-200">{stats.returned}</h3>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-6 rounded-[2rem] shadow-sm border border-slate-100 dark:border-slate-800 flex items-center gap-5 hover:shadow-md transition-shadow group">
                    <div className="bg-emerald-50 dark:bg-emerald-500/10 p-4 rounded-2xl text-emerald-500 group-hover:scale-110 transition-transform">
                        <CheckCircle size={28} />
                    </div>
                    <div>
                        <p className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Tugas Selesai</p>
                        <h3 className="text-3xl font-black text-slate-800 dark:text-slate-200">{stats.done}</h3>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Upcoming Assignments */}
                <div className="lg:col-span-2 flex flex-col gap-6">
                    <div className="flex justify-between items-center">
                        <h2 className="text-xl font-black text-slate-800 dark:text-slate-200">Tugas Terdekat</h2>
                        <Link href="/student/assignments" className="text-primary dark:text-blue-400 text-sm font-bold hover:underline flex items-center gap-1">
                            Lihat Semua <ArrowRight size={14} />
                        </Link>
                    </div>
                    <div className="flex flex-col gap-4">
                        {upcomingAssignments.length > 0 ? (
                            upcomingAssignments.map((assignment) => {
                                const sub = assignment.submissions[0];
                                const isDraft = isRealDraft(sub);
                                const isReturned = sub?.status === 'RETURNED';
                                return (
                                    <Link
                                        key={assignment.id}
                                        href={`/student/assignments/${assignment.id}`}
                                        className={`bg-white dark:bg-slate-900 p-5 rounded-[1.5rem] shadow-sm border border-slate-100 dark:border-slate-800 hover:border-primary/30 dark:hover:border-primary/50 transition-all group flex items-center justify-between ${isReturned ? 'border-red-200 dark:border-red-900/50 bg-red-50/10' : ''}`}
                                    >
                                        <div className="flex items-center gap-4">
                                            <div className={`p-3 rounded-2xl ${isReturned ? 'bg-red-50 dark:bg-red-500/10 text-red-500' : isDraft ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-500' : 'bg-slate-50 dark:bg-slate-800 text-slate-400'}`}>
                                                {isReturned ? <RotateCcw size={20} /> : <BookOpen size={20} />}
                                            </div>
                                            <div className="flex flex-col">
                                                <h4 className="font-bold text-slate-800 dark:text-slate-200 group-hover:text-primary transition-colors">{assignment.title}</h4>
                                                <p className="text-xs font-medium text-slate-400 dark:text-slate-500">{assignment.subject} • Tenggat: {new Date(assignment.dueDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                                            </div>
                                        </div>
                                        {isReturned ? (
                                            <span className="px-3 py-1 bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 text-[10px] font-black rounded-full uppercase tracking-tighter">Dikembalikan</span>
                                        ) : isDraft && (
                                            <span className="px-3 py-1 bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] font-black rounded-full uppercase tracking-tighter">Draft</span>
                                        )}
                                    </Link>
                                );
                            })
                        ) : (
                            <div className="bg-slate-50 dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-[2rem] p-12 text-center flex flex-col items-center gap-3">
                                <div className="text-slate-300 dark:text-slate-700"><CheckCircle size={40} /></div>
                                <p className="text-slate-400 dark:text-slate-500 font-bold">Yeay! Tidak ada tugas terdekat.</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Info Sidebar */}
                <div className="flex flex-col gap-6">
                    <h2 className="text-xl font-black text-slate-800 dark:text-slate-200">Quick Menu</h2>
                    <div className="grid grid-cols-1 gap-4">
                        <Link href="/student/courses" className="bg-white dark:bg-slate-900 p-5 rounded-[1.5rem] shadow-sm border border-slate-100 dark:border-slate-800 hover:shadow-md transition-all flex items-center gap-4 group">
                            <div className="bg-indigo-50 dark:bg-indigo-500/10 p-3 rounded-2xl text-indigo-500">
                                <BookOpen size={20} />
                            </div>
                            <span className="font-bold text-slate-700 dark:text-slate-300 group-hover:text-primary">Materi Belajar</span>
                        </Link>
                        <div className="bg-gradient-to-br from-primary to-blue-700 p-6 rounded-[2rem] text-white shadow-xl shadow-primary/20 relative overflow-hidden">
                            <div className="absolute -right-4 -bottom-4 opacity-10 rotate-12">
                                <Clock size={120} />
                            </div>
                            <h4 className="font-black text-lg mb-2">Ingat!</h4>
                            <p className="text-blue-100 text-xs font-medium leading-relaxed">
                                Pastikan selalu klik "Simpan Draf" setiap selesai mengetik jawaban agar tidak hilang.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
