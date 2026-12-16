'use client';

import { savePushSubscription, deletePushSubscription } from '@/actions/notifications';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

export function isPushSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return (
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window &&
        Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
    );
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
    if (!isPushSupported()) return null;
    try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        return await reg.pushManager.getSubscription();
    } catch (err) {
        console.warn('[Push] Gagal memeriksa subscription:', err);
        return null;
    }
}

export async function enableWebPush(): Promise<{ success: boolean; message: string }> {
    if (!isPushSupported()) {
        return {
            success: false,
            message: 'Browser atau perangkat ini tidak mendukung notifikasi push (atau VAPID key belum diatur).',
        };
    }

    try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            return {
                success: false,
                message:
                    permission === 'denied'
                        ? 'Izin notifikasi ditolak di browser. Aktifkan melalui pengaturan situs pada browser Anda.'
                        : 'Izin notifikasi belum diberikan.',
            };
        }

        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;

        const existing = await reg.pushManager.getSubscription();
        const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!;
        const sub =
            existing ||
            (await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
            }));

        const json = sub.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
            return { success: false, message: 'Data subscription browser tidak lengkap.' };
        }

        const saveRes = await savePushSubscription({
            endpoint: json.endpoint,
            keys: {
                p256dh: json.keys.p256dh,
                auth: json.keys.auth,
            },
            userAgent: navigator.userAgent.slice(0, 200),
        });

        if (!saveRes.success) {
            return { success: false, message: saveRes.message || 'Gagal menyimpan notifikasi perangkat.' };
        }

        return { success: true, message: 'Notifikasi perangkat berhasil diaktifkan!' };
    } catch (err: unknown) {
        console.error('[enableWebPush] Error:', err);
        const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan notifikasi.';
        return { success: false, message: msg };
    }
}

export async function disableWebPush(): Promise<{ success: boolean; message: string }> {
    if (!isPushSupported()) return { success: true, message: 'Nonaktif' };

    try {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
            await deletePushSubscription(sub.endpoint);
            await sub.unsubscribe();
        }
        return { success: true, message: 'Notifikasi perangkat dinonaktifkan.' };
    } catch (err) {
        console.error('[disableWebPush] Error:', err);
        return { success: false, message: 'Gagal menonaktifkan notifikasi perangkat.' };
    }
}
