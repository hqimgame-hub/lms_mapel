'use client';

import { useState, useTransition, useEffect, useMemo } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import {
    Megaphone,
    X,
    Send,
    CheckCircle2,
    AlertCircle,
    Users,
    User,
    ClipboardList,
    Loader2,
    Search,
    History,
    Trash2,
    Eye,
} from 'lucide-react';
import {
    sendAnnouncement,
    getAnnouncementContext,
    getMySentAnnouncements,
    recallAnnouncement,
    type AnnouncementContextDTO,
    type SentAnnouncementDTO,
} from '@/actions/notifications';

interface PresetStudent {
    id: string;
    name: string;
    nisn: string;
    className?: string;
}

interface PresetAssignment {
    id: string;
    title: string;
    className?: string;
    unsubmittedCount?: number;
    students?: { id: string; name: string; nisn: string }[];
}

interface SendAnnouncementButtonProps {
    classes?: { id: string; name: string }[];
    role: 'ADMIN' | 'TEACHER';
    defaultMode?: 'CLASS' | 'STUDENTS' | 'ASSIGNMENT';
    presetStudent?: PresetStudent;
    presetAssignment?: PresetAssignment;
    buttonLabel?: string;
    triggerVariant?: 'primary' | 'compact' | 'icon';
}

export function SendAnnouncementButton({
    classes = [],
    role,
    defaultMode,
    presetStudent,
    presetAssignment,
    buttonLabel,
    triggerVariant = 'primary',
}: SendAnnouncementButtonProps) {
    const initialMode: 'CLASS' | 'STUDENTS' | 'ASSIGNMENT' =
        defaultMode ?? (presetAssignment ? 'ASSIGNMENT' : presetStudent ? 'STUDENTS' : 'CLASS');

    const [isOpen, setIsOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<'COMPOSE' | 'HISTORY'>('COMPOSE');
    const [targetMode, setTargetMode] = useState<'CLASS' | 'STUDENTS' | 'ASSIGNMENT'>(initialMode);

    const [title, setTitle] = useState('');
    const [message, setMessage] = useState('');

    // Target: CLASS
    const [selectedClassIds, setSelectedClassIds] = useState<string[]>(
        classes.length === 1 ? [classes[0].id] : []
    );
    const [sendToAllStudents, setSendToAllStudents] = useState(false);

    // Target: STUDENTS
    const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>(
        presetStudent ? [presetStudent.id] : []
    );
    const [studentClassFilter, setStudentClassFilter] = useState<string>('');
    const [studentSearch, setStudentSearch] = useState('');

    // Target: ASSIGNMENT
    const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
        presetAssignment?.id || ''
    );
    const [assignmentAudience, setAssignmentAudience] = useState<'ALL' | 'UNSUBMITTED' | 'SELECTED'>(
        presetAssignment ? 'UNSUBMITTED' : 'ALL'
    );
    const [assignmentStudentIds, setAssignmentStudentIds] = useState<string[]>([]);

    // Context & History
    const [context, setContext] = useState<AnnouncementContextDTO | null>(null);
    const [contextLoading, setContextLoading] = useState(false);
    const [history, setHistory] = useState<SentAnnouncementDTO[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [recallingKey, setRecallingKey] = useState<string | null>(null);

    const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);
    const [isPending, startTransition] = useTransition();

    const loadContext = async () => {
        if (context) return;
        setContextLoading(true);
        try {
            const res = await getAnnouncementContext();
            setContext(res);
            if (!selectedAssignmentId && res.assignments[0]?.id) {
                setSelectedAssignmentId(res.assignments[0].id);
            }
            if (selectedClassIds.length === 0 && res.classes.length === 1) {
                setSelectedClassIds([res.classes[0].id]);
            }
        } finally {
            setContextLoading(false);
        }
    };

    const loadHistory = async () => {
        setHistoryLoading(true);
        try {
            const rows = await getMySentAnnouncements(15);
            setHistory(rows);
        } finally {
            setHistoryLoading(false);
        }
    };

    useEffect(() => {
        if (!isOpen) return;
        if (activeTab === 'COMPOSE' && !presetStudent && (!presetAssignment || assignmentAudience === 'SELECTED')) {
            loadContext();
        }
        if (activeTab === 'HISTORY') {
            loadHistory();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, activeTab, assignmentAudience]);

    const availableClasses = useMemo(() => context?.classes ?? classes, [context, classes]);
    const availableStudents = useMemo(() => context?.students ?? [], [context]);
    const availableAssignments = useMemo(() => context?.assignments ?? [], [context]);

    const filteredStudents = useMemo(() => {
        const q = studentSearch.trim().toLowerCase();
        return availableStudents.filter((s) => {
            if (studentClassFilter && s.classId !== studentClassFilter) return false;
            if (!q) return true;
            return s.name.toLowerCase().includes(q) || s.nisn.toLowerCase().includes(q);
        });
    }, [availableStudents, studentClassFilter, studentSearch]);

    const activeAssignmentObj = useMemo(() => {
        if (presetAssignment) return { id: presetAssignment.id, title: presetAssignment.title, classId: '', className: presetAssignment.className || '' };
        return availableAssignments.find((a) => a.id === selectedAssignmentId) || null;
    }, [presetAssignment, availableAssignments, selectedAssignmentId]);

    const assignmentStudentsList = useMemo(() => {
        if (presetAssignment?.students) return presetAssignment.students;
        if (!activeAssignmentObj?.classId) return [];
        return availableStudents.filter((s) => s.classId === activeAssignmentObj.classId);
    }, [presetAssignment, activeAssignmentObj, availableStudents]);

    const handleOpen = () => {
        setFeedback(null);
        setActiveTab('COMPOSE');
        setTargetMode(initialMode);
        if (presetStudent) setSelectedStudentIds([presetStudent.id]);
        if (presetAssignment) {
            setSelectedAssignmentId(presetAssignment.id);
            setAssignmentAudience('UNSUBMITTED');
        }
        setIsOpen(true);
    };

    const toggleId = (setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
        setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setFeedback(null);

        startTransition(async () => {
            const res = await sendAnnouncement({
                title,
                message,
                targetMode: role === 'ADMIN' && sendToAllStudents && targetMode === 'CLASS' ? 'ALL' : targetMode,
                classIds: selectedClassIds,
                studentIds:
                    targetMode === 'ASSIGNMENT'
                        ? assignmentStudentIds
                        : selectedStudentIds,
                assignmentId: selectedAssignmentId || undefined,
                assignmentAudience,
                sendToAllStudents: role === 'ADMIN' && sendToAllStudents,
            });

            setFeedback({ success: res.success, text: res.message });
            if (res.success) {
                setTitle('');
                setMessage('');
                setTimeout(() => {
                    setIsOpen(false);
                    setFeedback(null);
                }, 1500);
            }
        });
    };

    const handleRecall = async (batchKey: string) => {
        setRecallingKey(batchKey);
        try {
            const res = await recallAnnouncement(batchKey);
            if (res.success) {
                setHistory((prev) => prev.filter((h) => h.batchKey !== batchKey));
            }
            setFeedback({ success: res.success, text: res.message });
        } finally {
            setRecallingKey(null);
        }
    };

    return (
        <>
            {triggerVariant === 'icon' ? (
                <button
                    type="button"
                    onClick={handleOpen}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-bold hover:bg-sky-100 dark:hover:bg-sky-500/20 transition-all active:scale-95"
                    title="Kirim pengumuman/pesan ke siswa ini"
                >
                    <Megaphone size={13} />
                    <span className="hidden md:inline">{buttonLabel || 'Pesan'}</span>
                </button>
            ) : triggerVariant === 'compact' ? (
                <button
                    type="button"
                    onClick={handleOpen}
                    className="inline-flex items-center gap-2 bg-sky-50 dark:bg-sky-500/10 hover:bg-sky-100 dark:hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-500/30 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-[0.98]"
                >
                    <Megaphone size={15} />
                    {buttonLabel || 'Pengumuman Tugas'}
                </button>
            ) : (
                <button
                    type="button"
                    onClick={handleOpen}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-500/20 transition-all active:scale-[0.98]"
                >
                    <Megaphone size={16} />
                    {buttonLabel || 'Buat Pengumuman'}
                </button>
            )}

            {isOpen && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto">
                    <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl w-full max-w-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200 my-6">
                        {/* Header */}
                        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-sky-500/10 to-blue-600/5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-sky-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20">
                                    <Megaphone size={20} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-800 dark:text-white">
                                        {presetStudent
                                            ? `Pesan ke ${presetStudent.name}`
                                            : presetAssignment
                                                ? 'Pengumuman / Pengingat Tugas'
                                                : 'Pusat Pengumuman Siswa'}
                                    </h3>
                                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                        Terkirim ke Lonceng Web, Beranda Siswa & Push Perangkat
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                disabled={isPending}
                                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Tabs: Compose vs Sent History (hide tabs in locked preset if preferred, or always show!) */}
                        {!presetStudent && !presetAssignment && (
                            <div className="px-6 pt-4 flex gap-2 border-b border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFeedback(null);
                                        setActiveTab('COMPOSE');
                                    }}
                                    className={`pb-3 px-2 text-xs font-black uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 ${
                                        activeTab === 'COMPOSE'
                                            ? 'border-primary text-primary'
                                            : 'border-transparent text-slate-400 hover:text-slate-600'
                                    }`}
                                >
                                    <Send size={13} />
                                    Buat Baru
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setFeedback(null);
                                        setActiveTab('HISTORY');
                                    }}
                                    className={`pb-3 px-2 text-xs font-black uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 ${
                                        activeTab === 'HISTORY'
                                            ? 'border-primary text-primary'
                                            : 'border-transparent text-slate-400 hover:text-slate-600'
                                    }`}
                                >
                                    <History size={13} />
                                    Riwayat Terkirim
                                </button>
                            </div>
                        )}

                        {activeTab === 'COMPOSE' ? (
                            <form onSubmit={handleSubmit} className="p-6 space-y-4">
                                {/* Mode Selector (unless locked by preset) */}
                                {!presetStudent && !presetAssignment && (
                                    <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/70">
                                        {[
                                            { id: 'CLASS', label: 'Per Kelas', Icon: Users },
                                            { id: 'STUDENTS', label: 'Per Siswa', Icon: User },
                                            { id: 'ASSIGNMENT', label: 'Per Tugas', Icon: ClipboardList },
                                        ].map(({ id, label, Icon }) => (
                                            <button
                                                key={id}
                                                type="button"
                                                onClick={() => setTargetMode(id as 'CLASS' | 'STUDENTS' | 'ASSIGNMENT')}
                                                className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                                                    targetMode === id
                                                        ? 'bg-white dark:bg-slate-900 text-primary shadow-sm'
                                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                                                }`}
                                            >
                                                <Icon size={14} />
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* TARGET: PER KELAS */}
                                {targetMode === 'CLASS' && (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                                <Users size={12} />
                                                Kelas Tujuan
                                            </label>
                                            {availableClasses.length > 1 && !(role === 'ADMIN' && sendToAllStudents) && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setSelectedClassIds(
                                                            selectedClassIds.length === availableClasses.length
                                                                ? []
                                                                : availableClasses.map((c) => c.id)
                                                        )
                                                    }
                                                    className="text-[11px] font-bold text-primary hover:underline"
                                                >
                                                    {selectedClassIds.length === availableClasses.length
                                                        ? 'Batalkan Semua'
                                                        : 'Pilih Semua Kelas'}
                                                </button>
                                            )}
                                        </div>

                                        {role === 'ADMIN' && (
                                            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer pb-1">
                                                <input
                                                    type="checkbox"
                                                    checked={sendToAllStudents}
                                                    onChange={(e) => setSendToAllStudents(e.target.checked)}
                                                    className="rounded border-slate-300 text-primary focus:ring-primary"
                                                />
                                                Kirim ke seluruh siswa terdaftar
                                            </label>
                                        )}

                                        {!(role === 'ADMIN' && sendToAllStudents) && (
                                            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1">
                                                {availableClasses.length === 0 ? (
                                                    <p className="text-xs text-slate-400">Tidak ada kelas tersedia.</p>
                                                ) : (
                                                    availableClasses.map((cls) => {
                                                        const active = selectedClassIds.includes(cls.id);
                                                        return (
                                                            <button
                                                                key={cls.id}
                                                                type="button"
                                                                onClick={() => toggleId(setSelectedClassIds, cls.id)}
                                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                                                    active
                                                                        ? 'bg-primary text-white border-primary shadow-sm'
                                                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-primary/40'
                                                                }`}
                                                            >
                                                                {cls.name}
                                                            </button>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* TARGET: PER SISWA */}
                                {targetMode === 'STUDENTS' && (
                                    <div className="space-y-2.5">
                                        {presetStudent ? (
                                            <div className="p-3.5 rounded-2xl bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/20 flex items-center justify-between">
                                                <div>
                                                    <p className="text-xs font-black text-slate-800 dark:text-white">
                                                        {presetStudent.name}
                                                    </p>
                                                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                                        NISN: {presetStudent.nisn}
                                                        {presetStudent.className ? ` • Kelas ${presetStudent.className}` : ''}
                                                    </p>
                                                </div>
                                                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-sky-500 text-white">
                                                    Penerima Tunggal
                                                </span>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="flex items-center justify-between">
                                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                                        Pilih Siswa ({selectedStudentIds.length} terpilih)
                                                    </label>
                                                    {selectedStudentIds.length > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedStudentIds([])}
                                                            className="text-[11px] font-bold text-red-500 hover:underline"
                                                        >
                                                            Reset Pilihan
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                    <div className="relative">
                                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                                        <input
                                                            type="text"
                                                            value={studentSearch}
                                                            onChange={(e) => setStudentSearch(e.target.value)}
                                                            placeholder="Cari nama atau NISN..."
                                                            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-primary"
                                                        />
                                                    </div>
                                                    <select
                                                        value={studentClassFilter}
                                                        onChange={(e) => setStudentClassFilter(e.target.value)}
                                                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-primary"
                                                    >
                                                        <option value="">Semua Kelas</option>
                                                        {availableClasses.map((c) => (
                                                            <option key={c.id} value={c.id}>
                                                                {c.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>

                                                <div className="max-h-40 overflow-y-auto rounded-2xl border border-slate-100 dark:border-slate-800 divide-y divide-slate-50 dark:divide-slate-800">
                                                    {contextLoading ? (
                                                        <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                                                            <Loader2 size={14} className="animate-spin" /> Memuat daftar siswa...
                                                        </div>
                                                    ) : filteredStudents.length === 0 ? (
                                                        <div className="p-6 text-center text-xs text-slate-400">
                                                            Siswa tidak ditemukan.
                                                        </div>
                                                    ) : (
                                                        filteredStudents.slice(0, 80).map((stu) => {
                                                            const checked = selectedStudentIds.includes(stu.id);
                                                            return (
                                                                <label
                                                                    key={stu.id}
                                                                    className={`flex items-center justify-between px-3 py-2.5 cursor-pointer text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                                                                        checked ? 'bg-primary/5' : ''
                                                                    }`}
                                                                >
                                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={checked}
                                                                            onChange={() => toggleId(setSelectedStudentIds, stu.id)}
                                                                            className="rounded border-slate-300 text-primary focus:ring-primary"
                                                                        />
                                                                        <div className="truncate">
                                                                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                                                                {stu.name}
                                                                            </span>
                                                                            <span className="ml-2 font-mono text-[10px] text-slate-400">
                                                                                {stu.nisn}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded-md flex-shrink-0">
                                                                        {stu.className}
                                                                    </span>
                                                                </label>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* TARGET: PER TUGAS */}
                                {targetMode === 'ASSIGNMENT' && (
                                    <div className="space-y-3">
                                        {presetAssignment ? (
                                            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/20">
                                                <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">
                                                    Tugas Terkait {presetAssignment.className ? `• ${presetAssignment.className}` : ''}
                                                </p>
                                                <p className="text-sm font-black text-slate-800 dark:text-white mt-0.5">
                                                    {presetAssignment.title}
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="space-y-1.5">
                                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                                    Pilih Tugas
                                                </label>
                                                {contextLoading ? (
                                                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-400 flex items-center gap-2">
                                                        <Loader2 size={14} className="animate-spin" /> Memuat daftar tugas...
                                                    </div>
                                                ) : (
                                                    <select
                                                        value={selectedAssignmentId}
                                                        onChange={(e) => {
                                                            setSelectedAssignmentId(e.target.value);
                                                            setAssignmentStudentIds([]);
                                                        }}
                                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-primary"
                                                        required
                                                    >
                                                        {availableAssignments.length === 0 ? (
                                                            <option value="">Belum ada tugas aktif</option>
                                                        ) : (
                                                            availableAssignments.map((a) => (
                                                                <option key={a.id} value={a.id}>
                                                                    [{a.className} • {a.subjectName}] {a.title}
                                                                </option>
                                                            ))
                                                        )}
                                                    </select>
                                                )}
                                            </div>
                                        )}

                                        {/* Audiens pada Tugas */}
                                        <div className="space-y-1.5">
                                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                                Target Penerima pada Tugas Ini
                                            </label>
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                {[
                                                    {
                                                        key: 'UNSUBMITTED',
                                                        label:
                                                            presetAssignment?.unsubmittedCount !== undefined
                                                                ? `Belum Kumpul (${presetAssignment.unsubmittedCount})`
                                                                : 'Belum Mengumpulkan',
                                                    },
                                                    { key: 'ALL', label: 'Semua Siswa Kelas' },
                                                    { key: 'SELECTED', label: 'Pilih Siswa Tertentu' },
                                                ].map((opt) => (
                                                    <button
                                                        key={opt.key}
                                                        type="button"
                                                        onClick={() =>
                                                            setAssignmentAudience(opt.key as 'ALL' | 'UNSUBMITTED' | 'SELECTED')
                                                        }
                                                        className={`py-2 px-3 rounded-xl text-[11px] font-bold border transition-all ${
                                                            assignmentAudience === opt.key
                                                                ? 'bg-primary text-white border-primary shadow-sm'
                                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {assignmentAudience === 'SELECTED' && (
                                            <div className="max-h-36 overflow-y-auto rounded-2xl border border-slate-100 dark:border-slate-800 divide-y divide-slate-50 dark:divide-slate-800">
                                                {assignmentStudentsList.length === 0 ? (
                                                    <p className="p-4 text-center text-xs text-slate-400">
                                                        {contextLoading ? 'Memuat siswa...' : 'Tidak ada siswa di kelas tugas ini.'}
                                                    </p>
                                                ) : (
                                                    assignmentStudentsList.map((stu) => (
                                                        <label
                                                            key={stu.id}
                                                            className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={assignmentStudentIds.includes(stu.id)}
                                                                onChange={() => toggleId(setAssignmentStudentIds, stu.id)}
                                                                className="rounded border-slate-300 text-primary focus:ring-primary"
                                                            />
                                                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                                                {stu.name}
                                                            </span>
                                                            <span className="font-mono text-[10px] text-slate-400">
                                                                {stu.nisn}
                                                            </span>
                                                        </label>
                                                    ))
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Judul */}
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                        Judul Pengumuman
                                    </label>
                                    <input
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder={
                                            targetMode === 'ASSIGNMENT'
                                                ? 'Contoh: Harap segera kumpulkan sebelum jam 21.00'
                                                : 'Contoh: Pengingat Pengumpulan Tugas Praktikum'
                                        }
                                        required
                                        maxLength={120}
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm font-semibold text-slate-800 dark:text-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary"
                                    />
                                </div>

                                {/* Pesan */}
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                        Isi Pengumuman
                                    </label>
                                    <textarea
                                        value={message}
                                        onChange={(e) => setMessage(e.target.value)}
                                        placeholder="Tulis informasi, instruksi, atau pengingat untuk siswa di sini..."
                                        required
                                        rows={3}
                                        maxLength={600}
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary resize-none"
                                    />
                                </div>

                                {feedback && (
                                    <div
                                        className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
                                            feedback.success
                                                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20'
                                                : 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-500/20'
                                        }`}
                                    >
                                        {feedback.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                                        <span>{feedback.text}</span>
                                    </div>
                                )}

                                <div className="flex gap-3 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        disabled={isPending}
                                        className="flex-1 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black uppercase tracking-wider text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                                    >
                                        Batal
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isPending}
                                        className="flex-1 py-3 rounded-xl bg-primary hover:bg-blue-600 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-primary/20 flex items-center justify-center gap-2 disabled:opacity-50"
                                    >
                                        {isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                                        {isPending ? 'Mengirim...' : 'Kirim Sekarang'}
                                    </button>
                                </div>
                            </form>
                        ) : (
                            /* TAB RIWAYAT TERKIRIM */
                            <div className="p-6 space-y-4">
                                {feedback && (
                                    <div
                                        className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                                            feedback.success
                                                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                                : 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400'
                                        }`}
                                    >
                                        {feedback.success ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                                        <span>{feedback.text}</span>
                                    </div>
                                )}

                                {historyLoading ? (
                                    <div className="py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                                        <Loader2 size={16} className="animate-spin" /> Memuat riwayat pengumuman...
                                    </div>
                                ) : history.length === 0 ? (
                                    <div className="py-12 text-center text-slate-400 space-y-1">
                                        <History size={28} className="mx-auto opacity-30" />
                                        <p className="text-xs font-bold">Belum ada riwayat pengumuman terkirim</p>
                                    </div>
                                ) : (
                                    <div className="max-h-[380px] overflow-y-auto space-y-3 pr-1">
                                        {history.map((item) => (
                                            <div
                                                key={item.batchKey}
                                                className="p-4 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-black text-slate-800 dark:text-white">
                                                            {item.title}
                                                        </p>
                                                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                                                            {item.message}
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRecall(item.batchKey)}
                                                        disabled={recallingKey === item.batchKey}
                                                        className="px-2.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-100 text-[10px] font-black uppercase tracking-wider flex items-center gap-1 flex-shrink-0 disabled:opacity-50"
                                                        title="Tarik pengumuman dari kotak masuk siswa"
                                                    >
                                                        {recallingKey === item.batchKey ? (
                                                            <Loader2 size={12} className="animate-spin" />
                                                        ) : (
                                                            <Trash2 size={12} />
                                                        )}
                                                        Tarik
                                                    </button>
                                                </div>
                                                <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold pt-1">
                                                    <span>
                                                        {formatDistanceToNow(new Date(item.createdAt), {
                                                            addSuffix: true,
                                                            locale: idLocale,
                                                        })}
                                                    </span>
                                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                                                        <Eye size={11} />
                                                        Dibaca {item.readCount} / {item.totalRecipients} siswa
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
