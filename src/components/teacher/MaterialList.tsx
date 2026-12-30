'use client';

import { useState, useMemo, useTransition } from "react";
import {
    FileText,
    Youtube,
    Link as LinkIcon,
    File,
    Trash2,
    CheckSquare,
    Square,
    CheckCircle2,
    AlertCircle,
    X
} from "lucide-react";
import { format } from "date-fns";
import { EditMaterialModal } from "./EditMaterialModal";
import { DeleteButton } from "./DeleteButton";
import { BulkDeleteModal } from "./BulkDeleteModal";
import { deleteMaterial, deleteMaterialsBulk } from "@/actions/materials";

interface MaterialContent {
    id: string;
    type: string;
    content: string;
    order: number;
}

interface Material {
    id: string;
    title: string;
    description: string | null;
    courseId: string;
    published: boolean;
    createdAt: Date;
    contents: MaterialContent[];
}

interface MaterialListProps {
    materials: Material[];
    courseId: string;
    isTeacher?: boolean;
}

export function MaterialList({ materials, courseId, isTeacher = false }: MaterialListProps) {
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [isPending, startTransition] = useTransition();

    const activeSelectedIds = useMemo(() => {
        const validSet = new Set(materials.map(m => m.id));
        return selectedIds.filter(id => validSet.has(id));
    }, [materials, selectedIds]);

    const selectedMaterials = useMemo(() => {
        const selectedSet = new Set(activeSelectedIds);
        return materials.filter(m => selectedSet.has(m.id));
    }, [materials, activeSelectedIds]);

    const allSelected = materials.length > 0 && activeSelectedIds.length === materials.length;

    const toggleSelect = (id: string) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
        );
    };

    const toggleSelectAll = () => {
        if (allSelected) {
            setSelectedIds([]);
        } else {
            setSelectedIds(materials.map(m => m.id));
        }
    };

    const handleConfirmBulkDelete = () => {
        if (activeSelectedIds.length === 0) return;

        startTransition(async () => {
            const result = await deleteMaterialsBulk(activeSelectedIds);
            setIsBulkModalOpen(false);
            if (result.success) {
                setSelectedIds([]);
                setFeedback({ type: 'success', text: result.message });
            } else {
                setFeedback({ type: 'error', text: result.message });
            }
        });
    };

    const getIcon = (type: string) => {
        switch (type) {
            case 'YOUTUBE_LINK':
                return <Youtube className="text-red-500" size={20} />;
            case 'PDF_LINK':
                return <FileText className="text-orange-500" size={20} />;
            case 'EXTERNAL_LINK':
                return <LinkIcon className="text-blue-500" size={20} />;
            default:
                return <File className="text-gray-500" size={20} />;
        }
    };

    const getTypeLabel = (type: string) => {
        switch (type) {
            case 'YOUTUBE_LINK':
                return 'Video YouTube';
            case 'PDF_LINK':
                return 'PDF / Dokumen';
            case 'EXTERNAL_LINK':
                return 'Link Eksternal';
            default:
                return 'Teks';
        }
    };

    return (
        <div className="space-y-4">
            {isTeacher && feedback && (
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

            {isTeacher && materials.length > 0 && (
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
                        {allSelected ? 'Batal Pilih Semua' : `Pilih Semua (${materials.length})`}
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
                {materials.map((material) => {
                    const sortedContents = [...material.contents].sort((a, b) => a.order - b.order);
                    const isSelected = isTeacher && activeSelectedIds.includes(material.id);

                    return (
                        <div
                            key={material.id}
                            className={`p-6 rounded-[2rem] border hover:shadow-xl transition-all group ${
                                isSelected
                                    ? 'bg-red-50/40 dark:bg-red-950/15 border-red-300 dark:border-red-500/40 ring-1 ring-red-200 dark:ring-red-500/20'
                                    : 'bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:border-primary/30 dark:hover:border-primary/50'
                            }`}
                        >
                            <div className="flex justify-between items-start mb-4 gap-3">
                                <div className="flex items-start gap-3 flex-1 min-w-0">
                                    {isTeacher && (
                                        <button
                                            type="button"
                                            onClick={() => toggleSelect(material.id)}
                                            className="mt-0.5 shrink-0 text-slate-300 dark:text-slate-600 hover:text-primary transition-colors"
                                            aria-label={isSelected ? `Batal pilih ${material.title}` : `Pilih ${material.title}`}
                                        >
                                            {isSelected ? (
                                                <CheckSquare size={22} className="text-red-500" />
                                            ) : (
                                                <Square size={22} />
                                            )}
                                        </button>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2 mb-2">
                                            <h3 className="font-bold text-slate-800 dark:text-slate-200 text-lg break-words">{material.title}</h3>
                                            {!material.published && (
                                                <span className="bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-[10px] px-2 py-0.5 rounded-full font-black uppercase tracking-wider">
                                                    Draft
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-sm text-slate-500 dark:text-slate-400 line-clamp-2 font-medium">
                                            {material.description || 'Tidak ada deskripsi'}
                                        </p>
                                    </div>
                                </div>
                                {isTeacher && (
                                    <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity ml-2 shrink-0">
                                        <EditMaterialModal material={material} />
                                        <DeleteButton
                                            id={material.id}
                                            courseId={courseId}
                                            onDelete={deleteMaterial}
                                        />
                                    </div>
                                )}
                            </div>

                            {/* Content Items */}
                            <div className="space-y-3 mt-4">
                                {sortedContents.map((contentItem) => (
                                    <div key={contentItem.id} className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-100 dark:border-slate-700/50">
                                        <div className="flex items-center gap-2 mb-2">
                                            {getIcon(contentItem.type)}
                                            <span className="text-xs font-black text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                                                {getTypeLabel(contentItem.type)}
                                            </span>
                                        </div>

                                        {contentItem.type === 'TEXT' ? (
                                            <div className="text-sm text-slate-700 dark:text-slate-300 font-medium leading-relaxed whitespace-pre-wrap">
                                                {contentItem.content}
                                            </div>
                                        ) : (
                                            <a
                                                href={contentItem.content}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-xs font-bold text-primary dark:text-blue-400 hover:text-white dark:hover:text-white hover:bg-primary dark:hover:bg-blue-600 px-4 py-2 rounded-lg transition-all inline-flex items-center gap-2 border border-primary/10 dark:border-blue-400/20 uppercase tracking-widest"
                                            >
                                                Buka Resource
                                                <LinkIcon size={12} />
                                            </a>
                                        )}
                                    </div>
                                ))}
                            </div>

                            <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-black uppercase tracking-widest bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg">
                                    {format(new Date(material.createdAt), 'dd MMM yyyy')}
                                </span>
                                <span className="text-[10px] text-slate-500 dark:text-slate-600 font-black uppercase tracking-wider">
                                    {sortedContents.length} Konten
                                </span>
                            </div>
                        </div>
                    );
                })}

                {materials.length === 0 && (
                    <div className="text-center py-20 bg-white dark:bg-slate-900 rounded-[2.5rem] border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 transition-colors">
                        Belum ada materi dibagikan.
                    </div>
                )}
            </div>

            {isTeacher && (
                <BulkDeleteModal
                    isOpen={isBulkModalOpen}
                    title={`Hapus ${activeSelectedIds.length} Materi Terpilih?`}
                    description="Semua materi yang dipilih di kelas ini akan dihapus permanen."
                    warningText="Tindakan ini tidak dapat dibatalkan. Seluruh konten (teks, PDF, tautan video/eksternal) di dalam materi terpilih juga akan ikut terhapus permanen."
                    itemTitles={selectedMaterials.map(m => m.title)}
                    isPending={isPending}
                    onClose={() => setIsBulkModalOpen(false)}
                    onConfirm={handleConfirmBulkDelete}
                    confirmLabel={`Hapus ${activeSelectedIds.length} Materi`}
                />
            )}
        </div>
    );
}
