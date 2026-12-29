'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { GradingPanel } from './GradingPanel';
import { AiReviewDetailModal, type AiReviewClientData, type SimilarityClientData } from './AiReviewDetailModal';
import { ReturnSubmissionButton } from './ReturnSubmissionButton';
import { CancelReturnButton } from './CancelReturnButton';
import { SubmissionTagModal } from './SubmissionTagModal';
import { bulkApproveAiReviews, rerunSimilarityCheck } from '@/actions/ai-grading';
import { Sparkles, ShieldAlert, CheckCheck, Loader2, SearchCheck, AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface GradingRowData {
    student: {
        id: string;
        name: string;
        username: string;
    };
    submission: {
        id: string;
        status: string;
        content: string | null;
        fileUrl: string | null;
        fileName: string | null;
        submittedAt: string | null;
        grade: number | null;
        feedback: string | null;
        teacherTag: string | null;
        teacherNote: string | null;
        aiReview: AiReviewClientData | null;
        similarity: SimilarityClientData | null;
    } | null;
}

interface GradingTableClientProps {
    assignmentId: string;
    assignmentTitle: string;
    classNameLabel: string;
    dueDateIso: string;
    aiEnabled: boolean;
    hasActiveAiKey: boolean;
    similarityThreshold: number;
    rows: GradingRowData[];
}

type FilterKey = 'ALL' | 'AI_DRAFT' | 'SIMILAR' | 'MANUAL' | 'GRADED' | 'UNSUBMITTED';

export function GradingTableClient({
    assignmentId,
    assignmentTitle,
    classNameLabel,
    dueDateIso,
    aiEnabled,
    hasActiveAiKey,
    similarityThreshold,
    rows,
}: GradingTableClientProps) {
    const router = useRouter();
    const [filter, setFilter] = useState<FilterKey>('ALL');
    const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
    const [showBulkModal, setShowBulkModal] = useState(false);

    const [isRunningBatch, setIsRunningBatch] = useState(false);
    const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
    const [isCheckingSim, startCheckSim] = useTransition();
    const [isBulkApproving, startBulkApprove] = useTransition();

    const dueDate = new Date(dueDateIso);

    const submittedRows = rows.filter(
        (r) => r.submission && (r.submission.status === 'SUBMITTED' || r.submission.status === 'GRADED')
    );

    const aiDraftRows = rows.filter(
        (r) => r.submission?.status === 'SUBMITTED' && r.submission.aiReview?.status === 'DONE'
    );

    const similarRows = rows.filter((r) => Boolean(r.submission?.similarity?.isFlagged));

    const manualRows = rows.filter((r) => {
        const sub = r.submission;
        if (!sub || sub.status !== 'SUBMITTED') return false;
        const st = sub.aiReview?.status;
        return (
            st === 'NEEDS_ACCESS' ||
            st === 'UNSUPPORTED' ||
            st === 'FAILED' ||
            (st === 'DONE' && sub.aiReview?.confidence === 'LOW') ||
            Boolean(sub.similarity?.isFlagged)
        );
    });

    const gradedRows = rows.filter((r) => r.submission?.status === 'GRADED');
    const unsubmittedRows = rows.filter(
        (r) => !r.submission || r.submission.status === 'UNSUBMITTED' || r.submission.status === 'DRAFT'
    );

    const safeBulkEligible = aiDraftRows.filter(
        (r) =>
            r.submission?.aiReview?.confidence !== 'LOW' &&
            !r.submission?.similarity?.isFlagged &&
            r.submission?.aiReview?.suggestedGrade !== null &&
            r.submission?.aiReview?.suggestedGrade !== undefined
    );

    const pendingBatchIds = rows
        .filter((r) => {
            const sub = r.submission;
            if (!sub || sub.status !== 'SUBMITTED') return false;
            return !sub.aiReview || sub.aiReview.status === 'PENDING' || sub.aiReview.status === 'FAILED';
        })
        .map((r) => r.submission!.id);

    const filteredRows = rows.filter((r) => {
        if (filter === 'ALL') return true;
        if (filter === 'AI_DRAFT') {
            return r.submission?.status === 'SUBMITTED' && r.submission.aiReview?.status === 'DONE';
        }
        if (filter === 'SIMILAR') return Boolean(r.submission?.similarity?.isFlagged);
        if (filter === 'MANUAL') return manualRows.some((m) => m.student.id === r.student.id);
        if (filter === 'GRADED') return r.submission?.status === 'GRADED';
        if (filter === 'UNSUBMITTED') {
            return !r.submission || r.submission.status === 'UNSUBMITTED' || r.submission.status === 'DRAFT';
        }
        return true;
    });

    const handleRunBatchAi = async () => {
        if (pendingBatchIds.length === 0) return;
        setBanner(null);
        setIsRunningBatch(true);
        setBatchProgress({ done: 0, total: pendingBatchIds.length });

        let done = 0;
        const CHUNK = 2;
        try {
            for (let i = 0; i < pendingBatchIds.length; i += CHUNK) {
                const slice = pendingBatchIds.slice(i, i + CHUNK);
                const isLast = i + CHUNK >= pendingBatchIds.length;
                const res = await fetch('/api/ai/run-review', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        assignmentId,
                        submissionIds: slice,
                        force: true,
                        runSimilarity: isLast,
                    }),
                });
                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    throw new Error(err.error || `Gagal memproses batch (HTTP ${res.status})`);
                }
                done += slice.length;
                setBatchProgress({ done: Math.min(done, pendingBatchIds.length), total: pendingBatchIds.length });
            }
            setBanner({ ok: true, text: `Selesai memproses ${pendingBatchIds.length} pengumpulan dengan AI & mengecek kemiripan.` });
            router.refresh();
        } catch (err) {
            setBanner({ ok: false, text: err instanceof Error ? err.message : 'Gagal menjalankan Asisten Penilaian AI massal.' });
            router.refresh();
        } finally {
            setIsRunningBatch(false);
            setBatchProgress(null);
        }
    };

    const handleCheckSimilarity = () => {
        setBanner(null);
        startCheckSim(async () => {
            const res = await rerunSimilarityCheck(assignmentId);
            setBanner({ ok: res.success, text: res.message });
            if (res.success) router.refresh();
        });
    };

    const handleConfirmBulkApprove = () => {
        const ids = safeBulkEligible.map((r) => r.submission!.id);
        startBulkApprove(async () => {
            const res = await bulkApproveAiReviews(assignmentId, ids);
            setBanner({ ok: res.success, text: res.message });
            setShowBulkModal(false);
            if (res.success) router.refresh();
        });
    };

    const filterChips: { key: FilterKey; label: string; count: number; highlight?: string }[] = [
        { key: 'ALL', label: 'Semua', count: rows.length },
        { key: 'AI_DRAFT', label: 'Draf AI', count: aiDraftRows.length, highlight: 'indigo' },
        { key: 'SIMILAR', label: `Mirip ≥ ${similarityThreshold}%`, count: similarRows.length, highlight: similarRows.length > 0 ? 'rose' : undefined },
        { key: 'MANUAL', label: 'Perlu Cek Manual', count: manualRows.length, highlight: manualRows.length > 0 ? 'amber' : undefined },
        { key: 'GRADED', label: 'Sudah Dinilai', count: gradedRows.length },
        { key: 'UNSUBMITTED', label: 'Belum', count: unsubmittedRows.length },
    ];

    return (
        <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 overflow-hidden shadow-sm transition-all">
            {/* Header & Toolbar */}
            <div className="p-5 md:p-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-4">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                    <div>
                        <h2 className="text-xl font-black text-slate-800 dark:text-slate-200">Pengumpulan Siswa</h2>
                        <p className="text-sm font-bold text-slate-400 dark:text-slate-500">
                            {submittedRows.length} dari {rows.length} Siswa Telah Mengumpulkan
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Check Similarity Button (always available, zero API cost) */}
                        <button
                            type="button"
                            onClick={handleCheckSimilarity}
                            disabled={isCheckingSim || submittedRows.length < 2}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-300 text-xs font-black transition-all disabled:opacity-50"
                        >
                            {isCheckingSim ? <Loader2 size={14} className="animate-spin" /> : <SearchCheck size={14} className="text-rose-500" />}
                            Cek Kemiripan
                        </button>

                        {/* Run Batch AI Review */}
                        {aiEnabled && hasActiveAiKey && pendingBatchIds.length > 0 && (
                            <button
                                type="button"
                                onClick={handleRunBatchAi}
                                disabled={isRunningBatch}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs font-black transition-all disabled:opacity-60"
                            >
                                {isRunningBatch ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                {isRunningBatch && batchProgress
                                    ? `Mengoreksi ${batchProgress.done}/${batchProgress.total}...`
                                    : `Bantu Nilai AI (${pendingBatchIds.length} belum)`}
                            </button>
                        )}

                        {/* Safe Bulk Approve */}
                        {safeBulkEligible.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowBulkModal(true)}
                                disabled={isBulkApproving}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/20 transition-all disabled:opacity-60"
                            >
                                <CheckCheck size={14} />
                                Setujui Draf Aman ({safeBulkEligible.length})
                            </button>
                        )}
                    </div>
                </div>

                {/* Progress Bar during batch */}
                {isRunningBatch && batchProgress && (
                    <div className="space-y-1">
                        <div className="h-2 w-full bg-indigo-100 dark:bg-indigo-950 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-indigo-600 transition-all duration-300"
                                style={{ width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%` }}
                            />
                        </div>
                        <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                            Mohon biarkan halaman ini terbuka sampai pemeriksaan awal batch selesai...
                        </p>
                    </div>
                )}

                {/* Filter Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {filterChips.map((chip) => {
                        const active = filter === chip.key;
                        return (
                            <button
                                key={chip.key}
                                type="button"
                                onClick={() => setFilter(chip.key)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black transition-all border ${
                                    active
                                        ? chip.highlight === 'rose'
                                            ? 'bg-rose-600 text-white border-rose-600'
                                            : chip.highlight === 'amber'
                                                ? 'bg-amber-600 text-white border-amber-600'
                                                : chip.highlight === 'indigo'
                                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                                    : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                                }`}
                            >
                                <span>{chip.label}</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${active ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                                    {chip.count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {banner && (
                    <div
                        className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
                            banner.ok
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                        }`}
                    >
                        {banner.ok ? <CheckCircle2 size={15} className="shrink-0" /> : <AlertCircle size={15} className="shrink-0" />}
                        <span className="flex-1">{banner.text}</span>
                        <button type="button" onClick={() => setBanner(null)} className="opacity-60 hover:opacity-100">
                            <X size={14} />
                        </button>
                    </div>
                )}
            </div>

            {filteredRows.length === 0 ? (
                <div className="p-10 text-center text-sm font-bold text-slate-400">
                    Tidak ada siswa pada filter ini.
                </div>
            ) : (
                <>
                    {/* Mobile View: Cards */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800 px-2">
                        {filteredRows.map(({ student, submission: sub }) => {
                            const isDraft = sub?.status === 'DRAFT';
                            const isReturned = sub?.status === 'RETURNED';
                            const isSubmitted = sub?.status === 'SUBMITTED' || sub?.status === 'GRADED';
                            const isGraded = sub?.status === 'GRADED';
                            const isLate = isSubmitted && sub?.submittedAt ? new Date(sub.submittedAt) > dueDate : false;

                            return (
                                <div key={student.id} className="p-5 flex flex-col gap-4">
                                    <div className="flex justify-between items-start">
                                        <div className="space-y-1">
                                            <div className="font-black text-slate-800 dark:text-slate-200">{student.name}</div>
                                            <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">{student.username}</div>
                                            <SubmissionTagModal
                                                assignmentId={assignmentId}
                                                studentId={student.id}
                                                studentName={student.name}
                                                initialTag={sub?.teacherTag ?? null}
                                                initialNote={sub?.teacherNote ?? null}
                                            />
                                        </div>
                                        <div className="flex-shrink-0 mt-1">
                                            {isGraded ? (
                                                <span className="bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Dinilai</span>
                                            ) : isSubmitted ? (
                                                <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${isLate ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400'}`}>
                                                    {isLate ? 'Terlambat' : 'Diserahkan'}
                                                </span>
                                            ) : isDraft ? (
                                                <span className="bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Draft</span>
                                            ) : isReturned ? (
                                                <span className="bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Dikembalikan</span>
                                            ) : (
                                                <span className="bg-slate-100 dark:bg-slate-800 text-slate-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">Belum</span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl space-y-3">
                                        <div className="space-y-1">
                                            <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Jawaban</p>
                                            {(isSubmitted || isReturned) && sub ? (
                                                <div className="space-y-2">
                                                    {sub.fileUrl && (
                                                        <a href={sub.fileUrl} target="_blank" rel="noopener noreferrer" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-xl flex items-center gap-3 text-sm font-bold text-slate-700 dark:text-slate-300 hover:text-primary transition-colors">
                                                            Buka File Tugas
                                                        </a>
                                                    )}
                                                    {sub.content && (
                                                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">{sub.content}</p>
                                                    )}
                                                    <AiReviewDetailModal
                                                        studentName={student.name}
                                                        studentUsername={student.username}
                                                        classNameLabel={classNameLabel}
                                                        assignmentTitle={assignmentTitle}
                                                        submittedAt={sub.submittedAt ? new Date(sub.submittedAt) : null}
                                                        content={sub.content}
                                                        fileUrl={sub.fileUrl}
                                                        fileName={sub.fileName}
                                                        aiReview={sub.aiReview}
                                                        similarity={sub.similarity}
                                                    />
                                                </div>
                                            ) : (
                                                <p className="text-xs text-slate-400 italic">Belum ada pengumpulan</p>
                                            )}
                                        </div>

                                        <div className="space-y-1 pt-2">
                                            <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Penilaian &amp; Aksi</p>
                                            {isSubmitted && sub ? (
                                                <GradingPanel
                                                    submissionId={sub.id}
                                                    assignmentId={assignmentId}
                                                    initialGrade={sub.grade}
                                                    initialFeedback={sub.feedback}
                                                    aiReview={sub.aiReview}
                                                    similarity={sub.similarity}
                                                    aiEnabled={aiEnabled && hasActiveAiKey}
                                                />
                                            ) : isReturned && sub ? (
                                                <div className="flex flex-col gap-2">
                                                    <span className="text-[10px] font-black text-red-500 uppercase tracking-widest">Tunggu Revisi</span>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <ReturnSubmissionButton submissionId={sub.id} assignmentId={assignmentId} text="Kembalikan Lagi" />
                                                        <CancelReturnButton submissionId={sub.id} assignmentId={assignmentId} text="Batal Kembalikan" />
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="text-xs font-bold text-slate-300 dark:text-slate-600">Terbuka saat siswa mengumpulkan</div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Desktop View: Table */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                                <tr>
                                    <th className="p-6 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Siswa</th>
                                    <th className="p-6 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">Status</th>
                                    <th className="p-6 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Jawaban</th>
                                    <th className="p-6 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Nilai</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {filteredRows.map(({ student, submission: sub }) => {
                                    const isDraft = sub?.status === 'DRAFT';
                                    const isReturned = sub?.status === 'RETURNED';
                                    const isSubmitted = sub?.status === 'SUBMITTED' || sub?.status === 'GRADED';
                                    const isGraded = sub?.status === 'GRADED';
                                    const isLate = isSubmitted && sub?.submittedAt ? new Date(sub.submittedAt) > dueDate : false;

                                    return (
                                        <tr
                                            key={student.id}
                                            className={`transition-all group ${
                                                sub?.similarity?.isFlagged
                                                    ? 'bg-rose-50/30 dark:bg-rose-950/10 hover:bg-rose-50/60'
                                                    : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                                            }`}
                                        >
                                            <td className="p-6">
                                                <div className="font-black text-slate-800 dark:text-slate-200">{student.name}</div>
                                                <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{student.username}</div>
                                                <div className="mt-1.5">
                                                    <SubmissionTagModal
                                                        assignmentId={assignmentId}
                                                        studentId={student.id}
                                                        studentName={student.name}
                                                        initialTag={sub?.teacherTag ?? null}
                                                        initialNote={sub?.teacherNote ?? null}
                                                    />
                                                </div>
                                            </td>
                                            <td className="p-6 text-center">
                                                {isGraded ? (
                                                    <span className="bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">Dinilai</span>
                                                ) : isSubmitted ? (
                                                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${isLate ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400'}`}>
                                                        {isLate ? 'Terlambat' : 'Diserahkan'}
                                                    </span>
                                                ) : isDraft ? (
                                                    <span className="bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">Draft</span>
                                                ) : isReturned ? (
                                                    <span className="bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">Dikembalikan</span>
                                                ) : (
                                                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-400 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">Belum</span>
                                                )}
                                            </td>
                                            <td className="p-6">
                                                {(isSubmitted || isReturned) && sub ? (
                                                    <div className="flex flex-col gap-1.5">
                                                        {sub.fileUrl && (
                                                            <a href={sub.fileUrl} target="_blank" rel="noopener noreferrer" className="text-primary font-bold hover:underline flex items-center gap-1.5 text-xs">
                                                                Buka Tugas ↗
                                                            </a>
                                                        )}
                                                        {sub.content && (
                                                            <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 italic max-w-[220px]">{sub.content}</div>
                                                        )}
                                                        <AiReviewDetailModal
                                                            studentName={student.name}
                                                            studentUsername={student.username}
                                                            classNameLabel={classNameLabel}
                                                            assignmentTitle={assignmentTitle}
                                                            submittedAt={sub.submittedAt ? new Date(sub.submittedAt) : null}
                                                            content={sub.content}
                                                            fileUrl={sub.fileUrl}
                                                            fileName={sub.fileName}
                                                            aiReview={sub.aiReview}
                                                            similarity={sub.similarity}
                                                            triggerLabel={sub.aiReview?.status === 'DONE' || sub.similarity?.isFlagged ? 'Rincian AI & Jawaban' : 'Lihat Selengkapnya'}
                                                        />
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-200 dark:text-slate-800">—</span>
                                                )}
                                            </td>
                                            <td className="p-6">
                                                {isSubmitted && sub ? (
                                                    <GradingPanel
                                                        submissionId={sub.id}
                                                        assignmentId={assignmentId}
                                                        initialGrade={sub.grade}
                                                        initialFeedback={sub.feedback}
                                                        aiReview={sub.aiReview}
                                                        similarity={sub.similarity}
                                                        aiEnabled={aiEnabled && hasActiveAiKey}
                                                    />
                                                ) : isReturned && sub ? (
                                                    <div className="flex flex-col gap-2">
                                                        <span className="text-[10px] font-black text-red-500 uppercase tracking-widest">Tunggu Revisi</span>
                                                        <div className="flex items-center gap-2">
                                                            <ReturnSubmissionButton submissionId={sub.id} assignmentId={assignmentId} text="Kembalikan Lagi" />
                                                            <CancelReturnButton submissionId={sub.id} assignmentId={assignmentId} text="Batal Kembalikan" />
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="text-[10px] font-black text-slate-200 dark:text-slate-800 uppercase tracking-widest">Belum Tersedia</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {/* Safe Bulk Approve Confirmation Modal */}
            {showBulkModal && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => setShowBulkModal(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-5 bg-indigo-600 text-white flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <CheckCheck size={20} />
                                <h3 className="font-black text-sm">Konfirmasi Setujui Draf Aman</h3>
                            </div>
                            <button type="button" onClick={() => setShowBulkModal(false)} className="p-1.5 rounded-lg hover:bg-white/20">
                                <X size={16} />
                            </button>
                        </div>
                        <div className="p-5 space-y-4">
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                Berikut <strong>{safeBulkEligible.length} siswa</strong> dengan draf AI berkeyakinan Tinggi/Sedang dan tidak terindikasi kemiripan tinggi. Nilai akan langsung disahkan dan dikirimkan notifikasi ke siswa.
                            </p>
                            {manualRows.length > 0 && (
                                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-start gap-2">
                                    <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                                    <span>
                                        {manualRows.length} siswa berstatus Perlu Cek Manual / Mirip ≥ {similarityThreshold}% otomatis <strong>dikecualikan</strong> dan tetap menunggu tinjauan Anda.
                                    </span>
                                </div>
                            )}
                            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                                {safeBulkEligible.map((r) => (
                                    <div key={r.student.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                                        <span className="font-bold text-slate-800 dark:text-white truncate">{r.student.name}</span>
                                        <span className="font-black text-indigo-600 dark:text-indigo-400 shrink-0 ml-2">
                                            {r.submission!.aiReview!.suggestedGrade}/100
                                        </span>
                                    </div>
                                ))}
                            </div>
                            <div className="flex gap-3 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setShowBulkModal(false)}
                                    className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-black uppercase tracking-widest"
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    onClick={handleConfirmBulkApprove}
                                    disabled={isBulkApproving}
                                    className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-widest inline-flex items-center justify-center gap-2 disabled:opacity-50"
                                >
                                    {isBulkApproving ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />}
                                    {isBulkApproving ? 'Menyimpan...' : `Setujui ${safeBulkEligible.length} Nilai`}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
