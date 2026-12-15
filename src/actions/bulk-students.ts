'use server';

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { nisnSchema, normalizeNisn, validateNisnValue } from "@/lib/validation/nisn";

export type BulkStudentInputRow = {
    rowNumber: number;
    nisn: string;
    name: string;
    password?: string;
    email?: string;
    className?: string;
};

export type BulkImportOptions = {
    targetClassId: string;
    passwordStrategy: 'NISN' | 'CUSTOM';
    customDefaultPassword?: string;
    useClassColumn?: boolean;
};

export type BulkValidationRowResult = {
    rowNumber: number;
    nisn: string;
    name: string;
    password: string;
    email: string | null;
    resolvedClassId: string | null;
    resolvedClassName: string;
    status: 'VALID' | 'SKIP_EXISTS' | 'ERROR';
    message: string;
    existingInfo?: {
        name: string;
        className: string | null;
    };
};

export type BulkValidateResponse = {
    success: boolean;
    message?: string;
    rows: BulkValidationRowResult[];
    summary: {
        total: number;
        valid: number;
        skipped: number;
        error: number;
    };
};

export type BulkImportBatchItem = {
    nisn: string;
    name: string;
    password: string;
    email: string | null;
    classId: string;
};

export type BulkImportBatchResponse = {
    success: boolean;
    message: string;
    createdCount: number;
    skippedCount: number;
    errors: { nisn: string; name: string; reason: string }[];
};

async function getAuthorizedClasses(userId: string, role: string): Promise<{ id: string; name: string }[]> {
    if (role === 'ADMIN') {
        return prisma.class.findMany({
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
        });
    }

    if (role === 'TEACHER') {
        const courses = await prisma.course.findMany({
            where: { teacherId: userId },
            select: {
                class: {
                    select: { id: true, name: true },
                },
            },
        });
        const map = new Map<string, { id: string; name: string }>();
        for (const c of courses) {
            if (!map.has(c.class.id)) {
                map.set(c.class.id, c.class);
            }
        }
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    }

    return [];
}

/**
 * Validasi dry-run data siswa hasil parsing Excel sebelum disimpan ke database.
 */
