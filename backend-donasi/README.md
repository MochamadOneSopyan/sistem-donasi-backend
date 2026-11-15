# Backend Sistem Donasi Yayasan

Express 5, Node.js 22, Prisma 5/MySQL, bcryptjs/JWT HS256. Aktif: autentikasi/profil, program Cloudinary, donasi dan bukti privat, verifikasi manual, pengajuan/penyaluran bantuan, user management serta PDF/Excel.

## Menjalankan

Salin .env.example menjadi .env dan isi secara lokal. DATABASE_URL MySQL, JWT_SECRET acak minimal 32 karakter, CLIENT_URL, serta volume UPLOADS_DIR diperlukan sesuai lingkungan. Resend HTTPS API (Railway Hobby) atau SMTP untuk pemulihan password; Cloudinary untuk gambar program. Produksi wajib HTTPS dan NODE_ENV=production.

```sh
npm ci
npm run check:readiness -- --database
npm test
npm run dev
```

Produksi menjalankan `npm start` setelah semua prasyarat deployment terpenuhi. postinstall hanya generate Prisma Client. Startup memvalidasi konfigurasi dan koneksi; tidak mengubah schema atau seed akun. Ekspor Express app untuk test tidak membuka port otomatis.

**Jangan menjalankan migrasi historis RBAC atau db push pada database existing tanpa review.** Riwayat migrasi memuat DELETE akun legacy. Database lokal belum memiliki histori Prisma Migrate dan seluruh FK; siapkan backup dan rekonsiliasi pada staging terlebih dahulu.

## RBAC dan login

13 nilai Role tetap dipertahankan. Role dalam kelompok yang sama mendapat permission identik: Ketua/Pengawas/Pembina; Sekretaris/Bendahara; seluruh bidang/Humas/Informatika. Hanya ADMIN_SISTEM mengelola akun/role. Donatur dan pemohon mengakses record sendiri. Role terkini dibaca dari database pada setiap request; 401 untuk identitas tidak valid, 403 untuk izin/ownership ditolak.

JWT baru terikat fingerprint hash password. Token lama tanpa fingerprint tetap berlaku sampai expired. Logout frontend menghapus sesi lokal; tidak tersedia session store/denylist persisten. Tidak mengklaim gateway pembayaran otomatis tersedia.

## Operator

- `npm run check:readiness`: hasil validasi tanpa menampilkan nilai secret.
- `npm run check:readiness -- --database`: SELECT/metadata/aggregate orphan saja; tidak mengubah data.
- `node scripts/createAdmin.js`: bootstrap eksplisit dari ADMIN_EMAIL/ADMIN_NAME/ADMIN_INITIAL_PASSWORD, tidak menimpa akun existing. Tidak dijalankan dalam finalisasi ini.
- `npm run seed:roles`: provisioning eksplisit; bukan kebutuhan startup. Tidak dipakai untuk upgrade database produksi.

## Batas rilis

Belum siap go-live tanpa verifikasi staging: konfigurasi email, HTTPS dan volume upload persisten harus tersedia; periksa kelengkapan foreign key, baseline migrasi dan kapitalisasi tabel MySQL target. Pembayaran, pengiriman email dan Cloudinary nyata belum diuji. Penyaluran belum memiliki idempotensi persisten lintas retry. Dependency UUID milik ExcelJS dikunci melalui override ke 11.1.1; kompatibilitas ekspor Excel diuji. Audit produksi terakhir tidak menemukan advisori; ulangi npm audit sebelum rilis berikutnya.

Pengujian: npm test menjalankan unit/controller dan HTTP test dengan database mock. Tidak menggunakan database pengguna sebagai target tulis. File laporan, screenshot dan daftar akun dari workspace tidak disertakan dalam rilis kode ini.

## Pemeriksaan rilis produksi

Panduan operator dan acceptance: [deployment/RAILWAY_PRODUCTION.md](deployment/RAILWAY_PRODUCTION.md).
Template Variables: [deployment/railway.env.example](deployment/railway.env.example).

`npm run check:production` memeriksa konfigurasi produksi, database dan akses folder upload dalam mode ketat. Warning menghasilkan exit code 1; hasil tidak membuktikan pengiriman email, persistence setelah redeploy, backup atau status DNS domain. Pemeriksaan tidak memodifikasi database atau mengirim email.
