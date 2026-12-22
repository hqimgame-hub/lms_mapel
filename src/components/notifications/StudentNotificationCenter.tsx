'use client';

import { useState } from 'react';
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
    ArrowRight,
} from 'lucide-react';
import {
    markNotificationAsRead,
    markAllNotificationsAsRead,
    type NotificationItemDTO,
} from '@/actions/notifications';

function getIconAndColor(type: string) {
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

export function StudentNotificationCenter({
    initialUnread,
    recentAnnouncements,
}: {
    initialUnread: NotificationItemDTO[];
    recentAnnouncements: { id: string; title: string; message: string; createdAt: string }[];
}) {
    const router = useRouter();
    const [unread, setUnread] = useState<NotificationItemDTO[]>(initialUnread);

    if (unread.length === 0 && recentAnnouncements.length === 0) {
        return null;
    }

    const handleOpenItem = async (item: NotificationItemDTO) => {
        setUnread((prev) => prev.filter((n) => n.id !== item.id));
        await markNotificationAsRead(item.id);
        if (item.link) {
            router.push(item.link);
        }
    };

    const handleMarkAll = async () => {
        setUnread([]);
        await markAllNotificationsAsRead();
    };

    return (
        <div className="space-y-4">
            {unread.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-blue-100 dark:border-blue-500/20 rounded-[1.75rem] p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-primary dark:text-blue-400">
                            <Bell size={18} />
                            <h2 className="text-sm font-black uppercase tracking-wider">
                                Pembaruan Terbaru ({unread.length})
                            </h2>
                        </div>
                        <button
                            type="button"
                            onClick={handleMarkAll}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-primary dark:text-slate-400 transition-colors"
                        >
                            <CheckCheck size={14} />
                            Tandai semua dibaca
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {unread.map((item) => {
                            const { Icon, color } = getIconAndColor(item.type);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => handleOpenItem(item)}
                                    className="text-left p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 hover:border-primary/40 transition-all flex items-start gap-3 group"
                                >
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${color}`}>
                                        <Icon size={17} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-black text-slate-800 dark:text-white line-clamp-1 group-hover:text-primary transition-colors">
                                            {item.title}
                                        </p>
                                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-relaxed">
                                            {item.message}
                                        </p>
                                        <div className="flex items-center justify-between mt-1.5 text-[10px] text-slate-400 font-semibold">
                                            <span>
                                                {formatDistanceToNow(new Date(item.createdAt), {
                                                    addSuffix: true,
                                                    locale: idLocale,
                                                })}
                                            </span>
                                            {item.link && (
                                                <span className="inline-flex items-center gap-0.5 text-primary font-bold">
                                                    Buka <ArrowRight size={11} />
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {recentAnnouncements.length > 0 && (
                <div className="bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/20 rounded-[1.75rem] p-5 space-y-3">
                    <div className="flex items-center gap-2 text-sky-700 dark:text-sky-300">
                        <Megaphone size={18} />
                        <h2 className="text-sm font-black uppercase tracking-wider">Pengumuman Terbaru</h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {recentAnnouncements.map((ann) => (
                            <div
                                key={ann.id}
                                className="bg-white/90 dark:bg-slate-900/80 border border-sky-100 dark:border-sky-500/20 rounded-2xl p-4 space-y-1"
                            >
                                <p className="text-xs font-black text-slate-800 dark:text-white line-clamp-1">
                                    {ann.title.replace(/^Pengumuman:\s*/i, '')}
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                                    {ann.message}
                                </p>
                                <p className="text-[10px] text-slate-400 font-medium pt-1">
                                    {new Date(ann.createdAt).toLocaleDateString('id-ID', {
                                        day: 'numeric',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
