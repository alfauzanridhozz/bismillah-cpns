import {
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatJakartaDateTime,
  getRoleLabel,
  getStatusLabel,
  type AccountStatus,
  type UserRole,
} from '../utils/cpnsRules';

interface UserRoleRow {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  inviteCodeUsed?: string;
}

export function AdminUsersPage() {
  const { firebaseUser, getIdToken } = useAuth();
  const [rows, setRows] = useState<UserRoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(query(collection(db, 'roles'), limit(100)));
      setRows(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            email: String(data.email ?? ''),
            displayName: String(data.displayName ?? 'Peserta'),
            role: (data.role as UserRole) ?? 'user',
            status: (data.status as AccountStatus) ?? 'active',
            inviteCodeUsed: data.inviteCodeUsed ? String(data.inviteCodeUsed) : undefined,
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'roles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleUpdate = async (targetUid: string, nextRole: UserRole, nextStatus: AccountStatus) => {
    setUpdatingUid(targetUid);
    setError(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/users/${targetUid}/role`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ role: nextRole, status: nextStatus }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal memperbarui peran pengguna.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengubah peran.');
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Pengelolaan Pengguna &amp; Peran
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Atur peran (Super Admin, Admin, Peserta) dan status akun secara aman melalui backend
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers()}
          className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Muat Ulang</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat daftar pengguna...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50">
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Kode Undangan</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {rows.map((row) => {
                  const isSelf = row.uid === firebaseUser?.uid;
                  return (
                    <tr key={row.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {row.displayName} {isSelf && '(Anda)'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{row.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs">
                        {row.inviteCodeUsed || '-'}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={isSelf || updatingUid === row.uid}
                          value={row.role}
                          onChange={(e) =>
                            void handleUpdate(row.uid, e.target.value as UserRole, row.status)
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="user">{getRoleLabel('user')}</option>
                          <option value="admin">{getRoleLabel('admin')}</option>
                          <option value="super_admin">{getRoleLabel('super_admin')}</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {getStatusLabel(row.status)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={isSelf || updatingUid === row.uid}
                          onClick={() =>
                            void handleUpdate(
                              row.uid,
                              row.role,
                              row.status === 'active' ? 'suspended' : 'active'
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                        >
                          {row.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface InviteCodeRow {
  code: string;
  label: string;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  expiresAt?: string | null;
}

export function AdminInviteCodesPage() {
  const { getIdToken } = useAuth();
  const [codes, setCodes] = useState<InviteCodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newMaxUses, setNewMaxUses] = useState(25);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCodes = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'inviteCodes'), orderBy('createdAt', 'desc'), limit(100))
      );
      setCodes(
        snap.docs.map((d) => {
          const data = d.data();
          const exp =
            data.expiresAt && typeof data.expiresAt.toDate === 'function'
              ? formatJakartaDateTime(data.expiresAt.toDate())
              : null;
          return {
            code: d.id,
            label: String(data.label ?? ''),
            maxUses: Number(data.maxUses ?? 1),
            usedCount: Number(data.usedCount ?? 0),
            isActive: Boolean(data.isActive),
            expiresAt: exp,
          };
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'inviteCodes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCodes();
  }, [loadCodes]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/admin/invite-codes', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code: newCode.trim().toUpperCase(),
          label: newLabel.trim(),
          maxUses: Number(newMaxUses),
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal membuat kode undangan.');
      setNewCode('');
      setNewLabel('');
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat kode undangan.');
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (row: InviteCodeRow) => {
    setError(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/invite-codes/${row.code}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal mengubah status kode.');
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui kode undangan.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Manajemen Kode Undangan
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kelola kode undangan resmi untuk membatasi registrasi peserta baru
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end"
      >
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Kode Undangan
          </label>
          <input
            type="text"
            required
            value={newCode}
            onChange={(e) => setNewCode(e.target.value.toUpperCase())}
            placeholder="CPNS-2026"
            className="w-full px-3 py-2 text-sm font-mono-tabular uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Keterangan Batch
          </label>
          <input
            type="text"
            required
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Angkatan 1"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Kuota Pengguna
          </label>
          <input
            type="number"
            min={1}
            max={10000}
            value={newMaxUses}
            onChange={(e) => setNewMaxUses(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          <span>{creating ? 'Membuat...' : 'Buat Kode'}</span>
        </button>
      </form>

      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat kode undangan...</div>
        ) : codes.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada kode undangan. Buat kode pertama di formulir atas.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50">
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 text-right">Terpakai / Kuota</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {codes.map((row) => (
                  <tr key={row.code}>
                    <td className="py-3 px-4 font-mono-tabular font-bold">{row.code}</td>
                    <td className="py-3 px-4">{row.label}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular">
                      {row.usedCount} / {row.maxUses}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      {row.isActive ? 'Aktif' : 'Nonaktif'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleActive(row)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {row.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminSettingsPage() {
  const { platformSettings, reloadPlatformSettings, getIdToken } = useAuth();
  const [form, setForm] = useState(platformSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(platformSettings);
  }, [platformSettings]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(null);
    setError(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(form),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal menyimpan pengaturan.');
      await reloadPlatformSettings();
      setSaved('Pengaturan platform berhasil diperbarui.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Pengaturan Platform &amp; Passing Grade
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Konfigurasi ambang batas SKD nasional dan pengumuman global untuk peserta
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        {saved && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{saved}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Nama Platform</label>
            <input
              type="text"
              required
              value={form.namaPlatform}
              onChange={(e) => setForm({ ...form, namaPlatform: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Tahun Seleksi</label>
            <input
              type="number"
              min={2024}
              max={2035}
              value={form.tahunSeleksi}
              onChange={(e) => setForm({ ...form, tahunSeleksi: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Passing Grade TWK</label>
            <input
              type="number"
              min={0}
              max={150}
              value={form.passingGradeTWK}
              onChange={(e) => setForm({ ...form, passingGradeTWK: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Passing Grade TIU</label>
            <input
              type="number"
              min={0}
              max={175}
              value={form.passingGradeTIU}
              onChange={(e) => setForm({ ...form, passingGradeTIU: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Passing Grade TKP</label>
            <input
              type="number"
              min={0}
              max={225}
              value={form.passingGradeTKP}
              onChange={(e) => setForm({ ...form, passingGradeTKP: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Pengumuman Platform (opsional)</label>
          <textarea
            rows={3}
            maxLength={500}
            value={form.pengumuman}
            onChange={(e) => setForm({ ...form, pengumuman: e.target.value })}
            placeholder="Informasi jadwal try out nasional atau pembaruan bank soal..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.registrasiWajibKodeUndangan}
            onChange={(e) =>
              setForm({ ...form, registrasiWajibKodeUndangan: e.target.checked })
            }
          />
          <span>Wajibkan kode undangan untuk pendaftaran peserta baru</span>
        </label>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