export async function validateBulkStudents(
    rows: BulkStudentInputRow[],
    options: BulkImportOptions
): Promise<BulkValidateResponse> {
    const emptySummary = { total: 0, valid: 0, skipped: 0, error: 0 };

    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return { success: false, message: 'Akses ditolak.', rows: [], summary: emptySummary };
    }

    if (!Array.isArray(rows) || rows.length === 0) {
        return { success: false, message: 'Tidak ada baris data siswa untuk divalidasi.', rows: [], summary: emptySummary };
    }

    if (rows.length > 1500) {
        return {
            success: false,
            message: 'Maksimal 1.500 baris per sekali unggah agar proses tetap stabil.',
            rows: [],
            summary: emptySummary,
        };
    }

    if (options.passwordStrategy === 'CUSTOM') {
        const customPwd = (options.customDefaultPassword || '').trim();
        if (customPwd.length < 6) {
            return {
                success: false,
                message: 'Password default kustom minimal harus 6 karakter.',
                rows: [],
                summary: emptySummary,
            };
        }
    }

    const authorizedClasses = await getAuthorizedClasses(session.user.id, session.user.role);
    if (authorizedClasses.length === 0) {
        return {
            success: false,
            message: 'Anda tidak memiliki akses kelas yang tersedia untuk mengimpor siswa.',
            rows: [],
            summary: emptySummary,
        };
    }

    const classById = new Map(authorizedClasses.map((c) => [c.id, c]));
    const classByLowerName = new Map(authorizedClasses.map((c) => [c.name.trim().toLowerCase(), c]));

    const emailValidator = z.string().email();
    const seenNisn = new Map<string, number>();
    const seenEmail = new Map<string, number>();

    // Pass 1: Validasi format & deteksi duplikat internal file Excel
    const preliminary = rows.map((row) => {
        const nisn = normalizeNisn(row.nisn);
        const name = (row.name || '').trim();
        const rawEmail = (row.email || '').trim();
        const email = rawEmail ? rawEmail.toLowerCase() : null;
        const rawPassword = (row.password || '').trim();
        const rowClassName = (row.className || '').trim();

        const errors: string[] = [];

        // 1. Validasi NISN
        const nisnCheck = validateNisnValue(nisn);
        if (!nisnCheck.valid) {
            errors.push(nisnCheck.error || 'NISN tidak valid');
        } else {
            const firstRow = seenNisn.get(nisn);
            if (firstRow !== undefined) {
                errors.push(`NISN duplikat di dalam file Excel (sama dengan baris ke-${firstRow})`);
            } else {
                seenNisn.set(nisn, row.rowNumber);
            }
        }

        // 2. Validasi Nama
        if (name.length < 3) {
            errors.push('Nama lengkap minimal 3 karakter');
        }

        // 3. Resolusi & Validasi Password
        const resolvedPassword = rawPassword
            ? rawPassword
            : options.passwordStrategy === 'NISN'
                ? nisn
                : (options.customDefaultPassword || '').trim();

        if (resolvedPassword.length < 6) {
            errors.push('Password minimal 6 karakter');
        }

        // 4. Validasi Email (jika diisi)
        if (email) {
            if (!emailValidator.safeParse(email).success) {
                errors.push('Format email tidak valid');
            } else {
                const firstEmailRow = seenEmail.get(email);
                if (firstEmailRow !== undefined) {
                    errors.push(`Email duplikat di dalam file Excel (baris ke-${firstEmailRow})`);
                } else {
                    seenEmail.set(email, row.rowNumber);
                }
            }
        }

        // 5. Resolusi Kelas
        let matchedClass: { id: string; name: string } | undefined;
        if (options.useClassColumn && session.user.role === 'ADMIN') {
            if (rowClassName) {
                matchedClass = classByLowerName.get(rowClassName.toLowerCase());
                if (!matchedClass) {
                    errors.push(`Kelas "${rowClassName}" tidak ditemukan di sistem`);
                }
            } else if (options.targetClassId) {
                matchedClass = classById.get(options.targetClassId);
            } else {
                errors.push('Kolom Kelas wajib diisi atau pilih kelas default');
            }
        } else {
            matchedClass = classById.get(options.targetClassId);
            if (!matchedClass) {
                errors.push('Kelas tujuan tidak valid atau bukan kelas yang Anda ampu');
            }
        }

        return {
            rowNumber: row.rowNumber,
            nisn,
            name,
            password: resolvedPassword,
            email,
            resolvedClassId: matchedClass?.id || null,
            resolvedClassName: matchedClass?.name || rowClassName || '-',
            localErrors: errors,
            nisnValid: nisnCheck.valid,
        };
    });

    // Pass 2: Cek ke database sekaligus dalam 1 query batch
    const candidateNisns = Array.from(
        new Set(preliminary.filter((r) => r.nisnValid).map((r) => r.nisn))
    );
    const candidateEmails = Array.from(
        new Set(preliminary.map((r) => r.email).filter((e): e is string => Boolean(e)))
    );

    const existingUsers =
        candidateNisns.length > 0 || candidateEmails.length > 0
            ? await prisma.user.findMany({
                where: {
                    OR: [
                        ...(candidateNisns.length > 0 ? [{ username: { in: candidateNisns } }] : []),
                        ...(candidateEmails.length > 0 ? [{ email: { in: candidateEmails } }] : []),
                    ],
                },
                select: {
                    username: true,
                    email: true,
                    name: true,
                    enrollments: {
                        select: {
                            class: { select: { name: true } },
                        },
                        take: 1,
                    },
                },
            })
            : [];

    const existingByNisn = new Map<string, { name: string; className: string | null }>();
    const existingByEmail = new Map<string, { name: string; username: string }>();

    for (const u of existingUsers) {
        existingByNisn.set(u.username, {
            name: u.name,
            className: u.enrollments[0]?.class?.name || null,
        });
        if (u.email) {
            existingByEmail.set(u.email.toLowerCase(), {
                name: u.name,
                username: u.username,
            });
        }
    }

    let validCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    const results: BulkValidationRowResult[] = preliminary.map((item) => {
        if (item.localErrors.length > 0) {
            errorCount++;
            return {
                rowNumber: item.rowNumber,
                nisn: item.nisn,
                name: item.name,
                password: item.password,
                email: item.email,
                resolvedClassId: item.resolvedClassId,
                resolvedClassName: item.resolvedClassName,
                status: 'ERROR',
                message: item.localErrors.join(' • '),
            };
        }

        const existingNisn = existingByNisn.get(item.nisn);
        if (existingNisn) {
            skippedCount++;
            return {
                rowNumber: item.rowNumber,
                nisn: item.nisn,
                name: item.name,
                password: item.password,
                email: item.email,
                resolvedClassId: item.resolvedClassId,
                resolvedClassName: item.resolvedClassName,
                status: 'SKIP_EXISTS',
                message: `NISN sudah terdaftar (${existingNisn.name}${existingNisn.className ? ` • Kelas ${existingNisn.className}` : ''})`,
                existingInfo: existingNisn,
            };
        }

        if (item.email) {
            const existingEmail = existingByEmail.get(item.email);
            if (existingEmail) {
                errorCount++;
                return {
                    rowNumber: item.rowNumber,
                    nisn: item.nisn,
                    name: item.name,
                    password: item.password,
                    email: item.email,
                    resolvedClassId: item.resolvedClassId,
                    resolvedClassName: item.resolvedClassName,
                    status: 'ERROR',
                    message: `Email sudah digunakan akun lain (${existingEmail.name})`,
                };
            }
        }

        validCount++;
        return {
            rowNumber: item.rowNumber,
            nisn: item.nisn,
            name: item.name,
            password: item.password,
            email: item.email,
            resolvedClassId: item.resolvedClassId,
            resolvedClassName: item.resolvedClassName,
            status: 'VALID',
            message: 'Siap diimpor',
        };
    });

    return {
        success: true,
        rows: results,
        summary: {
            total: results.length,
            valid: validCount,
            skipped: skippedCount,
            error: errorCount,
        },
    };
}

