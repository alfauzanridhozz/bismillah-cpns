export type UserRole = 'super_admin' | 'admin' | 'user';
export type AccountStatus = 'active' | 'suspended';
export type DashboardMode = 'user' | 'admin';

export interface ProfileDraft {
  nama: string;
  username: string;
  fotoUrl: string;
  targetInstansi: string;
  jabatan: string;
  tanggalUjian: string;
  targetSkorTWK: number;
  targetSkorTIU: number;
  targetSkorTKP: number;
  targetSoalHarian: number;
  durasiBelajarMenit: number;
  themePreference: 'light' | 'dark' | 'system';
  leaderboardConsent?: boolean;
}

export const CPNS_PASSING_GRADES = {
  TWK: 65,
  TIU: 80,
  TKP: 166,
  TWK_MAX: 150,
  TIU_MAX: 175,
  TKP_MAX: 225,
} as const;

export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

export function getJakartaDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getJakartaHour(date: Date = new Date()): number {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE,
    hour: '2-digit',
    hour12: false,
  }).format(date);
  return Number.parseInt(hourStr, 10) % 24;
}

export function formatJakartaDateTime(date: Date | string | number): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: JAKARTA_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d) + ' WIB'
  );
}

export function formatJakartaDate(dateStr: string): string {
  if (!dateStr) return 'Belum ditentukan';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const d = new Date(`${dateStr}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: JAKARTA_TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function getJakartaGreeting(date: Date = new Date()): string {
  const hour = getJakartaHour(date);
  if (hour >= 4 && hour < 11) return 'Selamat Pagi';
  if (hour >= 11 && hour < 15) return 'Selamat Siang';
  if (hour >= 15 && hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

export function calculateDaysUntilExam(
  tanggalUjian: string,
  now: Date = new Date()
): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalUjian)) return null;
  const todayKey = getJakartaDateKey(now);
  const todayUtc = Date.parse(`${todayKey}T00:00:00Z`);
  const examUtc = Date.parse(`${tanggalUjian}T00:00:00Z`);
  if (Number.isNaN(todayUtc) || Number.isNaN(examUtc)) return null;
  return Math.round((examUtc - todayUtc) / 86_400_000);
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidInviteCodeFormat(raw: string): boolean {
  const code = normalizeInviteCode(raw);
  return /^[A-Z0-9_-]{4,32}$/.test(code);
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateProfileDraft(draft: ProfileDraft): Record<string, string> {
  const errors: Record<string, string> = {};

  const nama = draft.nama.trim();
  if (nama.length < 2 || nama.length > 100) {
    errors.nama = 'Nama lengkap harus antara 2 hingga 100 karakter.';
  }

  const username = draft.username.trim();
  if (!/^[a-zA-Z0-9_.]{3,32}$/.test(username)) {
    errors.username =
      'Username minimal 3 karakter, maksimal 32, hanya huruf, angka, titik, atau garis bawah.';
  }

  if (draft.fotoUrl.trim().length > 500 || !isSafeHttpUrl(draft.fotoUrl)) {
    errors.fotoUrl = 'URL foto harus berupa tautan http/https valid (maksimal 500 karakter).';
  }

  if (draft.targetInstansi.trim().length < 2 || draft.targetInstansi.trim().length > 120) {
    errors.targetInstansi = 'Target instansi wajib diisi (2–120 karakter).';
  }

  if (draft.jabatan.trim().length < 2 || draft.jabatan.trim().length > 120) {
    errors.jabatan = 'Target jabatan wajib diisi (2–120 karakter).';
  }

  if (draft.tanggalUjian && !/^\d{4}-\d{2}-\d{2}$/.test(draft.tanggalUjian)) {
    errors.tanggalUjian = 'Format tanggal ujian harus YYYY-MM-DD.';
  }

  if (
    !Number.isFinite(draft.targetSkorTWK) ||
    draft.targetSkorTWK < 0 ||
    draft.targetSkorTWK > CPNS_PASSING_GRADES.TWK_MAX
  ) {
    errors.targetSkorTWK = `Target skor TWK harus antara 0 sampai ${CPNS_PASSING_GRADES.TWK_MAX}.`;
  }

  if (
    !Number.isFinite(draft.targetSkorTIU) ||
    draft.targetSkorTIU < 0 ||
    draft.targetSkorTIU > CPNS_PASSING_GRADES.TIU_MAX
  ) {
    errors.targetSkorTIU = `Target skor TIU harus antara 0 sampai ${CPNS_PASSING_GRADES.TIU_MAX}.`;
  }

  if (
    !Number.isFinite(draft.targetSkorTKP) ||
    draft.targetSkorTKP < 0 ||
    draft.targetSkorTKP > CPNS_PASSING_GRADES.TKP_MAX
  ) {
    errors.targetSkorTKP = `Target skor TKP harus antara 0 sampai ${CPNS_PASSING_GRADES.TKP_MAX}.`;
  }

  if (
    !Number.isFinite(draft.targetSoalHarian) ||
    draft.targetSoalHarian < 1 ||
    draft.targetSoalHarian > 200
  ) {
    errors.targetSoalHarian = 'Target soal harian harus antara 1 sampai 200 soal.';
  }

  if (
    !Number.isFinite(draft.durasiBelajarMenit) ||
    draft.durasiBelajarMenit < 10 ||
    draft.durasiBelajarMenit > 600
  ) {
    errors.durasiBelajarMenit = 'Durasi belajar harian harus antara 10 sampai 600 menit.';
  }

  return errors;
}

export function canAccessAdminPanel(
  role: UserRole | null | undefined,
  status: AccountStatus | null | undefined
): boolean {
  if (status !== 'active') return false;
  return role === 'super_admin' || role === 'admin';
}

export function canManageUsers(
  role: UserRole | null | undefined,
  status: AccountStatus | null | undefined
): boolean {
  return status === 'active' && role === 'super_admin';
}

export function canManageInviteCodes(
  role: UserRole | null | undefined,
  status: AccountStatus | null | undefined
): boolean {
  return status === 'active' && role === 'super_admin';
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Admin';
    case 'user':
      return 'Peserta';
  }
}

export function getStatusLabel(status: AccountStatus): string {
  return status === 'active' ? 'Aktif' : 'Dinonaktifkan';
}
