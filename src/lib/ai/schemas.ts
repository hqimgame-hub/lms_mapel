import { z } from 'zod';

export const AI_PROVIDERS = ['GEMINI', 'OPENAI', 'OPENROUTER', 'OPENAI_COMPATIBLE'] as const;
export type AiProviderType = (typeof AI_PROVIDERS)[number];

export interface ProviderMeta {
    id: AiProviderType;
    label: string;
    shortLabel: string;
    description: string;
    supportsNativePdf: boolean;
    supportsVision: boolean;
    defaultModel: string;
    recommendedModels: { id: string; label: string; note: string }[];
    apiKeyPlaceholder: string;
    docsUrl: string;
    badge: string;
}

export const PROVIDER_CATALOG: Record<AiProviderType, ProviderMeta> = {
    GEMINI: {
        id: 'GEMINI',
        label: 'Google Gemini',
        shortLabel: 'Gemini',
        description: 'Direkomendasikan. Mendukung teks, gambar, dan PDF scan secara langsung (native), serta tersedia kuota gratis.',
        supportsNativePdf: true,
        supportsVision: true,
        defaultModel: 'gemini-2.5-flash',
        recommendedModels: [
            { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', note: 'Seimbang, cepat & baca PDF scan' },
            { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', note: 'Paling hemat kuota & cepat' },
            { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', note: 'Paling teliti untuk tugas kompleks' },
        ],
        apiKeyPlaceholder: 'AIzaSy...',
        docsUrl: 'https://aistudio.google.com/apikey',
        badge: 'PDF Scan + Teks + Gambar',
    },
    OPENAI: {
        id: 'OPENAI',
        label: 'OpenAI',
        shortLabel: 'OpenAI',
        description: 'Menggunakan akun OpenAI Platform (berbayar per pemakaian). Cocok untuk teks, DOCX, PDF digital, dan gambar.',
        supportsNativePdf: false,
        supportsVision: true,
        defaultModel: 'gpt-4o-mini',
        recommendedModels: [
            { id: 'gpt-4o-mini', label: 'GPT-4o Mini', note: 'Hemat, cepat & mendukung gambar' },
            { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', note: 'Akurat untuk rubrik & esai panjang' },
            { id: 'gpt-4.1', label: 'GPT-4.1', note: 'Penalaran tinggi' },
        ],
        apiKeyPlaceholder: 'sk-proj-...',
        docsUrl: 'https://platform.openai.com/api-keys',
        badge: 'PDF Teks + Gambar',
    },
    OPENROUTER: {
        id: 'OPENROUTER',
        label: 'OpenRouter',
        shortLabel: 'OpenRouter',
        description: 'Satu API Key untuk berbagai model (Claude, DeepSeek, Llama, Qwen, dll., termasuk opsi model gratis).',
        supportsNativePdf: false,
        supportsVision: true,
        defaultModel: 'google/gemini-2.5-flash',
        recommendedModels: [
            { id: 'google/gemini-2.5-flash', label: 'Google Gemini 2.5 Flash', note: 'Cepat & stabil' },
            { id: 'openai/gpt-4o-mini', label: 'OpenAI GPT-4o Mini', note: 'Ringan & konsisten' },
            { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku', note: 'Bagus untuk esai & umpan balik' },
            { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'DeepSeek V3 (Gratis)', note: 'Teks saja, kuota terbatas' },
        ],
        apiKeyPlaceholder: 'sk-or-v1-...',
        docsUrl: 'https://openrouter.ai/keys',
        badge: 'Multi-Model (PDF Teks)',
    },
    OPENAI_COMPATIBLE: {
        id: 'OPENAI_COMPATIBLE',
        label: 'Custom (OpenAI-Compatible)',
        shortLabel: 'Custom API',
        description: 'Untuk penyedia lain yang kompatibel dengan endpoint OpenAI Chat Completions (mis. Groq, Mistral, DeepSeek resmi).',
        supportsNativePdf: false,
        supportsVision: false,
        defaultModel: '',
        recommendedModels: [],
        apiKeyPlaceholder: 'sk-... / gsk_...',
        docsUrl: 'https://console.groq.com/keys',
        badge: 'Fleksibel (PDF Teks)',
    },
};

export const RubricScoringModeSchema = z.enum(['ANALYTIC_LEVELS', 'NUMERIC_SCORE']);
export type RubricScoringMode = z.infer<typeof RubricScoringModeSchema>;

export const RubricLevelSchema = z.object({
    id: z.string().min(1).max(60),
    label: z.string().max(120).optional().default(''),
    criteria: z.string().min(1).max(1000),
    score: z.coerce.number().min(0).max(100),
});

export type RubricLevel = z.infer<typeof RubricLevelSchema>;

export const RubricSubCriterionSchema = z.object({
    id: z.string().min(1).max(60),
    title: z.string().min(1, 'Nama sub-aspek wajib diisi').max(200),
    description: z.string().max(1000).optional().default(''),
    keyPoints: z.string().max(2000).optional().default(''),
    maxScore: z.coerce.number().min(0.5, 'Skor min. 0.5').max(100, 'Skor maks. 100'),
    levels: z.array(RubricLevelSchema).max(12).optional().default([]),
});

export type RubricSubCriterion = z.infer<typeof RubricSubCriterionSchema>;

export const RubricCriterionSchema = z.object({
    id: z.string().min(1).max(60),
    title: z.string().min(1, 'Nama aspek wajib diisi').max(200),
    description: z.string().max(1000).optional().default(''),
    keyPoints: z.string().max(2000).optional().default(''),
    maxScore: z.coerce.number().min(1, 'Skor min. 1').max(100, 'Skor maks. 100'),
    scoringMode: RubricScoringModeSchema.optional().default('NUMERIC_SCORE'),
    levels: z.array(RubricLevelSchema).max(12).optional().default([]),
    subCriteria: z.array(RubricSubCriterionSchema).max(20).optional().default([]),
});

export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;

export const RubricSchema = z
    .array(RubricCriterionSchema)
    .min(1, 'Minimal harus ada 1 kriteria penilaian')
    .max(30, 'Maksimal 30 kriteria penilaian');

export const RubricExtractionResponseSchema = z.object({
    criteria: RubricSchema,
    notes: z.string().max(2000).optional().default(''),
});

export const AiSubBreakdownItemSchema = z.object({
    subCriterionId: z.string().min(1).optional(),
    criterionId: z.string().min(1).optional(),
    title: z.string().min(1).optional().default(''),
    evidenceQuote: z.string().optional().default(''),
    analysis: z.string().optional().default(''),
    reasoning: z.string().optional().default(''),
    selectedLevelId: z.string().optional().default(''),
    selectedLevelLabel: z.string().optional().default(''),
    score: z.coerce.number().min(0).optional(),
    maxScore: z.coerce.number().min(0).optional(),
});

export type AiSubBreakdownItem = {
    subCriterionId: string;
    title: string;
    score: number;
    maxScore: number;
    reasoning: string;
    evidenceQuote: string;
    selectedLevelId?: string;
    selectedLevelLabel?: string;
};

export const AiBreakdownItemSchema = z.object({
    criterionId: z.string().min(1),
    title: z.string().min(1).optional().default(''),
    evidenceQuote: z.string().optional().default(''),
    analysis: z.string().optional().default(''),
    reasoning: z.string().optional().default(''),
    selectedLevelId: z.string().optional().default(''),
    selectedLevelLabel: z.string().optional().default(''),
    score: z.coerce.number().min(0).optional(),
    maxScore: z.coerce.number().min(0).optional(),
    subBreakdown: z.array(AiSubBreakdownItemSchema).optional().default([]),
});

export type AiBreakdownItem = {
    criterionId: string;
    title: string;
    score: number;
    maxScore: number;
    reasoning: string;
    evidenceQuote: string;
    selectedLevelId?: string;
    selectedLevelLabel?: string;
    subBreakdown?: AiSubBreakdownItem[];
};

export const AiConfidenceSchema = z.enum(['HIGH', 'MEDIUM', 'LOW']);
export type AiConfidence = z.infer<typeof AiConfidenceSchema>;

export const AiGradingResultSchema = z.object({
    suggestedGrade: z.coerce.number().min(0).max(100).optional(),
    suggestedFeedback: z.string().max(3000).optional().default(''),
    breakdown: z.array(AiBreakdownItemSchema).min(1),
    confidence: AiConfidenceSchema.optional().default('MEDIUM'),
    flags: z.array(z.string()).optional().default([]),
});

export type AiGradingResult = Omit<z.infer<typeof AiGradingResultSchema>, 'breakdown'> & {
    breakdown: AiBreakdownItem[];
};

export interface SimilarityMatch {
    matchedSubmissionId: string;
    studentName: string;
    studentUsername: string;
    className: string;
    assignmentId: string;
    assignmentTitle: string;
    isCrossClass: boolean;
    similarityPct: number;
    method: 'EXACT_HASH' | 'TEXT_OVERLAP';
}

/**
 * Normalize criterion max scores so they total 100 cleanly (largest remainder method).
 */
export function normalizeRubricTo100(criteria: RubricCriterion[]): RubricCriterion[] {
    const total = criteria.reduce((sum, c) => sum + c.maxScore, 0);
    if (total <= 0 || total === 100) return criteria;

    const exact = criteria.map((c) => (c.maxScore / total) * 100);
    const floored = exact.map((v) => Math.max(1, Math.floor(v)));
    let diff = 100 - floored.reduce((s, v) => s + v, 0);

    const indices = exact
        .map((val, idx) => ({ idx, rem: val - Math.floor(val) }))
        .sort((a, b) => b.rem - a.rem);

    let i = 0;
    while (diff > 0 && indices.length > 0) {
        floored[indices[i % indices.length].idx] += 1;
        diff -= 1;
        i += 1;
    }
    while (diff < 0 && indices.length > 0) {
        const idx = indices[indices.length - 1 - (i % indices.length)].idx;
        if (floored[idx] > 1) {
            floored[idx] -= 1;
            diff += 1;
        }
        i += 1;
        if (i > criteria.length * 10) break;
    }

    return criteria.map((c, idx) => {
        const nextMax = floored[idx];
        const ratio = c.maxScore > 0 ? nextMax / c.maxScore : 1;
        const scaledLevels = (c.levels || []).map((lv) => ({
            ...lv,
            score: Math.round(Math.max(0, Math.min(nextMax, lv.score * ratio)) * 10) / 10,
        }));
        const scaledSubs = (c.subCriteria || []).map((sub) => {
            const nextSubMax = Math.max(0.5, Math.round(sub.maxScore * ratio * 10) / 10);
            const subRatio = sub.maxScore > 0 ? nextSubMax / sub.maxScore : 1;
            return {
                ...sub,
                maxScore: nextSubMax,
                levels: (sub.levels || []).map((lv) => ({
                    ...lv,
                    score: Math.round(Math.max(0, Math.min(nextSubMax, lv.score * subRatio)) * 10) / 10,
                })),
            };
        });
        return {
            ...c,
            maxScore: nextMax,
            ...(c.levels ? { levels: scaledLevels } : {}),
            ...(c.subCriteria ? { subCriteria: scaledSubs } : {}),
        };
    });
}

export function isValidAiProvider(val: string): val is AiProviderType {
    return (AI_PROVIDERS as readonly string[]).includes(val);
}

/**
 * Validates custom OpenAI-compatible base URL against SSRF risks.
 */
export function validateCustomBaseUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
    const trimmed = rawUrl.trim().replace(/\/+$/, '');
    if (!trimmed) return { ok: false, error: 'Base URL wajib diisi untuk provider Custom.' };

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return { ok: false, error: 'Format Base URL tidak valid.' };
    }

    if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'Base URL wajib menggunakan HTTPS.' };
    }

    const host = parsed.hostname.toLowerCase();
    const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal'];
    if (
        blockedHosts.includes(host) ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        /^169\.254\./.test(host)
    ) {
        return { ok: false, error: 'Base URL mengarah ke jaringan lokal/internal dan tidak diizinkan.' };
    }

    return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') };
}
