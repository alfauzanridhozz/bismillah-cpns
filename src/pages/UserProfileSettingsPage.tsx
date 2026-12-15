import { CheckCircle2, Moon, Save, Sun, User as UserIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  CPNS_PASSING_GRADES,
  getRoleLabel,
  validateProfileDraft,
  type ProfileDraft,
} from '../utils/cpnsRules';

export function UserProfileSettingsPage() {
  const { firebaseUser, role, profile, saveProfile } = useAuth();
  const { preference, setPreference } = useTheme();

  const [draft, setDraft] = useState<ProfileDraft>({
    nama: profile?.nama || firebaseUser?.displayName || '',
    username: profile?.username || '',
    fotoUrl: profile?.fotoUrl || firebaseUser?.photoURL || '',
    targetInstansi: profile?.targetInstansi || '',
    jabatan: profile?.jabatan || '',
    tanggalUjian: profile?.tanggalUjian || '',
    targetSkorTWK: profile?.targetSkorTWK ?? 90,
    targetSkorTIU: profile?.targetSkorTIU ?? 115,
    targetSkorTKP: profile?.targetSkorTKP ?? 190,
    targetSoalHarian: profile?.targetSoalHarian ?? 30,
    durasiBelajarMenit: profile?.durasiBelajarMenit ?? 90,
    themePreference: profile?.themePreference ?? preference,
    leaderboardConsent: profile?.leaderboardConsent ?? false,
  });

  useEffect(() => {
    if (!profile) return;
    setDraft({
      nama: profile.nama,
      username: profile.username,
      fotoUrl: profile.fotoUrl,
      targetInstansi: profile.targetInstansi,
      jabatan: profile.jabatan,
      tanggalUjian: profile.tanggalUjian,
      targetSkorTWK: profile.targetSkorTWK,
      targetSkorTIU: profile.targetSkorTIU,
      targetSkorTKP: profile.targetSkorTKP,
      targetSoalHarian: profile.targetSoalHarian,
      durasiBelajarMenit: profile.durasiBelajarMenit,
      themePreference: profile.themePreference,
      leaderboardConsent: profile.leaderboardConsent ?? false,
    });
  }, [profile]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    setSaveErr(null);

    const validation = validateProfileDraft(draft);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSaving(true);
    try {
      setPreference(draft.themePreference);
      await saveProfile(draft, true);
      setSavedMsg('Profil dan target belajar berhasil diperbarui.');
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : 'Gagal menyimpan perubahan profil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        {draft.fotoUrl ? (
          <img
            src={draft.fotoUrl}
            alt={draft.nama}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-full bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <UserIcon className="w-7 h-7" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
            {draft.nama || 'Peserta CPNS'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {firebaseUser?.email} · Peran: {role ? getRoleLabel(role) : 'Peserta'}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
      >
        {savedMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedMsg}</span>
          </div>
        )}
        {saveErr && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {saveErr}
          </div>
        )}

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

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              URL Foto Profil (opsional)
            </label>
            <input
              type="url"
              value={draft.fotoUrl}
              onChange={(e) => setDraft({ ...draft, fotoUrl: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            {errors.fotoUrl && <p className="text-xs text-red-600 mt-1">{errors.fotoUrl}</p>}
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
              Target Jabatan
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
              Tanggal Ujian CPNS (WIB)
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
              Tema Tampilan
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'system'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDraft({ ...draft, themePreference: t })}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 ${
                    draft.themePreference === t
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {t === 'light' ? (
                    <Sun className="w-3.5 h-3.5" />
                  ) : t === 'dark' ? (
                    <Moon className="w-3.5 h-3.5" />
                  ) : null}
                  <span>{t === 'light' ? 'Terang' : t === 'dark' ? 'Gelap' : 'Sistem'}</span>
                </button>
              ))}
            </div>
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
            {errors.targetSoalHarian && (
              <p className="text-xs text-red-600 mt-1">{errors.targetSoalHarian}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Durasi Belajar Harian (Menit)
            </label>
            <input
              type="number"
              min={10}
              max={600}
              value={draft.durasiBelajarMenit}
              onChange={(e) => setDraft({ ...draft, durasiBelajarMenit: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            {errors.durasiBelajarMenit && (
              <p className="text-xs text-red-600 mt-1">{errors.durasiBelajarMenit}</p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Target Skor TWK (0–{CPNS_PASSING_GRADES.TWK_MAX})
            </label>
            <input
              type="number"
              min={0}
              max={CPNS_PASSING_GRADES.TWK_MAX}
              value={draft.targetSkorTWK}
              onChange={(e) => setDraft({ ...draft, targetSkorTWK: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            {errors.targetSkorTWK && (
              <p className="text-xs text-red-600 mt-1">{errors.targetSkorTWK}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Target Skor TIU (0–{CPNS_PASSING_GRADES.TIU_MAX})
            </label>
            <input
              type="number"
              min={0}
              max={CPNS_PASSING_GRADES.TIU_MAX}
              value={draft.targetSkorTIU}
              onChange={(e) => setDraft({ ...draft, targetSkorTIU: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            {errors.targetSkorTIU && (
              <p className="text-xs text-red-600 mt-1">{errors.targetSkorTIU}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Target Skor TKP (0–{CPNS_PASSING_GRADES.TKP_MAX})
            </label>
            <input
              type="number"
              min={0}
              max={CPNS_PASSING_GRADES.TKP_MAX}
              value={draft.targetSkorTKP}
              onChange={(e) => setDraft({ ...draft, targetSkorTKP: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            {errors.targetSkorTKP && (
              <p className="text-xs text-red-600 mt-1">{errors.targetSkorTKP}</p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(draft.leaderboardConsent)}
              onChange={(e) => setDraft({ ...draft, leaderboardConsent: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
              <span className="block font-semibold text-slate-900 dark:text-white">
                Tampilkan Username &amp; Skor Try Out di Leaderboard Publik
              </span>
              <span className="block text-slate-500 dark:text-slate-400">
                Hanya username dan instansi tujuan yang ditampilkan (tanpa email atau data pribadi). Anda dapat mengubah izin ini kapan saja.
              </span>
            </span>
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
