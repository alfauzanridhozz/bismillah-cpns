# Dokumentasi Optimasi Firestore, Index, & Deployment Vercel — Road to CPNS / BPS

## 1. Optimasi Query & Kuota Firestore
Platform dirancang agar hemat kuota read/write Firestore meski Bank Soal berkembang hingga 50.000+ butir soal dan berjalan sepenuhnya *stateless* pada Vercel Serverless Functions:

1. **Agregasi Harian per Pengguna (`users/{uid}/dailyStats/{dateKey}`)**:
   - Seluruh pengerjaan latihan harian dan ringkasan Try Out per tanggal `Asia/Jakarta` (`YYYY-MM-DD`) digabungkan ke dalam satu dokumen `dailyStats/{dateKey}` menggunakan deduplikasi `countedAttemptIds`.
2. **Statistik Global & Analisis Butir Soal (`platformMetrics/summary`, `dailyPlatformStats/{dateKey}`, `questionItemStats/{questionId}`)**:
   - Setiap jawaban latihan dan pengumpulan Try Out memperbarui penghitung secara atomik melalui Firestore `increment` transforms (`serverRoutes.ts`).
3. **Pemisahan Kunci Jawaban (`questionSecrets`) via Firebase Admin SDK**:
   - Soal publik (`questions`) tidak memuat kunci jawaban, bobot nilai, maupun pembahasan.
   - Kunci jawaban dan pembahasan disimpan terpisah di koleksi `questionSecrets` di Firestore dan dibaca langsung di backend `/api` menggunakan **Firebase Admin SDK** (`batchReadAdminSdkDocs` / `tryReadAdminSdkDoc`) tanpa filesystem lokal maupun memori server.
4. **Timer Try Out Berbasis Server (`tryOutAttempts`)**:
   - Waktu mulai (`startedAtMs`) dan batas waktu (`serverDeadlineMs`) disimpan permanen di Firestore sehingga tetap akurat meskipun terjadi perpindahan instance serverless atau refresh browser.
5. **Import Soal Massal Bertahap**:
   - Endpoint `/api/admin/questions/import-batch` menerima maksimal 200 baris per permintaan (frontend mengirim per 100 baris) agar aman terhadap batas waktu dan payload serverless Vercel.

---

## 2. Daftar Composite Index Firestore (`firestore.indexes.json`)
File `/firestore.indexes.json` mendefinisikan 5 composite index:

1. **`questions`**: `(status ASC, category ASC, createdAt DESC)`
2. **`questions`**: `(examType ASC, category ASC, status ASC)`
3. **`questions`**: `(status ASC, searchTokens CONTAINS)`
4. **`leaderboardPackages`**: `(packageId ASC, consentGranted ASC, bestScore DESC)`
5. **`tryOutResults`**: `(userId ASC, createdAt DESC)`

Deploy rules dan index via Firebase CLI:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

---

## 3. Pengaturan Deployment GitHub → Vercel

### Pengaturan Project Vercel
- **Framework Preset**: `Vite`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Install Command**: `npm install`

### Environment Variables Wajib di Vercel
Tambahkan variabel berikut di **Vercel → Project Settings → Environment Variables**:

**Frontend (`VITE_*`):**
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

**Backend (Firebase Admin SDK pada `/api`):**
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL` (dari file JSON Service Account Firebase)
- `FIREBASE_PRIVATE_KEY` (tempel seluruh key; format `\n` satu baris maupun multiline ditangani otomatis di `serverFirebaseConfig.ts`)
- `FIREBASE_DATABASE_ID` (isi dengan `(default)` atau ID named database Firestore Anda)

### Pengaturan Firebase Console
1. **Authentication → Sign-in method**: Aktifkan **Google** dan **Email/Password**.
2. **Authentication → Settings → Authorized domains**: Tambahkan domain Vercel Anda (misalnya `nama-app.vercel.app` dan custom domain jika ada) agar login Google tidak ditolak.
3. **IAM / Service Account**: Pastikan Service Account (`FIREBASE_CLIENT_EMAIL`) berasal dari project Firebase yang sama dengan role akses Firestore (`Cloud Datastore User` / `Firebase Admin SDK Administrator Service Agent`).
