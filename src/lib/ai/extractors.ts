import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { downloadDriveFile, parseDriveLink } from '@/lib/drive';

export const MAX_SERVER_DOWNLOAD_BYTES = 15 * 1024 * 1024; // 15 MB for server-to-server Drive link download
export const MAX_SCANNED_PDF_PAGES_HINT = 25;
export const MIN_DIGITAL_PDF_TEXT_CHARS = 80;

export type ExtractionStatus = 'OK' | 'NEEDS_ACCESS' | 'UNSUPPORTED' | 'FAILED';

export interface ExtractionResult {
    status: ExtractionStatus;
    text: string;
    attachmentBuffer?: Buffer | null;
    attachmentMimeType?: string | null;
    sourceSummary: string;
    extraFlags: string[];
    errorMessage?: string;
    resolvedDriveFileId?: string | null;
    resolvedMimeType?: string | null;
}

function isLikelyHtmlLogin(buffer: Buffer, contentType: string): boolean {
    const ct = contentType.toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) {
        return false;
    }
    const snippet = buffer.subarray(0, 4096).toString('utf8').toLowerCase();
    return (
        snippet.includes('accounts.google.com') ||
        snippet.includes('servicelogin') ||
        snippet.includes('sign in') ||
        snippet.includes('google drive - access denied') ||
        snippet.includes('you need access') ||
        snippet.includes('virus scan warning') ||
        snippet.includes('<!doctype html') ||
        snippet.includes('<html')
    );
}

/**
 * Extract text & page count from a PDF buffer using unpdf (serverless-safe).
 */
export async function parsePdfBuffer(buffer: Buffer): Promise<{ text: string; numPages: number; isDigitalText: boolean }> {
    try {
        const uint8 = new Uint8Array(buffer);
        const pdf = await getDocumentProxy(uint8);
        const numPages = pdf.numPages || 0;
        const result = await extractText(pdf, { mergePages: true });
        const rawText = Array.isArray(result.text) ? result.text.join('\n\n') : (result.text || '');
        const clean = rawText.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').trim();
        const avgCharsPerPage = numPages > 0 ? clean.length / numPages : clean.length;

        // Treat as digital PDF when there is substantial text layer.
        const isDigitalText = clean.length >= MIN_DIGITAL_PDF_TEXT_CHARS && (numPages <= 1 || avgCharsPerPage >= 40);
        return { text: clean, numPages, isDigitalText };
    } catch (err) {
        console.warn('[parsePdfBuffer] Failed to extract PDF text layer, falling back to multimodal:', err);
        return { text: '', numPages: 0, isDigitalText: false };
    }
}

export async function parseDocxBuffer(buffer: Buffer): Promise<string> {
    const res = await mammoth.extractRawText({ buffer });
    return (res.value || '').replace(/\u0000/g, '').trim();
}

/**
 * Extract content from a single uploaded buffer (used for both teacher rubrics & student files).
 */
