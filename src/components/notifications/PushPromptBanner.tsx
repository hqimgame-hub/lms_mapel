'use client';

import { useState, useEffect } from 'react';
import { BellRing, X, Loader2 } from 'lucide-react';
import { isPushSupported, getActivePushSubscription, enableWebPush } from '@/lib/push-client';

const DISMISS_KEY = 'lms_push_prompt_dismissed_v1';

export function PushPromptBanner() {
    const [visible, setVisible] = useState(false);
    const [loading, setLoading] = useState(false);
    const [statusMsg, setStatusMsg] = useState<string | null>(null);

    useEffect(() => {
        if (!isPushSupported()) return;
        if (typeof Notification === 'undefined') return;
        if (Notification.permission === 'denied') return;
        if (localStorage.getItem(DISMISS_KEY) === '1') return;

        getActivePushSubscription().then((sub) => {
            if (!sub && Notification.permission === 'default') {
                setVisible(true);
            }
        });
    }, []);

    if (!visible) return null;

    const handleEnable = async () => {
        setLoading(true);
        setStatusMsg(null);
        try {
            const res = await enableWebPush();
            if (res.success) {
                setVisible(false);
            } else {
                setStatusMsg(res.message);
            }
        } finally {
            setLoading(false);
        }
    };

    const handleDismiss = () => {
        localStorage.setItem(DISMISS_KEY, '1');
        setVisible(false);
    };

    return (
        <div className="p-4 sm:p-5 rounded-[1.5rem] bg-gradient-to-r from-blue-50 via-indigo-50/70 to-sky-50 dark:from-blue-500/10 dark:via-indigo-500/10 dark:to-sky-500/10 border border-blue-200/70 dark:border-blue-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-primary text-white flex items-center justify-center flex-shrink-0 shadow-md shadow-primary/20">
                    <BellRing size={20} />
                </div>
                <div>
                    <h3 className="text-sm font-black text-slate-800 dark:text-white">
                        Aktifkan Pengingat Tugas di Perangkat Ini?
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5 leading-relaxed">
                        Dapatkan notifikasi langsung saat ada tugas baru, nilai keluar, pengumuman guru, atau pengingat tenggat H-1 meskipun website ditutup.
                    </p>
                    {statusMsg && (
                        <p className="text-[11px] font-bold text-red-600 dark:text-red-400 mt-1">{statusMsg}</p>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
                <button
                    type="button"
                    onClick={handleEnable}
                    disabled={loading}
                    className="px-4 py-2.5 rounded-xl bg-primary hover:bg-blue-600 text-white text-xs font-black uppercase tracking-wider shadow-md shadow-primary/20 transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                    {loading && <Loader2 size={14} className="animate-spin" />}
                    Aktifkan
                </button>
                <button
                    type="button"
                    onClick={handleDismiss}
                    className="p-2.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-white/70 dark:hover:bg-slate-800 transition-colors"
                    title="Nanti saja"
                >
                    <X size={16} />
                </button>
            </div>
        </div>
    );
}
