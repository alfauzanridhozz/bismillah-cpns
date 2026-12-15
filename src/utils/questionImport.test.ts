import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvString,
  buildFailedRowsCsv,
  buildSearchTokens,
  getTemplateSampleRows,
  parseCsvText,
  parseSpreadsheetRowsToQuestions,
  QUESTION_TEMPLATE_COLUMNS,
  validateAndNormalizeQuestionRow,
} from './questionImport.ts';

test('QUESTION_TEMPLATE_COLUMNS matches the exact 23 required columns in order', () => {
  assert.deepEqual([...QUESTION_TEMPLATE_COLUMNS], [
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
  ]);
});

test('parseCsvText handles quoted commas, escaped quotes, and CRLF', () => {
  const csv = '\uFEFFcol1,col2,col3\r\n"A, B","Kata ""Kutip""",nilai3\r\n1,2,3\n';
  const rows = parseCsvText(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['A, B', 'Kata "Kutip"', 'nilai3']);
});

test('validateAndNormalizeQuestionRow auto-assigns 5/0 scores for TWK/TIU/SKB when blank and validates TKP weights', () => {
  const twk = validateAndNormalizeQuestionRow({
    questionId: 'TWK_01',
    examType: 'skd',
    category: 'twk',
    topic: 'UUD 1945',
    subtopic: 'Amandemen',
    difficulty: 'mudah',
    questionText: 'Pasal 1 ayat 3 UUD 1945 menegaskan Indonesia sebagai negara...',
    questionImage: '',
    optionA: 'Kesatuan',
    optionB: 'Hukum',
    optionC: 'Kepulauan',
    optionD: 'Demokrasi',
    optionE: 'Berkedaulatan',
    correctAnswer: 'b',
    scoreA: '',
    scoreB: '',
    scoreC: '',
    scoreD: '',
    scoreE: '',
    explanation: 'Pasal 1 ayat 3 berbunyi Negara Indonesia adalah negara hukum.',
    source: 'UUD 1945',
    usageType: 'both',
    status: 'published',
  });

  assert.equal(twk.valid, true);
  if (twk.valid) {
    assert.equal(twk.data.examType, 'SKD');
    assert.equal(twk.data.category, 'TWK');
    assert.equal(twk.data.correctAnswer, 'B');
    assert.equal(twk.data.scoreB, 5);
    assert.equal(twk.data.scoreA, 0);
  }

  const tkpMissingScore = validateAndNormalizeQuestionRow({
    questionId: 'TKP_01',
    examType: 'SKD',
    category: 'TKP',
    questionText: 'Soal TKP tanpa bobot lengkap',
    optionA: 'A',
    optionB: 'B',
    optionC: 'C',
    optionD: 'D',
    optionE: 'E',
    correctAnswer: 'A',
    scoreA: 5,
  });
  assert.equal(tkpMissingScore.valid, false);
});

test('parseSpreadsheetRowsToQuestions parses template sample rows, rejects duplicates, and reports failed rows', () => {
  const sample = getTemplateSampleRows();
  const rowsWithErrors = [
    ...sample,
    [...sample[1]],
    ['BAD ID!', 'SKD', 'TWK', '', '', 'sedang', '', 'ftp://bad.url', '', '', '', '', '', 'Z'],
  ];

  const existingIds = new Set(['TIU_CONTOH_001']);
  const parsed = parseSpreadsheetRowsToQuestions(rowsWithErrors, existingIds);

  assert.equal(parsed.missingHeaders.length, 0);
  assert.equal(parsed.validRows.length, 3);
  assert.equal(parsed.failedRows.length, 2);
  assert.deepEqual(parsed.duplicateIdsInFile, ['TWK_CONTOH_001']);
  assert.deepEqual(parsed.duplicateIdsInDb, ['TIU_CONTOH_001']);

  const failedCsv = buildFailedRowsCsv(parsed.failedRows);
  assert.match(failedCsv, /TWK_CONTOH_001/);
  assert.match(failedCsv, /BAD ID!/);
});

test('buildCsvString and parseCsvText round-trip template rows cleanly', () => {
  const sample = getTemplateSampleRows();
  const csv = buildCsvString(sample);
  const parsedBack = parseCsvText(csv);
  assert.equal(parsedBack.length, sample.length);
  const result = parseSpreadsheetRowsToQuestions(parsedBack);
  assert.equal(result.validRows.length, 3);
  assert.equal(result.failedRows.length, 0);
});

test('buildSearchTokens builds bounded lowercase unique tokens', () => {
  const tokens = buildSearchTokens({
    questionId: 'TIU_ALJABAR_01',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Numerik Aljabar',
    subtopic: 'Persamaan Linear',
    questionText: 'Hitung nilai x pada persamaan linear berikut ini',
    source: 'Modul Resmi',
  });
  assert.ok(tokens.includes('tiu_aljabar_01'));
  assert.ok(tokens.includes('numerik'));
  assert.ok(tokens.length <= 30);
});
