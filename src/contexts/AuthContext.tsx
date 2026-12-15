import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  canAccessAdminPanel,
  normalizeInviteCode,
  type AccountStatus,
  type DashboardMode,
  type ProfileDraft,
  type UserRole,
} from '../utils/cpnsRules';

export interface UserProfileRecord extends ProfileDraft {
  uid: string;
  email: string;
  onboardingCompleted: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface PlatformSettingsRecord {
  namaPlatform: string;
  tahunSeleksi: number;
  passingGradeTWK: number;
  passingGradeTIU: number;
  passingGradeTKP: number;
  registrasiWajibKodeUndangan: boolean;
  pengumuman: string;
}

interface SessionApiResponse {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: UserRole | null;
  status: AccountStatus | null;
  isBootstrappedSuperAdmin: boolean;
}

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  role: UserRole | null;
  status: AccountStatus | null;
  isBootstrappedSuperAdmin: boolean;
  profile: UserProfileRecord | null;
  platformSettings: PlatformSettingsRecord;
  dashboardMode: DashboardMode;
  setDashboardMode: (mode: DashboardMode) => void;
  sessionError: string | null;
  pendingInviteCode: string;
  setPendingInviteCode: (code: string) => void;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithInvite: (
    nama: string,
    email: string,
    password: string,
    inviteCode: string
  ) => Promise<void>;
  redeemInviteCode: (inviteCode: string) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  saveProfile: (draft: ProfileDraft, markOnboardingComplete?: boolean) => Promise<void>;
  reloadPlatformSettings: () => Promise<void>;
  getIdToken: () => Promise<string>;
}

