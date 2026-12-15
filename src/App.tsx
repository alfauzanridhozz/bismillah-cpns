import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import {
  AdminBankSoalPage,
  AdminHasilTryOutPage,
  AdminImportSoalPage,
  AdminKategoriMateriPage,
  AdminLaporanSoalPage,
  AdminPaketTryOutPage,
} from './pages/AdminFeaturePages';
import {
  AdminInviteCodesPage,
  AdminSettingsPage,
  AdminUsersPage,
} from './pages/AdminManagementPages';
import { AuthPage } from './pages/AuthPage';
import {
  EmailVerificationGate,
  InviteActivationGate,
  OnboardingPage,
  SuspendedAccountPage,
} from './pages/GatePages';
import { LatihanHarianPage } from './pages/LatihanHarianPage';
import { TryOutPage } from './pages/TryOutPage';
import { UserDashboardPage } from './pages/UserDashboardPage';
import {
  BankKesalahanPage,
  BookmarkPage,
  LeaderboardPage,
  RiwayatPage,
  StatistikPage,
  StudyPlannerPage,
} from './pages/UserFeaturePages';
import { UserProfileSettingsPage } from './pages/UserProfileSettingsPage';
import {
  canAccessAdminPanel,
  canManageInviteCodes,
  canManageUsers,
} from './utils/cpnsRules';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1320] flex flex-col items-center justify-center p-6 gap-3">
      <div className="w-8 h-8 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
        Menyiapkan ruang belajar Road to CPNS...
      </p>
    </div>
  );
}

function AppRoutes() {
  const {
    authReady,
    firebaseUser,
    role,
    status,
    profile,
    isBootstrappedSuperAdmin,
    dashboardMode,
  } = useAuth();

  if (!authReady) {
    return <LoadingScreen />;
  }

  if (!firebaseUser) {
    return (
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/auth" replace />} />
      </Routes>
    );
  }

  if (!firebaseUser.emailVerified) {
    return <EmailVerificationGate />;
  }

  if (status === 'suspended') {
    return <SuspendedAccountPage />;
  }

  if (!role && !isBootstrappedSuperAdmin) {
    return <InviteActivationGate />;
  }

  if (profile && !profile.onboardingCompleted) {
    return <OnboardingPage />;
  }

  const hasAdminAccess = canAccessAdminPanel(role, status);
  const canUsers = canManageUsers(role, status);
  const canInvites = canManageInviteCodes(role, status);
  const homePath = hasAdminAccess && dashboardMode === 'admin' ? '/admin/dashboard' : '/dashboard';

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to={homePath} replace />} />
        <Route path="/auth" element={<Navigate to={homePath} replace />} />

        {/* Rute Peserta */}
        <Route path="/dashboard" element={<UserDashboardPage />} />
        <Route path="/latihan-harian" element={<LatihanHarianPage />} />
        <Route path="/try-out" element={<TryOutPage />} />
        <Route path="/bank-kesalahan" element={<BankKesalahanPage />} />
        <Route path="/bookmark" element={<BookmarkPage />} />
        <Route path="/study-planner" element={<StudyPlannerPage />} />
        <Route path="/statistik" element={<StatistikPage />} />
        <Route path="/riwayat" element={<RiwayatPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/profil" element={<UserProfileSettingsPage />} />

        {/* Rute Admin */}
        <Route
          path="/admin/dashboard"
          element={hasAdminAccess ? <AdminDashboardPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="/admin/pengguna"
          element={canUsers ? <AdminUsersPage /> : <Navigate to="/admin/dashboard" replace />}
        />
        <Route
          path="/admin/kode-undangan"
          element={
            canInvites ? <AdminInviteCodesPage /> : <Navigate to="/admin/dashboard" replace />
          }
        />
        <Route
          path="/admin/bank-soal"
          element={hasAdminAccess ? <AdminBankSoalPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="/admin/import-soal"
          element={hasAdminAccess ? <AdminImportSoalPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="/admin/kategori-materi"
          element={
            hasAdminAccess ? <AdminKategoriMateriPage /> : <Navigate to="/dashboard" replace />
          }
        />
        <Route
          path="/admin/paket-tryout"
          element={
            hasAdminAccess ? <AdminPaketTryOutPage /> : <Navigate to="/dashboard" replace />
          }
        />
        <Route
          path="/admin/hasil-tryout"
          element={
            hasAdminAccess ? <AdminHasilTryOutPage /> : <Navigate to="/dashboard" replace />
          }
        />
        <Route
          path="/admin/laporan-soal"
          element={
            hasAdminAccess ? <AdminLaporanSoalPage /> : <Navigate to="/dashboard" replace />
          }
        />
        <Route
          path="/admin/pengaturan"
          element={hasAdminAccess ? <AdminSettingsPage /> : <Navigate to="/dashboard" replace />}
        />

        <Route path="*" element={<Navigate to={homePath} replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
