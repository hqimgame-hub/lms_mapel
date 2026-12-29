'use client';

import { gradeSubmission } from "@/actions/grading";
import { returnSubmission } from "@/actions/submissions";
import { triggerAiReviewForSubmission } from "@/actions/ai-grading";
import { useActionState, useState, useEffect, useRef, useTransition } from "react";
import { X, RotateCcw, Loader2, Sparkles, RefreshCw, AlertTriangle, Lock, ShieldAlert, Check } from "lucide-react";
import type { AiReviewClientData, SimilarityClientData } from "./AiReviewDetailModal";
import type { SimilarityMatch } from "@/lib/ai/schemas";

interface GradingPanelProps {
    submissionId: string;
    assignmentId: string;
    initialGrade?: number | null;
    initialFeedback?: string | null;
    aiReview?: AiReviewClientData | null;
    similarity?: SimilarityClientData | null;
    aiEnabled?: boolean;
}

export function GradingPanel({
    submissionId,
    assignmentId,
    initialGrade,
    initialFeedback,
    aiReview,
    similarity,
    aiEnabled = false,
}: GradingPanelProps) {
    const [gradeState, gradeFormAction, isGradePending] = useActionState(gradeSubmission, { message: '', success: false });
    const [returnState, returnFormAction, isReturnPending] = useActionState(
        returnSubmission.bind(null, submissionId, assignmentId),
        { message: '', success: false }
    );
    const [isRetryingAi, startRetryAi] = useTransition();
    const [retryMessage, setRetryMessage] = useState<string | null>(null);

    const isPending = isGradePending || isReturnPending || isRetryingAi;

    const hasAiDraft =
        (initialGrade === null || initialGrade === undefined) &&
        aiReview?.status === 'DONE' &&
        aiReview.suggestedGrade !== null &&
        aiReview.suggestedGrade !== undefined;

    // Display state (shown when not editing)
    const [currentGrade, setCurrentGrade] = useState<number | null>(initialGrade ?? null);
    const [currentFeedback, setCurrentFeedback] = useState<string>(initialFeedback ?? '');
    const [isEditing, setIsEditing] = useState(initialGrade === null || initialGrade === undefined);

    // Pre-fill from AI draft when not yet graded (still NOT official until teacher clicks Setujui/Simpan!)
    const [gradeInput, setGradeInput] = useState<string>(
        initialGrade !== null && initialGrade !== undefined
            ? String(initialGrade)
            : hasAiDraft
                ? String(aiReview!.suggestedGrade)
                : ''
    );
    const [feedbackInput, setFeedbackInput] = useState<string>(
        initialFeedback ?? (hasAiDraft ? (aiReview!.suggestedFeedback || '') : '')
    );

    const submittedDataRef = useRef<{ grade: string; feedback: string } | null>(null);

    useEffect(() => {
        setCurrentGrade(initialGrade ?? null);
        setCurrentFeedback(initialFeedback ?? '');
        if ((initialGrade === null || initialGrade === undefined) && hasAiDraft && gradeInput === '') {
            setGradeInput(String(aiReview!.suggestedGrade));
            if (feedbackInput === '' && aiReview!.suggestedFeedback) {
                setFeedbackInput(aiReview!.suggestedFeedback);
            }
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialGrade, initialFeedback, aiReview?.suggestedGrade, aiReview?.status]);

    // Handle grade save success
    useEffect(() => {
        if (gradeState?.success && submittedDataRef.current !== null) {
            const { grade, feedback } = submittedDataRef.current;
            submittedDataRef.current = null;
            const numericGrade = grade.trim() === '' ? null : Number(grade);
            setCurrentGrade(numericGrade);
            setCurrentFeedback(feedback.trim());
            setIsEditing(false);
        }
    }, [gradeState]);

    const handleStartEditing = () => {
        setGradeInput(currentGrade !== null && currentGrade !== undefined ? String(currentGrade) : '');
        setFeedbackInput(currentFeedback || '');
        setIsEditing(true);
    };

    const handleCancel = () => {
        setGradeInput(currentGrade !== null && currentGrade !== undefined ? String(currentGrade) : '');
        setFeedbackInput(currentFeedback || '');
        setIsEditing(false);
    };

    const handleGradeSubmit = () => {
        submittedDataRef.current = { grade: gradeInput, feedback: feedbackInput };
    };

    const handleRetryAi = () => {
        setRetryMessage(null);
        startRetryAi(async () => {
            const res = await triggerAiReviewForSubmission(submissionId, assignmentId, true);
            if (!res.success) {
                setRetryMessage(res.message);
            }
        });
    };

    const isDraftUnmodified =
        hasAiDraft &&
        (currentGrade === null || currentGrade === undefined) &&
        gradeInput === String(aiReview!.suggestedGrade) &&
        feedbackInput === (aiReview!.suggestedFeedback || '');

    const simMatches = Array.isArray(similarity?.matchesJson) ? (similarity!.matchesJson as SimilarityMatch[]) : [];
    const topMatch = simMatches[0];

    const similarityBadge = similarity?.isFlagged && topMatch ? (
        <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-black"
            title={`Indikasi kemiripan ${similarity.topSimilarityPct}% dengan ${simMatches.map((m) => `${m.studentName} (${m.className})`).join(', ')}`}
        >
            <ShieldAlert size={12} className="shrink-0" />
            <span className="truncate max-w-[260px]">
                Mirip {topMatch.similarityPct}% • {topMatch.studentName} ({topMatch.className})
                {simMatches.length > 1 ? ` +${simMatches.length - 1}` : ''}
            </span>
        </div>
    ) : null;

    // Tampilkan mode ringkas jika sudah dinilai dan tidak sedang edit
    if (!isEditing && currentGrade !== null && currentGrade !== undefined) {
        return (
            <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-4">
                    <div className="text-right">
                        <div className="font-bold text-lg text-blue-600">{currentGrade}/100</div>
                        {currentFeedback ? (
                            <div className="text-xs text-gray-500 max-w-xs truncate" title={currentFeedback}>
                                {currentFeedback}
                            </div>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        onClick={handleStartEditing}
                        className="text-sm text-gray-500 hover:text-blue-600 underline font-medium"
                    >
                        Ubah
                    </button>
                </div>
                {similarityBadge}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-2 w-full">
            {/* Status Chips: Similarity & AI Draft */}
            {(similarityBadge || hasAiDraft || aiReview?.status === 'NEEDS_ACCESS' || aiReview?.status === 'UNSUPPORTED' || aiReview?.status === 'FAILED' || aiReview?.status === 'PROCESSING' || (aiEnabled && !aiReview)) && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {similarityBadge}

                    {hasAiDraft && (
                        <span
                            title="Saran AI (belum final) — tinjau sebelum disetujui."
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                                aiReview!.confidence === 'LOW'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-800'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-700'
                            }`}
                        >
                            <Sparkles size={11} />
                            Draf AI
                            {aiReview!.confidence === 'HIGH' && ' • Tinggi'}
                            {aiReview!.confidence === 'MEDIUM' && ' • Sedang'}
                            {aiReview!.confidence === 'LOW' && ' • Cek Manual'}
                        </span>
                    )}

                    {aiReview?.status === 'PROCESSING' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-200 text-[10px] font-black">
                            <Loader2 size={10} className="animate-spin" /> AI Memproses...
                        </span>
                    )}

                    {aiReview?.status === 'NEEDS_ACCESS' && (
                        <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black"
                            title={aiReview.errorMessage || 'Akses file Google Drive terkunci'}
                        >
                            <Lock size={10} /> Link Terkunci
                        </span>
                    )}

                    {(aiReview?.status === 'UNSUPPORTED' || aiReview?.status === 'FAILED') && (
                        <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 text-[10px] font-black"
                            title={aiReview.errorMessage || 'Perlu cek manual'}
                        >
                            <AlertTriangle size={10} />
                            {aiReview.status === 'UNSUPPORTED' ? 'Cek Manual' : 'AI Gagal'}
                        </span>
                    )}

                    {aiEnabled && aiReview?.status !== 'PROCESSING' && (
                        <button
                            type="button"
                            onClick={handleRetryAi}
                            disabled={isPending}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors disabled:opacity-50"
                            title="Jalankan ulang Asisten Penilaian AI"
                        >
                            <RefreshCw size={10} className={isRetryingAi ? 'animate-spin' : ''} />
                            {aiReview ? 'Ulang AI' : 'Bantu Nilai AI'}
                        </button>
                    )}
                </div>
            )}

            <div className="flex flex-col md:flex-row gap-3 items-start md:items-center">
                {/* Input Nilai */}
                <div className="relative flex-shrink-0">
                    <input
                        type="number"
                        min="0"
                        max="100"
                        placeholder="Nilai"
                        value={gradeInput}
                        onChange={(e) => setGradeInput(e.target.value)}
                        disabled={isPending}
                        className={`w-full md:w-24 p-2.5 rounded-xl outline-none focus:ring-4 focus:ring-primary/5 focus:border-primary transition-all text-sm font-black shadow-sm disabled:opacity-60 ${
                            hasAiDraft && isDraftUnmodified
                                ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-2 border-dashed border-indigo-400 text-indigo-700 dark:text-indigo-300'
                                : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-400 uppercase tracking-widest hidden md:block">/100</div>
                </div>

                {/* Input Feedback — BERSAMA untuk Simpan/Setujui & Kembalikan */}
                <div className="flex-1 w-full md:w-auto">
                    <input
                        placeholder="Catatan / pesan untuk siswa..."
                        value={feedbackInput}
                        onChange={(e) => setFeedbackInput(e.target.value)}
                        disabled={isPending}
                        className={`w-full md:w-48 p-2.5 rounded-xl outline-none focus:ring-4 focus:ring-primary/5 focus:border-primary transition-all text-xs font-medium shadow-sm disabled:opacity-60 ${
                            hasAiDraft && isDraftUnmodified
                                ? 'bg-indigo-50/60 dark:bg-indigo-950/30 border-2 border-dashed border-indigo-300 text-indigo-700 dark:text-indigo-200'
                                : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                        autoComplete="off"
                    />
                </div>

                <div className="flex items-center gap-2 w-full md:w-auto mt-1 md:mt-0">
                    {/* Form SIMPAN / SETUJUI NILAI */}
                    <form action={gradeFormAction} onSubmit={handleGradeSubmit} className="flex items-center gap-2">
                        <input type="hidden" name="submissionId" value={submissionId} />
                        <input type="hidden" name="assignmentId" value={assignmentId} />
                        <input type="hidden" name="grade" value={gradeInput} />
                        <input type="hidden" name="feedback" value={feedbackInput} />
                        <button
                            type="submit"
                            disabled={isPending}
                            className={`flex-1 md:flex-none text-white px-4 py-2.5 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest shadow-lg disabled:opacity-50 flex items-center justify-center gap-1.5 min-w-[78px] ${
                                isDraftUnmodified
                                    ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20'
                                    : 'bg-primary hover:bg-blue-600 shadow-primary/20'
                            }`}
                        >
                            {isGradePending ? (
                                <>
                                    <span className="inline-block animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent" />
                                    <span>...</span>
                                </>
                            ) : isDraftUnmodified ? (
                                <>
                                    <Check size={12} /> Setujui
                                </>
                            ) : (
                                'Simpan'
                            )}
                        </button>
                        {currentGrade !== undefined && currentGrade !== null && (
                            <button
                                type="button"
                                disabled={isPending}
                                onClick={handleCancel}
                                className="p-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors disabled:opacity-50"
                                title="Batal"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </form>

                    {/* Form KEMBALIKAN */}
                    <form action={returnFormAction} className="flex items-center">
                        <input type="hidden" name="feedback" value={feedbackInput} />
                        <button
                            type="submit"
                            disabled={isPending}
                            title="Kembalikan ke Siswa"
                            className="flex items-center gap-2 p-2.5 text-orange-500 hover:bg-orange-50 dark:hover:bg-orange-500/10 rounded-xl transition-all disabled:opacity-50"
                        >
                            {isReturnPending ? (
                                <Loader2 className="animate-spin" size={16} />
                            ) : (
                                <RotateCcw size={16} />
                            )}
                        </button>
                    </form>
                </div>
            </div>

            {retryMessage && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-bold">{retryMessage}</p>
            )}
            {gradeState.message && !gradeState.success && (
                <p className="text-xs text-red-500 font-bold">{gradeState.message}</p>
            )}
            {returnState?.message && !returnState.success && (
                <div className="fixed bottom-4 right-4 bg-red-50 text-red-600 p-4 rounded-xl border border-red-100 shadow-lg text-xs font-bold">
                    {returnState.message}
                </div>
            )}
        </div>
    );
}
