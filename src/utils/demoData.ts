import {
  addDaysToJakartaDateKey,
  type CategoryStatBucket,
  type EnrichedDailyStat,
  type TopicStatBucket,
  type TryOutSummaryItem,
} from './analytics.ts';
import { CPNS_PASSING_GRADES, getJakartaDateKey } from './cpnsRules.ts';
import {
  QUESTION_TEMPLATE_COLUMNS,
  type AnswerOption,
  type DifficultyLevel,
  type ExamType,
  type NormalizedQuestionPayload,
} from './questionImport.ts';

export interface DemoQuestionFull {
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
  usageType: 'both' | 'practice_only' | 'tryout_only';
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
  source: string;
}

export interface DemoTryOutPackage {
  id: string;
  judul: string;
  deskripsi: string;
  examType: ExamType;
  durasiMenit: number;
  jumlahSoal: number;
  maxAttempts: number;
  showExplanation: boolean;
  questionIds: string[];
  passingGrades: { TWK: number; TIU: number; TKP: number };
}

export interface DemoRecentActivity {
  id: string;
  kind: 'Latihan' | 'Try Out';
  title: string;
  detail: string;
  createdAtText: string;
  createdAtSec: number;
  route: string;
}

export interface DemoDashboardSnapshot {
  dailyStats: EnrichedDailyStat[];
  tryOuts: TryOutSummaryItem[];
  tryOutDetails: Record<string, DemoTryOutDetailResult>;
  recentActivities: DemoRecentActivity[];
  mistakesCount: number;
  dueSrCount: number;
  bookmarksCount: number;
  plansCount: number;
  mistakeQuestionIds: string[];
  bookmarkQuestionIds: string[];
  seenQuestionIds: string[];
}

export interface DemoImmediateFeedback {
  isCorrect: boolean;
  score: number;
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
}

export interface DemoCompletedPracticeSummary {
  summary: {
    sessionId: string;
    title: string;
    totalQuestions: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    totalScore: number;
    elapsedActiveSec: number;
  };
  reviews: {
    questionId: string;
    category: string;
    topic: string;
    selectedAnswer: string;
    correctAnswer: string;
    score: number;
    isCorrect: boolean;
    explanation: string;
  }[];
  wrongQuestionIds: string[];
  categoryStatsDelta: Record<string, CategoryStatBucket>;
  topicStatsDelta: Record<string, TopicStatBucket>;
}

export interface DemoTryOutDetailResult {
  result: {
    id: string;
    packageId: string;
    packageJudul: string;
    examType: string;
    skorTWK: number;
    skorTIU: number;
    skorTKP: number;
    skorSKB: number;
    totalSkor: number;
    lulusPassingGrade: boolean;
    durasiDetik: number;
    totalSoal: number;
    totalBenar: number;
    totalSalah: number;
    totalKosong: number;
    dateKey: string;
    createdAtSec: number;
    categoryBreakdown: {
      category: string;
      totalQuestions: number;
      correctCount: number;
      wrongCount: number;
      blankCount: number;
      score: number;
      maxScore: number;
      passingGrade: number | null;
      passed: boolean | null;
    }[];
    wrongQuestionIds: string[];
  };
  showExplanation: boolean;
  items: {
    number: number;
    questionId: string;
    category: string;
    topic: string;
    questionText: string;
    questionImage: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    optionE: string;
    selectedAnswer: string;
    correctAnswer: string;
    scoreEarned: number;
    isCorrect: boolean;
    explanation: string;
  }[];
}

