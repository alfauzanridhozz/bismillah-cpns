import { FolderKanban, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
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
} from 'firebase/firestore';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import type { ExamType } from '../../utils/questionImport';

export interface MateriCategoryRecord {
  id: string;
  examType: ExamType;
  kategori: string;
  nama: string;
  submateri: string[];
  deskripsi: string;
  urutan: number;
  isActive: boolean;
}

const DEFAULT_SKD_PRESETS: Omit<MateriCategoryRecord, 'id'>[] = [
  {
    examType: 'SKD',
    kategori: 'TWK',
    nama: 'Nasionalisme & Pancasila',
    submateri: ['Pengamalan Pancasila', 'Sejarah Pergerakan', 'Bhinneka Tunggal Ika'],
    deskripsi: 'Pemahaman ideologi negara, sejarah bangsa, dan wawasan kebangsaan.',
    urutan: 1,
    isActive: true,
  },
  {
    examType: 'SKD',
    kategori: 'TWK',
    nama: 'UUD 1945 & Integritas',
    submateri: ['Pasal UUD 1945', 'Bela Negara', 'Integritas ASN', 'Bahasa Indonesia'],
    deskripsi: 'Konstitusi negara, sistem pemerintahan, dan tata bahasa baku.',
    urutan: 2,
    isActive: true,
  },
  {
    examType: 'SKD',
    kategori: 'TIU',
    nama: 'Kemampuan Verbal & Penalaran',
    submateri: ['Analogi', 'Silogisme', 'Penalaran Analitis'],
    deskripsi: 'Penarikan kesimpulan logis dan analisis pernyataan.',
    urutan: 3,
    isActive: true,
  },
  {
    examType: 'SKD',
    kategori: 'TIU',
    nama: 'Numerik & Figural',
    submateri: ['Deret Angka', 'Perbandingan Kuantitatif', 'Soal Cerita', 'Figural Pola'],
    deskripsi: 'Berhitung cepat, aljabar, perbandingan, dan analisis gambar.',
    urutan: 4,
    isActive: true,
  },
  {
    examType: 'SKD',
    kategori: 'TKP',
    nama: 'Karakteristik Pribadi ASN',
    submateri: [
      'Pelayanan Publik',
      'Jejaring Kerja',
      'Sosial Budaya',
      'TIK',
      'Profesionalisme',
      'Anti Radikalisme',
    ],
    deskripsi: 'Penilaian perilaku kerja dan integritas pelayanan ASN.',
    urutan: 5,
    isActive: true,
  },
];

