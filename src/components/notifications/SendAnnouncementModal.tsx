'use client';

import { useState, useTransition } from 'react';
import { Megaphone, X, Send, CheckCircle2, AlertCircle, Users, Loader2 } from 'lucide-react';
import { sendAnnouncement } from '@/actions/notifications';

interface SendAnnouncementButtonProps {
    classes: { id: string; name: string }[];
    role: 'ADMIN' | 'TEACHER';
}

export function SendAnnouncementButton({ classes, role }: SendAnnouncementButtonProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [title, setTitle] = useState('');
    const [message, setMessage] = useState('');
    const [selectedClassIds, setSelectedClassIds] = useState<string[]>(
        classes.length === 1 ? [classes[0].id] : []
    );
    const [sendToAllStudents, setSendToAllStudents] = useState(false);
    const [feedback, setFeedback] = useState<{ success: boolean; text: string } | null>(null);
    const [isPending, startTransition] = useTransition();

    const toggleClass = (id: string) => {
        setSelectedClassIds((prev) =>
            prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
        );
    };

    const selectAllClasses = () => {
        if (selectedClassIds.length === classes.length) {
            setSelectedClassIds([]);
        } else {
            setSelectedClassIds(classes.map((c) => c.id));
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setFeedback(null);

        startTransition(async () => {
            const res = await sendAnnouncement({
                title,
                message,
                classIds: selectedClassIds,
                sendToAllStudents: role === 'ADMIN' && sendToAllStudents,
            });

            setFeedback({ success: res.success, text: res.message });
            if (res.success) {
                setTitle('');
                setMessage('');
                setTimeout(() => {
                    setIsOpen(false);
                    setFeedback(null);
                }, 1600);
            }
        });
    };

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setFeedback(null);
                    setIsOpen(true);
                }}
                className="inline-flex items-center gap-2 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-blue-500/20 transition-all active:scale-[0.98]"
            >
                <Megaphone size={16} />
                Buat Pengumuman
            </button>

            {isOpen && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl w-full max-w-lg border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-sky-500/10 to-blue-600/5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-sky-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20">
                                    <Megaphone size={20} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-800 dark:text-white">
                                        Kirim Pengumuman ke Siswa
                                    </h3>
                                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                        Terkirim langsung ke Lonceng Web & Push Perangkat Siswa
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

                        <form onSubmit={handleSubmit} className="p-6 space-y-4">
                            {/* Target Penerima */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                        <Users size={12} />
                                        Kelas Tujuan
                                    </label>
                                    {classes.length > 1 && !(role === 'ADMIN' && sendToAllStudents) && (
                                        <button
                                            type="button"
                                            onClick={selectAllClasses}
                                            className="text-[11px] font-bold text-primary hover:underline"
                                        >
                                            {selectedClassIds.length === classes.length ? 'Batalkan Semua' : 'Pilih Semua Kelas'}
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
                                        {classes.length === 0 ? (
                                            <p className="text-xs text-slate-400">Tidak ada kelas tersedia.</p>
                                        ) : (
                                            classes.map((cls) => {
                                                const active = selectedClassIds.includes(cls.id);
                                                return (
                                                    <button
                                                        key={cls.id}
                                                        type="button"
                                                        onClick={() => toggleClass(cls.id)}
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

                            {/* Judul */}
                            <div className="space-y-1.5">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                    Judul Pengumuman
                                </label>
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Contoh: Pengingat Pengumpulan Tugas Praktikum"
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
                                    placeholder="Tulis informasi atau pengingat untuk siswa di sini..."
                                    required
                                    rows={4}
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

                            <div className="flex gap-3 pt-2">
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
                    </div>
                </div>
            )}
        </>
    );
}