export const DEMO_QUESTIONS: DemoQuestionFull[] = [
  // TWK (5 soal)
  {
    questionId: 'DEMO_TWK_01',
    examType: 'SKD',
    category: 'TWK',
    topic: 'Pancasila & Ideologi',
    subtopic: 'Pengamalan Sila Ke-2',
    difficulty: 'mudah',
    questionText:
      'Dalam pendataan sensus lapangan BPS di wilayah terpencil, petugas memperlakukan seluruh responden secara setara tanpa membedakan status sosial maupun latar belakang suku. Sikap tersebut paling mencerminkan pengamalan Pancasila sila...',
    questionImage: '',
    optionA: 'Ketuhanan Yang Maha Esa',
    optionB: 'Kemanusiaan yang Adil dan Beradab',
    optionC: 'Persatuan Indonesia',
    optionD: 'Kerakyatan yang Dipimpin oleh Hikmat Kebijaksanaan',
    optionE: 'Keadilan Sosial bagi Seluruh Rakyat Indonesia',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Sila ke-2 menegaskan pengakuan persamaan derajat, hak, dan kewajiban asasi manusia tanpa membedakan suku, keturunan, agama, atau kedudukan sosial.',
    source: 'Demo Bank Soal BPS',
  },
  {
    questionId: 'DEMO_TWK_02',
    examType: 'SKD',
    category: 'TWK',
    topic: 'UUD 1945 & Konstitusi',
    subtopic: 'Kewenangan Lembaga Negara',
    difficulty: 'sedang',
    questionText:
      'Berdasarkan UUD NRI Tahun 1945 pasca amendemen, lembaga negara yang berwenang memutus sengketa kewenangan lembaga negara yang kewenangannya diberikan oleh UUD 1945 adalah...',
    questionImage: '',
    optionA: 'Mahkamah Agung',
    optionB: 'Mahkamah Konstitusi',
    optionC: 'Majelis Permusyawaratan Rakyat',
    optionD: 'Komisi Yudisial',
    optionE: 'Dewan Perwakilan Daerah',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Pasal 24C ayat (1) UUD 1945 menyatakan Mahkamah Konstitusi berwenang mengadili pada tingkat pertama dan terakhir yang putusannya bersifat final, termasuk memutus sengketa kewenangan lembaga negara.',
    source: 'Demo Bank Soal TWK',
  },
  {
    questionId: 'DEMO_TWK_03',
    examType: 'SKD',
    category: 'TWK',
    topic: 'Integritas & Bela Negara',
    subtopic: 'Nilai Dasar ASN',
    difficulty: 'sedang',
    questionText:
      'Seorang statistisi ahli pertama menolak permintaan pihak eksternal untuk mengubah angka kemiskinan daerah menjelang evaluasi kinerja anggaran. Tindakan ASN tersebut menunjukkan komitmen utama pada nilai...',
    questionImage: '',
    optionA: 'Loyalitas struktural',
    optionB: 'Integritas dan objektivitas data',
    optionC: 'Efisiensi birokrasi',
    optionD: 'Harmonis antarinstansi',
    optionE: 'Adaptabilitas kebijakan',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Menjaga independensi serta keakuratan data statistik resmi dari intervensi pihak mana pun merupakan wujud integritas ASN BerAKHLAK dan kode etik statistik.',
    source: 'Demo Bank Soal BPS',
  },
  {
    questionId: 'DEMO_TWK_04',
    examType: 'SKD',
    category: 'TWK',
    topic: 'NKRI & Sejarah Nasional',
    subtopic: 'Peran Sumpah Pemuda',
    difficulty: 'mudah',
    questionText:
      'Kongres Pemuda II tanggal 28 Oktober 1928 menghasilkan ikrar yang menegaskan identitas kebangsaan. Dampak strategis ikrar "Menjunjung bahasa persatuan, bahasa Indonesia" bagi administrasi negara modern adalah...',
    questionImage: '',
    optionA: 'Menghapus penggunaan seluruh bahasa daerah di Indonesia',
    optionB: 'Menyatukan komunikasi resmi pemerintahan dan pelayanan publik lintas wilayah',
    optionC: 'Mewajibkan penggunaan istilah asing dalam peraturan daerah',
    optionD: 'Membatasi pelestarian sastra lokal pada tingkat provinsi',
    optionE: 'Menggantikan sistem hukum adat dengan tata bahasa baku',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Bahasa Indonesia berfungsi sebagai bahasa pemersatu dan bahasa resmi kenegaraan tanpa menghilangkan kedudukan bahasa daerah sebagai kekayaan budaya bangsa.',
    source: 'Demo Bank Soal TWK',
  },
  {
    questionId: 'DEMO_TWK_05',
    examType: 'SKD',
    category: 'TWK',
    topic: 'Bahasa Indonesia',
    subtopic: 'Kalimat Efektif',
    difficulty: 'sulit',
    questionText:
      'Manakah kalimat berikut yang memenuhi kaidah EYD V dan struktur kalimat efektif untuk laporan resmi instansi?',
    questionImage: '',
    optionA: 'Bagi para seluruh responden diharapkan mengisi kuesioner dengan lengkap.',
    optionB: 'Berdasarkan hasil survei menunjukkan bahwa inflasi bulanan terkendali.',
    optionC: 'Hasil survei menunjukkan bahwa inflasi bulanan pada kuartal ini terkendali.',
    optionD: 'Untuk mempersingkat waktu, maka acara sosialisasi sensus segera kita mulai.',
    optionE: 'Para responden-responden di wilayah sampel telah menyerahkan dokumen.',
    usageType: 'both',
    correctAnswer: 'C',
    scoreA: 0,
    scoreB: 0,
    scoreC: 5,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Pilihan C memiliki subjek ("Hasil survei") dan predikat ("menunjukkan") yang jelas tanpa pleonasme ("para seluruh", "responden-responden") maupun kata depan pengganggu subjek ("Bagi", "Berdasarkan").',
    source: 'Demo Bank Soal TWK',
  },

  // TIU (6 soal)
  {
    questionId: 'DEMO_TIU_01',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Numerik & Aljabar',
    subtopic: 'Persamaan Kuadrat & Akar',
    difficulty: 'sedang',
    questionText:
      'Jika diketahui nilai $x = \\sqrt{144} + 3^2$ dan $y = \\frac{120}{5} - 3$, maka nilai dari $2x - y$ adalah...',
    questionImage: '',
    optionA: '19',
    optionB: '21',
    optionC: '23',
    optionD: '25',
    optionE: '27',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Hitung $x = 12 + 9 = 21$ dan $y = 24 - 3 = 21$. Maka $2x - y = 2(21) - 21 = 42 - 21 = 21$.',
    source: 'Demo Bank Soal TIU',
  },
  {
    questionId: 'DEMO_TIU_02',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Deret Angka',
    subtopic: 'Pola Bertingkat',
    difficulty: 'mudah',
    questionText:
      'Tentukan dua suku berikutnya pada barisan bilangan berikut: $4, 7, 12, 19, 28, \\dots, \\dots$',
    questionImage: '',
    optionA: '37, 48',
    optionB: '39, 52',
    optionC: '38, 50',
    optionD: '40, 53',
    optionE: '39, 50',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Selisih antar suku membentuk barisan ganjil berturut-turut: $+3, +5, +7, +9$. Suku berikutnya ditambah $+11$ menjadi $28 + 11 = 39$, lalu ditambah $+13$ menjadi $39 + 13 = 52$.',
    source: 'Demo Bank Soal TIU',
  },
  {
    questionId: 'DEMO_TIU_03',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Penalaran Logis (Silogisme)',
    subtopic: 'Penarikan Kesimpulan',
    difficulty: 'sedang',
    questionText:
      'Semua petugas pencacah lapangan wajib menguasai aplikasi CAPI. Sebagian mahasiswa tingkat akhir di kecamatan X menjadi petugas pencacah lapangan. Kesimpulan yang paling tepat adalah...',
    questionImage: '',
    optionA: 'Semua mahasiswa tingkat akhir wajib menguasai aplikasi CAPI.',
    optionB: 'Sebagian mahasiswa tingkat akhir di kecamatan X wajib menguasai aplikasi CAPI.',
    optionC: 'Semua yang menguasai aplikasi CAPI adalah mahasiswa tingkat akhir.',
    optionD: 'Tidak ada mahasiswa tingkat akhir yang menjadi petugas pencacah lapangan.',
    optionE: 'Sebagian petugas pencacah lapangan tidak menguasai aplikasi CAPI.',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Karena sebagian mahasiswa tingkat akhir menjadi petugas pencacah dan seluruh petugas pencacah wajib menguasai CAPI, maka sebagian mahasiswa tingkat akhir tersebut wajib menguasai aplikasi CAPI.',
    source: 'Demo Bank Soal TIU',
  },
  {
    questionId: 'DEMO_TIU_04',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Aritmetika Sosial & Perbandingan',
    subtopic: 'Perbandingan Berbalik Nilai',
    difficulty: 'sedang',
    questionText:
      'Sebuah tim survei beranggotakan $12$ orang dapat menyelesaikan pengolahan data wilayah dalam waktu $15$ hari. Jika pekerjaan harus selesai dalam $10$ hari, berapa banyak anggota tambahan yang dibutuhkan?',
    questionImage: '',
    optionA: '4 orang',
    optionB: '6 orang',
    optionC: '8 orang',
    optionD: '12 orang',
    optionE: '18 orang',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Menggunakan perbandingan berbalik nilai: $n_2 = \\frac{12 \\times 15}{10} = 18$ orang. Karena sudah ada $12$ orang, tambahan yang diperlukan adalah $18 - 12 = 6$ orang.',
    source: 'Demo Bank Soal TIU',
  },
  {
    questionId: 'DEMO_TIU_05',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Verbal Analogi',
    subtopic: 'Hubungan Kata',
    difficulty: 'mudah',
    questionText: 'SENSUS : PENDUDUK = AUDIT : ...',
    questionImage: '',
    optionA: 'Keuangan',
    optionB: 'Kantor',
    optionC: 'Akuntan',
    optionD: 'Pajak',
    optionE: 'Anggaran',
    usageType: 'both',
    correctAnswer: 'A',
    scoreA: 5,
    scoreB: 0,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Sensus adalah kegiatan pendataan/pemeriksaan menyeluruh terhadap penduduk, sebagaimana audit adalah pemeriksaan sistematis terhadap laporan/kondisi keuangan.',
    source: 'Demo Bank Soal TIU',
  },
  {
    questionId: 'DEMO_TIU_06',
    examType: 'SKD',
    category: 'TIU',
    topic: 'Numerik & Aljabar',
    subtopic: 'Persentase & Tabel',
    difficulty: 'sulit',
    questionText:
      'Jumlah desa berstatus mandiri di suatu kabupaten naik dari $40$ desa pada tahun 2024 menjadi $54$ desa pada tahun 2025. Berapakah persentase kenaikannya?',
    questionImage: '',
    optionA: '25%',
    optionB: '30%',
    optionC: '35%',
    optionD: '40%',
    optionE: '45%',
    usageType: 'both',
    correctAnswer: 'C',
    scoreA: 0,
    scoreB: 0,
    scoreC: 5,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Persentase kenaikan dihitung dengan $\\frac{54 - 40}{40} \\times 100\\% = \\frac{14}{40} \\times 100\\% = 35\\%$.',
    source: 'Demo Bank Soal BPS',
  },

  // TKP (4 soal)
  {
    questionId: 'DEMO_TKP_01',
    examType: 'SKD',
    category: 'TKP',
    topic: 'Pelayanan Publik',
    subtopic: 'Responsivitas Layanan Data',
    difficulty: 'mudah',
    questionText:
      'Seorang peneliti mahasiswa datang ke Pelayanan Statistik Terpadu (PST) 10 menit sebelum jam layanan tutup karena kesulitan menemukan tabel indeks harga konsumen untuk skripsinya. Sikap Anda sebagai petugas adalah...',
    questionImage: '',
    optionA:
      'Membantu menelusuri kebutuhan datanya dengan ramah dan menuntaskan panduan unduh di portal sebelum layanan berakhir.',
    optionB:
      'Menyerahkan brosur portal web dan memintanya kembali lagi besok pagi agar tidak melewati jam kerja.',
    optionC:
      'Menjelaskan bahwa jam layanan hampir tutup dan menyarankan menghubungi layanan chat saja.',
    optionD:
      'Mencatat kontak mahasiswa tersebut dan berjanji mengirimkan tautan data pada esok hari kerja.',
    optionE:
      'Meminta petugas keamanan memberitahukan jadwal buka layanan PST untuk hari berikutnya.',
    usageType: 'both',
    correctAnswer: 'A',
    scoreA: 5,
    scoreB: 2,
    scoreC: 3,
    scoreD: 4,
    scoreE: 1,
    explanation:
      'Pada dimensi Pelayanan Publik, orientasi membantu pengguna layanan secara langsung, ramah, dan tuntas selama masih dalam jam operasional memperoleh nilai maksimal 5.',
    source: 'Demo Bank Soal TKP BPS',
  },
  {
    questionId: 'DEMO_TKP_02',
    examType: 'SKD',
    category: 'TKP',
    topic: 'Teknologi Informasi & Komunikasi',
    subtopic: 'Adaptasi Sistem Digital',
    difficulty: 'sedang',
    questionText:
      'Instansi meluncurkan dasbor validasi data berbasis web baru menjelang rilis berita resmi statistik, namun beberapa rekan senior masih terbiasa memakai lembar kerja manual. Langkah terbaik Anda adalah...',
    questionImage: '',
    optionA:
      'Membuat panduan ringkas langkah demi langkah dan mendampingi rekan senior berlatih langsung di sela pekerjaan.',
    optionB:
      'Fokus menyelesaikan validasi bagian sendiri dengan sistem baru agar target rilis tetap aman.',
    optionC:
      'Melaporkan kepada pimpinan bahwa sebagian tim belum siap memakai aplikasi baru.',
    optionD:
      'Mengizinkan mereka tetap memakai lembar manual lalu Anda yang menyalinnya ke sistem setiap sore.',
    optionE:
      'Menunggu jadwal pelatihan resmi dari pusat tanpa mengambil inisiatif tambahan.',
    usageType: 'both',
    correctAnswer: 'A',
    scoreA: 5,
    scoreB: 3,
    scoreC: 2,
    scoreD: 4,
    scoreE: 1,
    explanation:
      'Nilai tertinggi TIK dan Jejaring Kerja mendorong penguasaan teknologi sekaligus berbagi pengetahuan secara kolaboratif agar seluruh tim mampu beradaptasi.',
    source: 'Demo Bank Soal TKP',
  },
  {
    questionId: 'DEMO_TKP_03',
    examType: 'SKD',
    category: 'TKP',
    topic: 'Profesionalisme & Anti-Radikalisme',
    subtopic: 'Objektivitas Kerja',
    difficulty: 'sedang',
    questionText:
      'Saat rapat evaluasi tim daerah, terjadi perbedaan pendapat tajam terkait metode pengumpulan data di wilayah kepulauan. Sebagai anggota tim, sikap Anda adalah...',
    questionImage: '',
    optionA:
      'Mendengarkan argumen kedua pihak, membandingkan efektivitas biaya dan akurasi, lalu mengusulkan solusi berbasis data.',
    optionB:
      'Mendukung pendapat ketua tim sejak awal agar rapat selesai lebih cepat.',
    optionC:
      'Diam saja supaya tidak terlibat konflik dengan rekan dari divisi lain.',
    optionD:
      'Meminta pemungutan suara langsung tanpa membahas kelebihan masing-masing metode.',
    optionE:
      'Menunda keputusan sampai bulan depan agar suasana rapat kembali tenang.',
    usageType: 'both',
    correctAnswer: 'A',
    scoreA: 5,
    scoreB: 3,
    scoreC: 1,
    scoreD: 4,
    scoreE: 2,
    explanation:
      'Profesionalisme ASN menuntut sikap objektif, menghargai keberagaman sudut pandang, dan mengambil keputusan berdasarkan analisis yang terukur.',
    source: 'Demo Bank Soal TKP',
  },
  {
    questionId: 'DEMO_TKP_04',
    examType: 'SKD',
    category: 'TKP',
    topic: 'Sosial Budaya',
    subtopic: 'Kepekaan Adat Lokal',
    difficulty: 'mudah',
    questionText:
      'Anda ditugaskan mengawasi survei sosial ekonomi di daerah dengan adat istiadat lokal yang kuat. Agar partisipasi masyarakat tinggi, hal pertama yang Anda lakukan adalah...',
    questionImage: '',
    optionA:
      'Berkomunikasi dengan tokoh masyarakat setempat dengan sopan untuk menjelaskan tujuan survei dan menghormati tata krama lokal.',
    optionB:
      'Langsung mendatangi rumah warga sesuai daftar sampel karena memiliki surat tugas resmi negara.',
    optionC:
      'Meminta petugas lokal bekerja sendiri tanpa pendampingan agar lebih cepat selesai.',
    optionD:
      'Membagikan kuesioner melalui kantor desa tanpa bertatap muka dengan warga.',
    optionE:
      'Mengganti sampel rumah tangga ke wilayah perkotaan yang lebih mudah diakses.',
    usageType: 'both',
    correctAnswer: 'A',
    scoreA: 5,
    scoreB: 3,
    scoreC: 2,
    scoreD: 4,
    scoreE: 1,
    explanation:
      'Aspek Sosial Budaya menilai kemampuan beradaptasi, menghargai kearifan lokal, dan membangun komunikasi inklusif dengan masyarakat.',
    source: 'Demo Bank Soal TKP',
  },

  // SKB BPS Statistika & Ekonomi (3 soal)
  {
    questionId: 'DEMO_SKB_01',
    examType: 'SKB',
    category: 'Statistika BPS',
    topic: 'Statistika Deskriptif',
    subtopic: 'Ukuran Pemusatan & Pencilan',
    difficulty: 'sedang',
    questionText:
      'Data pendapatan harian ($10$ responden, dalam ribu rupiah) memiliki satu nilai ekstrem sangat tinggi akibat pengusaha besar di sampel tersebut. Ukuran pemusatan yang paling representatif untuk menggambarkan pendapatan khas responden adalah...',
    questionImage: '',
    optionA: 'Rata-rata aritmetika ($\\bar{x}$)',
    optionB: 'Median ($Me$)',
    optionC: 'Jangkauan ($R$)',
    optionD: 'Simpangan baku ($s$)',
    optionE: 'Rata-rata harmonik',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Median bersifat robust (tahan) terhadap pencilan ekstrem, sedangkan mean mudah tertarik ke arah nilai pencilan sehingga distribusinya menceng.',
    source: 'Demo SKB Statistisi BPS',
  },
  {
    questionId: 'DEMO_SKB_02',
    examType: 'SKB',
    category: 'Statistika BPS',
    topic: 'Probabilitas & Sampling',
    subtopic: 'Distribusi Normal Baku',
    difficulty: 'sulit',
    questionText:
      'Diketahui skor tes mengikuti distribusi normal dengan rata-rata $\\mu = 70$ dan simpangan baku $\\sigma = 10$. Berapakah nilai $z$-score untuk skor peserta $x = 85$?',
    questionImage: '',
    optionA: '$z = 1.0$',
    optionB: '$z = 1.25$',
    optionC: '$z = 1.5$',
    optionD: '$z = 2.0$',
    optionE: '$z = 2.5$',
    usageType: 'both',
    correctAnswer: 'C',
    scoreA: 0,
    scoreB: 0,
    scoreC: 5,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Transformasi nilai baku dihitung dengan rumus $z = \\frac{x - \\mu}{\\sigma} = \\frac{85 - 70}{10} = \\frac{15}{10} = 1.5$.',
    source: 'Demo SKB Statistisi BPS',
  },
  {
    questionId: 'DEMO_SKB_03',
    examType: 'SKB',
    category: 'Ekonomi & Indikator BPS',
    topic: 'Indeks Harga & Inflasi',
    subtopic: 'Indeks Laspeyres',
    difficulty: 'sedang',
    questionText:
      'Pada perhitungan Indeks Harga Konsumen (IHK) metode Laspeyres termodifikasi, bobot timbangan komoditas ($q_0$) yang digunakan berasal dari...',
    questionImage: '',
    optionA: 'Kuantitas konsumsi pada tahun berjalan ($t$)',
    optionB: 'Kuantitas konsumsi pada periode dasar ($0$)',
    optionC: 'Rata-rata harga ekspor neto tahunan',
    optionD: 'Nilai tukar rupiah terhadap dolar AS',
    optionE: 'Persentase suku bunga acuan bulanan',
    usageType: 'both',
    correctAnswer: 'B',
    scoreA: 0,
    scoreB: 5,
    scoreC: 0,
    scoreD: 0,
    scoreE: 0,
    explanation:
      'Indeks Laspeyres menggunakan kuantitas pada periode dasar ($q_0$) sebagai penimbang tetap: $I_L = \\frac{\\sum P_t Q_0}{\\sum P_0 Q_0} \\times 100$.',
    source: 'Demo SKB Statistisi BPS',
  },
];

