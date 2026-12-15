export const QUESTION_TEMPLATE_COLUMNS = [
  'questionId',
  'examType',
  'category',
  'topic',
  'subtopic',
  'difficulty',
  'questionText',
  'questionImage',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'optionE',
  'correctAnswer',
  'scoreA',
  'scoreB',
  'scoreC',
  'scoreD',
  'scoreE',
  'explanation',
  'source',
  'usageType',
  'status',
] as const;

export type ExamType = 'SKD' | 'SKB';
export type DifficultyLevel = 'mudah' | 'sedang' | 'sulit';
export type UsageType = 'practice_only' | 'tryout_only' | 'both';
export type QuestionStatus = 'draft' | 'published' | 'archived';
export type AnswerOption = 'A' | 'B' | 'C' | 'D' | 'E';

export interface NormalizedQuestionPayload {
  questionId: string;
  examType: ExamType;
  category: string;
  topic: string;
  subtopic: string;
  difficulty: DifficultyLevel;
  questionText: string;
  questionImage: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
  source: string;
  usageType: UsageType;
  status: QuestionStatus;
  searchTokens: string[];
}

export interface FailedImportRow {
  rowNumber: number;
  questionId: string;
  errors: string[];
  rawSummary: string;
}

export interface ParsedImportResult {
  validRows: NormalizedQuestionPayload[];
  failedRows: FailedImportRow[];
  duplicateIdsInFile: string[];
  duplicateIdsInDb: string[];
  missingHeaders: string[];
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidQuestionId(id: string): boolean {
  return VALID_ID_REGEX.test(id);
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildSearchTokens(input: {
  questionId: string;
  examType: string;
  category: string;
  topic: string;
  subtopic: string;
  questionText: string;
  source: string;
}): string[] {
  const combined = [
    input.questionId,
    input.examType,
    input.category,
    input.topic,
    input.subtopic,
    input.source,
    input.questionText.slice(0, 400),
  ]
    .join(' ')
    .toLowerCase();

  const rawWords = combined.split(/[^a-z0-9_-]+/g).filter((w) => w.length >= 2 && w.length <= 40);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const w of rawWords) {
    if (!seen.has(w)) {
      seen.add(w);
      unique.push(w);
      if (unique.length >= 30) break;
    }
  }
  return unique;
}

export function parseCsvText(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function toText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function parseOptionalScore(val: unknown): number | null {
  const s = toText(val);
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return Number.NaN;
  return n;
}

export function validateAndNormalizeQuestionRow(
  rawRecord: Record<string, unknown>
): { valid: true; data: NormalizedQuestionPayload } | { valid: false; errors: string[] } {
  const errors: string[] = [];

  const questionId = toText(rawRecord.questionId);
  if (!isValidQuestionId(questionId)) {
    errors.push('questionId wajib diisi (1–128 karakter: huruf, angka, _ atau -).');
  }

  const examTypeRaw = toText(rawRecord.examType).toUpperCase();
  if (examTypeRaw !== 'SKD' && examTypeRaw !== 'SKB') {
    errors.push('examType harus SKD atau SKB.');
  }
  const examType = (examTypeRaw === 'SKB' ? 'SKB' : 'SKD') as ExamType;

  let category = toText(rawRecord.category);
  if (examType === 'SKD') {
    category = category.toUpperCase();
    if (!['TWK', 'TIU', 'TKP'].includes(category)) {
      errors.push('Untuk SKD, category harus TWK, TIU, atau TKP.');
    }
  } else if (category.length < 1 || category.length > 64) {
    errors.push('category wajib diisi (1–64 karakter).');
  }

  const topic = toText(rawRecord.topic).slice(0, 120);
  const subtopic = toText(rawRecord.subtopic).slice(0, 120);

  const diffRaw = toText(rawRecord.difficulty || 'sedang').toLowerCase();
  if (!['mudah', 'sedang', 'sulit'].includes(diffRaw)) {
    errors.push('difficulty harus mudah, sedang, atau sulit.');
  }
  const difficulty = (['mudah', 'sedang', 'sulit'].includes(diffRaw) ? diffRaw : 'sedang') as DifficultyLevel;

  const questionText = toText(rawRecord.questionText);
  if (questionText.length < 1 || questionText.length > 5000) {
    errors.push('questionText wajib diisi (1–5000 karakter).');
  }

  const questionImage = toText(rawRecord.questionImage);
  if (!isSafeImageUrl(questionImage)) {
    errors.push('questionImage harus berupa URL http/https valid (maksimal 500 karakter).');
  }

  const optionA = toText(rawRecord.optionA);
  const optionB = toText(rawRecord.optionB);
  const optionC = toText(rawRecord.optionC);
  const optionD = toText(rawRecord.optionD);
  const optionE = toText(rawRecord.optionE);

  if (!optionA || !optionB || !optionC || !optionD) {
    errors.push('Minimal opsi A, B, C, dan D wajib diisi.');
  }
  if (
    optionA.length > 1000 ||
    optionB.length > 1000 ||
    optionC.length > 1000 ||
    optionD.length > 1000 ||
    optionE.length > 1000
  ) {
    errors.push('Masing-masing opsi A–E maksimal 1000 karakter.');
  }

  const rawScores = {
    A: parseOptionalScore(rawRecord.scoreA),
    B: parseOptionalScore(rawRecord.scoreB),
    C: parseOptionalScore(rawRecord.scoreC),
    D: parseOptionalScore(rawRecord.scoreD),
    E: parseOptionalScore(rawRecord.scoreE),
  };

  for (const opt of ['A', 'B', 'C', 'D', 'E'] as const) {
    const sc = rawScores[opt];
    if (sc !== null && (Number.isNaN(sc) || sc < 0 || sc > 10)) {
      errors.push(`score${opt} harus berupa angka antara 0 hingga 10.`);
    }
  }

  let correctRaw = toText(rawRecord.correctAnswer).toUpperCase();
  const isTkp = examType === 'SKD' && category === 'TKP';

  let scoreA = rawScores.A ?? 0;
  let scoreB = rawScores.B ?? 0;
  let scoreC = rawScores.C ?? 0;
  let scoreD = rawScores.D ?? 0;
  let scoreE = rawScores.E ?? 0;

  if (isTkp) {
    const anyNull =
      rawScores.A === null ||
      rawScores.B === null ||
      rawScores.C === null ||
      rawScores.D === null ||
      rawScores.E === null;
    if (anyNull) {
      errors.push('Soal TKP wajib mencantumkan bobot scoreA hingga scoreE (1–5).');
    } else if (!['A', 'B', 'C', 'D', 'E'].includes(correctRaw)) {
      const entries: [AnswerOption, number][] = [
        ['A', scoreA],
        ['B', scoreB],
        ['C', scoreC],
        ['D', scoreD],
        ['E', scoreE],
      ];
      entries.sort((x, y) => y[1] - x[1]);
      correctRaw = entries[0][0];
    }
  } else if (!['A', 'B', 'C', 'D', 'E'].includes(correctRaw)) {
    errors.push('correctAnswer wajib diisi (A, B, C, D, atau E).');
  } else {
    const allEmpty =
      rawScores.A === null &&
      rawScores.B === null &&
      rawScores.C === null &&
      rawScores.D === null &&
      rawScores.E === null;
    if (allEmpty) {
      scoreA = correctRaw === 'A' ? 5 : 0;
      scoreB = correctRaw === 'B' ? 5 : 0;
      scoreC = correctRaw === 'C' ? 5 : 0;
      scoreD = correctRaw === 'D' ? 5 : 0;
      scoreE = correctRaw === 'E' ? 5 : 0;
    }
  }

  const explanation = toText(rawRecord.explanation);
  if (explanation.length > 5000) {
    errors.push('explanation maksimal 5000 karakter.');
  }

  const source = toText(rawRecord.source).slice(0, 150);

  const usageRaw = toText(rawRecord.usageType || 'both').toLowerCase();
  if (!['practice_only', 'tryout_only', 'both'].includes(usageRaw)) {
    errors.push('usageType harus practice_only, tryout_only, atau both.');
  }
  const usageType = (
    ['practice_only', 'tryout_only', 'both'].includes(usageRaw) ? usageRaw : 'both'
  ) as UsageType;

  const statusRaw = toText(rawRecord.status || 'published').toLowerCase();
  if (!['draft', 'published', 'archived'].includes(statusRaw)) {
    errors.push('status harus draft, published, atau archived.');
  }
  const status = (
    ['draft', 'published', 'archived'].includes(statusRaw) ? statusRaw : 'published'
  ) as QuestionStatus;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const correctAnswer = (['A', 'B', 'C', 'D', 'E'].includes(correctRaw) ? correctRaw : 'A') as AnswerOption;

  return {
    valid: true,
    data: {
      questionId,
      examType,
      category,
      topic,
      subtopic,
      difficulty,
      questionText,
      questionImage,
      optionA,
      optionB,
      optionC,
      optionD,
      optionE,
      correctAnswer,
      scoreA,
      scoreB,
      scoreC,
      scoreD,
      scoreE,
      explanation,
      source,
      usageType,
      status,
      searchTokens: buildSearchTokens({
        questionId,
        examType,
        category,
        topic,
        subtopic,
        questionText,
        source,
      }),
    },
  };
}

export function parseSpreadsheetRowsToQuestions(
  rawRows: unknown[][],
  existingIds: Set<string> = new Set()
): ParsedImportResult {
  if (!rawRows.length) {
    return {
      validRows: [],
      failedRows: [],
      duplicateIdsInFile: [],
      duplicateIdsInDb: [],
      missingHeaders: [...QUESTION_TEMPLATE_COLUMNS],
    };
  }

  const headerCells = rawRows[0].map((cell) => toText(cell));
  const headerLowerMap = new Map<string, number>();
  headerCells.forEach((col, idx) => {
    headerLowerMap.set(col.toLowerCase(), idx);
  });

  const requiredMinimalHeaders = [
    'questionId',
    'examType',
    'category',
    'questionText',
    'optionA',
    'optionB',
    'optionC',
    'optionD',
    'correctAnswer',
  ];

  const missingHeaders = requiredMinimalHeaders.filter(
    (col) => !headerLowerMap.has(col.toLowerCase())
  );

  if (missingHeaders.length > 0) {
    return {
      validRows: [],
      failedRows: [],
      duplicateIdsInFile: [],
      duplicateIdsInDb: [],
      missingHeaders,
    };
  }

  const validRows: NormalizedQuestionPayload[] = [];
  const failedRows: FailedImportRow[] = [];
  const duplicateIdsInFile: string[] = [];
  const duplicateIdsInDb: string[] = [];
  const seenIds = new Set<string>();
  const seenTextFingerprints = new Map<string, string>();

  for (let r = 1; r < rawRows.length; r += 1) {
    const cells = rawRows[r];
    if (!cells || cells.every((c) => toText(c) === '')) continue;

    const record: Record<string, unknown> = {};
    for (const col of QUESTION_TEMPLATE_COLUMNS) {
      const idx = headerLowerMap.get(col.toLowerCase());
      record[col] = idx !== undefined ? cells[idx] : '';
    }

    const rowNumber = r + 1;
    const rawId = toText(record.questionId);
    const result = validateAndNormalizeQuestionRow(record);
    const summary = toText(record.questionText).slice(0, 80) || '(tanpa teks soal)';

    if (!result.valid) {
      failedRows.push({
        rowNumber,
        questionId: rawId || `BARIS_${rowNumber}`,
        errors: result.errors,
        rawSummary: summary,
      });
      continue;
    }

    if (seenIds.has(result.data.questionId)) {
      duplicateIdsInFile.push(result.data.questionId);
      failedRows.push({
        rowNumber,
        questionId: result.data.questionId,
        errors: [`Duplikat questionId '${result.data.questionId}' di dalam file import.`],
        rawSummary: summary,
      });
      continue;
    }

    const textFingerprint = `${result.data.examType}|${result.data.category}|${result.data.questionText
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()}`;
    const existingFingerprintId = seenTextFingerprints.get(textFingerprint);
    if (existingFingerprintId) {
      failedRows.push({
        rowNumber,
        questionId: result.data.questionId,
        errors: [`Teks soal terdeteksi duplikat dengan ID '${existingFingerprintId}' pada file ini.`],
        rawSummary: summary,
      });
      continue;
    }

    seenIds.add(result.data.questionId);
    seenTextFingerprints.set(textFingerprint, result.data.questionId);

    if (existingIds.has(result.data.questionId)) {
      duplicateIdsInDb.push(result.data.questionId);
    }

    validRows.push(result.data);
  }

  return {
    validRows,
    failedRows,
    duplicateIdsInFile,
    duplicateIdsInDb,
    missingHeaders: [],
  };
}

export function getTemplateSampleRows(): (string | number)[][] {
  return [
    [...QUESTION_TEMPLATE_COLUMNS],
    [
      'TWK_CONTOH_001',
      'SKD',
      'TWK',
      'Pancasila',
      'Pengamalan Sila Ke-2',
      'sedang',
      'Mengakui persamaan derajat, hak, dan kewajiban asasi setiap manusia tanpa membeda-bedakan suku merupakan pengamalan Pancasila sila ke...',
      '',
      'Ketuhanan Yang Maha Esa',
      'Kemanusiaan yang Adil dan Beradab',
      'Persatuan Indonesia',
      'Kerakyatan yang Dipimpin oleh Hikmat Kebijaksanaan',
      'Keadilan Sosial bagi Seluruh Rakyat Indonesia',
      'B',
      0,
      5,
      0,
      0,
      0,
      'Butir pengamalan sila ke-2 menegaskan persamaan derajat, hak, dan kewajiban asasi manusia.',
      'Kisi-kisi SKD BKN',
      'both',
      'published',
    ],
    [
      'TIU_CONTOH_001',
      'SKD',
      'TIU',
      'Numerik',
      'Aljabar dan Akar',
      'sedang',
      'Jika nilai $x = \\sqrt{144} + 3^2$, maka nilai dari $2x - 5$ adalah...',
      '',
      '35',
      '37',
      '39',
      '41',
      '43',
      'B',
      0,
      5,
      0,
      0,
      0,
      'Diketahui $\\sqrt{144} = 12$ dan $3^2 = 9$, sehingga $x = 21$. Maka $2(21) - 5 = 37$.',
      'Modul TIU Kuantitatif',
      'both',
      'published',
    ],
    [
      'TKP_CONTOH_001',
      'SKD',
      'TKP',
      'Pelayanan Publik',
      'Responsivitas Layanan',
      'mudah',
      'Saat loket pelayanan sudah hampir tutup, seorang lansia datang meminta bantuan pengurusan berkas mendesak. Sikap Anda adalah...',
      '',
      'Melayani dengan ramah hingga selesai sesuai prosedur yang berlaku',
      'Meminta beliau datang keesokan harinya agar sesuai jam tutup loket',
      'Mengarahkan ke petugas keamanan untuk menjelaskan jadwal layanan',
      'Menerima berkas terlebih dahulu dan menjanjikan diproses besok pagi',
      'Menjelaskan antrean sudah ditutup dan memberikan formulir online',
      'A',
      5,
      2,
      1,
      4,
      3,
      'Dalam aspek Pelayanan Publik TKP, orientasi membantu masyarakat secara ramah dan tuntas sesuai prosedur bernilai 5 poin.',
      'Simulasi TKP ASN',
      'both',
      'published',
    ],
  ];
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvString(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildFailedRowsCsv(failedRows: FailedImportRow[]): string {
  const header = ['Baris', 'Question ID', 'Alasan Gagal', 'Ringkasan Soal'];
  const body = failedRows.map((row) => [
    row.rowNumber,
    row.questionId,
    row.errors.join(' | '),
    row.rawSummary,
  ]);
  return buildCsvString([header, ...body]);
}
