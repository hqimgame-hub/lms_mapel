import type {
    AiBreakdownItem,
    AiConfidence,
    AiSubBreakdownItem,
    RubricCriterion,
    RubricLevel,
    RubricSubCriterion,
} from './schemas';

function sanitizeId(raw: string | undefined, fallback: string): string {
    const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50);
    return cleaned || fallback;
}

function round1(val: number): number {
    return Math.round(val * 10) / 10;
}

function clamp(val: number, min: number, max: number): number {
    if (!Number.isFinite(val)) return min;
    return Math.max(min, Math.min(max, val));
}

function makeUniqueId(candidate: string, seen: Set<string>, fallbackPrefix: string, index: number): string {
    let id = sanitizeId(candidate, `${fallbackPrefix}${index + 1}`);
    while (seen.has(id)) {
        id = `${fallbackPrefix}${index + 1}_${seen.size}`;
    }
    seen.add(id);
    return id;
}

/**
 * Normalizes a list of scoring levels:
 * - ensures unique IDs
 * - clamps scores to [0, maxScore]
 * - auto-adds an explicit score=0 level if missing (prevents LLM confusion on partial/unanswered items)
 * - sorts descending by score
 */
export function normalizeLevels(rawLevels: RubricLevel[] | undefined, maxScore: number): RubricLevel[] {
    if (!rawLevels || rawLevels.length === 0) return [];

    const seenIds = new Set<string>();
    const cleaned: RubricLevel[] = rawLevels
        .filter((lv) => lv && typeof lv.criteria === 'string' && lv.criteria.trim().length > 0)
        .map((lv, idx) => {
            const score = round1(clamp(Number(lv.score), 0, maxScore));
            return {
                id: makeUniqueId(lv.id, seenIds, 'lv_', idx),
                label: (lv.label || '').trim() || `Skor ${score}`,
                criteria: lv.criteria.trim().slice(0, 1000),
                score,
            };
        });

    if (cleaned.length === 0) return [];

    const hasZero = cleaned.some((lv) => lv.score === 0);
    if (!hasZero) {
        const zeroId = makeUniqueId('lv_0', seenIds, 'lv_zero_', cleaned.length);
        cleaned.push({
            id: zeroId,
            label: 'Tidak Menjawab / Tidak Relevan',
            criteria:
                'Aspek tidak dijawab, kosong, atau seluruh jawaban pada aspek ini tidak relevan/salah konsep tanpa pemahaman dasar.',
            score: 0,
        });
    }

    return cleaned.sort((a, b) => b.score - a.score);
}

/**
 * Ensures any rubric (extracted by AI or edited manually by a teacher) has:
 * - unique IDs at every level (criterion, subCriterion, level)
 * - explicit 0-score tier on every level-based criterion/sub-criterion
 * - consistent parent maxScore when subCriteria exist
 * - accurate scoringMode flag
 */