export const DEMO_TRYOUT_PACKAGES: DemoTryOutPackage[] = [
  {
    id: 'demo_skd_bps_01',
    judul: 'Try Out Mini SKD CPNS & BPS #1 (Demo)',
    deskripsi:
      'Simulasi CAT cepat berisi 15 soal pilihan (5 TWK, 6 TIU, 4 TKP) untuk menguji alur CAT tanpa konfigurasi Admin SDK.',
    examType: 'SKD',
    durasiMenit: 15,
    jumlahSoal: 15,
    maxAttempts: 0,
    showExplanation: true,
    questionIds: DEMO_QUESTIONS.filter((q) => q.examType === 'SKD').map((q) => q.questionId),
    passingGrades: { ...CPNS_PASSING_GRADES },
  },
  {
    id: 'demo_skb_bps_01',
    judul: 'Try Out SKB Statistika & Ekonomi BPS (Demo)',
    deskripsi:
      'Latihan CAT khusus materi Statistika Deskriptif, Distribusi Normal, dan Indikator Ekonomi BPS dengan rumus KaTeX.',
    examType: 'SKB',
    durasiMenit: 10,
    jumlahSoal: 6,
    maxAttempts: 0,
    showExplanation: true,
    questionIds: [
      'DEMO_SKB_01',
      'DEMO_SKB_02',
      'DEMO_SKB_03',
      'DEMO_TIU_01',
      'DEMO_TIU_04',
      'DEMO_TIU_06',
    ],
    passingGrades: { ...CPNS_PASSING_GRADES },
  },
];

