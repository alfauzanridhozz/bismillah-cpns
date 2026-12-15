import {
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { isValidInviteCodeFormat, normalizeInviteCode } from '../utils/cpnsRules';

type AuthTab = 'login' | 'register' | 'forgot';

export function AuthPage() {
  const {
    loginWithGoogle,
    loginWithEmail,
    registerWithInvite,
    resetPassword,
    setPendingInviteCode,
  } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();

  const [tab, setTab] = useState<AuthTab>('login');
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setInfo(null);
    if (inviteCode.trim()) {
      setPendingInviteCode(normalizeInviteCode(inviteCode));
    }
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);

    try {
      if (tab === 'login') {
        await loginWithEmail(email, password);
      } else if (tab === 'register') {
        if (nama.trim().length < 2) {
          throw new Error('Nama lengkap minimal 2 karakter.');
        }
        if (!isValidInviteCodeFormat(inviteCode)) {
          throw new Error(
            'Kode undangan wajib diisi (4–32 karakter huruf kapital, angka, - atau _).'
          );
        }
        await registerWithInvite(nama, email, password, inviteCode);
        setInfo(
          'Akun berhasil dibuat. Tautan verifikasi email telah dikirim — silakan cek inbox atau folder spam Anda.'
        );
      } else {
        if (!email.trim()) {
          throw new Error('Masukkan alamat email akun Anda.');
        }
        await resetPassword(email);
        setInfo('Tautan pengaturan ulang kata sandi telah dikirim ke email Anda.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan autentikasi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="lg:w-[44%] bg-[#16365C] text-white p-8 lg:p-12 flex flex-col justify-between gap-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-[#F59E0B]" />
            </div>
            <div>
              <div className="font-bold text-lg tracking-tight">Road to CPNS</div>
              <div className="text-xs text-blue-200">Platform Persiapan Seleksi ASN</div>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={resolvedTheme === 'dark' ? 'Ubah ke mode terang' : 'Ubah ke mode gelap'}
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#F59E0B]" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>

        <div className="space-y-6 my-auto">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-100 bg-white/10 px-3 py-1.5 rounded-lg">
            <span>Zona Waktu Asia/Jakarta (WIB)</span>
          </div>
          <h1 className="text-3xl lg:text-4xl font-bold leading-tight tracking-tight">
            Belajar Terarah untuk Menembus Passing Grade SKD &amp; SKB CPNS.
          </h1>
          <p className="text-sm text-blue-100 leading-relaxed max-w-md">
            Latihan soal harian adaptif, simulasi Try Out CAT berbasis waktu server, bank kesalahan
            otomatis, dan analisis target skor pribadi dalam satu ruang belajar.
          </p>

          <ul className="space-y-3 text-sm text-blue-50 pt-2">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <span>Bank Soal SKD (TWK, TIU, TKP) &amp; SKB lengkap dengan pembahasan KaTeX</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <span>Simulasi Try Out CAT akurat tanpa pause dan auto-submit otomatis</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <span>Registrasi terkendali dengan kode undangan resmi</span>
            </li>
          </ul>
        </div>

        <div className="text-xs text-blue-200/80">
          Ambang Batas SKD Standar: TWK 65 · TIU 80 · TKP 166
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex border-b border-slate-200 dark:border-slate-800 gap-4">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
                setInfo(null);
              }}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                tab === 'login'
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
                setInfo(null);
              }}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                tab === 'register'
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Daftar Akun
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('forgot');
                setError(null);
                setInfo(null);
              }}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                tab === 'forgot'
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Lupa Sandi
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {info && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-700 dark:text-emerald-300">
              {info}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={nama}
                    onChange={(e) => setNama(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            {tab !== 'forgot' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full pl-9 pr-10 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Kode Undangan
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: CPNS-2026"
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-tabular uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white transition-colors disabled:opacity-60"
            >
              {submitting
                ? 'Memproses...'
                : tab === 'login'
                  ? 'Masuk ke Akun'
                  : tab === 'register'
                    ? 'Daftar & Kirim Verifikasi'
                    : 'Kirim Tautan Reset Sandi'}
            </button>
          </form>

          {tab !== 'forgot' && (
            <>
              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
                <span className="bg-white dark:bg-[#111C2E] px-3 text-xs text-slate-400 whitespace-nowrap">
                  atau lanjutkan dengan
                </span>
                <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2.5 transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Masuk dengan Google</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
