'use client';

import { Trash2, AlertTriangle, Loader2, X } from "lucide-react";

interface BulkDeleteModalProps {
    isOpen: boolean;
    title: string;
    description: string;
    warningText?: string;
    itemTitles: string[];
    isPending: boolean;
    onClose: () => void;
    onConfirm: () => void;
    confirmLabel?: string;
}

export function BulkDeleteModal({
    isOpen,
    title,
    description,
    warningText,
    itemTitles,
    isPending,
    onClose,
    onConfirm,
    confirmLabel = "Ya, Hapus Semua"
}: BulkDeleteModalProps) {
    if (!isOpen) return null;

    const previewItems = itemTitles.slice(0, 5);
    const remainingCount = itemTitles.length - previewItems.length;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-150"
            onClick={() => !isPending && onClose()}
        >
            <div
                className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-[2rem] p-6 md:p-8 max-w-lg w-full shadow-2xl space-y-5 animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 shrink-0">
                            <Trash2 size={22} />
                        </div>
                        <div>
                            <h3 className="text-xl font-black text-slate-800 dark:text-white tracking-tight">
                                {title}
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-1">
                                {description}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isPending}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                        aria-label="Tutup"
                    >
                        <X size={18} />
                    </button>
                </div>

                {itemTitles.length > 0 && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                            Item yang akan dihapus ({itemTitles.length})
                        </p>
                        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                            {previewItems.map((itemTitle, idx) => (
                                <li
                                    key={`${idx}-${itemTitle}`}
                                    className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2"
                                >
                                    <span className="w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" />
                                    <span className="truncate">{itemTitle}</span>
                                </li>
                            ))}
                        </ul>
                        {remainingCount > 0 && (
                            <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 pt-1 italic">
                                ...dan {remainingCount} item lainnya
                            </p>
                        )}
                    </div>
                )}

                {warningText && (
                    <div className="flex items-start gap-2.5 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 p-4 rounded-2xl text-xs text-red-600 dark:text-red-400 font-semibold leading-relaxed">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                        <span>{warningText}</span>
                    </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isPending}
                        className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-50"
                    >
                        Batal
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={isPending}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest bg-red-600 hover:bg-red-700 text-white transition-all shadow-md shadow-red-500/20 disabled:opacity-60"
                    >
                        {isPending ? (
                            <>
                                <Loader2 size={14} className="animate-spin" />
                                Menghapus...
                            </>
                        ) : (
                            <>
                                <Trash2 size={14} />
                                {confirmLabel}
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