export function AdminKategoriMateriPage() {
  const { firebaseUser } = useAuth();
  const [items, setItems] = useState<MateriCategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [examType, setExamType] = useState<ExamType>('SKD');
  const [kategori, setKategori] = useState('TWK');
  const [nama, setNama] = useState('');
  const [submateriText, setSubmateriText] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [urutan, setUrutan] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'materiCategories'), orderBy('urutan', 'asc'), limit(100))
      );
      setItems(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            examType: (String(data.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
            kategori: String(data.kategori ?? ''),
            nama: String(data.nama ?? ''),
            submateri: Array.isArray(data.submateri) ? data.submateri.map(String) : [],
            deskripsi: String(data.deskripsi ?? ''),
            urutan: Number(data.urutan ?? 0),
            isActive: Boolean(data.isActive ?? true),
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'materiCategories');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const resetForm = () => {
    setEditingId(null);
    setExamType('SKD');
    setKategori('TWK');
    setNama('');
    setSubmateriText('');
    setDeskripsi('');
    setUrutan(items.length + 1);
    setIsActive(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    const submateriList = submateriText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);

    try {
      if (editingId) {
        await updateDoc(doc(db, 'materiCategories', editingId), {
          examType,
          kategori: kategori.trim().slice(0, 64),
          nama: nama.trim().slice(0, 120),
          submateri: submateriList,
          deskripsi: deskripsi.trim().slice(0, 400),
          urutan,
          isActive,
          updatedAt: serverTimestamp(),
        });
        setNotice('Kategori materi berhasil diperbarui.');
      } else {
        const docId = `kat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'materiCategories', docId), {
          examType,
          kategori: kategori.trim().slice(0, 64),
          nama: nama.trim().slice(0, 120),
          submateri: submateriList,
          deskripsi: deskripsi.trim().slice(0, 400),
          urutan,
          isActive,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice('Kategori materi baru berhasil ditambahkan.');
      }
      resetForm();
      await loadCategories();
    } catch (err) {
      setError('Gagal menyimpan kategori materi.');
      handleFirestoreError(err, OperationType.WRITE, 'materiCategories');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaults = async () => {
    if (!firebaseUser) return;
    setSaving(true);
    setError(null);
    try {
      for (let i = 0; i < DEFAULT_SKD_PRESETS.length; i += 1) {
        const p = DEFAULT_SKD_PRESETS[i];
        await setDoc(doc(db, 'materiCategories', `skd_default_${i + 1}`), {
          ...p,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setNotice('Kategori default SKD (TWK, TIU, TKP) berhasil dimuat.');
      await loadCategories();
    } catch (err) {
      setError('Gagal memuat kategori default SKD.');
      handleFirestoreError(err, OperationType.CREATE, 'materiCategories');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'materiCategories', id));
      setNotice('Kategori materi dihapus.');
      await loadCategories();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `materiCategories/${id}`);
    }
  };

  const handleEdit = (item: MateriCategoryRecord) => {
    setEditingId(item.id);
    setExamType(item.examType);
    setKategori(item.kategori);
    setNama(item.nama);
    setSubmateriText(item.submateri.join(', '));
    setDeskripsi(item.deskripsi);
    setUrutan(item.urutan);
    setIsActive(item.isActive);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <FolderKanban className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Kategori, Materi &amp; Submateri
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kelola struktur TWK, TIU, TKP (SKD) maupun kategori SKB fleksibel per formasi.
            </p>
          </div>
        </div>
        {items.length === 0 && !loading && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSeedDefaults()}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#F59E0B] hover:bg-amber-600 text-white flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            <span>Muat Kategori Default SKD</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Form Tambah / Edit */}
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {editingId ? 'Perbarui Kategori / Materi' : 'Tambah Kategori / Materi Baru'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Tipe Ujian</label>
            <select
              value={examType}
              onChange={(e) => {
                const next = e.target.value as ExamType;
                setExamType(next);
                if (next === 'SKD' && !['TWK', 'TIU', 'TKP'].includes(kategori)) {
                  setKategori('TWK');
                }
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="SKD">SKD</option>
              <option value="SKB">SKB</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Kategori</label>
            {examType === 'SKD' ? (
              <select
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="TWK">TWK</option>
                <option value="TIU">TIU</option>
                <option value="TKP">TKP</option>
              </select>
            ) : (
              <input
                type="text"
                required
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                placeholder="Contoh: SKB_PRANATA_KOMPUTER"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            )}
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Nama Materi / Topik</label>
            <input
              type="text"
              required
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="Contoh: Nasionalisme & Pancasila"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">
              Submateri (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={submateriText}
              onChange={(e) => setSubmateriText(e.target.value)}
              placeholder="Contoh: Pengamalan Sila 1-5, Bela Negara, Bhinneka Tunggal Ika"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Urutan Tampil</label>
            <input
              type="number"
              min={0}
              value={urutan}
              onChange={(e) => setUrutan(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Deskripsi Singkat</label>
          <input
            type="text"
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>

        <div className="flex items-center justify-between">
          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Kategori aktif ditampilkan ke peserta</span>
          </label>
          <div className="flex gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Batal Edit
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white flex items-center gap-1.5"
            >
              {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{editingId ? 'Simpan Perubahan' : 'Tambah Materi'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Daftar Kategori */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat kategori materi...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada kategori materi tersimpan. Gunakan tombol &quot;Muat Kategori Default SKD&quot;
            atau tambahkan secara manual di atas.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-[#16365C] text-white">
                      {item.examType}
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300">
                      {item.kategori}
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {item.nama}
                    </span>
                    {!item.isActive && (
                      <span className="text-[11px] text-slate-400">(Nonaktif)</span>
                    )}
                  </div>
                  {item.deskripsi && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.deskripsi}</p>
                  )}
                  {item.submateri.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.submateri.map((sub, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                        >
                          {sub}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEdit(item)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label={`Hapus ${item.nama}`}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