export function getDemoQuestionMap(): Map<string, DemoQuestionFull> {
  return new Map(DEMO_QUESTIONS.map((q) => [q.questionId, q]));
}

export function gradeDemoPracticeAnswer(
  questionId: string,
  selectedAnswer: AnswerOption
): DemoImmediateFeedback | null {
  const q = getDemoQuestionMap().get(questionId);
  if (!q) return null;
  const scores: Record<AnswerOption, number> = {
    A: q.scoreA,
    B: q.scoreB,
    C: q.scoreC,
    D: q.scoreD,
    E: q.scoreE,
  };
  const score = scores[selectedAnswer] ?? 0;
  const isCorrect = q.category === 'TKP' ? score >= 4 : selectedAnswer === q.correctAnswer;

  return {
    isCorrect,
    score,
    correctAnswer: q.correctAnswer,
    scoreA: q.scoreA,
    scoreB: q.scoreB,
    scoreC: q.scoreC,
    scoreD: q.scoreD,
    scoreE: q.scoreE,
    explanation: q.explanation,
  };
}

export function gradeDemoPracticeSession(params: {
  sessionId: string;
  title: string;
  questionIds: string[];
  answers: Record<string, string>;
  elapsedActiveSec: number;
}): DemoCompletedPracticeSummary {
  const qMap = getDemoQuestionMap();
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let totalScore = 0;
  const wrongQuestionIds: string[] = [];
  const categoryStatsDelta: Record<string, CategoryStatBucket> = {};
  const topicStatsDelta: Record<string, TopicStatBucket> = {};
  const perQuestionSec = Math.max(
    1,
    Math.round(params.elapsedActiveSec / Math.max(1, params.questionIds.length))
  );

  const reviews = params.questionIds.map((qId) => {
    const q = qMap.get(qId);
    const selectedRaw = String(params.answers[qId] ?? '').toUpperCase();
    const validOpt = ['A', 'B', 'C', 'D', 'E'].includes(selectedRaw)
      ? (selectedRaw as AnswerOption)
      : null;

    if (!q) {
      blankCount += 1;
      return {
        questionId: qId,
        category: 'UMUM',
        topic: '',
        selectedAnswer: '',
        correctAnswer: 'A',
        score: 0,
        isCorrect: false,
        explanation: '',
      };
    }

    const fb = validOpt ? gradeDemoPracticeAnswer(qId, validOpt) : null;
    const score = fb?.score ?? 0;
    const isCorrect = fb?.isCorrect ?? false;
    totalScore += score;

    if (!validOpt) {
      blankCount += 1;
      wrongQuestionIds.push(qId);
    } else if (isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
      wrongQuestionIds.push(qId);
    }

    const cat = q.category;
    if (!categoryStatsDelta[cat]) {
      categoryStatsDelta[cat] = {
        attempts: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        maxScore: 0,
        durationSec: 0,
      };
    }
    categoryStatsDelta[cat].attempts += 1;
    categoryStatsDelta[cat].correct += isCorrect ? 1 : 0;
    categoryStatsDelta[cat].wrong += isCorrect ? 0 : 1;
    categoryStatsDelta[cat].score += score;
    categoryStatsDelta[cat].maxScore += 5;
    categoryStatsDelta[cat].durationSec += perQuestionSec;

    const topicName = q.topic || q.category;
    const topicKey = `${cat}::${topicName}`;
    if (!topicStatsDelta[topicKey]) {
      topicStatsDelta[topicKey] = {
        category: cat,
        topic: topicName,
        attempts: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        maxScore: 0,
        durationSec: 0,
      };
    }
    topicStatsDelta[topicKey].attempts += 1;
    topicStatsDelta[topicKey].correct += isCorrect ? 1 : 0;
    topicStatsDelta[topicKey].wrong += isCorrect ? 0 : 1;
    topicStatsDelta[topicKey].score += score;
    topicStatsDelta[topicKey].maxScore += 5;
    topicStatsDelta[topicKey].durationSec += perQuestionSec;

    return {
      questionId: qId,
      category: q.category,
      topic: q.topic,
      selectedAnswer: validOpt ?? '',
      correctAnswer: q.correctAnswer,
      score,
      isCorrect,
      explanation: q.explanation,
    };
  });

  return {
    summary: {
      sessionId: params.sessionId,
      title: params.title,
      totalQuestions: params.questionIds.length,
      correctCount,
      wrongCount,
      blankCount,
      totalScore,
      elapsedActiveSec: params.elapsedActiveSec,
    },
    reviews,
    wrongQuestionIds,
    categoryStatsDelta,
    topicStatsDelta,
  };
}

