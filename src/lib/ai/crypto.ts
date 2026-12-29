import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function getEncryptionKey(): Buffer {
    const rawSecret =
        process.env.AI_KEY_ENCRYPTION_SECRET?.trim() ||
        process.env.AUTH_SECRET?.trim() ||
        process.env.NEXTAUTH_SECRET?.trim();

    if (!rawSecret) {
        throw new Error(
            'AI_KEY_ENCRYPTION_SECRET belum diatur di environment variable server.'
        );
    }

    // Derive deterministic 32-byte key with SHA-256 so hex/base64/passphrase secrets all work safely.
    return crypto.createHash('sha256').update(`lms-mapel-ai-key:${rawSecret}`).digest();
}

export function encryptApiKey(plainText: string): string {
    const trimmed = plainText.trim();
    if (!trimmed) {
        throw new Error('API Key tidak boleh kosong.');
    }

    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptApiKey(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
        throw new Error('Format API Key terenkripsi tidak valid.');
    }

    const [ivHex, authTagHex, encryptedHex] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const encrypted = Buffer.from(encryptedHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
}

export function maskApiKey(plainText: string): string {
    const trimmed = plainText.trim();
    if (trimmed.length <= 8) {
        return '••••••••';
    }
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function sha256Hex(input: string): string {
    return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}
