# Status kesiapan — 15 November 2026

**Kode diperbaiki dan diperiksa lokal; layanan produksi belum diverifikasi end-to-end.** Tidak ada push, deployment, rotasi secret, migrasi, seed, atau transaksi nyata yang dijalankan.

## Perubahan kesiapan

- Backend menyediakan `npm run check:production`: konfigurasi produksi, metadata database dan akses folder upload, warning menyebabkan exit code 1.
- Frontend menyediakan `npm run check:production`: menolak URL localhost/non-HTTPS, mode demo, dan nama variabel rahasia VITE_.
- URL frontend harus origin; format pengirim/Reply-To dan konfigurasi SMTP/Resend diperiksa sebelum startup.
- Log gagal reset tidak lagi mencetak objek exception yang dapat mengandung URL/token reset.
- Folder upload diperiksa read-only, termasuk batas volume Railway dan symlink keluar volume; pemeriksaan akses tidak membuktikan persistensi setelah redeploy.
- UUID pada rantai ExcelJS diperbarui ke 11.1.1 melalui override terbatas; round-trip Excel dengan conditional formatting diuji.
- Template Variables dan runbook: [RAILWAY_PRODUCTION.md](RAILWAY_PRODUCTION.md), [railway.env.example](railway.env.example).

## Bukti pemeriksaan

- Backend: seluruh 60 pengujian lulus, termasuk HTTP/RBAC dengan database tiruan, pemulihan password, log aman, folder upload, konfigurasi dan kompatibilitas Excel.
- Frontend: 120 pengujian lulus, ESLint dan build lulus.
- Audit npm dependency produksi: backend 0 dan frontend 0 advisori pada pemeriksaan ini. Ini tidak membuktikan aplikasi bebas semua celah.
- Pemeriksaan konfigurasi frontend lokal ditolak untuk produksi; contoh nilai HTTPS produksi lolos. Tidak mengubah .env lokal.
- Kedua salinan source frontend identik di luar file pengujian.
- Database lokal: koneksi berhasil, kolom dan role wajib lengkap, seluruh enam hitungan orphan nol. Hanya 1 foreign key aktual, histori migrasi belum ada, serta kapitalisasi tabel berbeda pada beberapa tabel.
- Folder upload lokal belum dikonfigurasi melalui UPLOADS_DIR, konfigurasi email lokal belum lengkap. Laporan lokal tidak menggambarkan Variables Railway.

## Yang harus diverifikasi pada akun produksi

1. Resend: status domain Verified sesuai domain EMAIL_FROM, API key aktif, email diterima, reset dan login berhasil, token tidak dapat dipakai ulang.
2. Railway: Start Command npm start, tanpa schema sync/seed otomatis dari pengaturan lama; healthcheck /api/health/db; volume terpasang dan file lama tetap tersedia.
3. Database produksi Linux: backup dan uji restore terisolasi, baseline migrasi, constraint/FK dan kapitalisasi tabel direkonsiliasi sebelum perubahan schema.
4. Rotasi secret yang pernah terekspos dilakukan di dashboard masing-masing layanan; nilai baru tidak disimpan dalam laporan ini.
5. Acceptance dengan akun uji: role/ownership, donasi/verifikasi manual, bantuan/penyaluran, laporan, upload dan persistence setelah redeploy.

Status rilis tetap **perlu verifikasi produksi**, sampai seluruh langkah tersebut dibuktikan. Pemeriksaan lokal tidak mengirim email, melakukan upload eksternal atau menguji pembayaran nyata.
