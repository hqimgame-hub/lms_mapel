'use client';

import { useState } from 'react';
import {
    X,
    FileText,
    Sparkles,
    AlertTriangle,
    ExternalLink,
    Copy,
    Check,
    ShieldAlert,
    CheckCircle2,
    Quote,
} from 'lucide-react';
import { format } from 'date-fns';
import type { AiBreakdownItem, SimilarityMatch } from '@/lib/ai/schemas';

export interface AiReviewClientData {
    id: string;
    status: string;
    suggestedGrade: number | null;
    suggestedFeedback: string | null;
    breakdownJson: AiBreakdownItem[] | null;
    confidence: string | null;
    flagsJson: string[] | null;
    sourceSummary: string | null;
    errorMessage: string | null;
    modelUsed: string | null;
    teacherAction: string | null;
}

export interface SimilarityClientData {
    topSimilarityPct: number;
    isFlagged: boolean;
    matchesJson: SimilarityMatch[] | null;
}

interface AiReviewDetailModalProps {
    studentName: string;
    studentUsername: string;
    classNameLabel: string;
    assignmentTitle: string;
    submittedAt: Date | null;
    content: string | null;
    fileUrl: string | null;
    fileName: string | null;
    aiReview: AiReviewClientData | null;
    similarity: SimilarityClientData | null;
    triggerLabel?: string;
}

const FLAG_LABELS: Record<string, string> = {
    SCAN_BLURRY: 'Gambar/scan kurang jelas — harap cek manual',
    PARTIAL_ANSWER: 'Ada bagian soal yang belum terjawab',
    PARTIAL_DOCUMENT: 'PDF scan sangat tebal — sebagian halaman mungkin belum terbaca penuh',
    PROMPT_INJECTION_DETECTED: 'Terdeteksi teks mencoba memengaruhi penilaian AI',
    INCOMPLETE_AI_EVALUATION: 'Sebagian kriteria/sub-aspek belum dinilai AI — harap periksa manual',
    LEVEL_MISMATCH: 'Ada penyesuaian jenjang skor — mohon verifikasi level yang dipilih AI',
    CANVA_LINK_MANUAL: 'Link Canva perlu diperiksa manual',
    EXTERNAL_LINK_MANUAL: 'Link eksternal perlu diperiksa manual',
    DRIVE_ACCESS_LOCKED: 'Akses file Google Drive terkunci',
    DRIVE_READ_FAILED: 'File Google Drive gagal dibaca otomatis',
    ATTACHMENT_UNREADABLE: 'Lampiran file tidak dapat diekstrak otomatis',
};

const CONFIDENCE_META: Record<string, { label: string; cls: string }> = {
    HIGH: {
        label: 'Keyakinan Tinggi',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-800',
    },
    MEDIUM: {
        label: 'Keyakinan Sedang',
        cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-800',
    },
    LOW: {
        label: 'Perlu Cek Guru',
        cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-800',
    },
};

