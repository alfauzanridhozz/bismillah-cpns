import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import { useState, type ChangeEvent } from 'react';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { useAuth } from '../../contexts/AuthContext';
import {
  buildCsvString,
  buildFailedRowsCsv,
  getTemplateSampleRows,
  parseCsvText,
  parseSpreadsheetRowsToQuestions,
  QUESTION_TEMPLATE_COLUMNS,
  type ParsedImportResult,
} from '../../utils/questionImport';

function downloadTextBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob(['\uFEFF' + content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminImportSoalPage() {
  const { getIdToken } = useAuth();
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedImportResult | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [summary, setSummary] = useState<{
    importedCount: number;
    updatedCount: number;
    skippedDuplicates: string[];
    serverFailed: { questionId: string; error: string }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadXlsxTemplate = async () => {
    setError(null);
    try {
      const sampleRows = getTemplateSampleRows();
      const sheetRows: Row[] = sampleRows.map((row, idx) =>
        row.map((cell) => ({
          value: cell,
          fontWeight: idx === 0 ? 'bold' : undefined,
        }))
      );
      await writeXlsxFile(sheetRows, {
        sheet: 'BankSoalCPNS',
      }).toFile('template_bank_soal_cpns.xlsx');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat file template Excel.');
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csv = buildCsvString(getTemplateSampleRows());
    downloadTextBlob(csv, 'template_bank_soal_cpns.csv', 'text/csv;charset=utf-8;');
  };

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSummary(null);
    setFileName(file.name);

    try {
      let rawRows: unknown[][] = [];
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.xlsx')) {
        rawRows = await readSheet(file);
      } else if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        rawRows = parseCsvText(text);
      } else {
        throw new Error('Format file harus .xlsx atau .csv.');
      }

      const result = parseSpreadsheetRowsToQuestions(rawRows);
      setParsed(result);
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : 'Gagal membaca file spreadsheet.');
    }
  };

  const handleRunImport = async () => {
    if (!parsed || parsed.validRows.length === 0) return;
    setImporting(true);
    setError(null);
    setSummary(null);

    const rows = parsed.validRows;
    const chunkSize = 100;
    let importedCount = 0;
    let updatedCount = 0;
    const skippedDuplicates: string[] = [];
    const serverFailed: { questionId: string; error: string }[] = [];

    try {
      const token = await getIdToken();
      setProgress({ current: 0, total: rows.length });

      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const resp = await fetch('/api/admin/questions/import-batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            rows: chunk,
            overwriteExisting,
          }),
        });
        const payload = (await resp.json().catch(() => ({}))) as {
          importedCount?: number;
          updatedCount?: number;
          skippedDuplicates?: string[];
          failedRows?: { questionId: string; error: string }[];
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(payload.error ?? 'Gagal mengimpor batch soal.');
        }

        importedCount += Number(payload.importedCount ?? 0);
        updatedCount += Number(payload.updatedCount ?? 0);
        if (Array.isArray(payload.skippedDuplicates)) {
          skippedDuplicates.push(...payload.skippedDuplicates);
        }
        if (Array.isArray(payload.failedRows)) {
          serverFailed.push(...payload.failedRows);
        }
        setProgress({ current: Math.min(rows.length, i + chunk.length), total: rows.length });
      }

      setSummary({ importedCount, updatedCount, skippedDuplicates, serverFailed });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat proses import.');
    } finally {
      setImporting(false);
    }
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Import Soal Massal (Excel &amp; CSV)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Validasi 23 kolom template resmi, deteksi duplikat otomatis, dan laporan baris gagal.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadXlsxTemplate()}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#16365C] hover:bg-[#102946] text-white flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Template Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsvTemplate}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Template CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Upload Box */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
            Unggah Berkas Soal (.xlsx atau .csv)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kolom wajib: <span className="font-mono-tabular">{QUESTION_TEMPLATE_COLUMNS.join(', ')}</span>
          </p>
        </div>

        <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 cursor-pointer hover:border-[#2563EB] transition-colors">
          <FileSpreadsheet className="w-8 h-8 text-[#2563EB] mb-2" />
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {fileName ? `Terpilih: ${fileName}` : 'Pilih file Excel (.xlsx) atau CSV'}
          </span>
          <span className="text-xs text-slate-500 mt-1">Klik untuk menelusuri berkas</span>
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => void handleFileSelect(e)}
            className="hidden"
          />
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={overwriteExisting}
            onChange={(e) => setOverwriteExisting(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Timpa soal yang sudah ada di database jika `questionId` sama</span>
        </label>
      </section>

      {/* Validation Preview */}
      {parsed && (
        <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          {parsed.missingHeaders.length > 0 ? (
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 space-y-1">
              <div className="font-bold">Header kolom wajib tidak lengkap:</div>
              <div>{parsed.missingHeaders.join(', ')}</div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20">
                  <div className="text-xs text-slate-500">Baris Valid Siap Import</div>
                  <div className="text-2xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                    {parsed.validRows.length}
                  </div>
                </div>
                <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20">
                  <div className="text-xs text-slate-500">Baris Gagal Validasi</div>
                  <div className="text-2xl font-bold font-mono-tabular text-red-700 dark:text-red-400">
                    {parsed.failedRows.length}
                  </div>
                </div>
                <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
                  <div className="text-xs text-slate-500">Duplikat ID dalam Berkas</div>
                  <div className="text-2xl font-bold font-mono-tabular text-amber-700 dark:text-amber-400">
                    {parsed.duplicateIdsInFile.length}
                  </div>
                </div>
              </div>

              {importing && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Mengimpor soal ke Firestore...</span>
                    <span className="font-mono-tabular">
                      {progress.current}/{progress.total} ({progressPercent}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2563EB] transition-all"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={importing || parsed.validRows.length === 0}
                  onClick={() => void handleRunImport()}
                  className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-50"
                >
                  {importing
                    ? 'Memproses Import...'
                    : `Import ${parsed.validRows.length} Soal Valid`}
                </button>

                {parsed.failedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextBlob(
                        buildFailedRowsCsv(parsed.failedRows),
                        'laporan_baris_gagal_import.csv',
                        'text/csv;charset=utf-8;'
                      )
                    }
                    className="px-4 py-2.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Laporan Baris Gagal (.csv)</span>
                  </button>
                )}
              </div>

              {parsed.failedRows.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/60 text-xs font-bold flex items-center gap-2 text-red-700 dark:text-red-300">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Detail Baris Gagal ({parsed.failedRows.length})</span>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {parsed.failedRows.slice(0, 100).map((f, idx) => (
                      <div key={idx} className="p-3 space-y-1">
                        <div className="font-semibold">
                          Baris {f.rowNumber} · ID: <span className="font-mono-tabular">{f.questionId}</span>
                        </div>
                        <div className="text-red-600 dark:text-red-400">{f.errors.join(' ')}</div>
                        <div className="text-slate-500 truncate">{f.rawSummary}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {summary && (
        <section className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-xl p-5 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300 text-sm">
            <CheckCircle2 className="w-5 h-5" />
            <span>Import Batch Selesai</span>
          </div>
          <p>
            Berhasil ditambahkan: <strong className="font-mono-tabular">{summary.importedCount}</strong>{' '}
            · Diperbarui: <strong className="font-mono-tabular">{summary.updatedCount}</strong> ·
            Duplikat dilewati:{' '}
            <strong className="font-mono-tabular">{summary.skippedDuplicates.length}</strong> · Gagal di
            server: <strong className="font-mono-tabular">{summary.serverFailed.length}</strong>
          </p>
        </section>
      )}
    </div>
  );
}
