'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { parseRubricDocument, saveAssignmentRubric } from '@/actions/ai-grading';
import {
    normalizeRubricTo100,
    type RubricCriterion,
    type RubricLevel,
    type RubricSubCriterion,
} from '@/lib/ai/schemas';
import { AiApiKeyGuide } from './AiApiKeyGuide';
import {
    Sparkles,
    Upload,
    Plus,
    Trash2,
    X,
    Loader2,
    CheckCircle2,
    AlertCircle,
    AlertTriangle,
    Settings,
    Scale,
    HelpCircle,
    FileText,
    ChevronDown,
    ChevronUp,
    Layers,
} from 'lucide-react';

interface RubricEditorProps {
    assignmentId: string;
    assignmentTitle: string;
    initialEnabled: boolean;
    initialCriteria: RubricCriterion[];
    initialSourceName?: string | null;
    initialGradingNotes?: string | null;
    initialSimilarityThreshold?: number;
    hasActiveAiKey: boolean;
    aiProviderLabel?: string | null;
}

export function RubricEditor({
    assignmentId,
    assignmentTitle,
    initialEnabled,
    initialCriteria,
    initialSourceName,
    initialGradingNotes,
    initialSimilarityThreshold = 80,
    hasActiveAiKey,
    aiProviderLabel,
}: RubricEditorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [showGuide, setShowGuide] = useState(false);

    const [enabled, setEnabled] = useState(initialEnabled);
    const [criteria, setCriteria] = useState<RubricCriterion[]>(
        initialCriteria.length > 0 ? initialCriteria : []
    );
    const [sourceName, setSourceName] = useState<string>(initialSourceName || '');
    const [gradingNotes, setGradingNotes] = useState<string>(initialGradingNotes || '');
    const [threshold, setThreshold] = useState<number>(initialSimilarityThreshold || 80);
    const [pasteText, setPasteText] = useState<string>('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);

    const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
    const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
    const [isParsing, startParse] = useTransition();
    const [isSaving, startSave] = useTransition();

    const totalScore = Math.round(criteria.reduce((sum, c) => sum + (Number(c.maxScore) || 0), 0) * 10) / 10;
    const flatHighWeightCount = criteria.filter(
        (c) =>
            c.maxScore >= 15 &&
            (!c.subCriteria || c.subCriteria.length === 0) &&
            (!c.levels || c.levels.length === 0)
    ).length;

    const round1 = (n: number) => Math.round(n * 10) / 10;

    const makeShortId = (prefix: string) => `${prefix}_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 4)}`;

    const toggleExpanded = (id: string) => {
        setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const handleAddCriterion = () => {
        const nextId = makeShortId('k');
        setCriteria((prev) => [
            ...prev,
            {
                id: nextId,
                title: '',
                description: '',
                keyPoints: '',
                maxScore: 20,
                scoringMode: 'NUMERIC_SCORE',
                levels: [],
                subCriteria: [],
            },
        ]);
    };

    const handleUpdateCriterion = (idx: number, patch: Partial<RubricCriterion>) => {
        setCriteria((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
    };

    const handleRemoveCriterion = (idx: number) => {
        setCriteria((prev) => prev.filter((_, i) => i !== idx));
    };

    const syncParentFromSubs = (item: RubricCriterion, nextSubs: RubricSubCriterion[]): RubricCriterion => {
        const sum = round1(nextSubs.reduce((s, sub) => s + (Number(sub.maxScore) || 0), 0));
        const hasLevels = nextSubs.some((s) => (s.levels || []).length > 0);
        return {
            ...item,
            subCriteria: nextSubs,
            maxScore: nextSubs.length > 0 ? Math.max(1, sum) : item.maxScore,
            scoringMode: nextSubs.length > 0 ? (hasLevels ? 'ANALYTIC_LEVELS' : 'NUMERIC_SCORE') : (item.levels?.length ? 'ANALYTIC_LEVELS' : 'NUMERIC_SCORE'),
        };
    };

    const handleAddSubCriterion = (cIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const currentSubs = item.subCriteria || [];
                const nextSub: RubricSubCriterion = {
                    id: makeShortId(`${item.id}_a`),
                    title: '',
                    description: '',
                    keyPoints: '',
                    maxScore: currentSubs.length === 0 ? Math.max(1, item.maxScore) : 5,
                    levels: [
                        { id: makeShortId('lv'), label: 'Lengkap & tepat', criteria: '', score: currentSubs.length === 0 ? Math.max(1, item.maxScore) : 5 },
                        { id: makeShortId('lv'), label: 'Sebagian / kurang lengkap', criteria: '', score: Math.max(1, Math.round((currentSubs.length === 0 ? item.maxScore : 5) / 2)) },
                        { id: makeShortId('lv'), label: 'Tidak menjawab', criteria: 'Tidak menjawab atau tidak relevan', score: 0 },
                    ],
                };
                return syncParentFromSubs({ ...item, levels: [] }, [...currentSubs, nextSub]);
            })
        );
        const target = criteria[cIdx];
        if (target) setExpandedIds((prev) => ({ ...prev, [target.id]: true }));
    };

    const handleUpdateSubCriterion = (cIdx: number, sIdx: number, patch: Partial<RubricSubCriterion>) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextSubs = (item.subCriteria || []).map((s, j) => (j === sIdx ? { ...s, ...patch } : s));
                return syncParentFromSubs(item, nextSubs);
            })
        );
    };

    const handleRemoveSubCriterion = (cIdx: number, sIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextSubs = (item.subCriteria || []).filter((_, j) => j !== sIdx);
                return syncParentFromSubs(item, nextSubs);
            })
        );
    };

    const handleAddLevelToCriterion = (cIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const current = item.levels || [];
                const nextLevel: RubricLevel = {
                    id: makeShortId('lv'),
                    label: '',
                    criteria: '',
                    score: current.length === 0 ? item.maxScore : 0,
                };
                return {
                    ...item,
                    levels: [...current, nextLevel],
                    scoringMode: 'ANALYTIC_LEVELS',
                };
            })
        );
        const target = criteria[cIdx];
        if (target) setExpandedIds((prev) => ({ ...prev, [target.id]: true }));
    };

    const handleUpdateCriterionLevel = (cIdx: number, lIdx: number, patch: Partial<RubricLevel>) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextLevels = (item.levels || []).map((lv, j) => (j === lIdx ? { ...lv, ...patch } : lv));
                const maxLv = Math.max(...nextLevels.map((lv) => Number(lv.score) || 0), 0);
                return {
                    ...item,
                    levels: nextLevels,
                    maxScore: maxLv > item.maxScore ? maxLv : item.maxScore,
                };
            })
        );
    };

    const handleRemoveCriterionLevel = (cIdx: number, lIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextLevels = (item.levels || []).filter((_, j) => j !== lIdx);
                return {
                    ...item,
                    levels: nextLevels,
                    scoringMode: nextLevels.length > 0 ? 'ANALYTIC_LEVELS' : 'NUMERIC_SCORE',
                };
            })
        );
    };

    const handleAddLevelToSub = (cIdx: number, sIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextSubs = (item.subCriteria || []).map((sub, j) => {
                    if (j !== sIdx) return sub;
                    return {
                        ...sub,
                        levels: [
                            ...(sub.levels || []),
                            { id: makeShortId('lv'), label: '', criteria: '', score: 0 },
                        ],
                    };
                });
                return syncParentFromSubs(item, nextSubs);
            })
        );
    };

    const handleUpdateSubLevel = (cIdx: number, sIdx: number, lIdx: number, patch: Partial<RubricLevel>) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextSubs = (item.subCriteria || []).map((sub, j) => {
                    if (j !== sIdx) return sub;
                    const nextLevels = (sub.levels || []).map((lv, k) => (k === lIdx ? { ...lv, ...patch } : lv));
                    const maxLv = Math.max(...nextLevels.map((lv) => Number(lv.score) || 0), 0);
                    return {
                        ...sub,
                        levels: nextLevels,
                        maxScore: maxLv > sub.maxScore ? maxLv : sub.maxScore,
                    };
                });
                return syncParentFromSubs(item, nextSubs);
            })
        );
    };

    const handleRemoveSubLevel = (cIdx: number, sIdx: number, lIdx: number) => {
        setCriteria((prev) =>
            prev.map((item, i) => {
                if (i !== cIdx) return item;
                const nextSubs = (item.subCriteria || []).map((sub, j) => {
                    if (j !== sIdx) return sub;
                    return {
                        ...sub,
                        levels: (sub.levels || []).filter((_, k) => k !== lIdx),
                    };
                });
                return syncParentFromSubs(item, nextSubs);
            })
        );
    };

    const handleNormalize = () => {
        if (criteria.length === 0) return;
        setCriteria(normalizeRubricTo100(criteria));
    };

    const handleParse = () => {
        if (!selectedFile && !pasteText.trim()) {
            setMessage({ ok: false, text: 'Pilih file .docx/.pdf atau tempel teks rubrik & kunci jawaban terlebih dahulu.' });
            return;
        }
        setMessage(null);
        startParse(async () => {
            const fd = new FormData();
            fd.append('assignmentTitle', assignmentTitle);
            fd.append('rawText', pasteText);
            if (selectedFile) fd.append('file', selectedFile);

            const res = await parseRubricDocument(fd);
            if (res.success && res.criteria) {
                setCriteria(res.criteria);
                const firstAnalytic = res.criteria.find(
                    (c) => (c.subCriteria && c.subCriteria.length > 0) || (c.levels && c.levels.length > 0)
                );
                if (firstAnalytic) {
                    setExpandedIds({ [firstAnalytic.id]: true });
                }
                if (res.sourceName) setSourceName(res.sourceName);
                if (res.notes && !gradingNotes) setGradingNotes(res.notes);
                setEnabled(true);
                const subCount = res.criteria.reduce((s, c) => s + (c.subCriteria?.length || 0), 0);
                setMessage({
                    ok: true,
                    text:
                        subCount > 0
                            ? `Berhasil mengekstrak ${res.criteria.length} kriteria dengan ${subCount} sub-aspek berjenjang! Periksa lalu klik Simpan.`
                            : res.message || 'Rubrik & Kunci Jawaban berhasil diekstrak! Periksa lalu klik Simpan.',
                });
            } else {
                setMessage({ ok: false, text: res.message || 'Gagal membaca dokumen.' });
            }
        });
    };

    const handleSave = () => {
        setMessage(null);
        startSave(async () => {
            const res = await saveAssignmentRubric({
                assignmentId,
                aiReviewEnabled: enabled,
                criteria,
                sourceName: sourceName || null,
                gradingNotes,
                similarityThreshold: threshold,
            });
            setMessage({ ok: res.success, text: res.message });
            if (res.success) {
                setTimeout(() => setIsOpen(false), 700);
            }
        });
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setIsOpen(true)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all border ${
                    initialEnabled && initialCriteria.length > 0
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700 hover:bg-indigo-100'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
            >
                <Sparkles size={15} className={initialEnabled ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'} />
                {initialEnabled && initialCriteria.length > 0
                    ? `Rubrik & Asisten AI Aktif (${initialCriteria.length} Kriteria)`
                    : 'Atur Rubrik & Asisten Penilaian AI'}
            </button>

            {isOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 overflow-y-auto"
                    onClick={() => setIsOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="p-5 bg-gradient-to-r from-indigo-600 to-blue-600 text-white flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                                    <Sparkles size={18} />
                                </div>
                                <div>
                                    <h3 className="font-black text-sm md:text-base tracking-tight">Rubrik &amp; Kunci Jawaban — Asisten Penilaian AI</h3>
                                    <p className="text-xs text-white/80 font-medium truncate max-w-[260px] md:max-w-lg">
                                        {assignmentTitle}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="p-2 rounded-xl hover:bg-white/20 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="flex-1 overflow-y-auto p-5 md:p-6 space-y-5">
                            {/* Missing API Key Banner */}
                            {!hasActiveAiKey && (
                                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                                        <AlertCircle size={16} className="shrink-0 mt-0.5" />
                                        <div>
                                            <p className="font-black">API Key AI Anda belum aktif</p>
                                            <p className="mt-0.5">
                                                Tambahkan API Key Anda terlebih dahulu agar ekstraksi rubrik &amp; kunci jawaban serta Asisten Penilaian AI dapat berjalan. (Deteksi kemiripan &gt; 80% tetap berjalan tanpa API Key.)
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => setShowGuide((v) => !v)}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-700 text-amber-700 dark:text-amber-300 text-[11px] font-black"
                                        >
                                            <HelpCircle size={13} /> Panduan
                                        </button>
                                        <Link
                                            href="/teacher/settings/ai"
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-600 text-white text-[11px] font-black hover:bg-amber-700"
                                        >
                                            <Settings size={13} /> Asisten Penilaian AI
                                        </Link>
                                    </div>
                                </div>
                            )}

                            {showGuide && (
                                <AiApiKeyGuide compact onClose={() => setShowGuide(false)} />
                            )}

                            {/* Enable & Threshold */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <label className="md:col-span-2 flex items-center gap-3 p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={enabled}
                                        onChange={(e) => setEnabled(e.target.checked)}
                                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <div>
                                        <span className="text-sm font-black text-slate-800 dark:text-white block">
                                            Aktifkan Asisten Penilaian AI
                                        </span>
                                        <span className="text-xs text-slate-500 dark:text-slate-400 block">
                                            {hasActiveAiKey
                                                ? `Menggunakan ${aiProviderLabel || 'API Key Anda'}. Nilai tidak akan langsung tampil ke siswa sebelum Anda meninjau dan menyetujuinya.`
                                                : 'Aktifkan setelah mengisi API Key di menu Asisten Penilaian AI. Penilaian akhir tetap ditentukan sepenuhnya oleh Anda.'}
                                        </span>
                                    </div>
                                </label>
                                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">
                                        Ambang Kemiripan (%)
                                    </label>
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            min={50}
                                            max={100}
                                            value={threshold}
                                            onChange={(e) => setThreshold(Number(e.target.value) || 80)}
                                            className="w-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2 text-sm font-black text-slate-800 dark:text-white"
                                        />
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                            Tandai jika mirip ≥ {threshold}%
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Parse Once Upload Box */}
                            <div className="p-4 md:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-indigo-200 dark:border-indigo-800 space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div>
                                        <h4 className="font-black text-sm text-slate-800 dark:text-white flex items-center gap-2">
                                            <Upload size={15} className="text-indigo-600 dark:text-indigo-400" />
                                            Ekstrak Rubrik &amp; Kunci Jawaban Otomatis (1x Baca)
                                        </h4>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            Unggah file <strong>.docx</strong> atau <strong>.pdf</strong> (maks 4 MB, mendukung &gt; 10 halaman PDF teks) atau tempel teks rubrik/kunci jawaban.
                                        </p>
                                    </div>
                                    {sourceName && (
                                        <span className="inline-flex items-center gap-1.5 text-[10px] font-black px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                            <FileText size={12} /> {sourceName}
                                        </span>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div>
                                        <input
                                            type="file"
                                            accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                                            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                                            className="block w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-[11px] file:font-black file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 file:cursor-pointer"
                                        />
                                        {selectedFile && (
                                            <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 mt-1 truncate">
                                                Dipilih: {selectedFile.name}
                                            </p>
                                        )}
                                    </div>
                                    <textarea
                                        value={pasteText}
                                        onChange={(e) => setPasteText(e.target.value)}
                                        rows={2}
                                        placeholder="Atau tempel teks rubrik / kunci jawaban singkat di sini..."
                                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-500"
                                    />
                                </div>

                                <button
                                    type="button"
                                    onClick={handleParse}
                                    disabled={isParsing || !hasActiveAiKey || (!selectedFile && !pasteText.trim())}
                                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider disabled:opacity-50 transition-all"
                                >
                                    {isParsing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                    {isParsing ? 'Membaca Dokumen...' : 'Baca & Susun Kriteria'}
                                </button>
                            </div>

                            {/* Editable Criteria List */}
                            <div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <h4 className="font-black text-sm text-slate-800 dark:text-white">
                                            Daftar Kriteria Penilaian ({criteria.length})
                                        </h4>
                                        <span
                                            className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                                                totalScore === 100
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-800'
                                                    : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-800'
                                            }`}
                                        >
                                            Total Bobot: {totalScore} / 100
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {criteria.length > 0 && totalScore !== 100 && (
                                            <button
                                                type="button"
                                                onClick={handleNormalize}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-black"
                                            >
                                                <Scale size={12} /> Skala ke 100
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleAddCriterion}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-black"
                                        >
                                            <Plus size={13} /> Tambah Kriteria
                                        </button>
                                    </div>
                                </div>

                                {flatHighWeightCount > 0 && (
                                    <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                                        <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                                        <p>
                                            <strong>{flatHighWeightCount} kriteria berbobot besar (≥ 15 poin)</strong> belum memiliki rincian sub-aspek atau jenjang skor parsial. Tambahkan rincian di tombol <strong>&quot;Rincian Skor&quot;</strong> agar AI tidak menilai secara kaku (benar/salah).
                                        </p>
                                    </div>
                                )}

                                {criteria.length === 0 ? (
                                    <div className="p-6 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400">
                                        Belum ada kriteria. Unggah file rubrik &amp; kunci jawaban di atas atau klik &quot;Tambah Kriteria&quot; untuk membuat manual.
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {criteria.map((item, idx) => {
                                            const subs = item.subCriteria || [];
                                            const critLevels = item.levels || [];
                                            const isExpanded = Boolean(expandedIds[item.id]);
                                            const isAnalytic = subs.length > 0 || critLevels.length > 0;
                                            const totalSubLevels = subs.reduce((s, sub) => s + (sub.levels?.length || 0), 0);

                                            return (
                                                <div
                                                    key={item.id}
                                                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5"
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[11px] font-black text-slate-400 w-6 shrink-0">#{idx + 1}</span>
                                                        <input
                                                            type="text"
                                                            value={item.title}
                                                            onChange={(e) => handleUpdateCriterion(idx, { title: e.target.value })}
                                                            placeholder="Nama aspek / nomor soal (mis. Soal 1: Pengertian Algoritma)"
                                                            className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                                                        />
                                                        <div className="flex items-center gap-1 shrink-0" title={subs.length > 0 ? 'Otomatis dihitung dari jumlah skor sub-aspek' : undefined}>
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                max={100}
                                                                step="0.5"
                                                                value={item.maxScore}
                                                                readOnly={subs.length > 0}
                                                                onChange={(e) =>
                                                                    handleUpdateCriterion(idx, { maxScore: Math.max(1, Number(e.target.value) || 1) })
                                                                }
                                                                className={`w-16 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-2 text-xs font-black text-center ${
                                                                    subs.length > 0
                                                                        ? 'text-emerald-600 dark:text-emerald-400 cursor-not-allowed opacity-85'
                                                                        : 'text-indigo-600 dark:text-indigo-400'
                                                                }`}
                                                            />
                                                            <span className="text-[10px] font-bold text-slate-400">poin</span>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveCriterion(idx)}
                                                            className="p-2 text-slate-400 hover:text-red-500 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pl-0 md:pl-8">
                                                        <input
                                                            type="text"
                                                            value={item.description}
                                                            onChange={(e) => handleUpdateCriterion(idx, { description: e.target.value })}
                                                            placeholder="Indikator penilaian (mis. Menjelaskan definisi & ciri utama)"
                                                            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 outline-none focus:border-indigo-500"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={item.keyPoints}
                                                            onChange={(e) => handleUpdateCriterion(idx, { keyPoints: e.target.value })}
                                                            placeholder="Kunci jawaban / konsep inti yang wajib ada"
                                                            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 outline-none focus:border-indigo-500"
                                                        />
                                                    </div>

                                                    {/* Analytic toggle bar */}
                                                    <div className="flex flex-wrap items-center justify-between gap-2 pl-0 md:pl-8 pt-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            {isAnalytic ? (
                                                                <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-800">
                                                                    <Layers size={11} />
                                                                    {subs.length > 0
                                                                        ? `${subs.length} Sub-Aspek${totalSubLevels > 0 ? ` • ${totalSubLevels} Jenjang` : ''}`
                                                                        : `${critLevels.length} Jenjang Skor`}
                                                                </span>
                                                            ) : item.maxScore >= 15 ? (
                                                                <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-800">
                                                                    <AlertTriangle size={10} /> Belum ada rincian skor parsial
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleExpanded(item.id)}
                                                            className="inline-flex items-center gap-1 text-[11px] font-black text-indigo-600 dark:text-indigo-400 hover:underline"
                                                        >
                                                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                                            {isExpanded ? 'Sembunyikan Rincian Skor' : 'Rincian Sub-Aspek & Jenjang'}
                                                        </button>
                                                    </div>

                                                    {/* Expanded Analytic Editor */}
                                                    {isExpanded && (
                                                        <div className="ml-0 md:ml-8 mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3">
                                                            {subs.length === 0 && (
                                                                <div className="space-y-2">
                                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                                                                            Jenjang Skor Langsung ({critLevels.length})
                                                                        </span>
                                                                        <div className="flex items-center gap-1.5">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleAddLevelToCriterion(idx)}
                                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-700 dark:text-slate-200 hover:border-indigo-400"
                                                                            >
                                                                                <Plus size={11} /> Tambah Jenjang
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleAddSubCriterion(idx)}
                                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-black hover:bg-indigo-700"
                                                                            >
                                                                                <Plus size={11} /> Tambah Sub-Aspek
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                    {critLevels.length > 0 && (
                                                                        <div className="space-y-1.5">
                                                                            {critLevels.map((lv, lIdx) => (
                                                                                <div key={lv.id} className="grid grid-cols-12 gap-1.5 items-center">
                                                                                    <input
                                                                                        type="number"
                                                                                        min={0}
                                                                                        max={100}
                                                                                        step="0.5"
                                                                                        value={lv.score}
                                                                                        onChange={(e) => handleUpdateCriterionLevel(idx, lIdx, { score: Math.max(0, Number(e.target.value) || 0) })}
                                                                                        className="col-span-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-black text-center text-indigo-600 dark:text-indigo-400"
                                                                                        placeholder="Skor"
                                                                                    />
                                                                                    <input
                                                                                        type="text"
                                                                                        value={lv.label}
                                                                                        onChange={(e) => handleUpdateCriterionLevel(idx, lIdx, { label: e.target.value })}
                                                                                        className="col-span-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                                                                                        placeholder="Label (mis. Lengkap)"
                                                                                    />
                                                                                    <input
                                                                                        type="text"
                                                                                        value={lv.criteria}
                                                                                        onChange={(e) => handleUpdateCriterionLevel(idx, lIdx, { criteria: e.target.value })}
                                                                                        className="col-span-6 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300"
                                                                                        placeholder="Deskripsi syarat untuk mendapat skor ini"
                                                                                    />
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => handleRemoveCriterionLevel(idx, lIdx)}
                                                                                        className="col-span-1 flex justify-center text-slate-400 hover:text-red-500"
                                                                                    >
                                                                                        <Trash2 size={12} />
                                                                                    </button>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                    {critLevels.length === 0 && (
                                                                        <p className="text-[11px] text-slate-400 italic">
                                                                            Belum ada sub-aspek atau jenjang skor. Tambahkan sub-aspek jika 1 soal menilai beberapa aspek terpisah (seperti Pengertian + Contoh + Alasan).
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {subs.length > 0 && (
                                                                <div className="space-y-2.5">
                                                                    <div className="flex items-center justify-between gap-2">
                                                                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
                                                                            Sub-Aspek Penilaian ({subs.length}) • Total Maks: {item.maxScore}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleAddSubCriterion(idx)}
                                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-black hover:bg-indigo-700"
                                                                        >
                                                                            <Plus size={11} /> Tambah Sub-Aspek
                                                                        </button>
                                                                    </div>

                                                                    {subs.map((sub, sIdx) => (
                                                                        <div
                                                                            key={sub.id}
                                                                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2"
                                                                        >
                                                                            <div className="flex items-center gap-2">
                                                                                <input
                                                                                    type="text"
                                                                                    value={sub.title}
                                                                                    onChange={(e) => handleUpdateSubCriterion(idx, sIdx, { title: e.target.value })}
                                                                                    placeholder="Nama sub-aspek (mis. Contoh pekerjaan)"
                                                                                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                                                                                />
                                                                                <input
                                                                                    type="number"
                                                                                    min={0.5}
                                                                                    max={100}
                                                                                    step="0.5"
                                                                                    value={sub.maxScore}
                                                                                    onChange={(e) => handleUpdateSubCriterion(idx, sIdx, { maxScore: Math.max(0.5, Number(e.target.value) || 0.5) })}
                                                                                    className="w-14 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px] font-black text-center text-indigo-600 dark:text-indigo-400"
                                                                                />
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleRemoveSubCriterion(idx, sIdx)}
                                                                                    className="p-1.5 text-slate-400 hover:text-red-500"
                                                                                >
                                                                                    <Trash2 size={13} />
                                                                                </button>
                                                                            </div>

                                                                            <div className="space-y-1">
                                                                                {(sub.levels || []).map((lv, lIdx) => (
                                                                                    <div key={lv.id} className="grid grid-cols-12 gap-1.5 items-center">
                                                                                        <input
                                                                                            type="number"
                                                                                            min={0}
                                                                                            max={100}
                                                                                            step="0.5"
                                                                                            value={lv.score}
                                                                                            onChange={(e) => handleUpdateSubLevel(idx, sIdx, lIdx, { score: Math.max(0, Number(e.target.value) || 0) })}
                                                                                            className="col-span-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-1 text-[10px] font-black text-center text-indigo-600 dark:text-indigo-400"
                                                                                            placeholder="Skor"
                                                                                        />
                                                                                        <input
                                                                                            type="text"
                                                                                            value={lv.label}
                                                                                            onChange={(e) => handleUpdateSubLevel(idx, sIdx, lIdx, { label: e.target.value })}
                                                                                            className="col-span-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-700 dark:text-slate-200"
                                                                                            placeholder="Label"
                                                                                        />
                                                                                        <input
                                                                                            type="text"
                                                                                            value={lv.criteria}
                                                                                            onChange={(e) => handleUpdateSubLevel(idx, sIdx, lIdx, { criteria: e.target.value })}
                                                                                            className="col-span-6 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[10px] text-slate-600 dark:text-slate-300"
                                                                                            placeholder="Kriteria untuk skor ini"
                                                                                        />
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => handleRemoveSubLevel(idx, sIdx, lIdx)}
                                                                                            className="col-span-1 flex justify-center text-slate-400 hover:text-red-500"
                                                                                        >
                                                                                            <Trash2 size={11} />
                                                                                        </button>
                                                                                    </div>
                                                                                ))}
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleAddLevelToSub(idx, sIdx)}
                                                                                    className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline pt-0.5"
                                                                                >
                                                                                    <Plus size={10} /> Tambah jenjang skor
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Extra Grading Notes */}
                            <div className="space-y-1.5">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                                    Catatan Konteks Tambahan untuk AI (Opsional)
                                </label>
                                <textarea
                                    value={gradingNotes}
                                    onChange={(e) => setGradingNotes(e.target.value)}
                                    rows={2}
                                    placeholder="Mis. Terima jawaban yang menggunakan bahasa sendiri selama konsep benar; abaikan kesalahan ejaan minor..."
                                    className="w-full bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-500"
                                />
                            </div>

                            {message && (
                                <div
                                    className={`p-3.5 rounded-2xl text-xs font-bold flex items-start gap-2 border ${
                                        message.ok
                                            ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                                    }`}
                                >
                                    {message.ok ? <CheckCircle2 size={15} className="shrink-0 mt-0.5" /> : <AlertCircle size={15} className="shrink-0 mt-0.5" />}
                                    <span>{message.text}</span>
                                </div>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="p-4 md:p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-end gap-3 shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-black uppercase tracking-widest hover:bg-white dark:hover:bg-slate-800"
                            >
                                Tutup
                            </button>
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={isSaving}
                                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-widest shadow-lg shadow-indigo-500/20 disabled:opacity-50"
                            >
                                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                {isSaving ? 'Menyimpan...' : 'Simpan Rubrik'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
