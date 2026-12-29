import { google } from 'googleapis';
import { createReadStream } from 'fs';

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

export function extractFolderId(input?: string | null): string | null {
    if (!input) return null;
    const trimmed = input.trim();
    if (!trimmed) return null;

    // Match /folders/ID or /d/ID
    const folderMatch = trimmed.match(/\/(?:folders|d)\/([a-zA-Z0-9_-]+)/);
    if (folderMatch && folderMatch[1]) {
        return folderMatch[1];
    }

    // Match query parameter ?id=ID or &id=ID or ?fileId=ID
    const idParam = trimmed.match(/[?&](?:id|fileId)=([a-zA-Z0-9_-]+)/);
    if (idParam && idParam[1]) {
        return idParam[1];
    }

    // Pure ID string (alphanumeric with - and _)
    if (!trimmed.includes('/') && /^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
        return trimmed;
    }

    // Fallback: match any 25+ char string
    const matchAnyId = trimmed.match(/([a-zA-Z0-9_-]{25,50})/);
    if (matchAnyId && matchAnyId[1]) {
        return matchAnyId[1];
    }

    return null;
}

import { Readable } from 'stream';

function getCredentials() {
    let clientEmail: string | undefined = undefined;
    let privateKey: string | undefined = undefined;

    // Support single JSON env var (Opsi B)
    const jsonCredentials = process.env.GOOGLE_DRIVE_CREDENTIALS;
    if (jsonCredentials) {
        try {
            const parsed = JSON.parse(jsonCredentials);
            clientEmail = parsed.client_email || parsed.clientEmail;
            privateKey = parsed.private_key || parsed.privateKey;
        } catch (e) {
            console.error("Failed to parse GOOGLE_DRIVE_CREDENTIALS JSON:", e);
        }
    }

    // Fallback to individual env vars
    if (!clientEmail) {
        const rawEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
        clientEmail = rawEmail ? rawEmail.replace(/[,"]/g, '').trim() : undefined;
    }

    if (!privateKey) {
        privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
        if (privateKey && privateKey.startsWith('"') && privateKey.endsWith('"')) {
            privateKey = privateKey.slice(1, -1);
        }
    }

    return { clientEmail, privateKey };
}

/**
 * Inisialisasi client Google Drive:
 * 1. Prioritaskan OAuth 2.0 (Akun Gmail Pribadi — memakai kuota 15 GB gratis)
 * 2. Fallback ke Service Account (Google Workspace / Shared Drive)
 */
function getDriveInstance() {
    // 1. Cek mode OAuth 2.0 (Akun Gmail Pribadi)
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    const refreshToken = process.env.GOOGLE_REFRESH_TOKEN?.trim();

    if (clientId && clientSecret && refreshToken) {
        const oauth2Client = new google.auth.OAuth2(clientId, clientSecret);
        oauth2Client.setCredentials({ refresh_token: refreshToken });
        return { drive: google.drive({ version: 'v3', auth: oauth2Client }), type: 'OAUTH' };
    }

    // 2. Fallback: Service Account (Google Workspace / Shared Drive)
    const { clientEmail, privateKey } = getCredentials();
    if (clientEmail && privateKey) {
        const auth = new google.auth.JWT({
            email: clientEmail,
            key: privateKey,
            scopes: SCOPES
        });
        return { drive: google.drive({ version: 'v3', auth }), type: 'SERVICE_ACCOUNT' };
    }

    return null;
}

export async function uploadToDrive(
    fileInput: string | Buffer,
    fileName: string,
    mimeType: string,
    folderId?: string
) {
    try {
        const driveAuth = getDriveInstance();

        if (!driveAuth) {
            console.error("Missing Google Drive credentials (OAuth or Service Account)");
            return {
                error: "Kredensial Google Drive belum lengkap di Environment Variable. Gunakan OAuth 2.0 (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) untuk Gmail pribadi atau Service Account untuk Google Workspace."
            };
        }

        const defaultFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
        const parsedFolderId = extractFolderId(folderId) || defaultFolderId;

        if (!parsedFolderId) {
            console.error("Missing parsedFolderId", { folderId, defaultFolderId });
            return { error: `Folder Google Drive belum ditentukan (Tersimpan: '${folderId || 'Kosong'}')` };
        }

        const drive = driveAuth.drive;

        const requestBody = {
            name: fileName,
            parents: [parsedFolderId],
        };

        const mediaBody = typeof fileInput === 'string'
            ? createReadStream(fileInput)
            : Readable.from(fileInput);

        const media = {
            mimeType,
            body: mediaBody,
        };

        const file = await drive.files.create({
            requestBody,
            media: media,
            supportsAllDrives: true,
            supportsTeamDrives: true,
            fields: 'id, webViewLink, webContentLink',
        });

        return {
            id: file.data.id,
            webViewLink: file.data.webViewLink,
            webContentLink: file.data.webContentLink
        };

    } catch (error: any) {
        console.error('Google Drive Upload Error Details:', error);
        return { error: error?.message || error?.toString() || "Google Drive Upload Error" };
    }
}

export interface ParsedDriveLink {
    kind: 'FOLDER' | 'FILE' | 'GOOGLE_DOC' | 'GOOGLE_SHEET' | 'GOOGLE_SLIDE' | 'CANVA' | 'OTHER' | 'INVALID';
    id: string | null;
    host: string | null;
}

const ALLOWED_DRIVE_HOSTS = new Set([
    'drive.google.com',
    'docs.google.com',
    'drive.usercontent.google.com',
]);

export function isAllowedDriveHost(hostname: string): boolean {
    return ALLOWED_DRIVE_HOSTS.has(hostname.toLowerCase());
}

/**
 * Classifies a submitted link (Drive folder vs file vs Google Workspace native vs Canva vs other).
 */
export function parseDriveLink(rawUrl?: string | null): ParsedDriveLink {
    if (!rawUrl) return { kind: 'INVALID', id: null, host: null };
    const trimmed = rawUrl.trim();
    if (!trimmed) return { kind: 'INVALID', id: null, host: null };

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return { kind: 'INVALID', id: null, host: null };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { kind: 'INVALID', id: null, host: null };
    }

    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname;

    if (host === 'canva.com' || host.endsWith('.canva.com')) {
        return { kind: 'CANVA', id: null, host };
    }

    if (!isAllowedDriveHost(host)) {
        return { kind: 'OTHER', id: null, host };
    }

    if (pathname.includes('/drive/folders/') || pathname.includes('/folders/')) {
        const m = pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
        return { kind: 'FOLDER', id: m?.[1] || null, host };
    }

    if (host === 'docs.google.com') {
        const docMatch = pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
        if (docMatch?.[1]) return { kind: 'GOOGLE_DOC', id: docMatch[1], host };

        const sheetMatch = pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
        if (sheetMatch?.[1]) return { kind: 'GOOGLE_SHEET', id: sheetMatch[1], host };

        const slideMatch = pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]+)/);
        if (slideMatch?.[1]) return { kind: 'GOOGLE_SLIDE', id: slideMatch[1], host };
    }

    const fileMatch = pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) return { kind: 'FILE', id: fileMatch[1], host };

    const dMatch = pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (dMatch?.[1]) return { kind: 'FILE', id: dMatch[1], host };

    const idParam = parsed.searchParams.get('id') || parsed.searchParams.get('fileId');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
        return { kind: 'FILE', id: idParam, host };
    }

    return { kind: 'INVALID', id: null, host };
}