export function AiReviewDetailModal({
    studentName,
    studentUsername,
    classNameLabel,
    assignmentTitle,
    submittedAt,
    content,
    fileUrl,
    fileName,
    aiReview,
    similarity,
    triggerLabel = 'Rincian AI & Jawaban',
}: AiReviewDetailModalProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        if (!content) return;
        try {
            await navigator.clipboard.writeText(content);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // ignore
        }
    };

    const matches = Array.isArray(similarity?.matchesJson) ? similarity.matchesJson : [];
    const breakdown = Array.isArray(aiReview?.breakdownJson) ? aiReview.breakdownJson : [];
    const flags = Array.isArray(aiReview?.flagsJson) ? aiReview.flagsJson : [];
    const confMeta = aiReview?.confidence ? CONFIDENCE_META[aiReview.confidence] || CONFIDENCE_META.MEDIUM : null;

    if (!isOpen) {
        return (
            <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
                <Sparkles size={12} />
                {triggerLabel}
            </button>
        );
    }

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 overflow-y-auto"
            onClick={() => setIsOpen(false)}
        >
            <div
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-5 bg-gradient-to-r from-indigo-600 to-blue-600 text-white flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                            <Sparkles size={18} />
                        </div>
                        <div className="min-w-0">
                            <h3 className="font-black text-sm md:text-base truncate">
                                {studentName} <span className="font-medium text-white/75 text-xs">({studentUsername} • {classNameLabel})</span>
                            </h3>
                            <p className="text-xs text-white/80 truncate">{assignmentTitle}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        className="p-2 rounded-xl hover:bg-white/20 transition-colors shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* 2-Panel Body */}
                <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800">
                    {/* Left Panel: Student Submission */}
                    <div className="p-5 space-y-4 overflow-y-auto">
                        <div className="flex items-center justify-between">
                            <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                <FileText size={13} /> Jawaban Siswa
                            </div>
                            {submittedAt && (
                                <span className="text-[11px] font-medium text-slate-400">
                                    {format(new Date(submittedAt), 'dd MMM yyyy, HH:mm')}
                                </span>
                            )}
                        </div>

                        {fileUrl && (
                            <a
                                href={fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-bold hover:bg-blue-100 transition-colors"
                            >
                                <span className="truncate">{fileName || 'Buka Lampiran / Link Tugas'}</span>
                                <ExternalLink size={15} className="shrink-0" />
                            </a>
                        )}

                        {content ? (
                            <div className="space-y-2">
                                <div className="flex justify-end">
                                    <button
                                        type="button"
                                        onClick={handleCopy}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-indigo-600"
                                    >
                                        {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                        {copied ? 'Tersalin' : 'Salin Teks'}
                                    </button>
                                </div>
                                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 max-h-[52vh] overflow-y-auto">
                                    <p className="text-xs md:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                        {content}
                                    </p>
                                </div>
                            </div>
                        ) : (
                            !fileUrl && (
                                <p className="text-xs text-slate-400 italic">Tidak ada jawaban teks.</p>
                            )
                        )}
                    </div>

                    {/* Right Panel: Similarity & AI Breakdown */}
                    <div className="p-5 space-y-4 overflow-y-auto bg-slate-50/40 dark:bg-slate-900/50">
                        {/* Similarity Section */}
                        {similarity?.isFlagged && matches.length > 0 && (
                            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2.5">
                                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-black text-xs">
                                    <ShieldAlert size={16} />
                                    Indikasi Kemiripan Tinggi ({similarity.topSimilarityPct}%)
                                </div>
                                <p className="text-[11px] text-rose-600/90 dark:text-rose-300/90 leading-relaxed">
                                    Ini merupakan <strong>indikasi awal kemiripan teks</strong>, bukan keputusan otomatis. Harap ditinjau terlebih dahulu oleh guru sebelum menilai.
                                </p>
                                <div className="space-y-1.5">
                                    {matches.map((m) => (
                                        <div
                                            key={m.matchedSubmissionId}
                                            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200/80 dark:border-rose-800/70 flex items-center justify-between gap-2 text-xs"
                                        >
                                            <div className="min-w-0">
                                                <div className="font-black text-slate-800 dark:text-white truncate">
                                                    {m.studentName}{' '}
                                                    <span className="font-semibold text-slate-400">({m.studentUsername})</span>
                                                </div>
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                    Kelas <strong>{m.className}</strong>
                                                    {m.isCrossClass ? ' • Lintas Kelas' : ' • Satu Kelas'}
                                                    {m.method === 'EXACT_HASH' ? ' • Teks Identik' : ''}
                                                </div>
                                            </div>
                                            <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-black text-[11px] shrink-0">
                                                {m.similarityPct}%
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* AI Review Section */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest flex items-center gap-1.5">
                                    <Sparkles size={13} /> Draf Analisis AI
                                </div>
                                {confMeta && (
                                    <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${confMeta.cls}`}>
                                        {confMeta.label}
                                    </span>
                                )}
                            </div>

                            {!aiReview ? (
                                <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                                    Belum ada saran dari Asisten Penilaian AI untuk pengumpulan ini.
                                </div>
                            ) : aiReview.status === 'DONE' ? (
                                <>
                                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/70 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between gap-4">
                                        <div>
                                            <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                                Saran Nilai (Belum Final)
                                            </div>
                                            <div className="text-3xl font-black text-indigo-600 dark:text-indigo-400 leading-tight">
                                                {aiReview.suggestedGrade ?? '-'}
                                                <span className="text-sm text-slate-400 font-bold">/100</span>
                                            </div>
                                            {aiReview.sourceSummary && (
                                                <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                                                    Sumber: {aiReview.sourceSummary}
                                                </div>
                                            )}
                                        </div>
                                        {aiReview.teacherAction && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-800">
                                                <CheckCircle2 size={12} />
                                                {aiReview.teacherAction === 'APPROVED_AS_IS'
                                                    ? 'Disetujui'
                                                    : aiReview.teacherAction === 'APPROVED_EDITED'
                                                        ? 'Diubah Guru'
                                                        : 'Dikembalikan'}
                                            </span>
                                        )}
                                    </div>

                                    {flags.length > 0 && (
                                        <div className="space-y-1.5">
                                            {flags.map((f) => (
                                                <div
                                                    key={f}
                                                    className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2"
                                                >
                                                    <AlertTriangle size={13} className="shrink-0" />
                                                    <span>{FLAG_LABELS[f] || f}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {aiReview.suggestedFeedback && (
                                        <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900">
                                            <div className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">
                                                Saran Catatan untuk Siswa
                                            </div>
                                            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                                                {aiReview.suggestedFeedback}
                                            </p>
                                        </div>
                                    )}

                                    {/* Criterion Breakdown */}
                                    <div className="space-y-2">
                                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                            Rincian per Kriteria Rubrik &amp; Kunci Jawaban
                                        </div>
                                        {breakdown.map((b) => {
                                            const subs = Array.isArray(b.subBreakdown) ? b.subBreakdown : [];
                                            return (
                                                <div
                                                    key={b.criterionId}
                                                    className="p-3 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <span className="text-xs font-black text-slate-800 dark:text-white block">
                                                                {b.title}
                                                            </span>
                                                            {subs.length === 0 && b.selectedLevelLabel && (
                                                                <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-800">
                                                                    Level: {b.selectedLevelLabel}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <span className="text-xs font-black text-indigo-600 dark:text-indigo-400 shrink-0">
                                                            {b.score} / {b.maxScore}
                                                        </span>
                                                    </div>

                                                    {b.reasoning && (
                                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                                            {b.reasoning}
                                                        </p>
                                                    )}

                                                    {subs.length === 0 && b.evidenceQuote && (
                                                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border-l-2 border-indigo-400 text-[11px] italic text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
                                                            <Quote size={11} className="shrink-0 mt-0.5 text-indigo-400" />
                                                            <span>{b.evidenceQuote}</span>
                                                        </div>
                                                    )}

                                                    {subs.length > 0 && (
                                                        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-700/70 space-y-2 pl-2 border-l-2 border-indigo-200 dark:border-indigo-800">
                                                            {subs.map((sub) => (
                                                                <div
                                                                    key={sub.subCriterionId}
                                                                    className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1"
                                                                >
                                                                    <div className="flex items-start justify-between gap-2">
                                                                        <div className="min-w-0">
                                                                            <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 block">
                                                                                {sub.title}
                                                                            </span>
                                                                            {sub.selectedLevelLabel && (
                                                                                <span className="inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-800/80">
                                                                                    {sub.selectedLevelLabel}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <span className="text-[11px] font-black text-indigo-600 dark:text-indigo-400 shrink-0">
                                                                            {sub.score} / {sub.maxScore}
                                                                        </span>
                                                                    </div>
                                                                    {sub.reasoning && (
                                                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                                                            {sub.reasoning}
                                                                        </p>
                                                                    )}
                                                                    {sub.evidenceQuote && (
                                                                        <div className="p-1.5 rounded-md bg-white dark:bg-slate-900 border-l-2 border-indigo-300 text-[10px] italic text-slate-500 dark:text-slate-400 flex items-start gap-1">
                                                                            <Quote size={10} className="shrink-0 mt-0.5 text-indigo-400" />
                                                                            <span>{sub.evidenceQuote}</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </>
                            ) : (
                                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1">
                                    <div className="text-xs font-black text-amber-800 dark:text-amber-300">
                                        Status: {aiReview.status}
                                    </div>
                                    <p className="text-xs text-amber-700 dark:text-amber-300/90 leading-relaxed">
                                        {aiReview.errorMessage || 'Sedang menunggu proses Asisten Penilaian AI.'}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3 shrink-0">
                    <span className="text-[10px] font-bold text-slate-400">
                        Hasil ini merupakan rekomendasi awal dari AI. Guru berhak menyetujui, mengubah, atau mengembalikan tugas.
                        {aiReview?.modelUsed ? ` • ${aiReview.modelUsed}` : ''}
                    </span>
                    <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-black text-[11px] uppercase tracking-widest hover:bg-indigo-700"
                    >
                        Tutup
                    </button>
                </div>
            </div>
        </div>
    );
}
