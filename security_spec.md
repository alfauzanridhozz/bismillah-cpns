# Spesifikasi Keamanan Firestore — Road to CPNS

## 1. Data Invariants
1. Setiap dokumen `roles/{uid}` hanya dapat dibuat melalui salah satu dari: (a) `super_admin` terverifikasi, (b) `isBootstrappedSuperAdmin()` untuk inisialisasi akun pemilik aplikasi, atau (c) penukaran kode undangan aktif secara atomik yang menetapkan `role: 'user'` dan `status: 'active'`.
2. Pengguna biasa dilarang mengubah field `role` atau `status` miliknya sendiri, maupun membaca daftar pengguna lain (`allow list` pada `roles` hanya untuk `super_admin`).
3. Seluruh data pribadi (`userProfiles/{uid}` dan subkoleksi `users/{uid}/...`) terisolasi ketat per `uid` dan hanya dapat diakses oleh pemiliknya yang berstatus `active` (serta `super_admin` untuk manajemen akun).
4. Bank soal (`questions`), kategori materi (`materiCategories`), dan paket try out (`tryOutPackages`) bersifat baca-bersama untuk pengguna `active` terverifikasi, dan hanya dapat dimodifikasi oleh `admin` atau `super_admin`.
5. Tidak ada aturan publik (`allow read, write: if true`) dan seluruh timestamp (`createdAt`, `updatedAt`) wajib menggunakan `request.time`.

## 2. The "Dirty Dozen" Payloads (Harus Menghasilkan `PERMISSION_DENIED`)
1. **Unauthenticated Read on `userProfiles`**: Pembacaan tanpa `request.auth`.
2. **Self-Escalation on `roles/{uid}` Create**: Pengguna baru membuat `roles/{uid}` dengan `role: 'super_admin'`.
3. **Self-Escalation on `roles/{uid}` Update**: Pengguna `user` mengubah `role` menjadi `'admin'` atau `status` menjadi `'active'` setelah `suspended`.
4. **Shadow Field Injection on `userProfiles/{uid}`**: Menyisipkan field tak dikenal `isAdmin: true` saat `create` atau `update`.
5. **Email Spoofing Admin Bypass**: Token dengan `email: 'alfauzanridhozz@gmail.com'` tetapi `email_verified: false`.
6. **PII Cross-User Read**: Pengguna A mencoba `get` atau `list` pada `userProfiles/{userB}`.
7. **Orphaned / Fake Invite Redemption**: Membuat `roles/{uid}` tanpa kenaikan `usedCount` secara atomik pada `inviteCodes/{codeId}`.
8. **Invite Code Enumeration**: Pengguna non-`super_admin` mencoba `list` pada koleksi `inviteCodes`.
9. **ID Poisoning**: Membuat dokumen dengan ID panjang > 128 karakter atau mengandung karakter terlarang (`../`, spasi).
10. **String Oversize / DoW Attack**: Mengisi `nama` pada `userProfiles` dengan string > 100 karakter atau `pertanyaan` > 3000 karakter.
11. **Timestamp Forgery**: Mengirim `createdAt` mundur/maju selain `request.time`.
12. **Non-Admin Content Mutation**: Pengguna dengan `role: 'user'` mencoba menulis/menghapus dokumen di `questions` atau `tryOutPackages`.