/**
 * Downloads a file from Google Drive using configured OAuth/Service Account credentials.
 */
export async function downloadDriveFile(
    fileId: string,
    maxBytes = 15 * 1024 * 1024
): Promise<{ ok: true; buffer: Buffer; mimeType: string; name?: string } | { ok: false; code: 'NO_AUTH' | 'NOT_FOUND' | 'FORBIDDEN' | 'TOO_LARGE' | 'ERROR'; error: string }> {
    const driveAuth = getDriveInstance();
    if (!driveAuth) {
        return { ok: false, code: 'NO_AUTH', error: 'Kredensial Google Drive API server belum dikonfigurasi.' };
    }

    try {
        const drive = driveAuth.drive;
        const meta = await drive.files.get({
            fileId,
            fields: 'id, name, mimeType, size',
            supportsAllDrives: true,
        });

        const mimeType = meta.data.mimeType || 'application/octet-stream';
        const size = Number(meta.data.size || 0);
        if (size > maxBytes) {
            return {
                ok: false,
                code: 'TOO_LARGE',
                error: `Ukuran file (${(size / (1024 * 1024)).toFixed(1)} MB) melebihi batas analisis otomatis (${Math.round(maxBytes / (1024 * 1024))} MB).`,
            };
        }

        let resData: ArrayBuffer;
        let outMime = mimeType;
        if (mimeType === 'application/vnd.google-apps.document') {
            const exported = await drive.files.export({ fileId, mimeType: 'text/plain' }, { responseType: 'arraybuffer' });
            resData = exported.data as ArrayBuffer;
            outMime = 'text/plain';
        } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
            const exported = await drive.files.export({ fileId, mimeType: 'text/csv' }, { responseType: 'arraybuffer' });
            resData = exported.data as ArrayBuffer;
            outMime = 'text/csv';
        } else if (mimeType === 'application/vnd.google-apps.presentation') {
            const exported = await drive.files.export({ fileId, mimeType: 'application/pdf' }, { responseType: 'arraybuffer' });
            resData = exported.data as ArrayBuffer;
            outMime = 'application/pdf';
        } else {
            const dl = await drive.files.get(
                { fileId, alt: 'media', supportsAllDrives: true },
                { responseType: 'arraybuffer' }
            );
            resData = dl.data as ArrayBuffer;
        }

        const buffer = Buffer.from(resData);
        if (buffer.byteLength > maxBytes) {
            return {
                ok: false,
                code: 'TOO_LARGE',
                error: `Ukuran file melebihi batas analisis otomatis (${Math.round(maxBytes / (1024 * 1024))} MB).`,
            };
        }

        return { ok: true, buffer, mimeType: outMime, name: meta.data.name || undefined };
    } catch (error: any) {
        const status = error?.code || error?.response?.status;
        if (status === 404) {
            return { ok: false, code: 'NOT_FOUND', error: 'File tidak ditemukan di Google Drive.' };
        }
        if (status === 403) {
            return { ok: false, code: 'FORBIDDEN', error: 'Akses ke file Google Drive ditolak. Pastikan izin lihat telah dibuka.' };
        }
        return { ok: false, code: 'ERROR', error: error?.message || 'Gagal mengunduh file dari Google Drive.' };
    }
}

export async function getOrCreateFolder(folderName: string) {
    try {
        const driveAuth = getDriveInstance();
        const rootFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();

        if (!driveAuth || !rootFolderId) return null;

        const drive = driveAuth.drive;

        // Check if folder exists
        const query = `mimeType='application/vnd.google-apps.folder' and name='${folderName}' and '${rootFolderId}' in parents and trashed=false`;
        const res = await drive.files.list({
            q: query,
            fields: 'files(id, name)',
            spaces: 'drive',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
        });

        if (res.data.files && res.data.files.length > 0) {
            return res.data.files[0].id;
        }

        // Create folder if not exists
        const fileMetadata = {
            name: folderName,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [rootFolderId]
        };

        const file = await drive.files.create({
            requestBody: fileMetadata,
            supportsAllDrives: true,
            fields: 'id'
        });

        return file.data.id;

    } catch (error) {
        console.error('Google Drive Folder Error:', error);
        return null;
    }
}
