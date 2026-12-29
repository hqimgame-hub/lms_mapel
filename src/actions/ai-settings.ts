'use server';

import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { ensureAiGradingTables } from '@/lib/auto-migrate';
import { decryptApiKey, encryptApiKey, maskApiKey } from '@/lib/ai/crypto';
import { testAiConnection } from '@/lib/ai/provider';
import {
    AiProviderType,
    isValidAiProvider,
    PROVIDER_CATALOG,
    validateCustomBaseUrl,
} from '@/lib/ai/schemas';
import { revalidatePath } from 'next/cache';

export interface TeacherAiSettingPublic {
    configured: boolean;
    provider: AiProviderType;
    model: string;
    customBaseUrl: string | null;
    apiKeyHint: string | null;
    isEnabled: boolean;
    lastTestedAt: Date | null;
    lastTestStatus: string | null;
}

export async function getMyAiSetting(): Promise<TeacherAiSettingPublic> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return {
            configured: false,
            provider: 'GEMINI',
            model: PROVIDER_CATALOG.GEMINI.defaultModel,
            customBaseUrl: null,
            apiKeyHint: null,
            isEnabled: false,
            lastTestedAt: null,
            lastTestStatus: null,
        };
    }

    await ensureAiGradingTables();

    const setting = await prisma.teacherAiSetting.findUnique({
        where: { teacherId: session.user.id },
        select: {
            provider: true,
            model: true,
            customBaseUrl: true,
            apiKeyHint: true,
            isEnabled: true,
            lastTestedAt: true,
            lastTestStatus: true,
        },
    });

    if (!setting) {
        return {
            configured: false,
            provider: 'GEMINI',
            model: PROVIDER_CATALOG.GEMINI.defaultModel,
            customBaseUrl: null,
            apiKeyHint: null,
            isEnabled: false,
            lastTestedAt: null,
            lastTestStatus: null,
        };
    }

    const provider = isValidAiProvider(setting.provider) ? setting.provider : 'GEMINI';
    return {
        configured: true,
        provider,
        model: setting.model,
        customBaseUrl: setting.customBaseUrl,
        apiKeyHint: setting.apiKeyHint,
        isEnabled: setting.isEnabled,
        lastTestedAt: setting.lastTestedAt,
        lastTestStatus: setting.lastTestStatus,
    };
}

export async function saveMyAiSetting(
    _prevState: { success: boolean; message: string },
    formData: FormData
): Promise<{ success: boolean; message: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const rawProvider = String(formData.get('provider') || 'GEMINI').trim().toUpperCase();
    if (!isValidAiProvider(rawProvider)) {
        return { success: false, message: 'Provider AI tidak valid.' };
    }
    const provider: AiProviderType = rawProvider;

    const rawModel = String(formData.get('model') || '').trim();
    const model = rawModel || PROVIDER_CATALOG[provider].defaultModel;
    if (!model) {
        return { success: false, message: 'Nama model AI wajib diisi.' };
    }

    let customBaseUrl: string | null = null;
    if (provider === 'OPENAI_COMPATIBLE') {
        const rawUrl = String(formData.get('customBaseUrl') || '').trim();
        const checked = validateCustomBaseUrl(rawUrl);
        if (!checked.ok) {
            return { success: false, message: checked.error };
        }
        customBaseUrl = checked.url;
    }

    const rawApiKey = String(formData.get('apiKey') || '').trim();
    const isEnabled = formData.get('isEnabled') === 'on' || formData.get('isEnabled') === 'true';

    try {
        const existing = await prisma.teacherAiSetting.findUnique({
            where: { teacherId: session.user.id },
            select: { id: true, apiKeyEncrypted: true, apiKeyHint: true },
        });

        if (!existing && !rawApiKey) {
            return { success: false, message: 'API Key wajib diisi saat pertama kali mengaktifkan pengaturan AI.' };
        }

        const apiKeyEncrypted = rawApiKey ? encryptApiKey(rawApiKey) : existing!.apiKeyEncrypted;
        const apiKeyHint = rawApiKey ? maskApiKey(rawApiKey) : existing!.apiKeyHint;

        await prisma.teacherAiSetting.upsert({
            where: { teacherId: session.user.id },
            create: {
                teacherId: session.user.id,
                provider,
                model,
                customBaseUrl,
                apiKeyEncrypted,
                apiKeyHint,
                isEnabled,
            },
            update: {
                provider,
                model,
                customBaseUrl,
                apiKeyEncrypted,
                apiKeyHint,
                isEnabled,
                ...(rawApiKey ? { lastTestStatus: null, lastTestedAt: null } : {}),
            },
        });

        revalidatePath('/teacher/settings/ai');
        revalidatePath('/teacher/assignments');
        return { success: true, message: 'Pengaturan AI berhasil disimpan dengan aman (terenkripsi).' };
    } catch (err: unknown) {
        console.error('[saveMyAiSetting] error:', err);
        return {
            success: false,
            message: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan AI.',
        };
    }
}

