'use client';

import { useState, useMemo, useTransition } from "react";
import { format } from "date-fns";
import {
    Search,
    Calendar,
    ChevronRight,
    X,
    BookOpen,
    GraduationCap,
    Layers,
    Trash2,
    CheckSquare,
    Square,
    CheckCircle2,
    AlertCircle
} from "lucide-react";
import Link from "next/link";
import { EditAssignmentModal } from "./EditAssignmentModal";
import { DeleteButton } from "./DeleteButton";
import { BulkDeleteModal } from "./BulkDeleteModal";
import { deleteAssignment, deleteAssignmentsBulk } from "@/actions/assignments";

interface AssignmentsListClientProps {
    initialAssignments: any[];
}

export function AssignmentsListClient({ initialAssignments }: AssignmentsListClientProps) {
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedClass, setSelectedClass] = useState<string | null>(null);
    const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [isPending, startTransition] = useTransition();

    const classes = useMemo(() => {
        const uniqueClasses = new Set(initialAssignments.map(a => a.course?.class?.name).filter(Boolean) as string[]);
        return Array.from(uniqueClasses).sort();
    }, [initialAssignments]);

    const subjects = useMemo(() => {
        const uniqueSubjects = new Set(initialAssignments.map(a => a.course?.subject?.name).filter(Boolean) as string[]);
        return Array.from(uniqueSubjects).sort();
    }, [initialAssignments]);

    const filteredAssignments = useMemo(() => {
        return initialAssignments.filter(assignment => {
            const matchesSearch = assignment.title.toLowerCase().includes(searchQuery.toLowerCase());
            const className = assignment.course?.class?.name;
            const subjectName = assignment.course?.subject?.name;
            const matchesClass = !selectedClass || className === selectedClass;
            const matchesSubject = !selectedSubject || subjectName === selectedSubject;

            return matchesSearch && matchesClass && matchesSubject;
        });
    }, [initialAssignments, searchQuery, selectedClass, selectedSubject]);

    // Filter out any IDs that no longer exist (e.g., after single delete)
    const activeSelectedIds = useMemo(() => {
        const validSet = new Set(initialAssignments.map(a => a.id));
        return selectedIds.filter(id => validSet.has(id));
    }, [initialAssignments, selectedIds]);

    const selectedAssignments = useMemo(() => {
        const selectedSet = new Set(activeSelectedIds);
        return initialAssignments.filter(a => selectedSet.has(a.id));
    }, [initialAssignments, activeSelectedIds]);

    const totalSelectedSubmissions = useMemo(() => {
        return selectedAssignments.reduce((sum, a) => sum + (a._count?.submissions ?? 0), 0);
    }, [selectedAssignments]);

    const allFilteredSelected =
        filteredAssignments.length > 0 &&
        filteredAssignments.every(a => activeSelectedIds.includes(a.id));

    const hiddenSelectedCount = useMemo(() => {
        const filteredSet = new Set(filteredAssignments.map(a => a.id));
        return activeSelectedIds.filter(id => !filteredSet.has(id)).length;
    }, [filteredAssignments, activeSelectedIds]);

    const toggleSelect = (id: string) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
        );
    };

    const toggleSelectAllFiltered = () => {
        const filteredIds = filteredAssignments.map(a => a.id);
        if (allFilteredSelected) {
            const filteredSet = new Set(filteredIds);
            setSelectedIds(prev => prev.filter(id => !filteredSet.has(id)));
        } else {
            setSelectedIds(prev => Array.from(new Set([...prev, ...filteredIds])));
        }
    };

    const handleConfirmBulkDelete = () => {
        if (activeSelectedIds.length === 0) return;

        startTransition(async () => {
            const result = await deleteAssignmentsBulk(activeSelectedIds);
            setIsBulkModalOpen(false);
            if (result.success) {
                setSelectedIds([]);
                setFeedback({ type: 'success', text: result.message });
            } else {
                setFeedback({ type: 'error', text: result.message });
            }
        });
    };

    const clearFilters = () => {
        setSearchQuery("");
        setSelectedClass(null);
        setSelectedSubject(null);
    };

    return (
        <div className="space-y-6">
            {/* Feedback Banner */}
            {feedback && (
                <div className={`p-4 rounded-2xl flex items-center justify-between gap-3 text-sm font-bold border transition-all ${
                    feedback.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20'
                        : 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/20'
                }`}>
                    <div className="flex items-center gap-2.5">
                        {feedback.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
                        <span>{feedback.text}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="p-1 rounded-lg opacity-70 hover:opacity-100 transition-opacity"
                        aria-label="Tutup notifikasi"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* Search and Filters */}
            <div className="bg-white dark:bg-slate-900 p-4 md:p-6 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
                <div className="relative group">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-primary transition-colors" size={20} />
                    <input
                        type="text"
                        placeholder="Cari judul tugas..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-12 pr-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-2xl outline-none focus:ring-4 focus:ring-primary/5 focus:border-primary transition-all font-medium text-slate-700 dark:text-slate-200"
                    />
                </div>

                <div className="flex flex-wrap gap-2">
                    {/* Class Filter */}
                    <div className="flex flex-wrap gap-2 items-center">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-2 flex items-center gap-1">
                            <GraduationCap size={14} /> Kelas:
                        </span>
                        {classes.map(cls => (
                            <button
                                key={cls}
                                onClick={() => setSelectedClass(selectedClass === cls ? null : cls)}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${selectedClass === cls
                                        ? "bg-primary text-white shadow-lg shadow-primary/20"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                                    }`}
                            >
                                {cls}
                            </button>
                        ))}
                    </div>

                    <div className="w-px h-6 bg-slate-100 dark:bg-slate-800 self-center hidden md:block" />

                    {/* Subject Filter */}
                    <div className="flex flex-wrap gap-2 items-center">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-2 flex items-center gap-1">
                            <BookOpen size={14} /> Mapel:
                        </span>
                        {subjects.map(sub => (
                            <button
                                key={sub}
                                onClick={() => setSelectedSubject(selectedSubject === sub ? null : sub)}
                                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${selectedSubject === sub
                                        ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                                    }`}
                            >
                                {sub}
                            </button>
                        ))}
                    </div>

                    {(searchQuery || selectedClass || selectedSubject) && (
                        <button
                            onClick={clearFilters}
                            className="ml-auto flex items-center gap-2 text-[10px] font-black text-red-500 uppercase tracking-widest hover:bg-red-50 dark:hover:bg-red-500/10 px-3 py-1.5 rounded-xl transition-colors"
                        >
                            <X size={14} /> Reset Filter
                        </button>
                    )}
                </div>
            </div>

            {/* Bulk Action Bar & Assignments Count */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                <div className="flex flex-wrap items-center gap-3">
                    {filteredAssignments.length > 0 && (
                        <button
                            type="button"
                            onClick={toggleSelectAllFiltered}
                            className="flex items-center gap-2 text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest hover:text-primary dark:hover:text-blue-400 transition-colors"
                        >
                            {allFilteredSelected ? (
                                <CheckSquare size={18} className="text-primary" />
                            ) : (
                                <Square size={18} />
                            )}
                            {allFilteredSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
                        </button>
                    )}
                    <span className="text-xs font-bold text-slate-400 dark:text-slate-500">
                        Menampilkan <span className="text-primary">{filteredAssignments.length}</span> tugas
                    </span>
                    {hiddenSelectedCount > 0 && (
                        <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 px-2.5 py-0.5 rounded-full">
                            +{hiddenSelectedCount} terpilih di luar filter
                        </span>
                    )}
                </div>

                {activeSelectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 px-3 py-1.5 rounded-xl">
                            {activeSelectedIds.length} Terpilih
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedIds([])}
                            disabled={isPending}
                            className="px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                        >
                            Batal
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsBulkModalOpen(true)}
                            disabled={isPending}
                            className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all shadow-md shadow-red-500/20 disabled:opacity-50"
                        >
                            <Trash2 size={14} />
                            Hapus Terpilih ({activeSelectedIds.length})
                        </button>
                    </div>
                )}
            </div>

            {/* Assignments List */}
            <div className="grid gap-4">
                {filteredAssignments.map((assignment) => {
                    const isSelected = activeSelectedIds.includes(assignment.id);
                    return (
                        <div
                            key={assignment.id}
                            className={`p-6 rounded-[2rem] border shadow-sm hover:shadow-md transition-all flex flex-col md:flex-row justify-between items-start md:items-center gap-6 group ${
                                isSelected
                                    ? 'bg-red-50/40 dark:bg-red-950/15 border-red-300 dark:border-red-500/40 ring-1 ring-red-200 dark:ring-red-500/20'
                                    : 'bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800'
                            }`}
                        >
                            <div className="flex items-start gap-4 flex-1 min-w-0">
                                <button
                                    type="button"
                                    onClick={() => toggleSelect(assignment.id)}
                                    className="mt-1 shrink-0 text-slate-300 dark:text-slate-600 hover:text-primary transition-colors"
                                    aria-label={isSelected ? `Batal pilih ${assignment.title}` : `Pilih ${assignment.title}`}
                                >
                                    {isSelected ? (
                                        <CheckSquare size={22} className="text-red-500" />
                                    ) : (
                                        <Square size={22} />
                                    )}
                                </button>
                                <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 mb-2">
                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-black uppercase tracking-widest">
                                            {assignment.course?.class?.name ?? '-'}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase tracking-widest">
                                            {assignment.course?.subject?.name ?? '-'}
                                        </span>
                                    </div>
                                    <h3 className="text-xl font-bold text-slate-800 dark:text-white group-hover:text-primary transition-colors break-words">{assignment.title}</h3>
                                    <div className="flex flex-wrap items-center gap-4 mt-3 text-slate-400 dark:text-slate-500 text-xs font-medium">
                                        <div className="flex items-center gap-1.5">
                                            <Calendar size={14} />
                                            Tenggat: {format(new Date(assignment.dueDate), 'dd MMM yyyy')}
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <Layers size={14} />
                                            {assignment._count.submissions} Pengumpulan
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-3 w-full md:w-auto pl-9 md:pl-0">
                                <div className="flex items-center gap-1">
                                    <EditAssignmentModal assignment={assignment} />
                                    <DeleteButton
                                        id={assignment.id}
                                        courseId={assignment.courseId}
                                        onDelete={deleteAssignment}
                                    />
                                </div>
                                <Link
                                    href={`/teacher/assignments/${assignment.id}`}
                                    className="flex-1 md:flex-none flex items-center justify-center gap-2 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-6 py-3 rounded-xl font-bold text-sm hover:bg-primary hover:text-white transition-all whitespace-nowrap"
                                >
                                    Detail & Menilai
                                    <ChevronRight size={16} />
                                </Link>
                            </div>
                        </div>
                    );
                })}

                {filteredAssignments.length === 0 && (
                    <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-[2.5rem] border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500">
                        {initialAssignments.length === 0
                            ? "Belum ada tugas yang dibuat. Klik tombol di atas untuk membuat tugas pertama Anda."
                            : "Tidak ada tugas yang sesuai dengan pencarian/filter Anda."}
                    </div>
                )}
            </div>

            <BulkDeleteModal
                isOpen={isBulkModalOpen}
                title={`Hapus ${activeSelectedIds.length} Tugas Terpilih?`}
                description="Semua tugas yang dipilih akan dihapus permanen dari sistem."
                warningText={
                    totalSelectedSubmissions > 0
                        ? `Perhatian: Seluruh data pengumpulan siswa (termasuk ${totalSelectedSubmissions} pengumpulan terkumpul/dinilai) dan review AI pada tugas terpilih juga akan ikut terhapus permanen.`
                        : "Tindakan ini tidak dapat dibatalkan. Seluruh data pengumpulan siswa yang terkait dengan tugas ini juga akan ikut terhapus permanen."
                }
                itemTitles={selectedAssignments.map(a => `${a.title} (${a.course?.class?.name ?? '-'})`)}
                isPending={isPending}
                onClose={() => setIsBulkModalOpen(false)}
                onConfirm={handleConfirmBulkDelete}
                confirmLabel={`Hapus ${activeSelectedIds.length} Tugas`}
            />
        </div>
    );
}