export function normalizeRubricStructure(criteria: RubricCriterion[]): RubricCriterion[] {
    const seenCritIds = new Set<string>();

    return criteria.map((criterion, cIdx) => {
        const critId = makeUniqueId(criterion.id, seenCritIds, 'k', cIdx);
        const rawSubs = Array.isArray(criterion.subCriteria) ? criterion.subCriteria : [];
        const seenSubIds = new Set<string>();

        const subCriteria: RubricSubCriterion[] = rawSubs
            .filter((s) => s && typeof s.title === 'string' && s.title.trim().length > 0)
            .map((sub, sIdx) => {
                const subId = makeUniqueId(sub.id, seenSubIds, `${critId}_a`, sIdx);
                const rawLevels = Array.isArray(sub.levels) ? sub.levels : [];
                const inferredMax =
                    rawLevels.length > 0
                        ? Math.max(...rawLevels.map((l) => (Number.isFinite(Number(l.score)) ? Number(l.score) : 0)), 0)
                        : 0;
                const subMax = round1(
                    Math.max(
                        0.5,
                        Number.isFinite(Number(sub.maxScore)) && Number(sub.maxScore) > 0
                            ? Math.max(Number(sub.maxScore), inferredMax)
                            : inferredMax || 1
                    )
                );
                const levels = normalizeLevels(rawLevels, subMax);
                return {
                    id: subId,
                    title: sub.title.trim().slice(0, 200),
                    description: (sub.description || '').trim().slice(0, 1000),
                    keyPoints: (sub.keyPoints || '').trim().slice(0, 2000),
                    maxScore: Math.min(100, subMax),
                    levels,
                };
            });

        const hasSubs = subCriteria.length > 0;
        const subTotal = hasSubs ? round1(subCriteria.reduce((s, sub) => s + sub.maxScore, 0)) : 0;

        const rawCritLevels = !hasSubs && Array.isArray(criterion.levels) ? criterion.levels : [];
        const inferredCritMax =
            rawCritLevels.length > 0
                ? Math.max(...rawCritLevels.map((l) => (Number.isFinite(Number(l.score)) ? Number(l.score) : 0)), 0)
                : 0;

        const maxScore = hasSubs
            ? Math.min(100, Math.max(1, subTotal))
            : Math.min(
                  100,
                  Math.max(
                      1,
                      Number.isFinite(Number(criterion.maxScore)) && Number(criterion.maxScore) > 0
                          ? Math.max(Number(criterion.maxScore), inferredCritMax)
                          : inferredCritMax || 1
                  )
              );

        const levels = hasSubs ? [] : normalizeLevels(rawCritLevels, maxScore);
        const hasAnyLevels = levels.length > 0 || subCriteria.some((s) => s.levels.length > 0);

        return {
            id: critId,
            title: criterion.title.trim().slice(0, 200),
            description: (criterion.description || '').trim().slice(0, 1000),
            keyPoints: (criterion.keyPoints || '').trim().slice(0, 2000),
            maxScore: round1(maxScore),
            scoringMode: hasAnyLevels ? 'ANALYTIC_LEVELS' : 'NUMERIC_SCORE',
            levels,
            subCriteria,
        };
    });
}

interface RawAiSubBreakdown {
    subCriterionId?: string;
    criterionId?: string;
    title?: string;
    evidenceQuote?: string;
    analysis?: string;
    reasoning?: string;
    selectedLevelId?: string;
    selectedLevelLabel?: string;
    score?: number;
}

interface RawAiBreakdown {
    criterionId: string;
    title?: string;
    evidenceQuote?: string;
    analysis?: string;
    reasoning?: string;
    selectedLevelId?: string;
    selectedLevelLabel?: string;
    score?: number;
    subBreakdown?: RawAiSubBreakdown[];
}

function resolveScoreFromLevels(params: {
    levels: RubricLevel[];
    selectedLevelId?: string;
    fallbackScore?: number;
    maxScore: number;
}): {
    score: number;
    selectedLevelId: string;
    selectedLevelLabel: string;
    levelMatched: boolean;
    hadLevelMismatch: boolean;
} {
    const { levels, selectedLevelId, fallbackScore, maxScore } = params;

    if (levels.length === 0) {
        const numeric = fallbackScore !== undefined && Number.isFinite(Number(fallbackScore)) ? Number(fallbackScore) : 0;
        return {
            score: round1(clamp(numeric, 0, maxScore)),
            selectedLevelId: '',
            selectedLevelLabel: '',
            levelMatched: true,
            hadLevelMismatch: false,
        };
    }

    const wantedId = (selectedLevelId || '').trim().toLowerCase();
    if (wantedId) {
        const matched = levels.find((lv) => lv.id.toLowerCase() === wantedId);
        if (matched) {
            return {
                score: round1(clamp(matched.score, 0, maxScore)),
                selectedLevelId: matched.id,
                selectedLevelLabel: matched.label || `Skor ${matched.score}`,
                levelMatched: true,
                hadLevelMismatch: false,
            };
        }
    }

    // Fallback: if AI gave an exact numeric score matching a valid rubric tier, snap cleanly to that tier.
    if (fallbackScore !== undefined && Number.isFinite(Number(fallbackScore))) {
        const num = Number(fallbackScore);
        const exact = levels.find((lv) => Math.abs(lv.score - num) < 0.01);
        if (exact) {
            return {
                score: round1(clamp(exact.score, 0, maxScore)),
                selectedLevelId: exact.id,
                selectedLevelLabel: exact.label || `Skor ${exact.score}`,
                levelMatched: true,
                hadLevelMismatch: true,
            };
        }
        return {
            score: round1(clamp(num, 0, maxScore)),
            selectedLevelId: '',
            selectedLevelLabel: 'Skor Parsial (Perlu Verifikasi)',
            levelMatched: false,
            hadLevelMismatch: true,
        };
    }

    return {
        score: 0,
        selectedLevelId: '',
        selectedLevelLabel: 'Level Tidak Cocok (Perlu Verifikasi)',
        levelMatched: false,
        hadLevelMismatch: true,
    };
}

