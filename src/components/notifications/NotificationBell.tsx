'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import {
    Bell,
    CheckCheck,
    BookOpen,
    ClipboardList,
    Award,
    RotateCcw,
    Clock,
    Megaphone,
    FileQuestion,
    BellRing,
    BellOff,
    Send,
    Loader2,
    Info,
} from 'lucide-react';
import {
    getMyNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    sendTestPushNotification,
    type NotificationItemDTO,
} from '@/actions/notifications';
import {
    isPushSupported,
    getPushUnsupportedReason,
    getActivePushSubscription,
    enableWebPush,
    disableWebPush,
} from '@/lib/push-client';

function getNotificationStyle(type: string) {
    switch (type) {
        case 'ASSIGNMENT_NEW':
            return { Icon: ClipboardList, color: 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400' };
        case 'ASSIGNMENT_GRADED':
            return { Icon: Award, color: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' };
        case 'ASSIGNMENT_RETURNED':
            return { Icon: RotateCcw, color: 'bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-400' };
        case 'ASSIGNMENT_REMINDER':
        case 'EXAM_REMINDER':
            return { Icon: Clock, color: 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400' };
        case 'MATERIAL_NEW':
            return { Icon: BookOpen, color: 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' };
        case 'EXAM_NEW':
            return { Icon: FileQuestion, color: 'bg-purple-50 dark:bg-purple-500/15 text-purple-600 dark:text-purple-400' };
        default:
            return { Icon: Megaphone, color: 'bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400' };
    }
}

export function NotificationBell({
    initialNotifications,
    initialUnreadCount,
}: {
    initialNotifications: NotificationItemDTO[];
    initialUnreadCount: number;
}) {
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [items, setItems] = useState<NotificationItemDTO[]>(initialNotifications);
    const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount);
    const [filterMode, setFilterMode] = useState<'ALL' | 'UNREAD'>('ALL');
    const [isRefreshing, setIsRefreshing] = useState(false);

    const [pushSupported, setPushSupported] = useState(false);
    const [unsupportedReason, setUnsupportedReason] = useState('');
    const [pushEnabled, setPushEnabled] = useState(false);
    const [pushLoading, setPushLoading] = useState(false);
    const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; text: string } | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);

    const refreshNotifications = useCallback(async () => {
        setIsRefreshing(true);
        try {
            const res = await getMyNotifications(30);
            setItems(res.notifications);
            setUnreadCount(res.unreadCount);
        } finally {
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        const supported = isPushSupported();
        setPushSupported(supported);
        if (supported) {
            getActivePushSubscription().then((sub) => {
                setPushEnabled(Boolean(sub));
            });
        } else {
            setUnsupportedReason(getPushUnsupportedReason());
        }
    }, []);

    // Poll ringan setiap 60 detik saat tab aktif
    useEffect(() => {
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') {
                getMyNotifications(30).then((res) => {
                    setItems(res.notifications);
                    setUnreadCount(res.unreadCount);
                });
            }
        }, 60000);
        return () => clearInterval(interval);
    }, []);

    // Tutup popover saat klik di luar
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    const handleToggleOpen = () => {
        const next = !isOpen;
        setIsOpen(next);
        if (next) {
            refreshNotifications();
        }
    };

    const handleItemClick = async (item: NotificationItemDTO) => {
        if (!item.isRead) {
            setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
            setUnreadCount((c) => Math.max(0, c - 1));
            await markNotificationAsRead(item.id);
        }
        setIsOpen(false);
        if (item.link) {
            router.push(item.link);
        }
    };

    const handleMarkAllRead = async () => {
        if (unreadCount === 0) return;
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
        await markAllNotificationsAsRead();
    };

    const handleTogglePush = async () => {
        setPushLoading(true);
        setPushFeedback(null);
        try {
            if (pushEnabled) {
                const res = await disableWebPush();
                if (res.success) setPushEnabled(false);
                setPushFeedback({ ok: res.success, text: res.message });
            } else {
                const res = await enableWebPush();
                if (res.success) setPushEnabled(true);
                setPushFeedback({ ok: res.success, text: res.message });
            }
        } finally {
            setPushLoading(false);
        }
    };

    const handleTestPush = async () => {
        setPushLoading(true);
        setPushFeedback(null);
        try {
            const res = await sendTestPushNotification();
            setPushFeedback({ ok: res.success, text: res.message });
            await refreshNotifications();
        } finally {
            setPushLoading(false);
        }
    };

    return (
        <div className="relative" ref={containerRef}>
            <button
                type="button"
                onClick={handleToggleOpen}
                aria-label="Notifikasi"
                className="relative p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
                <Bell size={18} />
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shadow-sm animate-in zoom-in duration-200">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="fixed left-3 right-3 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[390px] bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-2xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150">
                    {/* Header */}
                    <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-black text-slate-800 dark:text-white">Notifikasi</h3>
                            {unreadCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-black">
                                    {unreadCount} baru
                                </span>
                            )}
                            {isRefreshing && <Loader2 size={13} className="text-slate-400 animate-spin" />}
                        </div>
                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={handleMarkAllRead}
                                className="flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                            >
                                <CheckCheck size={13} />
                                Tandai dibaca
                            </button>
                        )}
                    </div>

                    {/* Web Push Device Control */}
                    {pushSupported ? (
                        <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs">
                                    {pushEnabled ? (
                                        <BellRing size={14} className="text-emerald-500 flex-shrink-0" />
                                    ) : (
                                        <BellOff size={14} className="text-slate-400 flex-shrink-0" />
                                    )}
                                    <span className="font-bold text-slate-700 dark:text-slate-300">
                                        Pop-up Perangkat: {pushEnabled ? 'Aktif' : 'Nonaktif'}
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {pushEnabled && (
                                        <button
                                            type="button"
                                            onClick={handleTestPush}
                                            disabled={pushLoading}
                                            className="px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center gap-1"
                                            title="Kirim tes notifikasi"
                                        >
                                            <Send size={10} />
                                            Tes
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleTogglePush}
                                        disabled={pushLoading}
                                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors ${
                                            pushEnabled
                                                ? 'bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-100'
                                                : 'bg-primary text-white hover:bg-blue-600'
                                        }`}
                                    >
                                        {pushLoading ? '...' : pushEnabled ? 'Matikan' : 'Aktifkan'}
                                    </button>
                                </div>
                            </div>
                            {pushFeedback && (
                                <p
                                    className={`text-[11px] font-semibold leading-snug ${
                                        pushFeedback.ok
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : 'text-red-600 dark:text-red-400'
                                    }`}
                                >
                                    {pushFeedback.text}
                                </p>
                            )}
                        </div>
                    ) : unsupportedReason ? (
                        <div className="px-4 py-2 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <Info size={13} className="flex-shrink-0 mt-0.5 text-slate-400" />
                            <span>{unsupportedReason}</span>
                        </div>
                    ) : null}

                    {/* Filter Tabs */}
                    <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50/40 dark:bg-slate-800/20">
                        <button
                            type="button"
                            onClick={() => setFilterMode('ALL')}
                            className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                                filterMode === 'ALL'
                                    ? 'bg-primary text-white'
                                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            Semua ({items.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilterMode('UNREAD')}
                            className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                                filterMode === 'UNREAD'
                                    ? 'bg-primary text-white'
                                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            Belum Dibaca ({unreadCount})
                        </button>
                    </div>

                    {/* List */}
                    <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-50 dark:divide-slate-800/80">
                        {(filterMode === 'UNREAD' ? items.filter((n) => !n.isRead) : items).length === 0 ? (
                            <div className="py-12 px-6 text-center text-slate-400">
                                <Bell size={28} className="mx-auto mb-2 opacity-30" />
                                <p className="text-xs font-bold">
                                    {filterMode === 'UNREAD' ? 'Semua notifikasi sudah dibaca' : 'Belum ada notifikasi'}
                                </p>
                                <p className="text-[11px] opacity-80 mt-0.5">
                                    Info tugas baru, nilai, dan pengumuman akan muncul di sini.
                                </p>
                            </div>
                        ) : (
                            (filterMode === 'UNREAD' ? items.filter((n) => !n.isRead) : items).map((item) => {
                                const { Icon, color } = getNotificationStyle(item.type);
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleItemClick(item)}
                                        className={`w-full text-left p-4 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                                            !item.isRead ? 'bg-blue-50/40 dark:bg-blue-500/[0.06]' : ''
                                        }`}
                                    >
                                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${color}`}>
                                            <Icon size={17} />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-start justify-between gap-2">
                                                <p className={`text-xs font-bold leading-snug ${!item.isRead ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                                                    {item.title}
                                                </p>
                                                {!item.isRead && (
                                                    <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-1" />
                                                )}
                                            </div>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-relaxed">
                                                {item.message}
                                            </p>
                                            <p className="text-[10px] text-slate-400 dark:text-slate-500 font-medium mt-1">
                                                {formatDistanceToNow(new Date(item.createdAt), {
                                                    addSuffix: true,
                                                    locale: idLocale,
                                                })}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
