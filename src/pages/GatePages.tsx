import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogOut,
  MailCheck,
  RefreshCw,
  Target,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  CPNS_PASSING_GRADES,
  isValidInviteCodeFormat,
  normalizeInviteCode,
  validateProfileDraft,
  type ProfileDraft,
} from '../utils/cpnsRules';

export function EmailVerificationGate() {
  const { firebaseUser, sendVerificationEmail, refreshSession, logout } = useAuth();
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleResend = async () => {
    setSending(true);
    setError(null);
    setMessage(null);
    try {
      await sendVerificationEmail();
      setMessage('Email verifikasi baru telah dikirim. Periksa kotak masuk atau folder spam Anda.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim ulang email verifikasi.');
    } finally {
      setSending(false);
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      await refreshSession();
      setMessage('Status email masih belum terverifikasi. Pastikan Anda telah mengklik tautannya.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memeriksa status verifikasi.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] flex items-center justify-center">
          <MailCheck className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Verifikasi Email Anda
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Kami membutuhkan email terverifikasi sebelum mengaktifkan akun{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              {firebaseUser?.email}
            </span>
            .
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-700 dark:text-blue-300">
            {message}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleCheck}
            disabled={checking}
            className="w-full py-2.5 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Memeriksa...' : 'Saya Sudah Verifikasi Email'}</span>
          </button>
          <button
            type="button"
            onClick={handleResend}
            disabled={sending}
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            {sending ? 'Mengirim...' : 'Kirim Ulang Tautan Verifikasi'}
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full py-2 px-4 text-xs font-medium text-red-700 dark:text-red-400 hover:underline flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar dan ganti akun</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function InviteActivationGate() {
  const { firebaseUser, pendingInviteCode, redeemInviteCode, logout } = useAuth();
  const [code, setCode] = useState(pendingInviteCode || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pendingInviteCode && isValidInviteCodeFormat(pendingInviteCode)) {
      setCode(pendingInviteCode);
    }
  }, [pendingInviteCode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizeInviteCode(code);
    if (!isValidInviteCodeFormat(normalized)) {
      setError('Kode undangan harus 4–32 karakter (huruf kapital, angka, - atau _).');
      return;
    }
    setSubmitting(true);
    try {
      await redeemInviteCode(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kode undangan tidak dapat diaktifkan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-[#F59E0B] flex items-center justify-center">
          <KeyRound className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Aktivasi Kode Undangan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Masukkan kode undangan resmi dari Super Admin untuk mengaktifkan akses akun{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              {firebaseUser?.email}
            </span>
            .
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Kode Undangan
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Contoh: CPNS-2026"
              className="w-full px-3.5 py-2.5 text-sm font-mono-tabular uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-60"
          >
            {submitting ? 'Memvalidasi Kode...' : 'Aktifkan Akses Akun'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void logout()}
          className="w-full py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:underline flex items-center justify-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
}

export function SuspendedAccountPage() {
  const { firebaseUser, logout } = useAuth();
  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-[#111C2E] border border-red-200 dark:border-red-900/50 rounded-2xl p-6 sm:p-8 space-y-5 text-center">
        <div className="w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Akun Dinonaktifkan</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Akses akun <span className="font-semibold">{firebaseUser?.email}</span> saat ini
            berstatus nonaktif. Hubungi Super Admin untuk mengaktifkan kembali akun Anda.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="px-5 py-2.5 rounded-lg bg-[#16365C] text-white text-xs font-semibold"
        >
          Keluar dari Aplikasi
        </button>
      </div>
    </div>
  );
}

export function OnboardingPage() {
  const { firebaseUser, saveProfile, logout } = useAuth();
  const { preference, setPreference } = useTheme();

  const defaultUsername = (firebaseUser?.email?.split('@')[0] ?? 'peserta')
    .replace(/[^a-zA-Z0-9_.]/g, '')
    .slice(0, 24)
    .padEnd(3, '1');

  const [draft, setDraft] = useState<ProfileDraft>({
    nama: firebaseUser?.displayName || 'Peserta CPNS',
    username: defaultUsername,
    fotoUrl: firebaseUser?.photoURL || '',
    targetInstansi: 'Kementerian Keuangan',
    jabatan: 'Analis Anggaran',
    tanggalUjian: '',
    targetSkorTWK: 95,
    targetSkorTIU: 120,
    targetSkorTKP: 195,
    targetSoalHarian: 30,
    durasiBelajarMenit: 90,
    themePreference: preference,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const valErrors = validateProfileDraft(draft);
    setErrors(valErrors);
    if (Object.keys(valErrors).length > 0) return;

    setSaving(true);
    try {
      setPreference(draft.themePreference);
      await saveProfile(draft, true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal menyimpan profil awal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] py-10 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#16365C] text-white flex items-center justify-center shrink-0">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Atur Target Belajar CPNS Anda
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lengkapi profil dan target skor SKD sebagai acuan ruang belajar pribadi Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline whitespace-nowrap"
          >
            Keluar
          </button>
        </div>

        {submitError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {submitError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Nama Lengkap
              </label>
              <input
                type="text"
                value={draft.nama}
                onChange={(e) => setDraft({ ...draft, nama: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              {errors.nama && <p className="text-xs text-red-600 mt-1">{errors.nama}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Username
              </label>
              <input
                type="text"
                value={draft.username}
                onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              {errors.username && <p className="text-xs text-red-600 mt-1">{errors.username}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target Instansi
              </label>
              <input
                type="text"
                value={draft.targetInstansi}
                onChange={(e) => setDraft({ ...draft, targetInstansi: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              {errors.targetInstansi && (
                <p className="text-xs text-red-600 mt-1">{errors.targetInstansi}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target Jabatan / Formasi
              </label>
              <input
                type="text"
                value={draft.jabatan}
                onChange={(e) => setDraft({ ...draft, jabatan: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              {errors.jabatan && <p className="text-xs text-red-600 mt-1">{errors.jabatan}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Perkiraan Tanggal Ujian (WIB)
              </label>
              <input
                type="date"
                value={draft.tanggalUjian}
                onChange={(e) => setDraft({ ...draft, tanggalUjian: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target Soal Harian
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={draft.targetSoalHarian}
                onChange={(e) => setDraft({ ...draft, targetSoalHarian: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target TWK (Maks {CPNS_PASSING_GRADES.TWK_MAX})
              </label>
              <input
                type="number"
                min={0}
                max={CPNS_PASSING_GRADES.TWK_MAX}
                value={draft.targetSkorTWK}
                onChange={(e) => setDraft({ ...draft, targetSkorTWK: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target TIU (Maks {CPNS_PASSING_GRADES.TIU_MAX})
              </label>
              <input
                type="number"
                min={0}
                max={CPNS_PASSING_GRADES.TIU_MAX}
                value={draft.targetSkorTIU}
                onChange={(e) => setDraft({ ...draft, targetSkorTIU: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Target TKP (Maks {CPNS_PASSING_GRADES.TKP_MAX})
              </label>
              <input
                type="number"
                min={0}
                max={CPNS_PASSING_GRADES.TKP_MAX}
                value={draft.targetSkorTKP}
                onChange={(e) => setDraft({ ...draft, targetSkorTKP: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 px-4 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Profil & Masuk ke Dashboard'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