const BatchItemSchema = z.object({
    nisn: nisnSchema,
    name: z.string().trim().min(3, 'Nama minimal 3 karakter'),
    password: z.string().min(6, 'Password minimal 6 karakter'),
    email: z.string().email('Format email tidak valid').nullable(),
    classId: z.string().min(1, 'Kelas wajib diisi'),
});

/**
 * Mengimpor 1 batch siswa valid secara atomik (aman dari timeout serverless).
 */
export async function importBulkStudentsBatch(
    items: BulkImportBatchItem[]
): Promise<BulkImportBatchResponse> {
    const session = await auth();
    if (!session?.user?.id || !['ADMIN', 'TEACHER'].includes(session.user.role)) {
        return {
            success: false,
            message: 'Akses ditolak.',
            createdCount: 0,
            skippedCount: 0,
            errors: [],
        };
    }

    if (!Array.isArray(items) || items.length === 0) {
        return {
            success: true,
            message: 'Tidak ada data pada batch ini.',
            createdCount: 0,
            skippedCount: 0,
            errors: [],
        };
    }

    if (items.length > 60) {
        return {
            success: false,
            message: 'Ukuran batch terlalu besar (maksimal 60 siswa per batch).',
            createdCount: 0,
            skippedCount: 0,
            errors: [],
        };
    }

    const authorizedClasses = await getAuthorizedClasses(session.user.id, session.user.role);
    const authorizedClassIds = new Set(authorizedClasses.map((c) => c.id));

    const validItems: BulkImportBatchItem[] = [];
    const errors: { nisn: string; name: string; reason: string }[] = [];

    for (const raw of items) {
        const parsed = BatchItemSchema.safeParse({
            ...raw,
            nisn: normalizeNisn(raw.nisn),
            name: (raw.name || '').trim(),
            email: raw.email ? raw.email.trim().toLowerCase() : null,
        });

        if (!parsed.success) {
            errors.push({
                nisn: String(raw.nisn || '-'),
                name: String(raw.name || '-'),
                reason: parsed.error.issues[0]?.message || 'Format data tidak valid',
            });
            continue;
        }

        if (!authorizedClassIds.has(parsed.data.classId)) {
            errors.push({
                nisn: parsed.data.nisn,
                name: parsed.data.name,
                reason: 'Anda tidak memiliki izin mengimpor ke kelas tujuan ini',
            });
            continue;
        }

        validItems.push(parsed.data);
    }

    if (validItems.length === 0) {
        return {
            success: false,
            message: 'Tidak ada baris valid yang dapat diproses pada batch ini.',
            createdCount: 0,
            skippedCount: 0,
            errors,
        };
    }

    // Cek ulang konflik DB tepat sebelum insert (antisipasi race condition / double submit)
    const nisns = validItems.map((i) => i.nisn);
    const emails = validItems.map((i) => i.email).filter((e): e is string => Boolean(e));

    const existing = await prisma.user.findMany({
        where: {
            OR: [
                { username: { in: nisns } },
                ...(emails.length > 0 ? [{ email: { in: emails } }] : []),
            ],
        },
        select: { username: true, email: true },
    });

    const existingNisns = new Set(existing.map((u) => u.username));
    const existingEmails = new Set(existing.map((u) => u.email?.toLowerCase()).filter(Boolean) as string[]);

    const seenBatchNisns = new Set<string>();
    const seenBatchEmails = new Set<string>();
    const readyToInsert: BulkImportBatchItem[] = [];
    let skippedCount = 0;

    for (const item of validItems) {
        if (existingNisns.has(item.nisn) || seenBatchNisns.has(item.nisn)) {
            skippedCount++;
            continue;
        }
        if (item.email && (existingEmails.has(item.email) || seenBatchEmails.has(item.email))) {
            errors.push({
                nisn: item.nisn,
                name: item.name,
                reason: `Email ${item.email} sudah terdaftar`,
            });
            continue;
        }
        seenBatchNisns.add(item.nisn);
        if (item.email) seenBatchEmails.add(item.email);
        readyToInsert.push(item);
    }

    if (readyToInsert.length === 0) {
        return {
            success: true,
            message: `Seluruh data pada batch ini dilewati karena sudah terdaftar.`,
            createdCount: 0,
            skippedCount,
            errors,
        };
    }

    // Optimasi hashing: jika banyak siswa memakai password default sama, hash 1x saja per password unik
    const hashCache = new Map<string, Promise<string>>();
    const getHashedPassword = (plain: string) => {
        let p = hashCache.get(plain);
        if (!p) {
            p = bcrypt.hash(plain, 10);
            hashCache.set(plain, p);
        }
        return p;
    };

    try {
        const prepared = await Promise.all(
            readyToInsert.map(async (item) => ({
                id: crypto.randomUUID(),
                username: item.nisn,
                name: item.name,
                email: item.email,
                password: await getHashedPassword(item.password),
                role: 'STUDENT',
                classId: item.classId,
            }))
        );

        await prisma.$transaction(async (tx) => {
            await tx.user.createMany({
                data: prepared.map((p) => ({
                    id: p.id,
                    username: p.username,
                    name: p.name,
                    email: p.email,
                    password: p.password,
                    role: p.role,
                })),
            });

            await tx.enrollment.createMany({
                data: prepared.map((p) => ({
                    userId: p.id,
                    classId: p.classId,
                })),
            });
        });

        revalidatePath('/admin/users');
        revalidatePath('/admin/classes');
        revalidatePath('/teacher/students');

        return {
            success: true,
            message: `${prepared.length} akun siswa berhasil dibuat.`,
            createdCount: prepared.length,
            skippedCount,
            errors,
        };
    } catch (err: unknown) {
        console.error('Import Bulk Students Batch Error:', err);
        const msg = err instanceof Error ? err.message : 'Kesalahan server';
        return {
            success: false,
            message: 'Gagal menyimpan batch siswa ke database: ' + msg,
            createdCount: 0,
            skippedCount: 0,
            errors,
        };
    }
}