export function gradeDemoTryOutAttempt(params: {
  resultId: string;
  pkg: DemoTryOutPackage;
  answers: Record<string, string>;
  durasiDetik: number;
  dateKey?: string;
  createdAtSec?: number;
}): DemoTryOutDetailResult {
  const qMap = getDemoQuestionMap();
  const byCategory = new Map<
    string,
    {
      totalQuestions: number;
      correctCount: number;
      wrongCount: number;
      blankCount: number;
      score: number;
      maxScore: number;
    }
  >();

  let totalBenar = 0;
  let totalSalah = 0;
  let totalKosong = 0;
  let skorTWK = 0;
  let skorTIU = 0;
  let skorTKP = 0;
  let skorSKB = 0;
  const wrongQuestionIds: string[] = [];

  const items = params.pkg.questionIds.map((qId, idx) => {
    const q = qMap.get(qId)!;
    const rawAns = String(params.answers[qId] ?? '').toUpperCase();
    const validOpt = ['A', 'B', 'C', 'D', 'E'].includes(rawAns)
      ? (rawAns as AnswerOption)
      : null;

    const fb = validOpt ? gradeDemoPracticeAnswer(qId, validOpt) : null;
    const scoreEarned = fb?.score ?? 0;
    const isCorrect = fb?.isCorrect ?? false;

    if (!validOpt) {
      totalKosong += 1;
      wrongQuestionIds.push(qId);
    } else if (isCorrect) {
      totalBenar += 1;
    } else {
      totalSalah += 1;
      wrongQuestionIds.push(qId);
    }

    if (q.category === 'TWK') skorTWK += scoreEarned;
    else if (q.category === 'TIU') skorTIU += scoreEarned;
    else if (q.category === 'TKP') skorTKP += scoreEarned;
    else skorSKB += scoreEarned;

    const prev = byCategory.get(q.category) ?? {
      totalQuestions: 0,
      correctCount: 0,
      wrongCount: 0,
      blankCount: 0,
      score: 0,
      maxScore: 0,
    };
    prev.totalQuestions += 1;
    if (!validOpt) prev.blankCount += 1;
    else if (isCorrect) prev.correctCount += 1;
    else prev.wrongCount += 1;
    prev.score += scoreEarned;
    prev.maxScore += 5;
    byCategory.set(q.category, prev);

    return {
      number: idx + 1,
      questionId: q.questionId,
      category: q.category,
      topic: q.topic,
      questionText: q.questionText,
      questionImage: q.questionImage,
      optionA: q.optionA,
      optionB: q.optionB,
      optionC: q.optionC,
      optionD: q.optionD,
      optionE: q.optionE,
      selectedAnswer: validOpt ?? '',
      correctAnswer: q.correctAnswer,
      scoreEarned,
      isCorrect,
      explanation: q.explanation,
    };
  });

  // Note: For Demo SKD mini packs (< 110 soal), scale passing grade proportionally so users can see realistic passing/failing feedback
  const categoryBreakdown = Array.from(byCategory.entries()).map(([category, stats]) => {
    let passingGrade: number | null = null;
    if (params.pkg.examType === 'SKD') {
      if (category === 'TWK') {
        passingGrade =
          stats.totalQuestions >= 30
            ? params.pkg.passingGrades.TWK
            : Math.round((stats.totalQuestions / 30) * params.pkg.passingGrades.TWK);
      } else if (category === 'TIU') {
        passingGrade =
          stats.totalQuestions >= 35
            ? params.pkg.passingGrades.TIU
            : Math.round((stats.totalQuestions / 35) * params.pkg.passingGrades.TIU);
      } else if (category === 'TKP') {
        passingGrade =
          stats.totalQuestions >= 45
            ? params.pkg.passingGrades.TKP
            : Math.round((stats.totalQuestions / 45) * params.pkg.passingGrades.TKP);
      }
    }
    const passed = passingGrade === null ? null : stats.score >= passingGrade;
    return {
      category,
      ...stats,
      passingGrade,
      passed,
    };
  });

  const lulusPassingGrade =
    params.pkg.examType === 'SKD'
      ? categoryBreakdown.every((c) => c.passed !== false)
      : totalBenar >= Math.ceil(params.pkg.questionIds.length * 0.6);

  const totalSkor =
    params.pkg.examType === 'SKD' ? skorTWK + skorTIU + skorTKP : skorSKB + skorTIU + skorTWK;

  return {
    result: {
      id: params.resultId,
      packageId: params.pkg.id,
      packageJudul: params.pkg.judul,
      examType: params.pkg.examType,
      skorTWK,
      skorTIU,
      skorTKP,
      skorSKB,
      totalSkor,
      lulusPassingGrade,
      durasiDetik: params.durasiDetik,
      totalSoal: params.pkg.questionIds.length,
      totalBenar,
      totalSalah,
      totalKosong,
      dateKey: params.dateKey ?? getJakartaDateKey(new Date()),
      createdAtSec: params.createdAtSec ?? Math.floor(Date.now() / 1000),
      categoryBreakdown,
      wrongQuestionIds,
    },
    showExplanation: params.pkg.showExplanation,
    items,
  };
}

