'use client';

import { useActionState, useState, useTransition } from 'react';
import { saveMyAiSetting, testMyAiKey, deleteMyAiSetting, type TeacherAiSettingPublic } from '@/actions/ai-settings';
import { AI_PROVIDERS, PROVIDER_CATALOG, type AiProviderType } from '@/lib/ai/schemas';
import { AiApiKeyGuide } from './AiApiKeyGuide';
import { KeyRound, CheckCircle2, AlertCircle, Loader2, Trash2, Sparkles, Eye, EyeOff, PlugZap, Save } from 'lucide-react';
import { format } from 'date-fns';

interface AiSettingsFormProps {
    initialSetting: TeacherAiSettingPublic;
}

export function AiSettingsForm({ initialSetting }: AiSettingsFormProps) {
    const [state, formAction, isSaving] = useActionState(saveMyAiSetting, { success: false, message: '' });
    const [provider, setProvider] = useState<AiProviderType>(initialSetting.provider);
    const [model, setModel] = useState<string>(initialSetting.model || PROVIDER_CATALOG[initialSetting.provider].defaultModel);
    const [customBaseUrl, setCustomBaseUrl] = useState<string>(initialSetting.customBaseUrl || '');
    const [apiKey, setApiKey] = useState<string>('');
    const [showKey, setShowKey] = useState(false);
    const [isEnabled, setIsEnabled] = useState<boolean>(initialSetting.configured ? initialSetting.isEnabled : true);

    const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
    const [isTesting, startTestTransition] = useTransition();
    const [isDeleting, startDeleteTransition] = useTransition();

    const meta = PROVIDER_CATALOG[provider];
    const hasCustomModelOption =
        provider === 'OPENROUTER' ||
        provider === 'OPENAI_COMPATIBLE' ||
        (model && !meta.recommendedModels.some((m) => m.id === model));

    const handleProviderChange = (next: AiProviderType) => {
        setProvider(next);
        const nextMeta = PROVIDER_CATALOG[next];
        if (next === initialSetting.provider && initialSetting.model) {
            setModel(initialSetting.model);
        } else {
            setModel(nextMeta.defaultModel);
        }
        setTestResult(null);
    };

    const handleTestConnection = () => {
        setTestResult(null);
        startTestTransition(async () => {
            const res = await testMyAiKey({
                provider,
                model,
                apiKey: apiKey.trim() || undefined,
                customBaseUrl: provider === 'OPENAI_COMPATIBLE' ? customBaseUrl : undefined,
            });
            setTestResult({ ok: res.ok, message: res.message });
        });
    };

    const handleDelete = () => {
        if (!confirm('Hapus API Key yang tersimpan? Fitur Asisten Penilaian AI akan nonaktif sampai Anda memasukkan kunci baru.')) {
            return;
        }
        startDeleteTransition(async () => {
            const res = await deleteMyAiSetting();
            if (res.success) {
                window.location.reload();
            } else {
                setTestResult({ ok: false, message: res.message });
            }
        });
    };

    return (
        <div className="space-y-6">
            {/* Status Card */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                            initialSetting.configured && initialSetting.isEnabled
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        }`}
                    >
                        <Sparkles size={24} />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="font-black text-slate-800 dark:text-white text-base">
                                {initialSetting.configured
                                    ? initialSetting.isEnabled
                                        ? 'API Key Aktif'
                                        : 'API Key Tersimpan (Nonaktif)'
                                    : 'Belum Ada API Key'}
                            </h2>
                            {initialSetting.configured && initialSetting.apiKeyHint && (
                                <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    {initialSetting.apiKeyHint}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {initialSetting.configured
                                ? `${PROVIDER_CATALOG[initialSetting.provider].label} • Model: ${initialSetting.model}${
                                      initialSetting.lastTestedAt
                                          ? ` • Terakhir diuji: ${format(new Date(initialSetting.lastTestedAt), 'dd MMM yyyy HH:mm')}`
                                          : ''
                                  }`
                                : 'Tambahkan API Key pribadi Anda di bawah ini untuk mengaktifkan Asisten Penilaian AI.'}
                        </p>
                    </div>
                </div>
                {initialSetting.configured && (
                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={isDeleting}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 text-xs font-black uppercase tracking-wider transition-colors shrink-0 disabled:opacity-50"
                    >
                        {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        Hapus Key
                    </button>
                )}
            </div>

            {/* Settings Form */}
            <form
                action={formAction}
                className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm p-5 md:p-6 space-y-6"
            >
                <div className="space-y-2.5">
                    <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
                        Pilih Penyedia AI (Provider)
                    </label>
                    <input type="hidden" name="provider" value={provider} />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {AI_PROVIDERS.map((id) => {
                            const item = PROVIDER_CATALOG[id];
                            const selected = provider === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => handleProviderChange(id)}
                                    className={`text-left p-4 rounded-2xl border-2 transition-all space-y-1.5 ${
                                        selected
                                            ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30 shadow-sm'
                                            : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-black text-sm text-slate-800 dark:text-white">{item.shortLabel}</span>
                                        {id === 'GEMINI' && (
                                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                                                Saran
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{item.badge}</div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
                                        {item.description}
                                    </p>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Custom Base URL (only for OPENAI_COMPATIBLE) */}
                {provider === 'OPENAI_COMPATIBLE' && (
                    <div className="space-y-1.5">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
                            Base URL (Wajib HTTPS)
                        </label>
                        <input
                            type="url"
                            name="customBaseUrl"
                            value={customBaseUrl}
                            onChange={(e) => setCustomBaseUrl(e.target.value)}
                            placeholder="https://api.groq.com/openai/v1"
                            required
                            className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 rounded-xl outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 text-sm font-semibold text-slate-700 dark:text-slate-200"
                        />
                    </div>
                )}

                {/* Model Selection */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
                            Model AI
                        </label>
                        {meta.recommendedModels.length > 0 && (
                            <select
                                value={meta.recommendedModels.some((m) => m.id === model) ? model : '__custom__'}
                                onChange={(e) => {
                                    if (e.target.value !== '__custom__') {
                                        setModel(e.target.value);
                                    }
                                }}
                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 rounded-xl outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 text-sm font-bold text-slate-700 dark:text-slate-200 mb-2"
                            >
                                {meta.recommendedModels.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label} — {m.note}
                                    </option>
                                ))}
                                <option value="__custom__">Model Lain (ketik manual di bawah)</option>
                            </select>
                        )}
                        <input
                            type="text"
                            name="model"
                            value={model}
                            onChange={(e) => setModel(e.target.value)}
                            placeholder="Nama ID model, mis. gemini-2.5-flash"
                            required
                            className={`w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 rounded-xl outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 text-xs font-mono font-bold text-slate-700 dark:text-slate-200 ${
                                !hasCustomModelOption && meta.recommendedModels.length > 0 ? 'opacity-80' : ''
                            }`}
                        />
                    </div>

                    {/* API Key Input */}
                    <div className="space-y-1.5">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
                            API Key {initialSetting.configured && '(Kosongkan jika tidak ingin mengganti)'}
                        </label>
                        <div className="relative">
                            <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                                <KeyRound size={16} />
                            </div>
                            <input
                                type={showKey ? 'text' : 'password'}
                                name="apiKey"
                                value={apiKey}
                                onChange={(e) => setApiKey(e.target.value)}
                                placeholder={
                                    initialSetting.configured
                                        ? `Tersimpan: ${initialSetting.apiKeyHint || '••••••••'}`
                                        : meta.apiKeyPlaceholder
                                }
                                autoComplete="off"
                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 pl-10 pr-10 rounded-xl outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 text-sm font-mono text-slate-700 dark:text-slate-200"
                            />
                            <button
                                type="button"
                                onClick={() => setShowKey((v) => !v)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                title={showKey ? 'Sembunyikan' : 'Tampilkan'}
                            >
                                {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Kunci akan dienkripsi sebelum disimpan. Tidak pernah dibagikan ke guru lain atau siswa.
                        </p>
                    </div>
                </div>

                {/* Capability Notice */}
                {!meta.supportsNativePdf && (
                    <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/60 text-xs text-blue-800 dark:text-blue-300 leading-relaxed">
                        <strong>Info Kapabilitas:</strong> {meta.label} mendukung jawaban teks, DOCX, Google Docs, dan <strong>PDF digital (berbasis teks)</strong>. Untuk membaca <strong>PDF hasil scan/foto kertas</strong> secara otomatis, disarankan memilih <strong>Google Gemini</strong>.
                    </div>
                )}

                {/* Enable toggle */}
                <label className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 cursor-pointer">
                    <input
                        type="checkbox"
                        name="isEnabled"
                        checked={isEnabled}
                        onChange={(e) => setIsEnabled(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                        <span className="text-sm font-bold text-slate-800 dark:text-slate-200 block">
                            Aktifkan Asisten Penilaian AI pada akun saya
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">
                            Jika dimatikan, Asisten Penilaian AI berhenti sementara namun deteksi kemiripan antar siswa (&gt; 80%) tetap berjalan normal.
                        </span>
                    </div>
                </label>

                {/* Messages */}
                {testResult && (
                    <div
                        className={`p-3.5 rounded-2xl text-xs font-bold flex items-start gap-2.5 border ${
                            testResult.ok
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                        }`}
                    >
                        {testResult.ok ? <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> : <AlertCircle size={16} className="shrink-0 mt-0.5" />}
                        <span>{testResult.message}</span>
                    </div>
                )}

                {state?.message && (
                    <div
                        className={`p-3.5 rounded-2xl text-xs font-bold flex items-start gap-2.5 border ${
                            state.success
                                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                        }`}
                    >
                        {state.success ? <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> : <AlertCircle size={16} className="shrink-0 mt-0.5" />}
                        <span>{state.message}</span>
                    </div>
                )}

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                    <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={isTesting || isSaving || (!apiKey.trim() && !initialSetting.configured)}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl border-2 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-black text-xs uppercase tracking-widest transition-all disabled:opacity-50"
                    >
                        {isTesting ? <Loader2 size={16} className="animate-spin" /> : <PlugZap size={16} />}
                        {isTesting ? 'Menguji Koneksi...' : 'Uji Koneksi API Key'}
                    </button>
                    <button
                        type="submit"
                        disabled={isSaving || isTesting}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-widest shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50"
                    >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        {isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
                    </button>
                </div>
            </form>

            {/* Step-by-step Teacher Guide */}
            <AiApiKeyGuide initialProvider={provider} />
        </div>
    );
}