const DEFAULT_SETTINGS: PlatformSettingsRecord = {
  namaPlatform: 'Road to CPNS',
  tahunSeleksi: 2026,
  passingGradeTWK: 65,
  passingGradeTIU: 80,
  passingGradeTKP: 166,
  registrasiWajibKodeUndangan: true,
  pengumuman: '',
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const PENDING_INVITE_STORAGE_KEY = 'rtc_pending_invite_code';
const DASHBOARD_MODE_STORAGE_KEY = 'rtc_dashboard_mode';

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak sesuai. Periksa kembali kredensial Anda.';
    case 'auth/email-already-in-use':
      return 'Email tersebut sudah terdaftar. Silakan masuk atau gunakan menu Lupa Kata Sandi.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter kombinasi huruf dan angka.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Silakan tunggu beberapa menit sebelum mencoba lagi.';
    case 'auth/popup-closed-by-user':
      return 'Jendela masuk Google ditutup sebelum proses selesai.';
    case 'auth/operation-not-allowed':
      return 'Metode login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method).';
    case 'auth/network-request-failed':
      return 'Koneksi jaringan bermasalah. Periksa internet Anda lalu coba kembali.';
    default:
      return err instanceof Error ? err.message : 'Terjadi kesalahan autentikasi.';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [isBootstrappedSuperAdmin, setIsBootstrappedSuperAdmin] = useState(false);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [platformSettings, setPlatformSettings] =
    useState<PlatformSettingsRecord>(DEFAULT_SETTINGS);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [pendingInviteCode, setPendingInviteCodeState] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY) ?? '';
  });

  const [dashboardMode, setDashboardModeState] = useState<DashboardMode>(() => {
    if (typeof window === 'undefined') return 'user';
    const saved = window.localStorage.getItem(DASHBOARD_MODE_STORAGE_KEY);
    return saved === 'admin' ? 'admin' : 'user';
  });

  const setPendingInviteCode = useCallback((code: string) => {
    const normalized = normalizeInviteCode(code);
    setPendingInviteCodeState(normalized);
    if (typeof window !== 'undefined') {
      if (normalized) {
        window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, normalized);
      } else {
        window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      }
    }
  }, []);

  const setDashboardMode = useCallback((mode: DashboardMode) => {
    setDashboardModeState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DASHBOARD_MODE_STORAGE_KEY, mode);
    }
  }, []);

  const loadPlatformSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'appSettings', 'platform'));
      if (snap.exists()) {
        const d = snap.data();
        setPlatformSettings({
          namaPlatform: String(d.namaPlatform ?? 'Road to CPNS'),
          tahunSeleksi: Number(d.tahunSeleksi ?? 2026),
          passingGradeTWK: Number(d.passingGradeTWK ?? 65),
          passingGradeTIU: Number(d.passingGradeTIU ?? 80),
          passingGradeTKP: Number(d.passingGradeTKP ?? 166),
          registrasiWajibKodeUndangan: Boolean(d.registrasiWajibKodeUndangan ?? true),
          pengumuman: String(d.pengumuman ?? ''),
        });
      }
    } catch {
      // Gunakan default jika appSettings/platform belum dibuat Admin
    }
  }, []);

  const hydrateUserSession = useCallback(
    async (user: User | null) => {
      if (!user) {
        setRole(null);
        setStatus(null);
        setIsBootstrappedSuperAdmin(false);
        setProfile(null);
        setSessionError(null);
        setDashboardMode('user');
        return;
      }

      try {
        setSessionError(null);
        const token = await user.getIdToken();
        const resp = await fetch('/api/auth/session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });
        if (!resp.ok) {
          const payload = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error ?? 'Gagal memverifikasi sesi akun.');
        }

        const data = (await resp.json()) as SessionApiResponse;
        setRole(data.role);
        setStatus(data.status);
        setIsBootstrappedSuperAdmin(data.isBootstrappedSuperAdmin);

        if (!canAccessAdminPanel(data.role, data.status)) {
          setDashboardMode('user');
        }

        if (user.emailVerified && data.role && data.status === 'active') {
          try {
            const profSnap = await getDoc(doc(db, 'userProfiles', user.uid));
            if (profSnap.exists()) {
              setProfile(profSnap.data() as UserProfileRecord);
            } else {
              setProfile(null);
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.GET, `userProfiles/${user.uid}`);
          }
          await loadPlatformSettings();
        } else {
          setProfile(null);
        }
      } catch (err) {
        setSessionError(
          err instanceof Error ? err.message : 'Gagal memuat informasi sesi pengguna.'
        );
      }
    },
    [loadPlatformSettings, setDashboardMode]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await hydrateUserSession(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, [hydrateUserSession]);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Pengguna belum masuk.');
    return auth.currentUser.getIdToken();
  }, []);

  const refreshSession = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const updatedUser = auth.currentUser;
    await updatedUser.getIdToken(true);
    setFirebaseUser({ ...updatedUser } as User);
    await hydrateUserSession(updatedUser);
  }, [hydrateUserSession]);

  const redeemInviteCode = useCallback(
    async (inviteCode: string) => {
      if (!auth.currentUser) throw new Error('Silakan masuk terlebih dahulu.');
      const token = await auth.currentUser.getIdToken(true);
      const resp = await fetch('/api/auth/redeem-invite', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inviteCode: normalizeInviteCode(inviteCode),
          displayName: auth.currentUser.displayName ?? undefined,
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(payload.error ?? 'Gagal memvalidasi kode undangan.');
      }
      setPendingInviteCode('');
      await hydrateUserSession(auth.currentUser);
    },
    [hydrateUserSession, setPendingInviteCode]
  );

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const registerWithInvite = useCallback(
    async (nama: string, email: string, password: string, inviteCode: string) => {
      try {
        const normalizedCode = normalizeInviteCode(inviteCode);
        setPendingInviteCode(normalizedCode);
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: nama.trim() });
        await sendEmailVerification(cred.user);
      } catch (err) {
        setPendingInviteCode('');
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [setPendingInviteCode]
  );

  const sendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Tidak ada sesi aktif.');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const logout = useCallback(async () => {
    setPendingInviteCode('');
    setDashboardMode('user');
    await signOut(auth);
  }, [setDashboardMode, setPendingInviteCode]);

  const saveProfile = useCallback(
    async (draft: ProfileDraft, markOnboardingComplete = false) => {
      if (!auth.currentUser) throw new Error('Pengguna belum masuk.');
      const uid = auth.currentUser.uid;
      const email = auth.currentUser.email ?? '';
      const ref = doc(db, 'userProfiles', uid);
      const existingSnap = await getDoc(ref);

      const consentValue =
        draft.leaderboardConsent !== undefined
          ? Boolean(draft.leaderboardConsent)
          : Boolean(profile?.leaderboardConsent ?? false);

      const cleanPayload = {
        nama: draft.nama.trim(),
        username: draft.username.trim(),
        fotoUrl: draft.fotoUrl.trim(),
        targetInstansi: draft.targetInstansi.trim(),
        jabatan: draft.jabatan.trim(),
        tanggalUjian: draft.tanggalUjian.trim(),
        targetSkorTWK: Number(draft.targetSkorTWK),
        targetSkorTIU: Number(draft.targetSkorTIU),
        targetSkorTKP: Number(draft.targetSkorTKP),
        targetSoalHarian: Number(draft.targetSoalHarian),
        durasiBelajarMenit: Number(draft.durasiBelajarMenit),
        onboardingCompleted: markOnboardingComplete
          ? true
          : Boolean(profile?.onboardingCompleted ?? true),
        themePreference: draft.themePreference,
        leaderboardConsent: consentValue,
      };

      try {
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            ...cleanPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            uid,
            email,
            ...cleanPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const lbRef = doc(db, 'leaderboard', uid);
        const lbSnap = await getDoc(lbRef);
        if (lbSnap.exists()) {
          await updateDoc(lbRef, {
            nama: cleanPayload.nama,
            username: cleanPayload.username,
            fotoUrl: cleanPayload.fotoUrl,
            targetInstansi: cleanPayload.targetInstansi,
            consentGranted: consentValue,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(lbRef, {
            uid,
            nama: cleanPayload.nama,
            username: cleanPayload.username,
            fotoUrl: cleanPayload.fotoUrl,
            targetInstansi: cleanPayload.targetInstansi,
            totalSkorTerbaik: 0,
            totalTryOut: 0,
            totalSoalSelesai: 0,
            consentGranted: consentValue,
            updatedAt: serverTimestamp(),
          });
        }

        await updateProfile(auth.currentUser, {
          displayName: cleanPayload.nama,
          photoURL: cleanPayload.fotoUrl || null,
        }).catch(() => {});

        const updatedSnap = await getDoc(ref);
        if (updatedSnap.exists()) {
          setProfile(updatedSnap.data() as UserProfileRecord);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `userProfiles/${uid}`);
      }
    },
    [profile?.leaderboardConsent, profile?.onboardingCompleted]
  );

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        role,
        status,
        isBootstrappedSuperAdmin,
        profile,
        platformSettings,
        dashboardMode,
        setDashboardMode,
        sessionError,
        pendingInviteCode,
        setPendingInviteCode,
        loginWithGoogle,
        loginWithEmail,
        registerWithInvite,
        redeemInviteCode,
        sendVerificationEmail,
        resetPassword,
        logout,
        refreshSession,
        saveProfile,
        reloadPlatformSettings: loadPlatformSettings,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  return ctx;
}