export async function testMyAiKey(params: {
    provider: string;
    model: string;
    apiKey?: string;
    customBaseUrl?: string;
}): Promise<{ ok: boolean; message: string; status?: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { ok: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    const rawProvider = (params.provider || 'GEMINI').trim().toUpperCase();
    if (!isValidAiProvider(rawProvider)) {
        return { ok: false, message: 'Provider AI tidak valid.' };
    }
    const provider: AiProviderType = rawProvider;
    const model = (params.model || '').trim() || PROVIDER_CATALOG[provider].defaultModel;
    if (!model) {
        return { ok: false, message: 'Nama model wajib diisi terlebih dahulu.' };
    }

    let customBaseUrl: string | null = null;
    if (provider === 'OPENAI_COMPATIBLE') {
        const checked = validateCustomBaseUrl(params.customBaseUrl || '');
        if (!checked.ok) {
            return { ok: false, message: checked.error };
        }
        customBaseUrl = checked.url;
    }

    let apiKeyToTest = (params.apiKey || '').trim();
    const existing = await prisma.teacherAiSetting.findUnique({
        where: { teacherId: session.user.id },
        select: { id: true, apiKeyEncrypted: true },
    });

    if (!apiKeyToTest) {
        if (!existing?.apiKeyEncrypted) {
            return { ok: false, message: 'Masukkan API Key terlebih dahulu untuk menguji koneksi.' };
        }
        try {
            apiKeyToTest = decryptApiKey(existing.apiKeyEncrypted);
        } catch {
            return { ok: false, message: 'Gagal mendekripsi API Key tersimpan. Silakan masukkan ulang.' };
        }
    }

    const res = await testAiConnection({
        provider,
        model,
        apiKey: apiKeyToTest,
        customBaseUrl,
    });

    if (existing && !params.apiKey?.trim()) {
        await prisma.teacherAiSetting.update({
            where: { teacherId: session.user.id },
            data: {
                lastTestedAt: new Date(),
                lastTestStatus: res.ok ? 'OK' : res.code,
            },
        });
        revalidatePath('/teacher/settings/ai');
    }

    if (res.ok) {
        return {
            ok: true,
            status: 'OK',
            message: `Koneksi berhasil! ${PROVIDER_CATALOG[provider].label} (${res.model}) siap digunakan.`,
        };
    }

    return { ok: false, status: res.code, message: res.error };
}

export async function deleteMyAiSetting(): Promise<{ success: boolean; message: string }> {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        return { success: false, message: 'Akses ditolak.' };
    }

    await ensureAiGradingTables();

    try {
        await prisma.teacherAiSetting.deleteMany({
            where: { teacherId: session.user.id },
        });
        revalidatePath('/teacher/settings/ai');
        return { success: true, message: 'API Key berhasil dihapus dari akun Anda.' };
    } catch {
        return { success: false, message: 'Gagal menghapus pengaturan AI.' };
    }
}
