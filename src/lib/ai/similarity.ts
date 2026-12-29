import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { ensureAiGradingTables } from '@/lib/auto-migrate';
import { sha256Hex } from './crypto';
import type { SimilarityMatch } from './schemas';

const MIN_WORDS_FOR_SIMILARITY = 30;
const MIN_CHARS_FOR_SIMILARITY = 180;
const TEMPLATE_DOC_FREQ_RATIO = 0.7; // Ignore 3-grams appearing in >70% of submissions (likely LKPD prompt/template)
const MIN_DOCS_FOR_TEMPLATE_FILTER = 4;

export function normalizeTextForSimilarity(raw: string): string {
    return raw
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function computeTextHash(raw: string): string | null {
    const normalized = normalizeTextForSimilarity(raw);
    if (normalized.length < MIN_CHARS_FOR_SIMILARITY) return null;
    if (normalized.split(' ').length < MIN_WORDS_FOR_SIMILARITY) return null;
    return sha256Hex(normalized);
}

function tokenizeWords(normalized: string): string[] {
    if (!normalized) return [];
    return normalized.split(' ').filter((w) => w.length >= 2);
}

function buildShingles(tokens: string[], k = 3): Set<string> {
    const shingles = new Set<string>();
    if (tokens.length < k) {
        if (tokens.length > 0) shingles.add(tokens.join(' '));
        return shingles;
    }
    for (let i = 0; i <= tokens.length - k; i++) {
        shingles.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
    }
    return shingles;
}

function buildTermFreq(tokens: string[], ignoredWords?: Set<string>): Map<string, number> {
    const freq = new Map<string, number>();
    for (const t of tokens) {
        if (ignoredWords?.has(t)) continue;
        freq.set(t, (freq.get(t) || 0) + 1);
    }
    return freq;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>, commonShingles: Set<string>): number {
    let intersection = 0;
    let sizeA = 0;
    let sizeB = 0;

    for (const s of a) {
        if (commonShingles.has(s)) continue;
        sizeA++;
        if (b.has(s)) intersection++;
    }
    for (const s of b) {
        if (commonShingles.has(s)) continue;
        sizeB++;
    }

    const union = sizeA + sizeB - intersection;
    if (union <= 0) return 0;
    return intersection / union;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;

    for (const [term, countA] of a.entries()) {
        normA += countA * countA;
        const countB = b.get(term);
        if (countB) dot += countA * countB;
    }
    for (const countB of b.values()) {
        normB += countB * countB;
    }

    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function computePairSimilarity(
    docA: PreparedDoc,
    docB: PreparedDoc,
    commonShingles: Set<string>
): { pct: number; method: 'EXACT_HASH' | 'TEXT_OVERLAP' } {
    if (docA.hash && docB.hash && docA.hash === docB.hash) {
        return { pct: 100, method: 'EXACT_HASH' };
    }

    const jac = jaccardSimilarity(docA.shingles, docB.shingles, commonShingles);
    const cos = cosineSimilarity(docA.tf, docB.tf);

    // Weighted blend: shingle Jaccard catches exact copy-paste blocks; Cosine handles mild word swaps.
    const combined = jac * 0.6 + cos * 0.4;
    const pct = Math.max(0, Math.min(100, Math.round(combined * 100)));
    return { pct, method: 'TEXT_OVERLAP' };
}

interface PreparedDoc {
    submissionId: string;
    studentId: string;
    studentName: string;
    studentUsername: string;
    className: string;
    assignmentId: string;
    assignmentTitle: string;
    hash: string | null;
    tokens: string[];
    shingles: Set<string>;
    tf: Map<string, number>;
}

function normalizeTitleKey(title: string): string {
    return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Finds all peer assignments belonging to the same task across parallel classes taught by the same teacher.
 */
async function findRelatedAssignmentIds(assignmentId: string): Promise<{
    assignmentIds: string[];
    threshold: number;
    templateShingles: Set<string>;
}> {
    const current = await prisma.assignment.findUnique({
        where: { id: assignmentId },
        select: {
            id: true,
            title: true,
            description: true,
            aiGradingNotes: true,
            aiRubricJson: true,
            assignmentGroupId: true,
            similarityThreshold: true,
            course: {
                select: {
                    teacherId: true,
                    subjectId: true,
                },
            },
        },
    });

    if (!current) {
        return { assignmentIds: [assignmentId], threshold: 80, templateShingles: new Set() };
    }

    const threshold = Math.max(50, Math.min(100, current.similarityThreshold || 80));

    // Build template shingles from assignment description so copied prompt text is excluded from similarity.
    const templateTextParts = [current.description || ''];
    if (Array.isArray(current.aiRubricJson)) {
        for (const item of current.aiRubricJson as Array<{ title?: string; description?: string }>) {
            if (item?.title) templateTextParts.push(item.title);
            if (item?.description) templateTextParts.push(item.description);
        }
    }
    const templateTokens = tokenizeWords(normalizeTextForSimilarity(templateTextParts.join(' ')));
    const templateShingles = buildShingles(templateTokens, 3);

    const peers = current.assignmentGroupId
        ? await prisma.assignment.findMany({
              where: { assignmentGroupId: current.assignmentGroupId },
              select: { id: true },
          })
        : await prisma.assignment.findMany({
              where: {
                  course: {
                      teacherId: current.course.teacherId,
                      subjectId: current.course.subjectId,
                  },
              },
              select: { id: true, title: true },
          }).then((rows) => {
              const targetKey = normalizeTitleKey(current.title);
              return rows.filter((r) => normalizeTitleKey(r.title) === targetKey);
          });

    const ids = Array.from(new Set([current.id, ...peers.map((p) => p.id)]));
    return { assignmentIds: ids, threshold, templateShingles };
}

/**
 * Computes and persists symmetric cross-class similarity across all submissions for a task group.
 * Fast local algorithm — zero LLM API cost and works even when AI grading is disabled.
 */
export async function runSimilarityCheckForAssignment(assignmentId: string): Promise<{
    checkedCount: number;
    flaggedCount: number;
    threshold: number;
}> {
    await ensureAiGradingTables();

    const { assignmentIds, threshold, templateShingles } = await findRelatedAssignmentIds(assignmentId);

    const submissions = await prisma.submission.findMany({
        where: {
            assignmentId: { in: assignmentIds },
            status: { in: ['SUBMITTED', 'GRADED'] },
        },
        select: {
            id: true,
            studentId: true,
            content: true,
            extractedText: true,
            extractedTextHash: true,
            assignmentId: true,
            student: { select: { name: true, username: true } },
            assignment: {
                select: {
                    title: true,
                    course: { select: { class: { select: { name: true } } } },
                },
            },
        },
    });

    const prepared: PreparedDoc[] = [];
    const docFreq = new Map<string, number>();

    for (const sub of submissions) {
        const rawText = (sub.extractedText || sub.content || '').trim();
        const normalized = normalizeTextForSimilarity(rawText);
        if (normalized.length < MIN_CHARS_FOR_SIMILARITY) continue;

        const tokens = tokenizeWords(normalized);
        if (tokens.length < MIN_WORDS_FOR_SIMILARITY) continue;

        const shingles = buildShingles(tokens, 3);
        const hash = sub.extractedTextHash || sha256Hex(normalized);

        for (const s of shingles) {
            docFreq.set(s, (docFreq.get(s) || 0) + 1);
        }

        prepared.push({
            submissionId: sub.id,
            studentId: sub.studentId,
            studentName: sub.student.name,
            studentUsername: sub.student.username,
            className: sub.assignment.course.class.name,
            assignmentId: sub.assignmentId,
            assignmentTitle: sub.assignment.title,
            hash,
            tokens,
            shingles,
            tf: buildTermFreq(tokens),
        });
    }

    // Build ignored shingle set (prompt template + shingles appearing in >70% of docs)
    const commonShingles = new Set<string>(templateShingles);
    if (prepared.length >= MIN_DOCS_FOR_TEMPLATE_FILTER) {
        const minDocs = Math.ceil(prepared.length * TEMPLATE_DOC_FREQ_RATIO);
        for (const [shingle, count] of docFreq.entries()) {
            if (count >= minDocs) {
                commonShingles.add(shingle);
            }
        }
    }

    const matchMap = new Map<string, SimilarityMatch[]>();
    const topPctMap = new Map<string, number>();

    for (const doc of prepared) {
        matchMap.set(doc.submissionId, []);
        topPctMap.set(doc.submissionId, 0);
    }

    for (let i = 0; i < prepared.length; i++) {
        for (let j = i + 1; j < prepared.length; j++) {
            const a = prepared[i];
            const b = prepared[j];
            if (a.studentId === b.studentId) continue;

            const { pct, method } = computePairSimilarity(a, b, commonShingles);

            if (pct > (topPctMap.get(a.submissionId) || 0)) topPctMap.set(a.submissionId, pct);
            if (pct > (topPctMap.get(b.submissionId) || 0)) topPctMap.set(b.submissionId, pct);

            if (pct >= threshold) {
                matchMap.get(a.submissionId)!.push({
                    matchedSubmissionId: b.submissionId,
                    studentName: b.studentName,
                    studentUsername: b.studentUsername,
                    className: b.className,
                    assignmentId: b.assignmentId,
                    assignmentTitle: b.assignmentTitle,
                    isCrossClass: a.className !== b.className,
                    similarityPct: pct,
                    method,
                });
                matchMap.get(b.submissionId)!.push({
                    matchedSubmissionId: a.submissionId,
                    studentName: a.studentName,
                    studentUsername: a.studentUsername,
                    className: a.className,
                    assignmentId: a.assignmentId,
                    assignmentTitle: a.assignmentTitle,
                    isCrossClass: a.className !== b.className,
                    similarityPct: pct,
                    method,
                });
            }
        }
    }

    const now = new Date();
    let flaggedCount = 0;

    await Promise.all(
        prepared.map((doc) => {
            const matches = (matchMap.get(doc.submissionId) || []).sort(
                (x, y) => y.similarityPct - x.similarityPct
            );
            const topPct = topPctMap.get(doc.submissionId) || 0;
            const isFlagged = matches.length > 0;
            if (isFlagged) flaggedCount++;

            return prisma.submissionSimilarity.upsert({
                where: { submissionId: doc.submissionId },
                create: {
                    submissionId: doc.submissionId,
                    topSimilarityPct: topPct,
                    isFlagged,
                    matchesJson: matches as unknown as Prisma.InputJsonValue,
                    checkedAt: now,
                },
                update: {
                    topSimilarityPct: topPct,
                    isFlagged,
                    matchesJson: matches as unknown as Prisma.InputJsonValue,
                    checkedAt: now,
                },
            });
        })
    );

    return { checkedCount: prepared.length, flaggedCount, threshold };
}
