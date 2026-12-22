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

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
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

export function getPushUnsupportedReason(): string {
    if (typeof window === 'undefined') return '';
    if (!window.isSecureContext) {
        return 'Notifikasi perangkat hanya aktif melalui koneksi HTTPS.';
    }
    if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
        return 'Kunci Web Push server belum terpasang pada build ini.';
    }
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    if (isIOS && !('PushManager' in window)) {
        return 'Di iPhone/iPad, instal LMS ke Layar Utama (Add to Home Screen) agar pop-up aktif.';
    }
    if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) {
        return 'Browser ini tidak mendukung pop-up perangkat. Buka melalui Google Chrome untuk mengaktifkannya.';
    }
    return '';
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
            message: getPushUnsupportedReason() || 'Browser atau perangkat ini tidak mendukung notifikasi push.',
        };
    }

    try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            return {
                success: false,
                message:
                    permission === 'denied'
                        ? 'Izin notifikasi ditolak di browser. Aktifkan melalui ikon gembok/setelan situs di Chrome.'
                        : 'Izin notifikasi belum diberikan oleh browser.',
            };
        }

        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;

        const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!.trim();
        const desiredAppKey = urlBase64ToUint8Array(vapidKey);

        let sub = await reg.pushManager.getSubscription();

        // Jika subscription lama memakai VAPID key berbeda, perbarui subscription
        if (sub?.options?.applicationServerKey) {
            const existingKey = new Uint8Array(sub.options.applicationServerKey);
            if (!uint8ArraysEqual(existingKey, desiredAppKey)) {
                await deletePushSubscription(sub.endpoint).catch(() => {});
                await sub.unsubscribe().catch(() => {});
                sub = null;
            }
        }

        if (!sub) {
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: desiredAppKey as BufferSource,
            });
        }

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
