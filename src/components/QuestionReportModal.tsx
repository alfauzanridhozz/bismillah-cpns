import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

interface QuestionReportModalProps {
  questionId: string;
  onClose: () => void;
}

const REPORT_REASONS = [
  'Kunci jawaban atau bobot tidak tepat',
  'Penulisan soal atau opsi membingungkan',
  'Gambar atau rumus LaTeX tidak tampil',
  'Pembahasan kurang jelas',
  'Duplikasi soal',
  'Lainnya',
];

export function QuestionReportModal({ questionId, onClose }: QuestionReportModalProps) {
  const { firebaseUser } = useAuth();
  const [alasan, setAlasan] = useState(REPORT_REASONS[0]);
  const [detail, setDetail] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    setError(null);
    try {
      await addDoc(collection(db, 'questionReports'), {
        questionId,
        reporterUid: firebaseUser.uid,
        alasan: alasan.slice(0, 120),
        detail: detail.trim().slice(0, 1000),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDone(true);
    } catch (err) {
      setError('Gagal mengirim laporan soal.');
      handleFirestoreError(err, OperationType.CREATE, 'questionReports');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[#F59E0B]" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Laporkan Soal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal laporan"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="py-4 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Laporan berhasil dikirim ke tim Admin
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ID Soal: <span className="font-mono-tabular">{questionId}</span>
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
            >
              Tutup
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              ID Soal: <span className="font-mono-tabular font-semibold">{questionId}</span>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Kategori Laporan
              </label>
              <select
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Detail Koreksi / Penjelasan
              </label>
              <textarea
                rows={4}
                required
                maxLength={1000}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="Jelaskan bagian mana yang perlu diperbaiki..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-60"
              >
                {saving ? 'Mengirim...' : 'Kirim Laporan'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
