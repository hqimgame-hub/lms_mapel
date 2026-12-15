import { z } from 'zod';

export const NISN_REGEX = /^\d{10}$/;

/**
 * Menormalkan input NISN (menghapus spasi depan/belakang dan mengonversi tipe nilai dari Excel/form ke string).
 */
export function normalizeNisn(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    return String(raw).trim();
}

/**
 * Memvalidasi format NISN siswa (wajib tepat 10 digit angka) dan memberikan pesan error spesifik.
 */
export function validateNisnValue(raw: unknown): {
    valid: boolean;
    nisn: string;
    error?: string;
} {
    const nisn = normalizeNisn(raw);

    if (!nisn) {
        return { valid: false, nisn, error: 'NISN wajib diisi' };
    }

    if (/[eE][+-]?\d+/.test(nisn)) {
        return {
            valid: false,
            nisn,
            error: 'Format NISN terbaca sebagai notasi ilmiah Excel. Ubah format kolom NISN menjadi Text.',
        };
    }

    if (!/^\d+$/.test(nisn)) {
        return {
            valid: false,
            nisn,
            error: 'NISN hanya boleh berisi angka (tanpa spasi, huruf, atau tanda baca)',
        };
    }

    if (nisn.length < 10) {
        return {
            valid: false,
            nisn,
            error: `NISN hanya ${nisn.length} digit (wajib 10 digit). Jika diawali angka 0, periksa apakah angka 0 terpotong oleh Excel.`,
        };
    }

    if (nisn.length > 10) {
        return {
            valid: false,
            nisn,
            error: `NISN ${nisn.length} digit (maksimal tepat 10 digit)`,
        };
    }

    return { valid: true, nisn };
}

export const nisnSchema = z
    .string()
    .transform((val) => val.trim())
    .refine((val) => /^\d+$/.test(val), {
        message: 'NISN hanya boleh berisi angka',
    })
    .refine((val) => val.length === 10, {
        message: 'NISN harus tepat 10 digit angka',
    });