function normalizeTextReasoning(analysis?: string, reasoning?: string): string {
    const primary = (analysis || '').trim() || (reasoning || '').trim();
    return primary.slice(0, 700) || 'Tidak ada catatan analisis AI.';
}

/**
 * Authoritative server-side scoring engine:
 * - Strictly aligns by criterionId / subCriterionId (never blind array index fallback!)
 * - Looks up numeric score from rubric levels[] when configured (Zero LLM Math / Anti-Anchoring)
 * - Flags INCOMPLETE_AI_EVALUATION or LEVEL_MISMATCH honestly and lowers confidence when needed
 * - Sums subCriteria -> criterion -> overall 0..100 grade deterministically
 */
export function computeAuthoritativeGradingResult(params: {
    rubric: RubricCriterion[];
    aiBreakdown: RawAiBreakdown[];
    aiConfidence: AiConfidence;
    aiFlags?: string[];
    extraFlags?: string[];
}): {
    breakdown: AiBreakdownItem[];
    computedGrade: number;
    confidence: AiConfidence;
    flags: string[];
} {
    const aiByCritId = new Map<string, RawAiBreakdown>();
    for (const item of params.aiBreakdown) {
        if (item.criterionId) {
            aiByCritId.set(item.criterionId.trim().toLowerCase(), item);
        }
    }

    const detectedFlags = new Set<string>([...(params.aiFlags || []), ...(params.extraFlags || [])]);
    let hasIncomplete = false;
    let hasLevelMismatch = false;

    const breakdown: AiBreakdownItem[] = params.rubric.map((criterion) => {
        const aiItem = aiByCritId.get(criterion.id.trim().toLowerCase());
        const subCriteria = Array.isArray(criterion.subCriteria) ? criterion.subCriteria : [];
        const critLevels = Array.isArray(criterion.levels) ? criterion.levels : [];

        // Case 1: Hierarchical criterion with subCriteria (e.g. analytic multi-aspect essay question)
        if (subCriteria.length > 0) {
            const rawSubList = Array.isArray(aiItem?.subBreakdown) ? aiItem!.subBreakdown : [];
            const aiSubMap = new Map<string, RawAiSubBreakdown>();
            for (const s of rawSubList) {
                const key = (s.subCriterionId || s.criterionId || '').trim().toLowerCase();
                if (key) aiSubMap.set(key, s);
            }

            const resolvedSubs: AiSubBreakdownItem[] = subCriteria.map((sub) => {
                // Allow flat fallback ONLY if the AI returned subCriterionId directly at top level
                const matchedSub =
                    aiSubMap.get(sub.id.trim().toLowerCase()) ||
                    aiByCritId.get(sub.id.trim().toLowerCase());

                if (!matchedSub) {
                    hasIncomplete = true;
                    return {
                        subCriterionId: sub.id,
                        title: sub.title,
                        score: 0,
                        maxScore: sub.maxScore,
                        reasoning: 'Sub-aspek ini belum dievaluasi oleh AI. Harap periksa manual.',
                        evidenceQuote: '',
                        selectedLevelId: '',
                        selectedLevelLabel: 'Belum Dinilai',
                    };
                }

                const resolved = resolveScoreFromLevels({
                    levels: Array.isArray(sub.levels) ? sub.levels : [],
                    selectedLevelId: matchedSub.selectedLevelId,
                    fallbackScore: matchedSub.score,
                    maxScore: sub.maxScore,
                });
                if (resolved.hadLevelMismatch) {
                    hasLevelMismatch = true;
                }

                return {
                    subCriterionId: sub.id,
                    title: sub.title,
                    score: resolved.score,
                    maxScore: sub.maxScore,
                    reasoning: normalizeTextReasoning(matchedSub.analysis, matchedSub.reasoning),
                    evidenceQuote: (matchedSub.evidenceQuote || '').trim().slice(0, 260),
                    selectedLevelId: resolved.selectedLevelId,
                    selectedLevelLabel: resolved.selectedLevelLabel,
                };
            });

            const rawSum = resolvedSubs.reduce((sum, s) => sum + s.score, 0);
            const criterionScore = round1(clamp(rawSum, 0, criterion.maxScore));
            const combinedEvidence =
                (aiItem?.evidenceQuote || '').trim().slice(0, 260) ||
                resolvedSubs
                    .map((s) => s.evidenceQuote)
                    .filter(Boolean)
                    .slice(0, 2)
                    .join(' • ')
                    .slice(0, 260);
            const combinedReasoning =
                (aiItem?.analysis || aiItem?.reasoning || '').trim().slice(0, 600) ||
                `Akumulasi ${resolvedSubs.length} sub-aspek: ${resolvedSubs.map((s) => `${s.title} (${s.score}/${s.maxScore})`).join(', ')}.`;

            return {
                criterionId: criterion.id,
                title: criterion.title,
                score: criterionScore,
                maxScore: criterion.maxScore,
                reasoning: combinedReasoning,
                evidenceQuote: combinedEvidence,
                subBreakdown: resolvedSubs,
            };
        }

        // Case 2: Single-layer criterion (with optional levels[])
        if (!aiItem) {
            hasIncomplete = true;
            return {
                criterionId: criterion.id,
                title: criterion.title,
                score: 0,
                maxScore: criterion.maxScore,
                reasoning: 'Kriteria ini belum dievaluasi oleh AI. Harap periksa manual.',
                evidenceQuote: '',
            };
        }

        const resolved = resolveScoreFromLevels({
            levels: critLevels,
            selectedLevelId: aiItem.selectedLevelId,
            fallbackScore: aiItem.score,
            maxScore: criterion.maxScore,
        });
        if (resolved.hadLevelMismatch) {
            hasLevelMismatch = true;
        }

        return {
            criterionId: criterion.id,
            title: criterion.title,
            score: resolved.score,
            maxScore: criterion.maxScore,
            reasoning: normalizeTextReasoning(aiItem.analysis, aiItem.reasoning),
            evidenceQuote: (aiItem.evidenceQuote || '').trim().slice(0, 260),
            ...(resolved.selectedLevelId ? { selectedLevelId: resolved.selectedLevelId } : {}),
            ...(resolved.selectedLevelLabel ? { selectedLevelLabel: resolved.selectedLevelLabel } : {}),
        };
    });

    if (hasIncomplete) detectedFlags.add('INCOMPLETE_AI_EVALUATION');
    if (hasLevelMismatch) detectedFlags.add('LEVEL_MISMATCH');

    const totalEarned = breakdown.reduce((s, b) => s + b.score, 0);
    const totalMax = breakdown.reduce((s, b) => s + b.maxScore, 0);
    const computedGrade = totalMax > 0 ? Math.max(0, Math.min(100, Math.round((totalEarned / totalMax) * 100))) : 0;

    const mergedFlags = Array.from(detectedFlags);
    const needsLowConfidence =
        mergedFlags.includes('PARTIAL_DOCUMENT') ||
        mergedFlags.includes('SCAN_BLURRY') ||
        mergedFlags.includes('INCOMPLETE_AI_EVALUATION');

    const confidence: AiConfidence = needsLowConfidence ? 'LOW' : params.aiConfidence;

    return {
        breakdown,
        computedGrade,
        confidence,
        flags: mergedFlags,
    };
}
