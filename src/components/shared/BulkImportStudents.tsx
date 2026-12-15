'use client';

import { useState, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
    FileSpreadsheet,
    Download,
    Upload,
    CheckCircle2,
    AlertTriangle,
    XCircle,
    Loader2,
    Trash2,
    RefreshCw,
    Eye,
    EyeOff,
    KeyRound,
    School,
    Sparkles,
    ArrowLeft,
    X,
} from 'lucide-react';
import {
    validateBulkStudents,
    importBulkStudentsBatch,
    type BulkStudentInputRow,
    type BulkValidationRowResult,
} from '@/actions/bulk-students';
import { normalizeNisn } from '@/lib/validation/nisn';

interface BulkImportStudentsProps {
    classes: { id: string; name: string }[];
    mode: 'ADMIN' | 'TEACHER';
    defaultClassId?: string;
    onSuccess?: () => void;
    onClose?: () => void;
}

type CreatedAccountRecord = {
    name: string;
    nisn: string;
    className: string;
    password: string;
    email: string | null;
};

type Step = 'UPLOAD' | 'PREVIEW' | 'IMPORTING' | 'DONE';

const BATCH_SIZE = 40;

export function BulkImportStudents({
    classes,
    mode,
    defaultClassId,
    onSuccess,
    onClose,
}: BulkImportStudentsProps) {
    const [step, setStep] = useState<Step>('UPLOAD');
    const [targetClassId, setTargetClassId] = useState<string>(
        defaultClassId || classes[0]?.id || ''
    );
    const [useClassColumn, setUseClassColumn] = useState<boolean>(false);
    const [passwordStrategy, setPasswordStrategy] = useState<'NISN' | 'CUSTOM'>('NISN');
    const [customDefaultPassword, setCustomDefaultPassword] = useState<string>('Siswa2026');

    const [fileName, setFileName] = useState<string>('');
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [isValidating, setIsValidating] = useState<boolean>(false);

    const [editableRows, setEditableRows] = useState<BulkStudentInputRow[]>([]);
    const [validationResults, setValidationResults] = useState<BulkValidationRowResult[]>([]);
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'SKIP_EXISTS' | 'ERROR'>('ALL');
    const [showPasswords, setShowPasswords] = useState<boolean>(false);

    const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
    const [importResult, setImportResult] = useState<{
        createdCount: number;
        skippedCount: number;
        errors: { nisn: string; name: string; reason: string }[];
        createdAccounts: CreatedAccountRecord[];
    } | null>(null);

    const fileInputRef = useRef<HTMLInputElement>(null);

    const summary = useMemo(() => {
        let valid = 0;
        let skipped = 0;
        let error = 0;
        for (const r of validationResults) {
            if (r.status === 'VALID') valid++;
            else if (r.status === 'SKIP_EXISTS') skipped++;
            else error++;
        }
        return { total: validationResults.length, valid, skipped, error };
    }, [validationResults]);

    const filteredResults = useMemo(() => {
        if (statusFilter === 'ALL') return validationResults;
        return validationResults.filter((r) => r.status === statusFilter);
    }, [validationResults, statusFilter]);

    const handleDownloadTemplate = () => {
        const wb = XLSX.utils.book_new();

        const headers =
            mode === 'ADMIN'
                ? ['NISN', 'Nama Lengkap', 'Password (Opsional)', 'Email (Opsional)', 'Kelas (Opsional)']
                : ['NISN', 'Nama Lengkap', 'Password (Opsional)', 'Email (Opsional)'];

        const sampleRow =
            mode === 'ADMIN'
                ? ['0081234567', 'Contoh Nama Siswa', '', 'siswa@contoh.sch.id', classes[0]?.name || 'X-1']
                : ['0081234567', 'Contoh Nama Siswa', '', 'siswa@contoh.sch.id'];

        const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);

        // Format kolom NISN sebagai Text (@) hingga 500 baris agar angka 0 di depan tidak terpotong Excel
        for (let rowIdx = 1; rowIdx <= 500; rowIdx++) {
            const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c: 0 });
            if (!ws[cellRef]) {
                ws[cellRef] = { t: 's', v: '', z: '@' };
            } else {
                ws[cellRef].t = 's';
                ws[cellRef].v = String(ws[cellRef].v ?? '');
                ws[cellRef].z = '@';
            }
        }

        ws['!cols'] =
            mode === 'ADMIN'
                ? [{ wch: 16 }, { wch: 30 }, { wch: 22 }, { wch: 26 }, { wch: 18 }]
                : [{ wch: 16 }, { wch: 30 }, { wch: 22 }, { wch: 26 }];

        XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');

        const guideRows = [
            ['PANDUAN PENGISIAN TEMPLATE IMPORT SISWA'],
            [''],
            ['Kolom', 'Wajib?', 'Aturan & Keterangan'],
            ['NISN', 'YA', 'Harus tepat 10 digit angka (contoh: 0081234567). Kolom sudah diformat sebagai Teks agar angka 0 di depan tidak hilang.'],
            ['Nama Lengkap', 'YA', 'Minimal 3 karakter.'],
            ['Password (Opsional)', 'TIDAK', 'Minimal 6 karakter. Jika dikosongkan, sistem akan memakai pengaturan Password Awal yang Anda pilih di halaman upload.'],
            ['Email (Opsional)', 'TIDAK', 'Boleh dikosongkan. Jika diisi, harus format email yang valid dan belum dipakai akun lain.'],
        ];
        if (mode === 'ADMIN') {
            guideRows.push([
                'Kelas (Opsional)',
                'TIDAK',
                'Isi nama kelas persis seperti di sistem (misal: X-1) jika ingin mengimpor beberapa kelas sekaligus dalam satu file.',
            ]);
        }
        guideRows.push([''], ['Catatan:', '', 'Jangan lupa hapus atau timpa baris contoh ("Contoh Nama Siswa") sebelum mengunggah file.']);

        const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
        guideWs['!cols'] = [{ wch: 22 }, { wch: 10 }, { wch: 75 }];
        XLSX.utils.book_append_sheet(wb, guideWs, 'Panduan');

        XLSX.writeFile(wb, 'Template_Import_Siswa_LMS.xlsx');
    };

    const runValidation = async (rowsToValidate: BulkStudentInputRow[]) => {
        if (rowsToValidate.length === 0) {
            setParseError('File Excel tidak berisi baris data siswa.');
            return;
        }
        if (passwordStrategy === 'CUSTOM' && customDefaultPassword.trim().length < 6) {
            setParseError('Password default kustom minimal harus 6 karakter.');
            return;
        }
        if (!useClassColumn && !targetClassId) {
            setParseError('Pilih kelas tujuan terlebih dahulu.');
            return;
        }

        setIsValidating(true);
        setParseError(null);
        try {
            const res = await validateBulkStudents(rowsToValidate, {
                targetClassId,
                passwordStrategy,
                customDefaultPassword: customDefaultPassword.trim(),
                useClassColumn: mode === 'ADMIN' && useClassColumn,
            });

            if (!res.success) {
                setParseError(res.message || 'Gagal memvalidasi data.');
                return;
            }

            setValidationResults(res.rows);
            setStep('PREVIEW');
        } catch (err: unknown) {
            setParseError(err instanceof Error ? err.message : 'Terjadi kesalahan saat memvalidasi file.');
        } finally {
            setIsValidating(false);
        }
    };

    const processExcelFile = async (file: File) => {
        setParseError(null);
        const lowerName = file.name.toLowerCase();
        if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls')) {
            setParseError('Format file harus berupa Excel (.xlsx atau .xls).');
            return;
        }
        if (file.size > 4 * 1024 * 1024) {
            setParseError('Ukuran file maksimal 4 MB.');
            return;
        }

        setFileName(file.name);

        try {
            const buffer = await file.arrayBuffer();
            const wb = XLSX.read(buffer, { type: 'array' });
            const firstSheetName = wb.SheetNames[0];
            if (!firstSheetName) {
                setParseError('File Excel tidak memiliki sheet.');
                return;
            }

            const sheet = wb.Sheets[firstSheetName];
            const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
                header: 1,
                defval: '',
                raw: false,
            });

            if (rawMatrix.length < 2) {
                setParseError('File Excel kosong atau hanya berisi header kolom.');
                return;
            }

            // Deteksi indeks kolom berdasarkan header baris pertama (fleksibel)
            const headerRow = rawMatrix[0].map((h) => String(h || '').trim().toLowerCase());
            const findColIdx = (keywords: string[], fallbackIdx: number) => {
                const idx = headerRow.findIndex((h) => keywords.some((k) => h.includes(k)));
                return idx >= 0 ? idx : fallbackIdx;
            };

            const nisnCol = findColIdx(['nisn', 'username', 'nomor induk'], 0);
            const nameCol = findColIdx(['nama'], 1);
            const pwdCol = findColIdx(['password', 'sandi'], 2);
            const emailCol = findColIdx(['email', 'surel'], 3);
            const classCol = headerRow.findIndex((h) => h.includes('kelas'));

            const parsedRows: BulkStudentInputRow[] = [];
            for (let i = 1; i < rawMatrix.length; i++) {
                const row = rawMatrix[i];
                if (!Array.isArray(row)) continue;

                const nisn = normalizeNisn(row[nisnCol]);
                const name = String(row[nameCol] ?? '').trim();
                const password = String(row[pwdCol] ?? '').trim();
                const email = String(row[emailCol] ?? '').trim();
                const className = classCol >= 0 ? String(row[classCol] ?? '').trim() : '';

                // Lewati baris yang benar-benar kosong
                if (!nisn && !name && !password && !email && !className) continue;

                parsedRows.push({
                    rowNumber: i + 1,
                    nisn,
                    name,
                    password,
                    email,
                    className,
                });
            }

            setEditableRows(parsedRows);
            await runValidation(parsedRows);
        } catch (err: unknown) {
            console.error('Excel Parse Error:', err);
            setParseError('Gagal membaca file Excel. Pastikan file tidak rusak atau terproteksi password.');
        }
    };

    const handleEditCell = (rowNumber: number, field: keyof BulkStudentInputRow, value: string) => {
        setEditableRows((prev) =>
            prev.map((r) => (r.rowNumber === rowNumber ? { ...r, [field]: value } : r))
        );
        // Sinkronkan juga tampilan awal sambil menunggu user klik Validasi Ulang
        setValidationResults((prev) =>
            prev.map((r) => (r.rowNumber === rowNumber ? { ...r, [field]: value } : r))
        );
    };

    const handlePadZero = (rowNumber: number, currentNisn: string) => {
        const cleanDigits = currentNisn.replace(/\D/g, '');
        if (cleanDigits.length > 0 && cleanDigits.length < 10) {
            const padded = cleanDigits.padStart(10, '0');
            handleEditCell(rowNumber, 'nisn', padded);
        }
    };

    const handleRemoveRow = (rowNumber: number) => {
        setEditableRows((prev) => prev.filter((r) => r.rowNumber !== rowNumber));
        setValidationResults((prev) => prev.filter((r) => r.rowNumber !== rowNumber));
    };

    const handleStartImport = async () => {
        const validItems = validationResults.filter((r) => r.status === 'VALID' && r.resolvedClassId);
        if (validItems.length === 0) return;

        setStep('IMPORTING');
        setProgress({ done: 0, total: validItems.length });

        let createdCount = 0;
        let skippedCount = summary.skipped;
        const errors: { nisn: string; name: string; reason: string }[] = [];
        const createdAccounts: CreatedAccountRecord[] = [];

        for (let i = 0; i < validItems.length; i += BATCH_SIZE) {
            const chunk = validItems.slice(i, i + BATCH_SIZE);
            const payload = chunk.map((item) => ({
                nisn: item.nisn,
                name: item.name,
                password: item.password,
                email: item.email,
                classId: item.resolvedClassId!,
            }));

            const res = await importBulkStudentsBatch(payload);
            createdCount += res.createdCount;
            skippedCount += res.skippedCount;
            if (res.errors.length > 0) {
                errors.push(...res.errors);
            }
            if (res.success && res.createdCount > 0) {
                const errNisns = new Set(res.errors.map((e) => e.nisn));
                for (const item of chunk) {
                    if (!errNisns.has(item.nisn)) {
                        createdAccounts.push({
                            name: item.name,
                            nisn: item.nisn,
                            className: item.resolvedClassName,
                            password: item.password,
                            email: item.email,
                        });
                    }
                }
            } else if (!res.success && res.errors.length === 0) {
                errors.push({
                    nisn: '-',
                    name: `Batch ${Math.floor(i / BATCH_SIZE) + 1}`,
                    reason: res.message,
                });
            }

            setProgress({ done: Math.min(i + chunk.length, validItems.length), total: validItems.length });
        }

        setImportResult({
            createdCount,
            skippedCount,
            errors,
            createdAccounts,
        });
        setStep('DONE');
        if (createdCount > 0 && onSuccess) {
            onSuccess();
        }
    };

    const handleDownloadCredentials = () => {
        if (!importResult || importResult.createdAccounts.length === 0) return;

        const wb = XLSX.utils.book_new();
        const header = ['No', 'Nama Lengkap', 'NISN (Username Login)', 'Kelas', 'Password Awal', 'Email'];
        const rows = importResult.createdAccounts.map((acc, idx) => [
            idx + 1,
            acc.name,
            acc.nisn,
            acc.className,
            acc.password,
            acc.email || '-',
        ]);

        const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
        for (let r = 1; r <= rows.length; r++) {
            const nisnCell = XLSX.utils.encode_cell({ r, c: 2 });
            if (ws[nisnCell]) {
                ws[nisnCell].t = 's';
                ws[nisnCell].z = '@';
            }
            const pwdCell = XLSX.utils.encode_cell({ r, c: 4 });
            if (ws[pwdCell]) {
                ws[pwdCell].t = 's';
                ws[pwdCell].z = '@';
            }
        }
        ws['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 18 }, { wch: 24 }];
        XLSX.utils.book_append_sheet(wb, ws, 'Akun_Siswa_Baru');

        const dateStr = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `Rekap_Akun_Siswa_${dateStr}.xlsx`);
    };

    const handleReset = () => {
        setStep('UPLOAD');
        setFileName('');
        setParseError(null);
        setEditableRows([]);
        setValidationResults([]);
        setImportResult(null);
        setStatusFilter('ALL');
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    if (classes.length === 0) {
        return (
            <div className="bg-white dark:bg-slate-900 p-8 rounded-[2rem] border border-slate-100 dark:border-slate-800 text-center">
                <School size={40} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
                <p className="font-bold text-slate-700 dark:text-slate-200">Belum ada kelas tersedia</p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {mode === 'ADMIN'
                        ? 'Buat kelas terlebih dahulu di menu Kelas sebelum mengimpor akun siswa.'
                        : 'Anda belum ditugaskan mengampu kelas manapun. Hubungi Admin.'}
                </p>
            </div>
        );
    }

    return (
        <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden transition-colors">
            {/* Header */}
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 bg-gradient-to-r from-emerald-500/10 via-blue-500/5 to-transparent">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20 flex-shrink-0">
                        <FileSpreadsheet size={22} />
                    </div>
                    <div>
                        <h2 className="text-lg font-black text-slate-800 dark:text-white tracking-tight">
                            Import Akun Siswa Kolektif (Excel)
                        </h2>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Buat banyak akun siswa sekaligus dengan login berbasis <strong>NISN (10 digit)</strong>.
                        </p>
                    </div>
                </div>
                {onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={step === 'IMPORTING'}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                    >
                        <X size={20} />
                    </button>
                )}
            </div>

            {/* Stepper */}
            <div className="px-6 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs font-bold">
                {[
                    { key: 'UPLOAD', label: '1. Template & Upload' },
                    { key: 'PREVIEW', label: '2. Preview & Validasi' },
                    { key: 'DONE', label: '3. Selesai & Rekap' },
                ].map((s, idx) => {
                    const isActive =
                        step === s.key || (step === 'IMPORTING' && s.key === 'PREVIEW');
                    const isDone =
                        (step === 'PREVIEW' && idx === 0) ||
                        (step === 'IMPORTING' && idx === 0) ||
                        (step === 'DONE' && idx < 2);
                    return (
                        <div key={s.key} className="flex items-center gap-2">
                            <span
                                className={`px-3 py-1 rounded-full transition-all ${
                                    isActive
                                        ? 'bg-primary text-white shadow-sm'
                                        : isDone
                                            ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-400'
                                }`}
                            >
                                {s.label}
                            </span>
                            {idx < 2 && <span className="text-slate-300 dark:text-slate-700">→</span>}
                        </div>
                    );
                })}
            </div>

            <div className="p-6 space-y-6">
                {/* STEP 1: UPLOAD */}
                {step === 'UPLOAD' && (
                    <>
                        {/* Step 1A: Download Template */}
                        <div className="p-5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-500/5 border border-emerald-200/60 dark:border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <h3 className="text-sm font-black text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
                                    <Sparkles size={16} />
                                    Langkah 1: Gunakan Template Excel Resmi
                                </h3>
                                <p className="text-xs text-emerald-700/80 dark:text-emerald-400/80 leading-relaxed">
                                    Template sudah memformat kolom <strong>NISN sebagai Teks</strong> agar angka <strong>0</strong> di depan (contoh: <code className="font-mono">0081234567</code>) tidak terhapus otomatis oleh Excel.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleDownloadTemplate}
                                className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-3 rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-600/20 transition-all active:scale-[0.98] flex-shrink-0"
                            >
                                <Download size={16} />
                                Download Template (.xlsx)
                            </button>
                        </div>

                        {/* Step 1B: Konfigurasi Target Kelas & Password */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            {/* Kelas Tujuan */}
                            <div className="p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 space-y-3">
                                <label className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                    <School size={14} className="text-primary" />
                                    Kelas Tujuan Siswa
                                </label>

                                {mode === 'ADMIN' && (
                                    <label className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={useClassColumn}
                                            onChange={(e) => setUseClassColumn(e.target.checked)}
                                            className="rounded border-slate-300 text-primary focus:ring-primary"
                                        />
                                        Baca kolom &quot;Kelas&quot; dari Excel (Multi-Kelas)
                                    </label>
                                )}

                                <select
                                    value={targetClassId}
                                    onChange={(e) => setTargetClassId(e.target.value)}
                                    disabled={mode === 'ADMIN' && useClassColumn}
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                                >
                                    {classes.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                                {mode === 'ADMIN' && useClassColumn && (
                                    <p className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                                        Sistem akan mencocokkan nama kelas di kolom &quot;Kelas&quot; pada Excel (contoh: {classes[0]?.name}).
                                    </p>
                                )}
                            </div>

                            {/* Password Default */}
                            <div className="p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 space-y-3">
                                <label className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                    <KeyRound size={14} className="text-primary" />
                                    Password Awal (Jika Kolom Password Kosong)
                                </label>

                                <div className="space-y-2">
                                    <label className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="pwdStrategy"
                                            checked={passwordStrategy === 'NISN'}
                                            onChange={() => setPasswordStrategy('NISN')}
                                            className="text-primary focus:ring-primary"
                                        />
                                        Gunakan NISN masing-masing siswa (Direkomendasikan)
                                    </label>
                                    <label className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="radio"
                                            name="pwdStrategy"
                                            checked={passwordStrategy === 'CUSTOM'}
                                            onChange={() => setPasswordStrategy('CUSTOM')}
                                            className="text-primary focus:ring-primary"
                                        />
                                        Gunakan password default yang sama
                                    </label>
                                </div>

                                {passwordStrategy === 'CUSTOM' && (
                                    <input
                                        type="text"
                                        value={customDefaultPassword}
                                        onChange={(e) => setCustomDefaultPassword(e.target.value)}
                                        placeholder="Minimal 6 karakter"
                                        className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-primary/20"
                                    />
                                )}
                            </div>
                        </div>

                        {/* Step 1C: Dropzone */}
                        <div
                            onDragOver={(e) => {
                                e.preventDefault();
                                setIsDragging(true);
                            }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={(e) => {
                                e.preventDefault();
                                setIsDragging(false);
                                const file = e.dataTransfer.files?.[0];
                                if (file) processExcelFile(file);
                            }}
                            onClick={() => fileInputRef.current?.click()}
                            className={`border-2 border-dashed rounded-[1.75rem] p-10 text-center cursor-pointer transition-all ${
                                isDragging
                                    ? 'border-primary bg-primary/5 scale-[0.99]'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-primary/50 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                            }`}
                        >
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".xlsx,.xls"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) processExcelFile(file);
                                }}
                            />
                            {isValidating ? (
                                <div className="flex flex-col items-center gap-3">
                                    <Loader2 size={36} className="text-primary animate-spin" />
                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                        Memvalidasi data dari {fileName}...
                                    </p>
                                </div>
                            ) : (
                                <div className="flex flex-col items-center gap-3">
                                    <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/10 text-primary flex items-center justify-center">
                                        <Upload size={26} />
                                    </div>
                                    <div>
                                        <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                                            Klik atau seret file Excel ke sini
                                        </p>
                                        <p className="text-xs text-slate-400 font-medium mt-1">
                                            Mendukung format <code className="font-mono">.xlsx</code> dan <code className="font-mono">.xls</code> (Maks. 1.500 siswa)
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {parseError && (
                            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs font-bold flex items-center gap-2.5">
                                <XCircle size={18} className="flex-shrink-0" />
                                <span>{parseError}</span>
                            </div>
                        )}
                    </>
                )}

                {/* STEP 2: PREVIEW & VALIDATION */}
                {step === 'PREVIEW' && (
                    <>
                        {/* Summary Cards */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <button
                                type="button"
                                onClick={() => setStatusFilter('ALL')}
                                className={`p-4 rounded-2xl border text-left transition-all ${
                                    statusFilter === 'ALL'
                                        ? 'border-primary bg-primary/5'
                                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                                }`}
                            >
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Baris</p>
                                <p className="text-2xl font-black text-slate-800 dark:text-white mt-0.5">{summary.total}</p>
                            </button>
                            <button
                                type="button"
                                onClick={() => setStatusFilter('VALID')}
                                className={`p-4 rounded-2xl border text-left transition-all ${
                                    statusFilter === 'VALID'
                                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10'
                                        : 'border-emerald-100 dark:border-emerald-500/20 bg-emerald-50/40 dark:bg-emerald-500/5'
                                }`}
                            >
                                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Siap Diimpor</p>
                                <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5">{summary.valid}</p>
                            </button>
                            <button
                                type="button"
                                onClick={() => setStatusFilter('SKIP_EXISTS')}
                                className={`p-4 rounded-2xl border text-left transition-all ${
                                    statusFilter === 'SKIP_EXISTS'
                                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/10'
                                        : 'border-amber-100 dark:border-amber-500/20 bg-amber-50/40 dark:bg-amber-500/5'
                                }`}
                            >
                                <p className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400">Dilewati (Ada)</p>
                                <p className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-0.5">{summary.skipped}</p>
                            </button>
                            <button
                                type="button"
                                onClick={() => setStatusFilter('ERROR')}
                                className={`p-4 rounded-2xl border text-left transition-all ${
                                    statusFilter === 'ERROR'
                                        ? 'border-red-500 bg-red-50 dark:bg-red-500/10'
                                        : 'border-red-100 dark:border-red-500/20 bg-red-50/40 dark:bg-red-500/5'
                                }`}
                            >
                                <p className="text-[10px] font-black uppercase tracking-widest text-red-600 dark:text-red-400">Perlu Perbaikan</p>
                                <p className="text-2xl font-black text-red-700 dark:text-red-300 mt-0.5">{summary.error}</p>
                            </button>
                        </div>

                        {/* Toolbar Preview */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-bold">File:</span>
                                <span className="font-mono bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg text-slate-700 dark:text-slate-200">
                                    {fileName}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowPasswords((v) => !v)}
                                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                    {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
                                    {showPasswords ? 'Sembunyikan Password' : 'Lihat Password'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => runValidation(editableRows)}
                                    disabled={isValidating}
                                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
                                >
                                    <RefreshCw size={14} className={isValidating ? 'animate-spin' : ''} />
                                    Validasi Ulang
                                </button>
                            </div>
                        </div>

                        {parseError && (
                            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 text-xs font-bold">
                                {parseError}
                            </div>
                        )}

                        {/* Preview Table */}
                        <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden">
                            <div className="max-h-[420px] overflow-auto">
                                <table className="w-full text-left border-collapse text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-800/80 sticky top-0 z-10 border-b border-slate-100 dark:border-slate-800">
                                        <tr>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400 w-12">Baris</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400 min-w-[140px]">NISN</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400 min-w-[180px]">Nama Lengkap</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400">Kelas</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400">Password Awal</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400 min-w-[150px]">Email</th>
                                            <th className="p-3 font-black uppercase tracking-wider text-slate-400 min-w-[200px]">Status</th>
                                            <th className="p-3 w-10"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                                        {filteredResults.map((row) => {
                                            const sourceRow = editableRows.find((e) => e.rowNumber === row.rowNumber);
                                            const canPadZero =
                                                row.status === 'ERROR' &&
                                                /^\d{7,9}$/.test((sourceRow?.nisn ?? row.nisn).trim());

                                            return (
                                                <tr
                                                    key={row.rowNumber}
                                                    className={`${
                                                        row.status === 'ERROR'
                                                            ? 'bg-red-50/40 dark:bg-red-500/5'
                                                            : row.status === 'SKIP_EXISTS'
                                                                ? 'bg-amber-50/30 dark:bg-amber-500/5'
                                                                : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                                                    }`}
                                                >
                                                    <td className="p-3 font-mono text-slate-400">#{row.rowNumber}</td>
                                                    <td className="p-2.5">
                                                        <input
                                                            type="text"
                                                            value={sourceRow?.nisn ?? row.nisn}
                                                            onChange={(e) => handleEditCell(row.rowNumber, 'nisn', e.target.value)}
                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-slate-800 dark:text-slate-200 focus:border-primary outline-none"
                                                        />
                                                        {canPadZero && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePadZero(row.rowNumber, sourceRow?.nisn ?? row.nisn)}
                                                                className="mt-1 text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                                                            >
                                                                + Lengkapi 0 di depan (10 digit)
                                                            </button>
                                                        )}
                                                    </td>
                                                    <td className="p-2.5">
                                                        <input
                                                            type="text"
                                                            value={sourceRow?.name ?? row.name}
                                                            onChange={(e) => handleEditCell(row.rowNumber, 'name', e.target.value)}
                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-800 dark:text-slate-200 focus:border-primary outline-none"
                                                        />
                                                    </td>
                                                    <td className="p-3 font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                                        {row.resolvedClassName}
                                                    </td>
                                                    <td className="p-3 font-mono text-slate-600 dark:text-slate-300">
                                                        {showPasswords ? row.password : '••••••••'}
                                                    </td>
                                                    <td className="p-2.5">
                                                        <input
                                                            type="text"
                                                            value={sourceRow?.email ?? row.email ?? ''}
                                                            placeholder="-"
                                                            onChange={(e) => handleEditCell(row.rowNumber, 'email', e.target.value)}
                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 focus:border-primary outline-none"
                                                        />
                                                    </td>
                                                    <td className="p-3">
                                                        {row.status === 'VALID' && (
                                                            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold">
                                                                <CheckCircle2 size={14} className="flex-shrink-0" />
                                                                {row.message}
                                                            </span>
                                                        )}
                                                        {row.status === 'SKIP_EXISTS' && (
                                                            <span className="inline-flex items-start gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                                                                <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                                                                <span>{row.message}</span>
                                                            </span>
                                                        )}
                                                        {row.status === 'ERROR' && (
                                                            <span className="inline-flex items-start gap-1.5 text-red-600 dark:text-red-400 font-semibold">
                                                                <XCircle size={14} className="flex-shrink-0 mt-0.5" />
                                                                <span>{row.message}</span>
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="p-2.5 text-right">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveRow(row.rowNumber)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                                                            title="Hapus baris ini dari antrean"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {filteredResults.length === 0 && (
                                            <tr>
                                                <td colSpan={8} className="p-10 text-center text-slate-400 font-bold">
                                                    Tidak ada baris pada filter ini.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <p className="text-[11px] text-slate-400 font-medium">
                            * Jika Anda mengedit NISN/Nama/Email langsung pada tabel di atas, klik <strong>Validasi Ulang</strong> terlebih dahulu sebelum mengimpor. Baris berstatus <em>Dilewati</em> atau <em>Perlu Perbaikan</em> tidak akan diimpor.
                        </p>

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                            <button
                                type="button"
                                onClick={handleReset}
                                className="flex items-center gap-2 px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                                <ArrowLeft size={15} />
                                Ganti File Excel
                            </button>

                            <button
                                type="button"
                                onClick={handleStartImport}
                                disabled={summary.valid === 0 || isValidating}
                                className="flex items-center gap-2 px-6 py-3.5 rounded-xl bg-primary hover:bg-blue-600 text-white text-xs font-black uppercase tracking-wider shadow-lg shadow-primary/25 transition-all disabled:opacity-50"
                            >
                                <CheckCircle2 size={16} />
                                Import {summary.valid} Siswa Valid Sekarang
                            </button>
                        </div>
                    </>
                )}

                {/* STEP 3: IMPORTING PROGRESS */}
                {step === 'IMPORTING' && (
                    <div className="py-12 flex flex-col items-center justify-center gap-5 text-center">
                        <Loader2 size={44} className="text-primary animate-spin" />
                        <div className="space-y-1">
                            <h3 className="text-lg font-black text-slate-800 dark:text-white">
                                Sedang Membuat Akun Siswa...
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
                                Memproses {progress.done} dari {progress.total} siswa. Jangan tutup halaman ini.
                            </p>
                        </div>
                        <div className="w-full max-w-md h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-gradient-to-r from-primary to-emerald-500 transition-all duration-300"
                                style={{
                                    width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                                }}
                            />
                        </div>
                    </div>
                )}

                {/* STEP 4: DONE */}
                {step === 'DONE' && importResult && (
                    <div className="space-y-6">
                        <div className="p-6 rounded-3xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-white flex items-center justify-center flex-shrink-0">
                                    <CheckCircle2 size={26} />
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-emerald-900 dark:text-emerald-300">
                                        Proses Import Selesai!
                                    </h3>
                                    <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">
                                        <strong>{importResult.createdCount}</strong> akun siswa berhasil dibuat
                                        {importResult.skippedCount > 0 ? `, ${importResult.skippedCount} dilewati (sudah ada)` : ''}
                                        {importResult.errors.length > 0 ? `, ${importResult.errors.length} gagal` : ''}.
                                    </p>
                                </div>
                            </div>

                            {importResult.createdAccounts.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleDownloadCredentials}
                                    className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-3.5 rounded-xl text-xs font-black uppercase tracking-wider shadow-lg shadow-emerald-600/20 transition-all flex-shrink-0"
                                >
                                    <Download size={16} />
                                    Download Rekap Akun (.xlsx)
                                </button>
                            )}
                        </div>

                        {importResult.errors.length > 0 && (
                            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 space-y-2">
                                <p className="text-xs font-black uppercase tracking-wider text-red-700 dark:text-red-400">
                                    Daftar Baris Gagal ({importResult.errors.length})
                                </p>
                                <ul className="text-xs text-red-600 dark:text-red-300 space-y-1 max-h-40 overflow-auto">
                                    {importResult.errors.map((err, idx) => (
                                        <li key={idx}>
                                            • <span className="font-mono">{err.nisn}</span> ({err.name}): {err.reason}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        <div className="flex flex-wrap justify-between gap-3">
                            <button
                                type="button"
                                onClick={handleReset}
                                className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                                Import File Lain
                            </button>
                            {onClose && (
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-6 py-3 rounded-xl bg-primary text-white text-xs font-black uppercase tracking-wider hover:bg-blue-600"
                                >
                                    Selesai & Tutup
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
