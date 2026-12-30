'use client';

import { useState, useMemo, useTransition } from "react";
import { format } from "date-fns";
import {
    ClipboardList,
    Trash2,
    CheckSquare,
    Square,
    CheckCircle2,
    AlertCircle,
    X
} from "lucide-react";
import Link from "next/link";
import { EditAssignmentModal } from "./EditAssignmentModal";
import { DeleteButton } from "./DeleteButton";
import { BulkDeleteModal } from "./BulkDeleteModal";
import { deleteAssignment, deleteAssignmentsBulk } from "@/actions/assignments";

interface CourseAssignmentsListProps {
    assignments: any[];
    courseId: string;
}

export function CourseAssignmentsList({ assignments, courseId }: CourseAssignmentsListProps) {
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [isPending, startTransition] = useTransition();

    const activeSelectedIds = useMemo(() => {
        const validSet = new Set(assignments.map(a => a.id));
        return selectedIds.filter(id => validSet.has(id));
    }, [assignments, selectedIds]);

    const selectedAssignments = useMemo(() => {
        const selectedSet = new Set(activeSelectedIds);
        return assignments.filter(a => selectedSet.has(a.id));
    }, [assignments, activeSelectedIds]);

    const totalSelectedSubmissions = useMemo(() => {
        return selectedAssignments.reduce((sum, a) => sum + (a._count?.submissions ?? 0), 0);
    }, [selectedAssignments]);

    const allSelected = assignments.length > 0 && activeSelectedIds.length === assignments.length;

    const toggleSelect = (id: string) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
        );
    };

    const toggleSelectAll = () => {
        if (allSelected) {
            setSelectedIds([]);
        } else {
            setSelectedIds(assignments.map(a => a.id));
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

    return (
        <div className="space-y-4">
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

            {assignments.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                    <button
                        type="button"
                        onClick={toggleSelectAll}
                        className="flex items-center gap-2 text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest hover:text-primary dark:hover:text-blue-400 transition-colors w-fit"
                    >
                        {allSelected ? (
                            <CheckSquare size={18} className="text-primary" />
                        ) : (
                            <Square size={18} />
                        )}
                        {allSelected ? 'Batal Pilih Semua' : `Pilih Semua (${assignments.length})`}
                    </button>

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
            )}

            <div className="grid gap-4">
                {assignments.map(assignment => {
                    const isSelected = activeSelectedIds.includes(assignment.id);
                    return (
                        <div
                            key={assignment.id}
                            className={`p-6 rounded-[2rem] border hover:shadow-xl dark:hover:shadow-lg dark:hover:shadow-primary/5 transition-all flex flex-col md:flex-row justify-between gap-6 group ${
                                isSelected
                                    ? 'bg-red-50/40 dark:bg-red-950/15 border-red-300 dark:border-red-500/40 ring-1 ring-red-200 dark:ring-red-500/20'
                                    : 'bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:border-primary/30 dark:hover:border-primary/30'
                            }`}
                        >
                            <div className="flex items-start gap-4 flex-1 min-w-0">
                                <button
                                    type="button"
                                    onClick={() => toggleSelect(assignment.id)}
                                    className="mt-2.5 shrink-0 text-slate-300 dark:text-slate-600 hover:text-primary transition-colors"
                                    aria-label={isSelected ? `Batal pilih ${assignment.title}` : `Pilih ${assignment.title}`}
                                >
                                    {isSelected ? (
                                        <CheckSquare size={22} className="text-red-500" />
                                    ) : (
                                        <Square size={22} />
                                    )}
                                </button>
                                <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-3 mb-3">
                                        <div className="bg-slate-50 dark:bg-slate-800 p-2.5 rounded-xl text-slate-400 dark:text-slate-500 group-hover:bg-primary/5 dark:group-hover:bg-primary/10 group-hover:text-primary dark:group-hover:text-blue-400 transition-colors">
                                            <ClipboardList size={20} />
                                        </div>
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-white break-words">{assignment.title}</h3>
                                        {!assignment.published && (
                                            <span className="bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[10px] px-2 py-0.5 rounded-full font-black uppercase tracking-wider">
                                                Draft
                                            </span>
                                        )}

                                        {new Date(assignment.dueDate) < new Date() && (
                                            <span className="bg-red-50 dark:bg-red-500/10 text-red-500 dark:text-red-400 text-[10px] px-2.5 py-1 rounded-lg font-black uppercase tracking-widest border border-red-100 dark:border-red-500/20">Ditutup</span>
                                        )}
                                    </div>
                                    <p className="text-slate-500 dark:text-slate-400 text-sm mb-4 line-clamp-2 pl-12">{assignment.description || 'Tidak ada deskripsi'}</p>
                                    <div className="flex items-center gap-4 text-[10px] text-slate-400 dark:text-slate-500 font-black uppercase tracking-widest pl-12">
                                        <span className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800 transition-colors">
                                            Tenggat: <span className="text-slate-700 dark:text-slate-300">{format(new Date(assignment.dueDate), 'PPP p')}</span>
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-6 border-t md:border-t-0 md:border-l border-slate-50 dark:border-slate-800 pt-6 md:pt-0 md:pl-8">
                                <div className="text-center bg-slate-50 dark:bg-slate-800 px-6 py-4 rounded-2xl min-w-[100px] transition-colors">
                                    <div className="text-2xl font-black text-primary dark:text-blue-400">{assignment._count.submissions}</div>
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-black tracking-widest">Kumpulkan</div>
                                </div>

                                <div className="flex flex-col gap-2 min-w-[140px]">
                                    <Link
                                        href={`/teacher/assignments/${assignment.id}`}
                                        className="px-6 py-3 bg-slate-900 dark:bg-primary text-white hover:bg-primary dark:hover:bg-blue-600 rounded-xl text-sm font-bold text-center transition-all shadow-lg shadow-slate-900/10 dark:shadow-primary/20"
                                    >
                                        Mulai Nilai
                                    </Link>
                                    <div className="flex items-center gap-2 justify-center mt-1">
                                        <EditAssignmentModal assignment={assignment} />
                                        <DeleteButton
                                            id={assignment.id}
                                            courseId={courseId}
                                            onDelete={deleteAssignment}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}

                {assignments.length === 0 && (
                    <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-[2.5rem] border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 transition-colors">
                        Belum ada tugas dibuat.
                    </div>
                )}
            </div>

            <BulkDeleteModal
                isOpen={isBulkModalOpen}
                title={`Hapus ${activeSelectedIds.length} Tugas Terpilih?`}
                description="Semua tugas yang dipilih di kelas ini akan dihapus permanen."
                warningText={
                    totalSelectedSubmissions > 0
                        ? `Perhatian: Seluruh data pengumpulan siswa (termasuk ${totalSelectedSubmissions} pengumpulan terkumpul/dinilai) dan review AI pada tugas terpilih juga akan ikut terhapus permanen.`
                        : "Tindakan ini tidak dapat dibatalkan. Seluruh data pengumpulan siswa yang terkait dengan tugas ini juga akan ikut terhapus permanen."
                }
                itemTitles={selectedAssignments.map(a => a.title)}
                isPending={isPending}
                onClose={() => setIsBulkModalOpen(false)}
                onConfirm={handleConfirmBulkDelete}
                confirmLabel={`Hapus ${activeSelectedIds.length} Tugas`}
            />
        </div>
    );
}
