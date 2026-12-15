import {
  Activity,
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  ClipboardList,
  Database,
  HelpCircle,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { canManageInviteCodes, canManageUsers, getRoleLabel } from '../utils/cpnsRules';

interface AdminSummaryMetrics {
  totalUsers: number;
  activeUsers: number;
  totalQuestions: number;
  totalPackages: number;
  totalPracticeAttempts: number;
  totalTryOuts: number;
  averageTryOutScore: number;
  openReports: number;
  totalReports: number;
}

interface DailyPlatformActivityPoint {
  dateKey: string;
  practiceAttempts: number;
  tryOutSubmissions: number;
}

interface QuestionItemAnalytic {
  questionId: string;
  category: string;
  topic: string;
  questionSnippet: string;
  uniqueParticipantsCount: number;
  totalAttempts: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  correctPct: number;
  difficultyLabel: 'Mudah' | 'Sedang' | 'Sulit' | 'Belum Cukup Data';
  avgDurationSec: number;
  optionCounts: {
    A: number;
    B: number;
    C: number;
    D: number;
    E: number;
  };
}

export function AdminDashboardPage() {
  const { role, status, platformSettings, getIdToken } = useAuth();
  const isSuper = canManageUsers(role, status);
  const canInvites = canManageInviteCodes(role, status);

  const [summary, setSummary] = useState<AdminSummaryMetrics>({
    totalUsers: 0,
    activeUsers: 0,
    totalQuestions: 0,
    totalPackages: 0,
    totalPracticeAttempts: 0,
    totalTryOuts: 0,
    averageTryOutScore: 0,
    openReports: 0,
    totalReports: 0,
  });
  const [activitySeries, setActivitySeries] = useState<DailyPlatformActivityPoint[]>([]);
  const [itemAnalytics, setItemAnalytics] = useState<QuestionItemAnalytic[]>([]);
  const [itemCategoryFilter, setItemCategoryFilter] = useState('ALL');
  const [itemSearch, setItemSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadSummary() {
      setLoading(true);
      setError(null);
      try {
        const token = await getIdToken();
        const resp = await fetch('/api/admin/analytics/summary', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await resp.json().catch(() => ({}))) as {
          summary?: AdminSummaryMetrics;
          activitySeries?: DailyPlatformActivityPoint[];
          error?: string;
        };
        if (!resp.ok || !payload.summary) {
          throw new Error(payload.error ?? 'Gagal memuat ringkasan analitik admin.');
        }
        if (!active) return;
        setSummary(payload.summary);
        setActivitySeries(payload.activitySeries ?? []);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan analitik admin.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSummary();
    return () => {
      active = false;
    };
  }, [getIdToken]);

  const loadItemAnalytics = useCallback(async () => {
    setLoadingItems(true);
    try {
      const token = await getIdToken();
      const params = new URLSearchParams();
      if (itemCategoryFilter !== 'ALL') params.set('category', itemCategoryFilter);
      if (itemSearch.trim()) params.set('search', itemSearch.trim());
      params.set('limit', '100');

      const resp = await fetch(`/api/admin/analytics/question-items?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        items?: QuestionItemAnalytic[];
      };
      if (resp.ok && payload.items) {
        setItemAnalytics(payload.items);
      }
    } finally {
      setLoadingItems(false);
    }
  }, [getIdToken, itemCategoryFilter, itemSearch]);

  useEffect(() => {
    void loadItemAnalytics();
  }, [loadItemAnalytics]);

  const activityChartData = activitySeries.map((pt) => ({
    tanggal: pt.dateKey.slice(5),
    Latihan: pt.practiceAttempts,
    TryOut: pt.tryOutSubmissions,
  }));

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Akses Aktif: {role ? getRoleLabel(role) : 'Admin'} · Tahun Seleksi{' '}
              <span className="font-mono-tabular">{platformSettings.tahunSeleksi}</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Dashboard Analitik &amp; Kontrol Platform
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {canInvites && (
            <Link
              to="/admin/kode-undangan"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
            >
              Kelola Kode Undangan
            </Link>
          )}
          <Link
            to="/admin/bank-soal"
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#16365C] hover:bg-[#102946] text-white transition-colors whitespace-nowrap"
          >
            Buka Bank Soal
          </Link>
          <Link
            to="/admin/laporan-soal"
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Laporan Soal ({summary.openReports})
          </Link>
        </div>
      </section>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* KPI Utama Platform */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total &amp; Pengguna Aktif</span>
            <Users className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : `${summary.activeUsers} / ${summary.totalUsers}`}
          </div>
          <div className="text-xs text-slate-500">
            {isSuper ? (
              <Link to="/admin/pengguna" className="text-[#2563EB] hover:underline">
                Kelola akun peserta →
              </Link>
            ) : (
              'Aktif dari total terdaftar'
            )}
          </div>
        </div>

        <Link
          to="/admin/bank-soal"
          className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Soal &amp; Pengerjaan</span>
            <Database className="w-4 h-4 text-[#16365C] dark:text-blue-400" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : summary.totalQuestions.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {summary.totalPracticeAttempts.toLocaleString('id-ID')} pengerjaan latihan
          </div>
        </Link>

        <Link
          to="/admin/hasil-tryout"
          className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Try Out &amp; Rata-rata Skor</span>
            <ClipboardList className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : `${summary.totalTryOuts} TO`}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            Rata-rata skor: {summary.averageTryOutScore} ({summary.totalPackages} paket)
          </div>
        </Link>

        <Link
          to="/admin/laporan-soal"
          className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 hover:border-[#2563EB] transition-colors space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Laporan Soal</span>
            <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : summary.openReports} Terbuka
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            Total {summary.totalReports} laporan masuk
          </div>
        </Link>
      </section>

      {/* Grafik Aktivitas Harian Platform */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Grafik Aktivitas Harian Platform (Asia/Jakarta)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Agregasi harian pengerjaan Latihan Harian dan pengumpulan Try Out CAT (30 hari terakhir)
            </p>
          </div>
          <Activity className="w-5 h-5 text-[#2563EB]" />
        </div>

        {loading ? (
          <div className="h-56 flex items-center justify-center text-sm text-slate-500">
            Memuat grafik aktivitas...
          </div>
        ) : activityChartData.length === 0 ? (
          <div className="h-56 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg flex flex-col items-center justify-center text-center p-6">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Belum ada aktivitas belajar terekam pada agregasi harian
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Grafik otomatis terisi ketika peserta mengerjakan Latihan Harian atau mengumpulkan Try Out.
            </p>
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activityChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                <XAxis dataKey="tanggal" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Latihan" name="Pengerjaan Latihan" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="TryOut" name="Try Out Selesai" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Analisis Butir Soal */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BarChart2 className="w-5 h-5 text-[#16365C] dark:text-blue-400 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Analisis Butir Soal
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Peserta unik, persentase benar, distribusi opsi A–E, tingkat kesukaran empiris, dan rata-rata waktu
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={itemCategoryFilter}
              onChange={(e) => setItemCategoryFilter(e.target.value)}
              aria-label="Filter kategori butir soal"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="TWK">TWK</option>
              <option value="TIU">TIU</option>
              <option value="TKP">TKP</option>
              <option value="SKB">SKB</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="Cari ID, topik, teks..."
                className="pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-52"
              />
            </div>
          </div>
        </div>

        {loadingItems ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat analisis butir soal...</div>
        ) : itemAnalytics.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada statistik butir soal. Data otomatis terbentuk dari setiap jawaban peserta pada Latihan Harian dan Try Out.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Soal &amp; Topik</th>
                  <th className="text-right px-4 py-3">Peserta Unik</th>
                  <th className="text-right px-4 py-3">% Benar</th>
                  <th className="text-left px-4 py-3">Distribusi Pilihan (A–E)</th>
                  <th className="text-left px-4 py-3">Kesukaran</th>
                  <th className="text-right px-4 py-3">Rata-rata Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {itemAnalytics.map((it) => {
                  const totalOpt = Math.max(
                    1,
                    it.optionCounts.A +
                      it.optionCounts.B +
                      it.optionCounts.C +
                      it.optionCounts.D +
                      it.optionCounts.E
                  );
                  return (
                    <tr key={it.questionId}>
                      <td className="px-4 py-3 max-w-xs">
                        <div className="font-mono-tabular font-bold text-[#16365C] dark:text-blue-300">
                          {it.questionId} · {it.category}
                        </div>
                        {it.topic && <div className="text-[11px] text-slate-500">{it.topic}</div>}
                        {it.questionSnippet && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">
                            {it.questionSnippet}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular">
                        <div className="font-bold">{it.uniqueParticipantsCount}</div>
                        <div className="text-[11px] text-slate-500">{it.totalAttempts} kali</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular font-bold">
                        {it.correctPct}%
                      </td>
                      <td className="px-4 py-3 min-w-[210px]">
                        <div className="grid grid-cols-5 gap-1 font-mono-tabular text-[10px]">
                          {(['A', 'B', 'C', 'D', 'E'] as const).map((opt) => {
                            const cnt = it.optionCounts[opt];
                            const pct = Math.round((cnt / totalOpt) * 100);
                            return (
                              <div key={opt} className="space-y-0.5">
                                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                                  <span>{opt}</span>
                                  <span>{pct}%</span>
                                </div>
                                <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                                  <div
                                    className="h-full bg-[#2563EB]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            it.difficultyLabel === 'Mudah'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : it.difficultyLabel === 'Sedang'
                                ? 'text-[#2563EB] dark:text-blue-400'
                                : it.difficultyLabel === 'Sulit'
                                  ? 'text-[#F59E0B]'
                                  : 'text-slate-500'
                          }`}
                        >
                          {it.difficultyLabel === 'Mudah' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : it.difficultyLabel === 'Sulit' ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : (
                            <HelpCircle className="w-3.5 h-3.5" />
                          )}
                          <span>{it.difficultyLabel}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular">
                        {it.avgDurationSec} dtk
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
