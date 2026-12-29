'use client';

import { useState } from 'react';
import { ExternalLink, KeyRound, ShieldCheck, BookOpen, CheckCircle2, X } from 'lucide-react';
import type { AiProviderType } from '@/lib/ai/schemas';

interface AiApiKeyGuideProps {
    initialProvider?: AiProviderType;
    compact?: boolean;
    onClose?: () => void;
}

const GUIDES: Record<
    AiProviderType,
    {
        title: string;
        badge: string;
        costNote: string;
        url: string;
        urlLabel: string;
        steps: string[];
        tip: string;
    }
> = {
    GEMINI: {
        title: 'Google Gemini',
        badge: 'Direkomendasikan • Gratis Tersedia',
        costNote: 'Tersedia kuota gratis harian (rate limit berlaku) dan mendukung pembacaan PDF scan / foto tulisan tangan secara langsung.',
        url: 'https://aistudio.google.com/apikey',
        urlLabel: 'Buka Google AI Studio',
        steps: [
            'Klik tombol "Buka Google AI Studio" di bawah, lalu login menggunakan akun Google/Gmail pribadi Anda.',
            'Klik tombol "Create API key" (atau "Buat kunci API").',
            'Pilih proyek default (atau buat proyek baru bila diminta), lalu tunggu kunci muncul.',
            'Salin seluruh kode kunci yang diawali huruf "AIza...".',
            'Kembali ke menu Asisten Penilaian AI di LMS ini → pilih provider Google Gemini → tempel kunci di kolom "API Key".',
            'Klik "Uji Koneksi" untuk memastikan kunci aktif, lalu klik "Simpan Pengaturan".',
        ],
        tip: 'Pada kuota gratis, Google dapat memakai input untuk peningkatan layanan—karena itu LMS ini tidak pernah mengirim nama lengkap, NISN, atau email siswa ke AI.',
    },
    OPENAI: {
        title: 'OpenAI',
        badge: 'Berbayar per Pemakaian',
        costNote: 'Membutuhkan saldo/billing aktif di akun OpenAI Platform. Cocok untuk esai, DOCX, PDF teks digital, dan gambar.',
        url: 'https://platform.openai.com/api-keys',
        urlLabel: 'Buka OpenAI Platform',
        steps: [
            'Login ke OpenAI Platform menggunakan akun Anda.',
            'Buka menu Settings → Billing dan pastikan metode pembayaran/saldo sudah aktif.',
            'Buka menu "API keys" → klik "+ Create new secret key".',
            'Beri nama (mis. "LMS Sekolah") lalu salin kunci yang diawali "sk-..." (kunci hanya tampil sekali!).',
            'Kembali ke menu Asisten Penilaian AI → pilih provider OpenAI → tempel kunci di kolom "API Key".',
            'Pilih model hemat seperti "gpt-4o-mini", klik "Uji Koneksi", lalu klik "Simpan Pengaturan".',
        ],
        tip: 'Untuk PDF hasil scan tanpa teks, OpenAI tidak membacanya secara native. Gunakan Google Gemini jika banyak siswa mengumpulkan foto/scan LKPD.',
    },
    OPENROUTER: {
        title: 'OpenRouter',
        badge: 'Multi-Model (1 Key untuk Banyak AI)',
        costNote: 'Satu akun dapat memakai Claude, DeepSeek, Llama, Qwen, Gemini, dll. (tersedia pilihan model gratis maupun berbayar).',
        url: 'https://openrouter.ai/keys',
        urlLabel: 'Buka OpenRouter Keys',
        steps: [
            'Daftar atau login di OpenRouter menggunakan akun Google/GitHub/email.',
            'Buka menu "Keys" → klik "Create Key".',
            'Beri nama kunci (mis. "LMS Mapel") lalu salin kode yang diawali "sk-or-v1-...".',
            'Kembali ke menu Asisten Penilaian AI → pilih provider OpenRouter → tempel kunci di kolom "API Key".',
            'Pilih model dari daftar (atau ketik ID model dari openrouter.ai/models).',
            'Klik "Uji Koneksi", lalu klik "Simpan Pengaturan".',
        ],
        tip: 'Model berlabel ":free" gratis tetapi kadang lambat/penuh saat jam sibuk; bila sering gagal, pilih model berbayar ringan seperti google/gemini-2.5-flash.',
    },
    OPENAI_COMPATIBLE: {
        title: 'Custom API',
        badge: 'OpenAI-Compatible',
        costNote: 'Untuk guru yang menggunakan layanan lain yang kompatibel dengan format OpenAI Chat Completions (mis. Groq, Mistral, DeepSeek resmi).',
        url: 'https://console.groq.com/keys',
        urlLabel: 'Contoh: Groq Console',
        steps: [
            'Buat API Key di dashboard penyedia AI pilihan Anda.',
            'Catat Base URL API resmi (harus menggunakan https://, mis. https://api.groq.com/openai/v1).',
            'Catat nama model persis sesuai dokumentasi penyedia tersebut.',
            'Pilih provider "Custom (OpenAI-Compatible)" di menu Asisten Penilaian AI.',
            'Isi Base URL, Nama Model, dan tempel API Key Anda.',
            'Klik "Uji Koneksi", lalu klik "Simpan Pengaturan".',
        ],
        tip: 'Demi keamanan server, hanya Base URL HTTPS publik yang diizinkan (alamat localhost/jaringan lokal diblokir).',
    },
};

