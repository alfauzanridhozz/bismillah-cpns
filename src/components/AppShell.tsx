import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  BarChart3,
  Bookmark,
  BookOpenCheck,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Database,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Shield,
  Sun,
  Timer,
  Upload,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  canAccessAdminPanel,
  canManageInviteCodes,
  canManageUsers,
  getRoleLabel,
} from '../utils/cpnsRules';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
}

const USER_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/latihan-harian', label: 'Latihan Harian', icon: BookOpenCheck },
  { to: '/try-out', label: 'Try Out', icon: Timer },
  { to: '/bank-kesalahan', label: 'Bank Kesalahan', icon: AlertTriangle },
  { to: '/bookmark', label: 'Bookmark', icon: Bookmark },
  { to: '/study-planner', label: 'Study Planner', icon: CalendarClock },
  { to: '/statistik', label: 'Statistik', icon: BarChart3 },
  { to: '/riwayat', label: 'Riwayat', icon: History },
  { to: '/leaderboard', label: 'Leaderboard', icon: Award },
  { to: '/profil', label: 'Profil & Pengaturan', icon: UserCog },
];

export function AppShell({ children }: { children: ReactNode }) {
  const {
    firebaseUser,
    role,
    status,
    profile,
    platformSettings,
    dashboardMode,
    setDashboardMode,
    logout,
  } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const hasAdminAccess = canAccessAdminPanel(role, status);
  const isSuperAdmin = canManageUsers(role, status);
  const canSeeInvites = canManageInviteCodes(role, status);

  const adminNavItems: NavItem[] = [
    { to: '/admin/dashboard', label: 'Dashboard Admin', icon: Shield },
    ...(isSuperAdmin ? [{ to: '/admin/pengguna', label: 'Pengguna', icon: Users }] : []),
    ...(canSeeInvites ? [{ to: '/admin/kode-undangan', label: 'Kode Undangan', icon: KeyRound }] : []),
    { to: '/admin/bank-soal', label: 'Bank Soal', icon: Database },
    { to: '/admin/import-soal', label: 'Import Soal', icon: Upload },
    { to: '/admin/kategori-materi', label: 'Kategori Materi', icon: FolderKanban },
    { to: '/admin/paket-tryout', label: 'Paket Try Out', icon: ClipboardList },
    { to: '/admin/hasil-tryout', label: 'Hasil Try Out', icon: FileSpreadsheet },
    { to: '/admin/laporan-soal', label: 'Laporan Soal', icon: AlertTriangle },
    { to: '/admin/pengaturan', label: 'Pengaturan', icon: Settings },
  ];

  const navItems = dashboardMode === 'admin' && hasAdminAccess ? adminNavItems : USER_NAV_ITEMS;
  const activeItem = navItems.find((item) => location.pathname === item.to);
  const pageTitle = activeItem?.label ?? (dashboardMode === 'admin' ? 'Panel Admin' : 'Dashboard');

  const handleSwitchMode = () => {
    const nextMode = dashboardMode === 'admin' ? 'user' : 'admin';
    setDashboardMode(nextMode);
    setMobileOpen(false);
    navigate(nextMode === 'admin' ? '/admin/dashboard' : '/dashboard');
  };

  const displayName = profile?.nama || firebaseUser?.displayName || 'Peserta CPNS';
  const avatarUrl = profile?.fotoUrl || firebaseUser?.photoURL || '';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const renderNavLinks = (isMobile: boolean) => (
    <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Navigasi utama">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => {
              if (isMobile) setMobileOpen(false);
            }}
            title={collapsed && !isMobile ? item.label : undefined}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] text-slate-900 dark:text-slate-100 flex">
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-[#111C2E] border-r border-slate-200 dark:border-slate-800 transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" />
            </div>
            {!collapsed && (
              <span className="font-bold text-base text-[#16365C] dark:text-white truncate">
                {platformSettings.namaPlatform || 'Road to CPNS'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {renderNavLinks(false)}

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          {hasAdminAccess && (
            <button
              type="button"
              onClick={handleSwitchMode}
              title={
                dashboardMode === 'admin' ? 'Beralih ke Dashboard Peserta' : 'Beralih ke Dashboard Admin'
              }
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-[#16365C]/25 dark:border-blue-500/30 bg-[#16365C]/5 dark:bg-blue-500/10 text-[#16365C] dark:text-blue-300 hover:bg-[#16365C]/10 dark:hover:bg-blue-500/20 transition-colors whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && (
                <span>{dashboardMode === 'admin' ? 'Mode Peserta' : 'Mode Admin'}</span>
              )}
            </button>
          )}

          <div className="flex items-center gap-2.5 px-2 py-1.5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#16365C] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {initials || 'CP'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {displayName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {role ? getRoleLabel(role) : 'Peserta'}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Keluar dari akun"
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#111C2E] h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#16365C] text-white flex items-center justify-center">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <span className="font-bold text-base text-[#16365C] dark:text-white">
                  Road to CPNS
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Tutup menu navigasi"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks(true)}
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {hasAdminAccess && (
                <button
                  type="button"
                  onClick={handleSwitchMode}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-lg border border-[#16365C]/25 dark:border-blue-500/30 bg-[#16365C]/5 dark:bg-blue-500/10 text-[#16365C] dark:text-blue-300"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>
                    {dashboardMode === 'admin'
                      ? 'Beralih ke Dashboard Peserta'
                      : 'Beralih ke Dashboard Admin'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white dark:bg-[#111C2E] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{dashboardMode === 'admin' ? 'Panel Admin' : 'Ruang Belajar'}</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{pageTitle}</span>
              </div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 font-mono-tabular whitespace-nowrap">
              Asia/Jakarta (WIB)
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Ubah ke mode terang' : 'Ubah ke mode gelap'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-500" />
              ) : (
                <Moon className="w-4 h-4 text-[#16365C]" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