export async function extractFromBuffer(
    buffer: Buffer,
    mimeType: string,
    fileName?: string | null,
    supportsNativePdf = true
): Promise<ExtractionResult> {
    const lowerMime = (mimeType || '').toLowerCase();
    const lowerName = (fileName || '').toLowerCase();

    // Plain text / CSV / Markdown / code
    if (
        lowerMime.startsWith('text/') ||
        lowerMime === 'application/json' ||
        /\.(txt|md|csv|html|js|ts|py|sql)$/i.test(lowerName)
    ) {
        const text = buffer.toString('utf8').replace(/\u0000/g, '').trim();
        if (!text) {
            return {
                status: 'FAILED',
                text: '',
                sourceSummary: 'File teks kosong',
                extraFlags: [],
                errorMessage: 'Isi file teks kosong.',
            };
        }
        return {
            status: 'OK',
            text,
            sourceSummary: `File teks (${text.length} karakter)`,
            extraFlags: [],
            resolvedMimeType: mimeType || 'text/plain',
        };
    }

    // DOCX
    if (
        lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        lowerName.endsWith('.docx')
    ) {
        try {
            const text = await parseDocxBuffer(buffer);
            if (!text) {
                return {
                    status: 'FAILED',
                    text: '',
                    sourceSummary: 'DOCX tanpa teks',
                    extraFlags: [],
                    errorMessage: 'File DOCX tidak memiliki teks yang dapat diekstrak (mungkin hanya berisi gambar).',
                };
            }
            return {
                status: 'OK',
                text,
                sourceSummary: `DOCX (${text.split(/\s+/).length} kata)`,
                extraFlags: [],
                resolvedMimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            };
        } catch (err) {
            return {
                status: 'FAILED',
                text: '',
                sourceSummary: 'DOCX rusak/tidak terbaca',
                extraFlags: [],
                errorMessage: `Gagal membaca file DOCX: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
    }

    // Legacy .doc not supported by mammoth
    if (lowerMime === 'application/msword' || (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx'))) {
        return {
            status: 'UNSUPPORTED',
            text: '',
            sourceSummary: 'Format .doc lama',
            extraFlags: [],
            errorMessage: 'Format Word lama (.doc) belum didukung. Simpan ulang sebagai .docx atau .pdf.',
        };
    }

    // PDF — Dual-Path Strategy (digital text first for >10 pages; fallback to native multimodal for scans)
    if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
        const pdfInfo = await parsePdfBuffer(buffer);

        if (pdfInfo.isDigitalText) {
            return {
                status: 'OK',
                text: pdfInfo.text,
                sourceSummary: `PDF digital${pdfInfo.numPages ? ` (${pdfInfo.numPages} halaman)` : ''}`,
                extraFlags: [],
                resolvedMimeType: 'application/pdf',
            };
        }

        // Scanned / image-based PDF
        if (!supportsNativePdf) {
            return {
                status: 'UNSUPPORTED',
                text: '',
                sourceSummary: `PDF scan${pdfInfo.numPages ? ` (${pdfInfo.numPages} halaman)` : ''}`,
                extraFlags: [],
                errorMessage:
                    'Dokumen ini berupa PDF scan/gambar tanpa layer teks. Gunakan provider Google Gemini di menu Asisten Penilaian AI agar dapat dibaca otomatis, atau tinjau secara manual.',
                resolvedMimeType: 'application/pdf',
            };
        }

        const extraFlags: string[] = [];
        if (pdfInfo.numPages > MAX_SCANNED_PDF_PAGES_HINT) {
            extraFlags.push('PARTIAL_DOCUMENT');
        }

        return {
            status: 'OK',
            text: pdfInfo.text, // may be empty or tiny
            attachmentBuffer: buffer,
            attachmentMimeType: 'application/pdf',
            sourceSummary: `PDF scan/gambar${pdfInfo.numPages ? ` (${pdfInfo.numPages} halaman)` : ''}`,
            extraFlags,
            resolvedMimeType: 'application/pdf',
        };
    }

    // Images
    if (lowerMime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lowerName)) {
        const normalizedMime = lowerMime.startsWith('image/')
            ? lowerMime
            : lowerName.endsWith('.png')
                ? 'image/png'
                : lowerName.endsWith('.webp')
                    ? 'image/webp'
                    : 'image/jpeg';

        return {
            status: 'OK',
            text: '',
            attachmentBuffer: buffer,
            attachmentMimeType: normalizedMime,
            sourceSummary: `Gambar (${normalizedMime.replace('image/', '').toUpperCase()})`,
            extraFlags: [],
            resolvedMimeType: normalizedMime,
        };
    }

    return {
        status: 'UNSUPPORTED',
        text: '',
        sourceSummary: `Format tidak didukung (${mimeType || fileName || 'tidak diketahui'})`,
        extraFlags: [],
        errorMessage: 'Format file belum didukung untuk pemeriksaan otomatis. Harap periksa secara manual.',
    };
}

async function fetchPublicUrlSafe(
    url: string,
    maxBytes = MAX_SERVER_DOWNLOAD_BYTES
): Promise<
    | { ok: true; buffer: Buffer; contentType: string; contentDisposition: string }
    | { ok: false; status: ExtractionStatus; message: string }
> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
        const res = await fetch(url, {
            redirect: 'follow',
            signal: controller.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; LMSMapelBot/1.0)',
            },
        });

        // Verify redirected final URL is still Google-owned (SSRF defense)
        if (res.url) {
            const finalHost = new URL(res.url).hostname.toLowerCase();
            if (
                finalHost === 'accounts.google.com' ||
                finalHost.endsWith('.accounts.google.com')
            ) {
                return {
                    ok: false,
                    status: 'NEEDS_ACCESS',
                    message: 'Link Google Drive belum dibuka untuk umum. Minta siswa mengatur akses ke "Siapa saja yang memiliki link dapat melihat".',
                };
            }
            const allowedFinal =
                finalHost === 'drive.google.com' ||
                finalHost === 'docs.google.com' ||
                finalHost.endsWith('.googleusercontent.com') ||
                finalHost === 'drive.usercontent.google.com';
            if (!allowedFinal) {
                return {
                    ok: false,
                    status: 'FAILED',
                    message: 'Redirect URL mengarah ke domain di luar Google Drive dan diblokir demi keamanan.',
                };
            }
        }

        if (res.status === 401 || res.status === 403) {
            return {
                ok: false,
                status: 'NEEDS_ACCESS',
                message: 'Akses file Google Drive terkunci. Pastikan siswa mengaktifkan "Siapa saja yang memiliki link dapat melihat".',
            };
        }
        if (!res.ok) {
            return {
                ok: false,
                status: 'FAILED',
                message: `Gagal mengunduh file dari Google Drive (HTTP ${res.status}).`,
            };
        }

        const contentLength = Number(res.headers.get('content-length') || 0);
        if (contentLength > maxBytes) {
            return {
                ok: false,
                status: 'UNSUPPORTED',
                message: `Ukuran file terlalu besar (${(contentLength / (1024 * 1024)).toFixed(1)} MB). Maksimal ${Math.round(maxBytes / (1024 * 1024))} MB untuk Asisten Penilaian AI.`,
            };
        }

        const contentType = res.headers.get('content-type') || 'application/octet-stream';
        const contentDisposition = res.headers.get('content-disposition') || '';
        const arr = await res.arrayBuffer();
        const buffer = Buffer.from(arr);

        if (buffer.byteLength > maxBytes) {
            return {
                ok: false,
                status: 'UNSUPPORTED',
                message: `Ukuran file melebihi batas ${Math.round(maxBytes / (1024 * 1024))} MB.`,
            };
        }

        if (isLikelyHtmlLogin(buffer, contentType)) {
            return {
                ok: false,
                status: 'NEEDS_ACCESS',
                message: 'Link Google Drive belum publik (mengembalikan halaman login/peringatan). Pastikan akses disetel "Siapa saja yang memiliki link".',
            };
        }

        return { ok: true, buffer, contentType, contentDisposition };
    } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
            return { ok: false, status: 'FAILED', message: 'Waktu unduh file dari Google Drive habis (timeout).' };
        }
        return {
            ok: false,
            status: 'FAILED',
            message: `Gagal mengambil file dari Google Drive: ${err instanceof Error ? err.message : String(err)}`,
        };
    } finally {
        clearTimeout(timer);
    }
}

function guessFileNameFromDisposition(disposition: string, fallback?: string | null): string | null {
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
        try {
            return decodeURIComponent(utf8Match[1]);
        } catch {
            return utf8Match[1];
        }
    }
    const basicMatch = disposition.match(/filename="?([^";]+)"?/i);
    return basicMatch?.[1] || fallback || null;
}

/**
 * Extracts student submission content from text + optional Drive file/link.
 */
export async function extractSubmissionContent(params: {
    content?: string | null;
    fileUrl?: string | null;
    fileName?: string | null;
    driveFileId?: string | null;
    fileMimeType?: string | null;
    supportsNativePdf: boolean;
}): Promise<ExtractionResult> {
    const directText = (params.content || '').trim();
    const fileUrl = (params.fileUrl || '').trim();
    const knownFileId = (params.driveFileId || '').trim() || null;

    // Pure text submission
    if (!fileUrl && !knownFileId) {
        if (!directText) {
            return {
                status: 'FAILED',
                text: '',
                sourceSummary: 'Jawaban kosong',
                extraFlags: [],
                errorMessage: 'Tidak ada teks jawaban maupun tautan file.',
            };
        }
        return {
            status: 'OK',
            text: directText,
            sourceSummary: `Teks langsung (${directText.split(/\s+/).length} kata)`,
            extraFlags: [],
        };
    }

    const parsedLink = parseDriveLink(fileUrl);

    if (parsedLink.kind === 'CANVA') {
        if (directText.length >= 20) {
            return {
                status: 'OK',
                text: directText,
                sourceSummary: 'Teks langsung + Link Canva (Canva dicek manual)',
                extraFlags: ['CANVA_LINK_MANUAL'],
            };
        }
        return {
            status: 'UNSUPPORTED',
            text: directText,
            sourceSummary: 'Link Canva',
            extraFlags: ['CANVA_LINK_MANUAL'],
            errorMessage: 'Link Canva tidak dapat diekstrak otomatis. Harap periksa desain siswa secara manual.',
        };
    }

    if (parsedLink.kind === 'FOLDER') {
        return {
            status: 'UNSUPPORTED',
            text: directText,
            sourceSummary: 'Link folder Google Drive',
            extraFlags: [],
            errorMessage: 'Siswa menempel link folder Google Drive, bukan satu file tunggal. Minta siswa mengirim link file atau cek manual.',
        };
    }

    if (parsedLink.kind === 'OTHER') {
        if (directText.length >= 20) {
            return {
                status: 'OK',
                text: directText,
                sourceSummary: 'Teks langsung + Link eksternal',
                extraFlags: ['EXTERNAL_LINK_MANUAL'],
            };
        }
        return {
            status: 'UNSUPPORTED',
            text: directText,
            sourceSummary: `Link eksternal (${parsedLink.host || 'web'})`,
            extraFlags: ['EXTERNAL_LINK_MANUAL'],
            errorMessage: 'Link di luar Google Drive tidak dapat dibaca otomatis. Harap periksa secara manual.',
        };
    }

    const fileId = knownFileId || parsedLink.id;
    if (!fileId) {
        if (directText) {
            return {
                status: 'OK',
                text: directText,
                sourceSummary: 'Teks langsung (link tidak valid)',
                extraFlags: [],
            };
        }
        return {
            status: 'FAILED',
            text: '',
            sourceSummary: 'Link tidak valid',
            extraFlags: [],
            errorMessage: 'Tautan Google Drive tidak valid atau ID file tidak ditemukan.',
        };
    }

    // 1. Try public Google Workspace export URLs first for Docs/Sheets/Slides
    let fetchTargetUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    if (parsedLink.kind === 'GOOGLE_DOC') {
        fetchTargetUrl = `https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=txt`;
    } else if (parsedLink.kind === 'GOOGLE_SHEET') {
        fetchTargetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(fileId)}/export?format=csv`;
    } else if (parsedLink.kind === 'GOOGLE_SLIDE') {
        fetchTargetUrl = `https://docs.google.com/presentation/d/${encodeURIComponent(fileId)}/export?format=pdf`;
    }

    const publicRes = await fetchPublicUrlSafe(fetchTargetUrl);
    let fileBuffer: Buffer | null = null;
    let fileMime = params.fileMimeType || '';
    let resolvedName = params.fileName || null;

    if (publicRes.ok) {
        fileBuffer = publicRes.buffer;
        fileMime = publicRes.contentType.split(';')[0].trim() || fileMime;
        resolvedName = guessFileNameFromDisposition(publicRes.contentDisposition, params.fileName);
    } else {
        // 2. Fallback: Authenticated Google Drive API (for files uploaded directly to teacher Drive)
        const apiRes = await downloadDriveFile(fileId, MAX_SERVER_DOWNLOAD_BYTES);
        if (apiRes.ok) {
            fileBuffer = apiRes.buffer;
            fileMime = apiRes.mimeType || fileMime;
            resolvedName = apiRes.name || params.fileName || null;
        } else {
            // If student also wrote direct text, still allow grading text while flagging file issue
            if (directText.length >= 20) {
                return {
                    status: 'OK',
                    text: directText,
                    sourceSummary: 'Teks langsung (file Drive gagal diakses)',
                    extraFlags: [publicRes.status === 'NEEDS_ACCESS' ? 'DRIVE_ACCESS_LOCKED' : 'DRIVE_READ_FAILED'],
                    resolvedDriveFileId: fileId,
                };
            }
            return {
                status: publicRes.status,
                text: '',
                sourceSummary: publicRes.status === 'NEEDS_ACCESS' ? 'Akses Drive terkunci' : 'Gagal membaca file Drive',
                extraFlags: [],
                errorMessage: publicRes.message,
                resolvedDriveFileId: fileId,
            };
        }
    }

    if (!fileBuffer) {
        return {
            status: 'FAILED',
            text: directText,
            sourceSummary: 'File kosong',
            extraFlags: [],
            errorMessage: 'File dari Google Drive kosong.',
            resolvedDriveFileId: fileId,
        };
    }

    const extracted = await extractFromBuffer(fileBuffer, fileMime, resolvedName, params.supportsNativePdf);
    const combinedText = [directText, extracted.text].filter(Boolean).join('\n\n---\n\n').trim();

    if (extracted.status !== 'OK') {
        if (directText.length >= 20) {
            return {
                status: 'OK',
                text: directText,
                sourceSummary: `Teks langsung (lampiran: ${extracted.sourceSummary})`,
                extraFlags: [...extracted.extraFlags, 'ATTACHMENT_UNREADABLE'],
                resolvedDriveFileId: fileId,
                resolvedMimeType: extracted.resolvedMimeType || fileMime,
            };
        }
        return {
            ...extracted,
            resolvedDriveFileId: fileId,
            resolvedMimeType: extracted.resolvedMimeType || fileMime,
        };
    }

    return {
        ...extracted,
        text: combinedText,
        sourceSummary: directText ? `Teks + ${extracted.sourceSummary}` : extracted.sourceSummary,
        resolvedDriveFileId: fileId,
        resolvedMimeType: extracted.resolvedMimeType || fileMime,
    };
}