const TAB_ORDER: AiProviderType[] = ['GEMINI', 'OPENAI', 'OPENROUTER', 'OPENAI_COMPATIBLE'];

export function AiApiKeyGuide({ initialProvider = 'GEMINI', compact = false, onClose }: AiApiKeyGuideProps) {
    const [activeTab, setActiveTab] = useState<AiProviderType>(initialProvider);
    const guide = GUIDES[activeTab];

    return (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-5 md:p-6 bg-gradient-to-r from-indigo-50 to-blue-50 dark:from-indigo-950/40 dark:to-blue-950/30 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/20">
                        <BookOpen size={20} />
                    </div>
                    <div>
                        <h3 className="font-black text-base md:text-lg text-slate-800 dark:text-white tracking-tight">
                            Panduan Mendapatkan &amp; Memasang API Key
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                            Ikuti langkah berikut sesuai penyedia AI pilihan Anda. API Key bersifat pribadi per guru.
                        </p>
                    </div>
                </div>
                {onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={18} />
                    </button>
                )}
            </div>

            <div className={compact ? 'p-4 space-y-4' : 'p-5 md:p-6 space-y-5'}>
                {/* Where to place visual reminder */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700">
                    <div className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                        <KeyRound size={13} /> Di Mana Menempatkan API Key?
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">1. Menu Sidebar → Asisten Penilaian AI</span>
                        <span className="text-slate-400">→</span>
                        <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">2. Pilih Provider &amp; Tempel di kolom API Key</span>
                        <span className="text-slate-400">→</span>
                        <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">3. Klik Uji Koneksi &amp; Simpan</span>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap gap-2">
                    {TAB_ORDER.map((id) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setActiveTab(id)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all border ${
                                activeTab === id
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                            }`}
                        >
                            {GUIDES[id].title}
                        </button>
                    ))}
                </div>

                {/* Active Guide Content */}
                <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">{guide.title}</h4>
                                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    {guide.badge}
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{guide.costNote}</p>
                        </div>
                        <a
                            href={guide.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black hover:opacity-90 transition-opacity shrink-0"
                        >
                            {guide.urlLabel}
                            <ExternalLink size={13} />
                        </a>
                    </div>

                    <ol className="space-y-2.5">
                        {guide.steps.map((step, i) => (
                            <li key={i} className="flex items-start gap-3 text-xs md:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                                <span className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-800 font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                                    {i + 1}
                                </span>
                                <span>{step}</span>
                            </li>
                        ))}
                    </ol>

                    <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                        <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <span><strong>Catatan:</strong> {guide.tip}</span>
                    </div>
                </div>

                {/* Security guarantee */}
                <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/60 flex items-start gap-3 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                    <ShieldCheck size={18} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div>
                        <p className="font-black mb-0.5">Keamanan &amp; Privasi API Key</p>
                        <p>
                            API Key Anda disimpan dalam bentuk <strong>terenkripsi (AES-256-GCM)</strong> di server, tidak pernah ditampilkan utuh kembali ke browser, dan tidak dapat dilihat guru lain maupun siswa.
                            Jangan pernah membagikan API Key Anda di grup chat atau tangkapan layar.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
