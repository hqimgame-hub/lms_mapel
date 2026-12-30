import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { notFound } from "next/navigation";
import { CreateAssignment } from "@/components/teacher/CreateAssignment";
import { MaterialList } from "@/components/teacher/MaterialList";
import { CreateMaterial } from "@/components/teacher/CreateMaterial";
import { ExamList } from "@/components/teacher/ExamList";
import { CreateExam } from "@/components/teacher/CreateExam";
import { BookOpen, ClipboardList, GraduationCap, Users, ChevronRight, ArrowLeft, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { format } from "date-fns";
import { CourseAssignmentsList } from "@/components/teacher/CourseAssignmentsList";

export default async function TeacherCoursePage({
    params,
    searchParams
}: {
    params: Promise<{ courseId: string }>,
    searchParams: Promise<{ tab?: string }>
}) {
    try {
        const { courseId } = await params;
        const { tab = 'assignments' } = await searchParams;
        const session = await auth();

    // Security check + Fetch everything in one go
    const course = await prisma.course.findUnique({
        where: { id: courseId },
        include: {
            subject: true,
            class: {
                include: {
                    students: {
                        include: { user: true }
                    },
                    _count: { select: { students: true } }
                }
            },
            assignments: {
                orderBy: { dueDate: 'desc' },
                include: {
                    _count: {
                        select: {
                            submissions: {
                                where: {
                                    status: { in: ['SUBMITTED', 'GRADED'] }
                                }
                            }
                        }
                    }
                }
            },
            materials: {
                orderBy: { createdAt: 'desc' },
                include: {
                    contents: {
                        orderBy: { order: 'asc' }
                    }
                }
            },
            exams: {
                orderBy: { createdAt: 'desc' }
            }
        }
    });

    if (!course) return notFound();
    if (course.teacherId !== session?.user?.id) {
        return <div className="p-8 text-red-500 font-bold bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-center shadow-sm">Akses Tidak Diizinkan</div>;
    }

    const tabs = [
        { id: 'assignments', name: 'Tugas', icon: ClipboardList, count: course.assignments.length },
        { id: 'materials', name: 'Materi', icon: BookOpen, count: course.materials.length },
        { id: 'exams', name: 'Ujian', icon: GraduationCap, count: course.exams.length },
        { id: 'students', name: 'Siswa', icon: Users, count: course.class._count.students },
    ];

    return (
        <div className="space-y-8 pb-10">
            {/* Breadcrumb & Navigation */}
            <nav className="flex items-center gap-2 text-sm font-bold">
                <Link href="/dashboard" className="text-slate-400 hover:text-primary transition-colors flex items-center gap-1">
                    <ArrowLeft size={16} />
                    Dashboard
                </Link>
                <ChevronRight size={14} className="text-slate-300" />
                <span className="text-slate-800">{course.subject?.name ?? 'Mata Pelajaran'}</span>
            </nav>

            {/* Premium Header */}
            <div className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden transition-colors">
                <div className="absolute top-0 right-0 w-64 h-64 bg-slate-50 dark:bg-slate-800/50 rounded-full -mr-32 -mt-32 z-0" />
                <div className="relative z-10">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                        <div>
                            <div className="inline-block px-3 py-1 rounded-lg bg-primary/10 dark:bg-primary/20 text-primary dark:text-blue-400 text-[10px] font-black uppercase tracking-widest mb-3">
                                Kelas {course.class?.name ?? '-'}
                            </div>
                            <h1 className="text-4xl font-black text-slate-900 dark:text-white tracking-tight">{course.subject?.name ?? 'Mata Pelajaran'}</h1>
                            <p className="text-slate-500 dark:text-slate-400 mt-2 font-medium flex items-center gap-2">
                                <Users size={18} className="text-slate-300 dark:text-slate-600" />
                                {course.class?._count?.students ?? 0} Siswa Terdaftar di Rombel ini
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Custom Tab Switcher */}
            <div className="flex flex-wrap gap-2 p-1.5 bg-slate-100/50 dark:bg-slate-800/50 rounded-2xl w-fit border border-slate-100 dark:border-slate-800 transition-colors">
                {tabs.map((t) => (
                    <Link
                        key={t.id}
                        href={`?tab=${t.id}`}
                        className={`flex items-center gap-2.5 px-6 py-3 rounded-xl font-bold text-sm transition-all ${tab === t.id
                            ? 'bg-white dark:bg-slate-700 text-primary dark:text-blue-400 shadow-md shadow-primary/5 dark:shadow-none border border-primary/10 dark:border-slate-600'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                    >
                        <t.icon size={18} />
                        {t.name}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${tab === t.id ? 'bg-primary/10 dark:bg-primary/20 text-primary dark:text-blue-400' : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}>
                            {t.count}
                        </span>
                    </Link>
                ))}
            </div>

            {/* Content Area */}
            <div className="space-y-6">
                {tab === 'assignments' && (
                    <div className="space-y-6">
                        <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-50 dark:border-slate-800 shadow-sm transition-colors">
                            <div>
                                <h2 className="text-xl font-black text-slate-800 dark:text-white">Daftar Penugasan</h2>
                                <p className="text-slate-400 dark:text-slate-500 text-xs font-medium">Kelola tugas dan berikan penilaian kepada siswa.</p>
                            </div>
                            <CreateAssignment courseId={course.id} />
                        </div>

                        <CourseAssignmentsList assignments={course.assignments} courseId={course.id} />
                    </div>
                )}

                {tab === 'materials' && (
                    <div className="space-y-6">
                        <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-50 dark:border-slate-800 shadow-sm transition-colors">
                            <div>
                                <h2 className="text-xl font-black text-slate-800 dark:text-white">Materi Pembelajaran</h2>
                                <p className="text-slate-400 dark:text-slate-500 text-xs font-medium">Bagikan bahan ajar, video, atau tautan bermanfaat.</p>
                            </div>
                            <CreateMaterial courseId={course.id} />
                        </div>
                        <MaterialList materials={course.materials} courseId={course.id} isTeacher={true} />
                    </div>
                )}

                {tab === 'exams' && (
                    <div className="space-y-6">
                        <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-50 dark:border-slate-800 shadow-sm transition-colors">
                            <div>
                                <h2 className="text-xl font-black text-slate-800 dark:text-white">Evaluasi & Ujian</h2>
                                <p className="text-slate-400 dark:text-slate-500 text-xs font-medium">Ujian melalui Google Form atau evaluasi lainnya.</p>
                            </div>
                            <CreateExam courseId={course.id} />
                        </div>
                        <ExamList exams={course.exams} courseId={course.id} isTeacher={true} />
                    </div>
                )}

                {tab === 'students' && (
                    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 overflow-hidden shadow-sm transition-colors">
                        <div className="p-8 border-b border-slate-50 dark:border-slate-800 font-medium">
                            <h2 className="text-xl font-black text-slate-800 dark:text-white">Siswa Terdaftar</h2>
                            <p className="text-slate-400 dark:text-slate-500 text-xs">Daftar siswa di kelas {course.class?.name ?? '-'}.</p>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-slate-50/50 dark:bg-slate-800/50 text-[10px] uppercase font-black tracking-widest text-slate-400 dark:text-slate-500 border-b border-slate-50 dark:border-slate-800">
                                    <tr>
                                        <th className="px-8 py-4">Nama Siswa</th>
                                        <th className="px-8 py-4">Username/Email</th>
                                        <th className="px-8 py-4">Tanggal Bergabung</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                                    {course.class.students.map((enrollment) => (
                                        <tr key={enrollment.user.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-all font-bold text-slate-700 dark:text-slate-300 text-sm">
                                            <td className="px-8 py-5 flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[10px] text-slate-400 dark:text-slate-500">
                                                    {enrollment.user.name.substring(0, 2).toUpperCase()}
                                                </div>
                                                {enrollment.user.name}
                                            </td>
                                            <td className="px-8 py-5 text-slate-400 dark:text-slate-500 font-medium">{enrollment.user.username}</td>
                                            <td className="px-8 py-5 text-slate-400 dark:text-slate-500 font-medium">{format(new Date(enrollment.joinedAt), 'PPP')}</td>
                                        </tr>
                                    ))}
                                    {course.class.students.length === 0 && (
                                        <tr>
                                            <td colSpan={3} className="px-8 py-10 text-center text-slate-400 dark:text-slate-500 italic">Belum ada siswa di rombel ini.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
    } catch (error: any) {
        if (error?.digest === 'DYNAMIC_SERVER_USAGE' || error?.digest?.startsWith('NEXT_') || error?.message?.includes('NEXT_')) {
            throw error;
        }
        console.error("CRITICAL ERROR IN TeacherCoursePage:", error);
        return (
            <div className="p-8 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 rounded-3xl max-w-4xl mx-auto space-y-4 my-8">
                <div className="flex items-center gap-3 text-red-600 dark:text-red-400 font-bold">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h2 className="text-xl font-black">Gagal Memuat Halaman Kursus/Tugas</h2>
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
