import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MathText } from '../../components/MathText';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatJakartaDateTime } from '../../utils/cpnsRules';
import type { ExamType } from '../../utils/questionImport';

export interface CompositionRow {
  category: string;
  count: number;
}

export interface TryOutPackageRecord {
  id: string;
  judul: string;
  deskripsi: string;
  examType: ExamType;
  packageMode: 'fixed' | 'random';
  questionIds: string[];
  composition: CompositionRow[];
  durasiMenit: number;
  jumlahSoal: number;
  jadwalMulai: string;
  jadwalSelesai: string;
  maxAttempts: number;
  shuffleQuestions: boolean;
  showExplanation: boolean;
  enableLeaderboard: boolean;
  isPublished: boolean;
}

const DEFAULT_SKD_COMPOSITION: CompositionRow[] = [
  { category: 'TWK', count: 30 },
  { category: 'TIU', count: 35 },
  { category: 'TKP', count: 45 },
];

function toDatetimeLocalWib(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(' ', 'T');
  return parts.slice(0, 16);
}

function fromDatetimeLocalWib(localVal: string): string {
  const trimmed = localVal.trim();
  if (!trimmed) return '';
  return `${trimmed}:00+07:00`;
}

export function AdminPaketTryOutPage() {
  const { firebaseUser } = useAuth();
  const [packages, setPackages] = useState<TryOutPackageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Form states
  const [judul, setJudul] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [examType, setExamType] = useState<ExamType>('SKD');
  const [packageMode, setPackageMode] = useState<'fixed' | 'random'>('random');
  const [composition, setComposition] = useState<CompositionRow[]>(DEFAULT_SKD_COMPOSITION);
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [durasiMenit, setDurasiMenit] = useState(100);
  const [jadwalMulaiLocal, setJadwalMulaiLocal] = useState('');
  const [jadwalSelesaiLocal, setJadwalSelesaiLocal] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [showExplanation, setShowExplanation] = useState(true);
  const [enableLeaderboard, setEnableLeaderboard] = useState(true);
  const [isPublished, setIsPublished] = useState(true);

  // Picker for fixed packages
  const [pickerCategory, setPickerCategory] = useState('ALL');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerPool, setPickerPool] = useState<
    { questionId: string; category: string; topic: string; questionText: string }[]
  >([]);
  const [loadingPool, setLoadingPool] = useState(false);

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'tryOutPackages'), orderBy('updatedAt', 'desc'), limit(100))
      );
      setPackages(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            judul: String(data.judul ?? ''),
            deskripsi: String(data.deskripsi ?? ''),
            examType: (String(data.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
            packageMode: data.packageMode === 'fixed' ? 'fixed' : 'random',
            questionIds: Array.isArray(data.questionIds) ? data.questionIds.map(String) : [],
            composition: Array.isArray(data.composition)
              ? (data.composition as CompositionRow[]).map((c) => ({
                  category: String(c.category ?? ''),
                  count: Number(c.count ?? 0),
                }))
              : [],
            durasiMenit: Number(data.durasiMenit ?? 100),
            jumlahSoal: Number(data.jumlahSoal ?? 0),
            jadwalMulai: String(data.jadwalMulai ?? ''),
            jadwalSelesai: String(data.jadwalSelesai ?? ''),
            maxAttempts: Number(data.maxAttempts ?? 1),
            shuffleQuestions: Boolean(data.shuffleQuestions ?? true),
            showExplanation: Boolean(data.showExplanation ?? true),
            enableLeaderboard: Boolean(data.enableLeaderboard ?? true),
            isPublished: Boolean(data.isPublished ?? false),
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'tryOutPackages');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPackages();
  }, [loadPackages]);

  const loadPickerQuestions = async () => {
    setLoadingPool(true);
    try {
      const constraints = [where('status', '==', 'published'), limit(80)];
      const snap = await getDocs(query(collection(db, 'questions'), ...constraints));
      setPickerPool(
        snap.docs
          .map((d) => ({
            questionId: d.id,
            category: String(d.data().category ?? ''),
            topic: String(d.data().topic ?? ''),
            questionText: String(d.data().questionText ?? ''),
            usageType: String(d.data().usageType ?? 'both'),
          }))
          .filter((q) => q.usageType === 'both' || q.usageType === 'tryout_only')
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'questions');
    } finally {
      setLoadingPool(false);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setJudul('');
    setDeskripsi('');
    setExamType('SKD');
    setPackageMode('random');
    setComposition([...DEFAULT_SKD_COMPOSITION]);
    setQuestionIds([]);
    setDurasiMenit(100);
    setJadwalMulaiLocal('');
    setJadwalSelesaiLocal('');
    setMaxAttempts(1);
    setShuffleQuestions(true);
    setShowExplanation(true);
    setEnableLeaderboard(true);
    setIsPublished(true);
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (pkg: TryOutPackageRecord) => {
    setEditingId(pkg.id);
    setJudul(pkg.judul);
    setDeskripsi(pkg.deskripsi);
    setExamType(pkg.examType);
    setPackageMode(pkg.packageMode);
    setComposition(pkg.composition.length > 0 ? pkg.composition : [...DEFAULT_SKD_COMPOSITION]);
    setQuestionIds(pkg.questionIds);
    setDurasiMenit(pkg.durasiMenit);
    setJadwalMulaiLocal(toDatetimeLocalWib(pkg.jadwalMulai));
    setJadwalSelesaiLocal(toDatetimeLocalWib(pkg.jadwalSelesai));
    setMaxAttempts(pkg.maxAttempts);
    setShuffleQuestions(pkg.shuffleQuestions);
    setShowExplanation(pkg.showExplanation);
    setEnableLeaderboard(pkg.enableLeaderboard);
    setIsPublished(pkg.isPublished);
    setError(null);
    setModalOpen(true);
    if (pkg.packageMode === 'fixed' && pickerPool.length === 0) {
      void loadPickerQuestions();
    }
  };

  const computedTotalQuestions =
    packageMode === 'fixed'
      ? questionIds.length
      : composition.reduce((sum, c) => sum + Math.max(0, Number(c.count || 0)), 0);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);
    setNotice(null);

    if (computedTotalQuestions < 1 || computedTotalQuestions > 200) {
      setError('Total soal paket harus antara 1 hingga 200 soal.');
      return;
    }

    const cleanComp =
      packageMode === 'random'
        ? composition
            .map((c) => ({ category: c.category.trim(), count: Math.max(0, Number(c.count || 0)) }))
            .filter((c) => c.category && c.count > 0)
        : [];

    setSaving(true);
    try {
      const payload = {
        judul: judul.trim().slice(0, 150),
        deskripsi: deskripsi.trim().slice(0, 600),
        examType,
        packageMode,
        questionIds: packageMode === 'fixed' ? questionIds.slice(0, 200) : [],
        composition: cleanComp,
        durasiMenit: Math.max(1, Math.min(300, durasiMenit)),
        jumlahSoal: computedTotalQuestions,
        jadwalMulai: fromDatetimeLocalWib(jadwalMulaiLocal),
        jadwalSelesai: fromDatetimeLocalWib(jadwalSelesaiLocal),
        maxAttempts: Math.max(0, Math.min(100, maxAttempts)),
        shuffleQuestions,
        showExplanation,
        enableLeaderboard,
        isPublished,
      };

      if (editingId) {
        await updateDoc(doc(db, 'tryOutPackages', editingId), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Paket Try Out "${payload.judul}" diperbarui.`);
      } else {
        const docId = `pkg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'tryOutPackages', docId), {
          ...payload,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Paket Try Out "${payload.judul}" berhasil dibuat.`);
      }
      setModalOpen(false);
      await loadPackages();
    } catch (err) {
      setError('Gagal menyimpan paket Try Out.');
      handleFirestoreError(err, OperationType.WRITE, 'tryOutPackages');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'tryOutPackages', id));
      setNotice('Paket Try Out dihapus.');
      await loadPackages();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tryOutPackages/${id}`);
    }
  };

  const filteredPool = pickerPool.filter((q) => {
    if (pickerCategory !== 'ALL' && q.category !== pickerCategory) return false;
    if (pickerSearch.trim()) {
      const s = pickerSearch.toLowerCase();
      return (
        q.questionId.toLowerCase().includes(s) ||
        q.topic.toLowerCase().includes(s) ||
        q.questionText.toLowerCase().includes(s)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Manajemen Paket Try Out CAT
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Atur paket Fixed atau Random (default SKD: TWK 30, TIU 35, TKP 45 · 100 menit),
              jadwal WIB, batas percobaan, dan pembahasan.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Paket Try Out</span>
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          Memuat paket Try Out...
        </div>
      ) : packages.length === 0 ? (
        <div className="bg-white dark:bg-[#111C2E] border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold">Belum ada paket Try Out</p>
          <p className="text-xs text-slate-500">
            Buat paket Try Out SKD atau SKB pertama Anda melalui tombol di atas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {packages.map((pkg) => (
            <div
              key={pkg.id}
              className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-[#16365C] text-white">
                      {pkg.examType}
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 dark:bg-slate-800 uppercase">
                      {pkg.packageMode === 'fixed' ? 'Fixed Soal' : 'Random Komposisi'}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      pkg.isPublished
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {pkg.isPublished ? 'Published' : 'Draft'}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{pkg.judul}</h3>
                {pkg.deskripsi && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{pkg.deskripsi}</p>
                )}
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-1">
                  <div>
                    Jumlah Soal: <strong className="font-mono-tabular">{pkg.jumlahSoal}</strong> ·
                    Durasi: <strong className="font-mono-tabular">{pkg.durasiMenit} menit</strong> ·
                    Batas Percobaan:{' '}
                    <strong className="font-mono-tabular">
                      {pkg.maxAttempts === 0 ? 'Tak terbatas' : `${pkg.maxAttempts}x`}
                    </strong>
                  </div>
                  {pkg.packageMode === 'random' && pkg.composition.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {pkg.composition.map((c, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 text-[11px] font-mono-tabular rounded bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300"
                        >
                          {c.category}: {c.count}
                        </span>
                      ))}
                    </div>
                  )}
                  {(pkg.jadwalMulai || pkg.jadwalSelesai) && (
                    <div className="text-[11px] text-slate-500">
                      Jadwal:{' '}
                      {pkg.jadwalMulai ? formatJakartaDateTime(pkg.jadwalMulai) : 'Sekarang'} s.d.{' '}
                      {pkg.jadwalSelesai ? formatJakartaDateTime(pkg.jadwalSelesai) : 'Seterusnya'}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex gap-3 text-slate-500">
                  <span>{pkg.shuffleQuestions ? 'Acak Soal' : 'Urut'}</span>
                  <span>·</span>
                  <span>{pkg.showExplanation ? 'Pembahasan Aktif' : 'Tanpa Pembahasan'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(pkg)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(pkg.id)}
                    aria-label={`Hapus ${pkg.judul}`}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Package Editor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-6 space-y-4 shadow-xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Edit Paket Try Out' : 'Buat Paket Try Out Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Judul Paket Try Out</label>
                  <input
                    type="text"
                    required
                    value={judul}
                    onChange={(e) => setJudul(e.target.value)}
                    placeholder="Contoh: Try Out Akbar SKD CPNS 2026 - Seri 1"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tipe Ujian</label>
                  <select
                    value={examType}
                    onChange={(e) => {
                      const next = e.target.value as ExamType;
                      setExamType(next);
                      if (next === 'SKD') {
                        setComposition([...DEFAULT_SKD_COMPOSITION]);
                        setDurasiMenit(100);
                      } else {
                        setComposition([{ category: 'SKB_UMUM', count: 50 }]);
                        setDurasiMenit(90);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="SKD">SKD (TWK/TIU/TKP)</option>
                    <option value="SKB">SKB (Bidang)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Deskripsi Paket</label>
                <textarea
                  rows={2}
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Mode Penyusunan Soal</label>
                  <select
                    value={packageMode}
                    onChange={(e) => {
                      const m = e.target.value as 'fixed' | 'random';
                      setPackageMode(m);
                      if (m === 'fixed' && pickerPool.length === 0) {
                        void loadPickerQuestions();
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="random">Random Berdasarkan Komposisi</option>
                    <option value="fixed">Fixed (Pilih Daftar Soal Eksak)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Durasi (Menit)</label>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    required
                    value={durasiMenit}
                    onChange={(e) => setDurasiMenit(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Batas Percobaan (0 = bebas)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Jadwal Mulai (WIB - Opsional)
                  </label>
                  <input
                    type="datetime-local"
                    value={jadwalMulaiLocal}
                    onChange={(e) => setJadwalMulaiLocal(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Jadwal Selesai (WIB - Opsional)
                  </label>
                  <input
                    type="datetime-local"
                    value={jadwalSelesaiLocal}
                    onChange={(e) => setJadwalSelesaiLocal(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {packageMode === 'random' ? (
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      Komposisi Soal Random (Total: {computedTotalQuestions} soal)
                    </span>
                    <button
                      type="button"
                      onClick={() => setComposition([...composition, { category: '', count: 10 }])}
                      className="text-xs text-[#2563EB] font-semibold"
                    >
                      + Tambah Kategori
                    </button>
                  </div>
                  <div className="space-y-2">
                    {composition.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={row.category}
                          onChange={(e) => {
                            const next = [...composition];
                            next[idx] = { ...next[idx], category: e.target.value };
                            setComposition(next);
                          }}
                          placeholder="Kategori (TWK/TIU/TKP/SKB_...)"
                          className="col-span-7 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={row.count}
                          onChange={(e) => {
                            const next = [...composition];
                            next[idx] = { ...next[idx], count: Number(e.target.value) };
                            setComposition(next);
                          }}
                          className="col-span-3 px-3 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setComposition(composition.filter((_, cIdx) => cIdx !== idx))
                          }
                          className="col-span-2 text-xs text-red-600 hover:underline"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      Pemilih Soal Fixed ({questionIds.length} soal terpilih)
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadPickerQuestions()}
                      className="text-xs text-[#2563EB] font-semibold"
                    >
                      {loadingPool ? 'Memuat...' : 'Muat Ulang Daftar Soal'}
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        placeholder="Filter soal published..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <select
                      value={pickerCategory}
                      onChange={(e) => setPickerCategory(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">Semua Kategori</option>
                      <option value="TWK">TWK</option>
                      <option value="TIU">TIU</option>
                      <option value="TKP">TKP</option>
                    </select>
                  </div>

                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
                    {filteredPool.length === 0 ? (
                      <div className="p-4 text-center text-slate-500">
                        Tidak ada soal published ditemukan.
                      </div>
                    ) : (
                      filteredPool.map((q) => {
                        const checked = questionIds.includes(q.questionId);
                        return (
                          <label
                            key={q.questionId}
                            className="flex items-start gap-2.5 p-2.5 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setQuestionIds([...questionIds, q.questionId]);
                                } else {
                                  setQuestionIds(questionIds.filter((id) => id !== q.questionId));
                                }
                              }}
                              className="mt-0.5 rounded border-slate-300"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-mono-tabular font-semibold">
                                {q.questionId} · {q.category} {q.topic ? `(${q.topic})` : ''}
                              </div>
                              <div className="text-slate-500 truncate">{q.questionText}</div>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shuffleQuestions}
                    onChange={(e) => setShuffleQuestions(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Acak Urutan Soal</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showExplanation}
                    onChange={(e) => setShowExplanation(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Tampilkan Pembahasan</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enableLeaderboard}
                    onChange={(e) => setEnableLeaderboard(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Masuk Leaderboard</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-semibold">Publikasikan Paket</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Paket Try Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface TryOutResultRow {
  id: string;
  userId: string;
  userName: string;
  packageJudul: string;
  examType: string;
  skorTWK: number;
  skorTIU: number;
  skorTKP: number;
  skorSKB: number;
  totalSkor: number;
  lulusPassingGrade: boolean;
  durasiDetik: number;
  createdAtText: string;
}

export function AdminHasilTryOutPage() {
  const { getIdToken } = useAuth();
  const [rows, setRows] = useState<TryOutResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterLulus, setFilterLulus] = useState<'ALL' | 'LULUS' | 'TIDAK'>('ALL');
  const [detailData, setDetailData] = useState<{
    result: Record<string, unknown>;
    items: Record<string, unknown>[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const snap = await getDocs(
          query(collection(db, 'tryOutResults'), orderBy('createdAt', 'desc'), limit(100))
        );
        if (!active) return;
        setRows(
          snap.docs.map((d) => {
            const data = d.data();
            const createdRaw = data.createdAt?.toDate?.() ?? new Date();
            return {
              id: d.id,
              userId: String(data.userId ?? ''),
              userName: String(data.userName ?? 'Peserta'),
              packageJudul: String(data.packageJudul ?? 'Try Out'),
              examType: String(data.examType ?? 'SKD'),
              skorTWK: Number(data.skorTWK ?? 0),
              skorTIU: Number(data.skorTIU ?? 0),
              skorTKP: Number(data.skorTKP ?? 0),
              skorSKB: Number(data.skorSKB ?? 0),
              totalSkor: Number(data.totalSkor ?? 0),
              lulusPassingGrade: Boolean(data.lulusPassingGrade ?? false),
              durasiDetik: Number(data.durasiDetik ?? 0),
              createdAtText: formatJakartaDateTime(createdRaw),
            };
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'tryOutResults');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const openDetail = async (resultId: string) => {
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/tryout/result/${encodeURIComponent(resultId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return;
      const payload = (await resp.json()) as {
        result: Record<string, unknown>;
        items: Record<string, unknown>[];
      };
      setDetailData(payload);
    } catch {
      // ignore
    }
  };

  const filtered = rows.filter((r) => {
    if (filterLulus === 'LULUS' && !r.lulusPassingGrade) return false;
    if (filterLulus === 'TIDAK' && r.lulusPassingGrade) return false;
    if (search.trim()) {
      const s = search.toLowerCase();
      return (
        r.userName.toLowerCase().includes(s) || r.packageJudul.toLowerCase().includes(s)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Rekap Hasil Try Out Peserta
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Menampilkan hingga 100 hasil Try Out terbaru beserta status ambang batas.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari peserta atau paket..."
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <select
            value={filterLulus}
            onChange={(e) => setFilterLulus(e.target.value as 'ALL' | 'LULUS' | 'TIDAK')}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Status</option>
            <option value="LULUS">Lulus PG</option>
            <option value="TIDAK">Belum Lulus PG</option>
          </select>
        </div>
      </div>

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat hasil Try Out...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada hasil Try Out yang tercatat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Peserta</th>
                  <th className="text-left px-4 py-3">Paket &amp; Waktu</th>
                  <th className="text-left px-4 py-3">Rincian Skor</th>
                  <th className="text-left px-4 py-3">Total &amp; Status</th>
                  <th className="text-right px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {r.userName}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-semibold">{r.packageJudul}</div>
                      <div className="text-[11px] text-slate-500">{r.createdAtText}</div>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-xs">
                      {r.examType === 'SKD'
                        ? `TWK ${r.skorTWK} · TIU ${r.skorTIU} · TKP ${r.skorTKP}`
                        : `SKB ${r.skorSKB}`}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-bold font-mono-tabular">{r.totalSkor}</span>
                        {r.lulusPassingGrade ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> Lulus
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                            <XCircle className="w-3 h-3" /> Belum Lulus
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetail(r.id)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" /> Tinjau
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {detailData && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Detail Hasil: {String(detailData.result.userName ?? '')}
              </h3>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Paket: <strong>{String(detailData.result.packageJudul ?? '')}</strong> · Total Skor:{' '}
              <strong className="font-mono-tabular">
                {String(detailData.result.totalSkor ?? 0)}
              </strong>
            </div>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {detailData.items.map((it, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="font-semibold">
                    No. {String(it.number)} · {String(it.category)} · Jawaban:{' '}
                    {String(it.selectedAnswer || '-')} / Kunci: {String(it.correctAnswer)} (Poin:{' '}
                    {String(it.scoreEarned)})
                  </div>
                  <MathText text={String(it.questionText ?? '')} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface QuestionReportRow {
  id: string;
  questionId: string;
  reporterUid: string;
  alasan: string;
  detail: string;
  status: 'open' | 'reviewed' | 'resolved';
  catatanAdmin: string;
  createdAtText: string;
}

export function AdminLaporanSoalPage() {
  const [reports, setReports] = useState<QuestionReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeReport, setActiveReport] = useState<QuestionReportRow | null>(null);
  const [nextStatus, setNextStatus] = useState<'open' | 'reviewed' | 'resolved'>('reviewed');
  const [catatanAdmin, setCatatanAdmin] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'questionReports'), orderBy('createdAt', 'desc'), limit(100))
      );
      setReports(
        snap.docs.map((d) => {
          const data = d.data();
          const createdRaw = data.createdAt?.toDate?.() ?? new Date();
          return {
            id: d.id,
            questionId: String(data.questionId ?? ''),
            reporterUid: String(data.reporterUid ?? ''),
            alasan: String(data.alasan ?? ''),
            detail: String(data.detail ?? ''),
            status: (['open', 'reviewed', 'resolved'].includes(String(data.status))
              ? String(data.status)
              : 'open') as 'open' | 'reviewed' | 'resolved',
            catatanAdmin: String(data.catatanAdmin ?? ''),
            createdAtText: formatJakartaDateTime(createdRaw),
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'questionReports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleUpdateReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeReport) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'questionReports', activeReport.id), {
        status: nextStatus,
        catatanAdmin: catatanAdmin.trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      setActiveReport(null);
      await loadReports();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `questionReports/${activeReport.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Laporan Kesalahan Soal dari Peserta
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tinjau laporan kunci jawaban, penulisan soal, atau rumus dari peserta.
          </p>
        </div>
      </div>

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat laporan soal...</div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada laporan kesalahan soal.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-xs font-bold">{rep.questionId}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        rep.status === 'resolved'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : rep.status === 'reviewed'
                            ? 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/40 dark:text-blue-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      {rep.status}
                    </span>
                    <span className="text-[11px] text-slate-500">{rep.createdAtText}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {rep.alasan}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{rep.detail}</p>
                  {rep.catatanAdmin && (
                    <p className="text-xs text-[#2563EB]">Catatan Admin: {rep.catatanAdmin}</p>
                  )}
                </div>

                {rep.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveReport(rep);
                      setNextStatus(rep.status === 'open' ? 'reviewed' : 'resolved');
                      setCatatanAdmin(rep.catatanAdmin);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16365C] text-white shrink-0 self-start sm:self-center"
                  >
                    Tindak Lanjuti
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {activeReport && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Tindak Lanjuti Laporan</h3>
              <button
                type="button"
                onClick={() => setActiveReport(null)}
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateReport} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Status Laporan</label>
                <select
                  value={nextStatus}
                  onChange={(e) =>
                    setNextStatus(e.target.value as 'open' | 'reviewed' | 'resolved')
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="open">Open</option>
                  <option value="reviewed">Reviewed (Sedang Dicek)</option>
                  <option value="resolved">Resolved (Selesai)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Catatan Tindak Lanjut</label>
                <textarea
                  rows={3}
                  value={catatanAdmin}
                  onChange={(e) => setCatatanAdmin(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveReport(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