export function buildInitialDemoSnapshot(
  todayKey: string = getJakartaDateKey(new Date())
): DemoDashboardSnapshot {
  const dayConfigs = [
    { offset: -20, twk: [6, 4], tiu: [6, 3], tkp: [5, 19], topic: ['TWK::UUD 1945 & Konstitusi', 'TIU::Deret Angka'] },
    { offset: -18, twk: [8, 5], tiu: [7, 4], tkp: [6, 23], topic: ['TIU::Penalaran Logis (Silogisme)', 'TKP::Pelayanan Publik'] },
    { offset: -15, twk: [10, 7], tiu: [8, 5], tkp: [8, 32], topic: ['TWK::Pancasila & Ideologi', 'TIU::Numerik & Aljabar'] },
    { offset: -13, twk: [7, 5], tiu: [9, 6], tkp: [6, 25], topic: ['TIU::Aritmetika Sosial & Perbandingan', 'TKP::Teknologi Informasi & Komunikasi'] },
    { offset: -11, twk: [9, 7], tiu: [8, 5], tkp: [7, 29], topic: ['TWK::Integritas & Bela Negara', 'TIU::Numerik & Aljabar'] },
    { offset: -9, twk: [10, 8], tiu: [10, 6], tkp: [8, 33], topic: ['TWK::Bahasa Indonesia', 'TIU::Penalaran Logis (Silogisme)'] },
    { offset: -6, twk: [8, 6], tiu: [10, 7], tkp: [8, 34], topic: ['TIU::Numerik & Aljabar', 'TKP::Pelayanan Publik'] },
    { offset: -4, twk: [12, 10], tiu: [10, 8], tkp: [10, 42], topic: ['TWK::Pancasila & Ideologi', 'TIU::Deret Angka'] },
    { offset: -3, twk: [10, 8], tiu: [12, 9], tkp: [10, 43], topic: ['TIU::Aritmetika Sosial & Perbandingan', 'TKP::Sosial Budaya'] },
    { offset: -2, twk: [11, 9], tiu: [11, 8], tkp: [9, 39], topic: ['TWK::UUD 1945 & Konstitusi', 'TIU::Verbal Analogi'] },
    { offset: -1, twk: [10, 8], tiu: [12, 10], tkp: [10, 44], topic: ['TWK::Integritas & Bela Negara', 'TIU::Numerik & Aljabar'] },
    { offset: 0, twk: [6, 5], tiu: [6, 5], tkp: [6, 26], topic: ['TWK::Bahasa Indonesia', 'TKP::Profesionalisme & Anti-Radikalisme'] },
  ];

  const dailyStats: EnrichedDailyStat[] = dayConfigs.map((cfg, idx) => {
    const dateKey = addDaysToJakartaDateKey(todayKey, cfg.offset);
    const [twkAtt, twkCor] = cfg.twk;
    const [tiuAtt, tiuCor] = cfg.tiu;
    const [tkpAtt, tkpScore] = cfg.tkp;
    const totalAttempts = twkAtt + tiuAtt + tkpAtt;
    const correctCount = twkCor + tiuCor + Math.round(tkpAtt * 0.8);
    const wrongCount = Math.max(0, totalAttempts - correctCount);
    const uniqueCount = Math.max(1, totalAttempts - 2);
    const uniqueQuestionIds = Array.from(
      { length: uniqueCount },
      (_, qIdx) => `DEMO_STAT_D${idx}_${qIdx}`
    );

    const [topAKey, topBKey] = cfg.topic;
    const [catA, topA] = topAKey.split('::');
    const [catB, topB] = topBKey.split('::');

    const topicStats: Record<string, TopicStatBucket> = {
      [topAKey]: {
        category: catA,
        topic: topA,
        attempts: Math.ceil(totalAttempts * 0.55),
        correct: Math.ceil(correctCount * 0.52),
        wrong: Math.max(1, Math.floor(wrongCount * 0.55)),
        score: catA === 'TKP' ? tkpScore : Math.ceil(correctCount * 0.52) * 5,
        maxScore: Math.ceil(totalAttempts * 0.55) * 5,
        durationSec: Math.ceil(totalAttempts * 0.55) * 44,
      },
      [topBKey]: {
        category: catB,
        topic: topB,
        attempts: Math.floor(totalAttempts * 0.45),
        correct: Math.floor(correctCount * 0.48),
        wrong: Math.max(0, Math.ceil(wrongCount * 0.45)),
        score: catB === 'TKP' ? tkpScore : Math.floor(correctCount * 0.48) * 5,
        maxScore: Math.floor(totalAttempts * 0.45) * 5,
        durationSec: Math.floor(totalAttempts * 0.45) * 51,
      },
    };

    return {
      dateKey,
      totalAttempts,
      uniqueQuestionIds,
      newQuestionsCount: Math.max(1, uniqueCount - 3),
      repeatCount: 3,
      correctCount,
      wrongCount,
      totalDurationSec: totalAttempts * 47,
      categoryStats: {
        TWK: {
          attempts: twkAtt,
          correct: twkCor,
          wrong: twkAtt - twkCor,
          score: twkCor * 5,
          maxScore: twkAtt * 5,
          durationSec: twkAtt * 42,
        },
        TIU: {
          attempts: tiuAtt,
          correct: tiuCor,
          wrong: tiuAtt - tiuCor,
          score: tiuCor * 5,
          maxScore: tiuAtt * 5,
          durationSec: tiuAtt * 56,
        },
        TKP: {
          attempts: tkpAtt,
          correct: Math.round(tkpAtt * 0.8),
          wrong: tkpAtt - Math.round(tkpAtt * 0.8),
          score: tkpScore,
          maxScore: tkpAtt * 5,
          durationSec: tkpAtt * 41,
        },
      },
      topicStats,
      tryOutCount: cfg.offset === -15 || cfg.offset === -9 || cfg.offset === -4 || cfg.offset === -1 ? 1 : 0,
    };
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const tryOutSeeds = [
    {
      id: 'demo_to_hist_1',
      packageId: 'demo_skd_bps_01',
      packageJudul: 'Try Out Nasional SKD BPS #1 (Demo)',
      offsetDays: -15,
      skorTWK: 75,
      skorTIU: 85,
      skorTKP: 175,
      durasiDetik: 5400,
    },
    {
      id: 'demo_to_hist_2',
      packageId: 'demo_skd_bps_01',
      packageJudul: 'Try Out Nasional SKD BPS #2 (Demo)',
      offsetDays: -9,
      skorTWK: 85,
      skorTIU: 95,
      skorTKP: 184,
      durasiDetik: 5120,
    },
    {
      id: 'demo_to_hist_3',
      packageId: 'demo_skd_bps_01',
      packageJudul: 'Try Out Evaluasi SKD CPNS #3 (Demo)',
      offsetDays: -4,
      skorTWK: 95,
      skorTIU: 110,
      skorTKP: 191,
      durasiDetik: 4980,
    },
    {
      id: 'demo_to_hist_4',
      packageId: 'demo_skd_bps_01',
      packageJudul: 'Try Out Pemantapan SKD BPS #4 (Demo)',
      offsetDays: -1,
      skorTWK: 100,
      skorTIU: 125,
      skorTKP: 196,
      durasiDetik: 4750,
    },
  ];

  const tryOuts: TryOutSummaryItem[] = tryOutSeeds.map((seed, idx) => {
    const dateKey = addDaysToJakartaDateKey(todayKey, seed.offsetDays);
    const twkCorrect = Math.round(seed.skorTWK / 5);
    const tiuCorrect = Math.round(seed.skorTIU / 5);
    const tkpCorrect = 36 + idx * 2;
    const totalBenar = twkCorrect + tiuCorrect + tkpCorrect;
    const totalSalah = 110 - totalBenar;
    return {
      id: seed.id,
      packageId: seed.packageId,
      packageJudul: seed.packageJudul,
      examType: 'SKD',
      skorTWK: seed.skorTWK,
      skorTIU: seed.skorTIU,
      skorTKP: seed.skorTKP,
      skorSKB: 0,
      totalSkor: seed.skorTWK + seed.skorTIU + seed.skorTKP,
      lulusPassingGrade:
        seed.skorTWK >= CPNS_PASSING_GRADES.TWK &&
        seed.skorTIU >= CPNS_PASSING_GRADES.TIU &&
        seed.skorTKP >= CPNS_PASSING_GRADES.TKP,
      durasiDetik: seed.durasiDetik,
      totalSoal: 110,
      totalBenar,
      totalSalah,
      totalKosong: 0,
      dateKey,
      createdAtSec: nowSec + seed.offsetDays * 86400,
      categoryBreakdown: [
        {
          category: 'TWK',
          totalQuestions: 30,
          correctCount: twkCorrect,
          wrongCount: 30 - twkCorrect,
          blankCount: 0,
          score: seed.skorTWK,
          maxScore: 150,
        },
        {
          category: 'TIU',
          totalQuestions: 35,
          correctCount: tiuCorrect,
          wrongCount: 35 - tiuCorrect,
          blankCount: 0,
          score: seed.skorTIU,
          maxScore: 175,
        },
        {
          category: 'TKP',
          totalQuestions: 45,
          correctCount: tkpCorrect,
          wrongCount: 45 - tkpCorrect,
          blankCount: 0,
          score: seed.skorTKP,
          maxScore: 225,
        },
      ],
    };
  });

  const recentActivities: DemoRecentActivity[] = [
    {
      id: 'demo_act_1',
      kind: 'Latihan',
      title: 'Latihan Hari Ini (Demo 50/25/15/10)',
      detail: '18 soal · Skor 82 · Durasi 14m',
      createdAtText: `${todayKey} 08:30 WIB`,
      createdAtSec: nowSec - 3600,
      route: '/latihan-harian',
    },
    {
      id: 'demo_act_2',
      kind: 'Try Out',
      title: 'Try Out Pemantapan SKD BPS #4 (Demo)',
      detail: 'Skor 421 · Lulus PG',
      createdAtText: `${addDaysToJakartaDateKey(todayKey, -1)} 19:15 WIB`,
      createdAtSec: nowSec - 86400,
      route: '/try-out',
    },
    {
      id: 'demo_act_3',
      kind: 'Latihan',
      title: 'Latihan TIU Numerik & Aljabar (Demo)',
      detail: '20 soal · Akurasi 80%',
      createdAtText: `${addDaysToJakartaDateKey(todayKey, -2)} 20:10 WIB`,
      createdAtSec: nowSec - 172800,
      route: '/latihan-harian',
    },
  ];

  return {
    dailyStats,
    tryOuts: [...tryOuts].sort((a, b) => b.createdAtSec - a.createdAtSec),
    tryOutDetails: {},
    recentActivities,
    mistakesCount: 3,
    dueSrCount: 2,
    bookmarksCount: 4,
    plansCount: 3,
    mistakeQuestionIds: ['DEMO_TWK_05', 'DEMO_TIU_06', 'DEMO_SKB_02'],
    bookmarkQuestionIds: ['DEMO_TIU_01', 'DEMO_TKP_01', 'DEMO_SKB_01', 'DEMO_TWK_03'],
    seenQuestionIds: [
      'DEMO_TWK_01',
      'DEMO_TWK_02',
      'DEMO_TWK_05',
      'DEMO_TIU_01',
      'DEMO_TIU_02',
      'DEMO_TIU_06',
      'DEMO_TKP_01',
      'DEMO_SKB_01',
      'DEMO_SKB_02',
    ],
  };
}

export function getDemoImportSampleSpreadsheet(): (string | number)[][] {
  return [
    [...QUESTION_TEMPLATE_COLUMNS],
    [
      'BPS_TWK_101',
      'SKD',
      'TWK',
      'Integritas',
      'Independensi Statistik',
      'sedang',
      'Salah satu prinsip Fundamental Principles of Official Statistics PBB adalah menjaga kerahasiaan data individu responden. Prinsip ini paling erat dengan nilai...',
      '',
      'Transparansi politik anggaran',
      'Kerahasiaan dan kepercayaan publik',
      'Sentralisasi data komersial',
      'Privatisasi survei daerah',
      'Komersialisasi mikrodata',
      'B',
      0,
      5,
      0,
      0,
      0,
      'Prinsip ke-6 UNFPOS menjamin data individual yang dikumpulkan badan statistik bersifat rahasia mutlak dan hanya digunakan untuk tujuan statistik.',
      'Modul BPS Demo',
      'both',
      'published',
    ],
    [
      'BPS_TIU_102',
      'SKD',
      'TIU',
      'Numerik',
      'Rata-rata & Simpangan',
      'sedang',
      'Rata-rata nilai 4 sesi latihan Budi adalah $78$. Setelah mengikuti sesi ke-5 dengan nilai $88$, berapakah rata-rata nilai barunya?',
      '',
      '79',
      '80',
      '81',
      '82',
      '83',
      'B',
      0,
      5,
      0,
      0,
      0,
      'Total awal $4 \\times 78 = 312$. Total baru $312 + 88 = 400$, sehingga rata-rata baru $\\frac{400}{5} = 80$.',
      'Modul TIU Demo',
      'both',
      'published',
    ],
    [
      'BPS_TKP_103',
      'SKD',
      'TKP',
      'Pelayanan Publik',
      'Kecepatan & Ketepatan',
      'mudah',
      'Permintaan tabel data sektoral masuk pada pukul 15.45 WIB sementara rapat pimpinan dimulai pukul 16.30 WIB. Sikap Anda adalah...',
      '',
      'Menyusun dan memverifikasi tabel prioritas sesuai standar kualitas agar tersedia sebelum rapat',
      'Meminta bagian lain mengerjakan karena bukan tugas harian Anda',
      'Menjanjikan pengiriman data besok pagi setelah rapat selesai',
      'Mengirimkan data mentah yang belum diperiksa agar cepat',
      'Mengabaikan permintaan sampai ada memo resmi tertulis',
      'A',
      5,
      1,
      3,
      2,
      1,
      'Respons cepat tanpa mengorbankan akurasi dan validitas data mencerminkan pelayanan publik dan profesionalisme terbaik.',
      'Simulasi TKP BPS Demo',
      'both',
      'published',
    ],
    [
      'BPS_SKB_104',
      'SKB',
      'Statistika BPS',
      'Statistika Inferensial',
      'Uji Hipotesis',
      'sulit',
      'Dalam pengujian hipotesis dua arah dengan taraf signifikansi $\\alpha = 0{,}05$, nilai $p\\text{-value} = 0{,}018$ menghasilkan keputusan...',
      '',
      'Gagal menolak $H_0$ karena $p\\text{-value} > \\alpha$',
      'Menolak $H_0$ karena $p\\text{-value} < \\alpha$',
      'Menerima $H_0$ secara mutlak',
      'Menambah ukuran sampel wajib dilakukan',
      'Mengubah taraf signifikansi menjadi $0{,}01$',
      'B',
      0,
      5,
      0,
      0,
      0,
      'Karena $0{,}018 < 0{,}05$, bukti sampel cukup kuat untuk menolak hipotesis nol $H_0$ pada taraf signifikansi $5\\%$.',
      'Bank Soal SKB Demo',
      'both',
      'published',
    ],
    [
      'BPS_ERR_105',
      'SKD',
      'TKP',
      'Jejaring Kerja',
      'Kolaborasi',
      'sedang',
      'Baris contoh ini sengaja dibuat tidak lengkap bobot skornya untuk mendemonstrasikan laporan baris gagal validasi.',
      '',
      'Opsi A tersedia',
      'Opsi B tersedia',
      'Opsi C tersedia',
      'Opsi D tersedia',
      'Opsi E tersedia',
      'A',
      '',
      '',
      '',
      '',
      '',
      'Pembahasan contoh baris gagal.',
      'Validasi Demo',
      'both',
      'published',
    ],
    [
      'BPS_TWK_101',
      'SKD',
      'TWK',
      'Integritas',
      'Duplikat ID Demo',
      'mudah',
      'Baris ini sengaja memakai questionId duplikat BPS_TWK_101 untuk mendemonstrasikan deteksi duplikat otomatis.',
      '',
      'Opsi A',
      'Opsi B',
      'Opsi C',
      'Opsi D',
      'Opsi E',
      'A',
      0,
      5,
      0,
      0,
      0,
      '',
      'Validasi Demo',
      'both',
      'published',
    ],
  ];
}

export function simulateDemoBatchImport(
  validRows: NormalizedQuestionPayload[],
  existingIds: Set<string>,
  overwriteExisting: boolean
): {
  importedCount: number;
  updatedCount: number;
  skippedDuplicates: string[];
  serverFailed: { questionId: string; error: string }[];
  nextIds: string[];
} {
  let importedCount = 0;
  let updatedCount = 0;
  const skippedDuplicates: string[] = [];
  const nextSet = new Set(existingIds);

  for (const row of validRows) {
    if (nextSet.has(row.questionId)) {
      if (overwriteExisting) {
        updatedCount += 1;
      } else {
        skippedDuplicates.push(row.questionId);
      }
    } else {
      importedCount += 1;
      nextSet.add(row.questionId);
    }
  }

  return {
    importedCount,
    updatedCount,
    skippedDuplicates,
    serverFailed: [],
    nextIds: Array.from(nextSet),
  };
}
