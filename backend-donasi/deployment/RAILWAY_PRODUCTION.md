# Persiapan produksi Railway

Status konfigurasi dan domain pada akun Railway/Resend tidak dapat dibuktikan hanya dengan pengujian lokal. Jangan menandai siap publik sampai uji penerimaan di bawah selesai.

## Backend

1. Root aplikasi: `backend-donasi` pada repository backend. Node.js 22. Install menggunakan lockfile (`npm ci`); postinstall hanya menghasilkan Prisma Client.
2. Start Command: `npm start`. Periksa dan hapus perintah otomatis `prisma db push`, `reset`, migrasi historis atau seed dari Start/Pre-deploy Command. Rekonsiliasi database existing merupakan tindakan terpisah setelah backup. Kode startup lokal tidak menjalankannya.
3. Healthcheck Path: `/api/health/db`. Endpoint menjalankan SELECT 1 dan mengembalikan hasil generik, tanpa kredensial.
4. Isi Variables dari `railway.env.example`, dengan nilai asli. `DATABASE_URL` menggunakan reference dari service MySQL yang benar; `CLIENT_URL` berupa origin HTTPS frontend, tanpa path `/api`. Tambahkan origin www di CORS_ORIGINS hanya jika frontend melayani domain tersebut.
5. Attach volume pada backend dengan mount `/data`, lalu `UPLOADS_DIR=/data`. Jangan mengubah lokasi unggahan yang sudah berisi file tanpa menyalin data lama. Bukti/avatar memakai subfolder lokal; foto program disimpan di Cloudinary.
6. Pertahankan satu replica untuk batas permintaan per proses dan penyimpanan lokal saat ini. Tentukan TRUST_PROXY_HOPS dari topologi proxy yang sudah dikonfirmasi; jangan sekadar mengaktifkan trust seluruh proxy.
7. Jalankan `npm run check:production` dari terminal runtime service Railway. Volume harus sudah terpasang. Jangan memakai pre-deploy untuk memeriksa volume karena Railway memasangnya ketika container berjalan.

Perintah tersebut tidak mengirim email, mengunggah foto, mengubah schema, membuat akun, atau mencetak nilai secret. Ia memeriksa konfigurasi, akses folder, metadata dan hitungan relasi database. Exit code nonzero berarti terdapat error atau warning yang perlu ditangani. Mode ketat sengaja tidak meluluskan database tanpa baseline/FK yang sudah direkonsiliasi.

## Resend

- Isi `RESEND_API_KEY`, `EMAIL_FROM`, dan `EMAIL_REPLY_TO=yayasanbina2025@gmail.com`.
- EMAIL_FROM memakai domain/subdomain yang statusnya Verified pada akun Resend yang sama dengan API key. Domain website terpasang belum membuktikan DNS email terverifikasi.
- Untuk sender `noreply@yayasanmuliakaryabersama.my.id`, domain yang diverifikasi harus cocok. Jika yang diverifikasi adalah `email.yayasanmuliakaryabersama.my.id`, gunakan `noreply@email.yayasanmuliakaryabersama.my.id`.
- `onboarding@resend.dev` hanya untuk pengujian terbatas. Railway Hobby menggunakan Resend HTTPS API, bukan SMTP.
- Format nilai field Railway: `Nama <email@domain>` tanpa kutip literal; Raw Editor menerima sintaks env sebagaimana contoh.
- Domain belum Verified akan tetap menolak pengiriman; checker lokal tidak memanggil Resend dan tidak membuktikan status domain atau keabsahan API key.

## Frontend

- Root: repository frontend utama (atau pilih salinan frontend-donasi, jangan mencampur root build).
- Isi `VITE_API_URL=https://DOMAIN_BACKEND/api`, `VITE_SITE_URL=https://yayasanmuliakaryabersama.my.id`, `VITE_DEMO_MODE=false` sebelum build.
- Jalankan `npm run check:production`, `npm test`, `npm run lint`, lalu `npm run build`.
- Untuk Railway frontend: `npm start` menyajikan dist dengan SPA fallback; PORT disediakan hosting. Netlify/Vercel memiliki konfigurasi fallback tersendiri pada repository.
- Jangan menaruh secret backend di variabel VITE_. Pastikan URL `/reset-password/...` dapat dibuka langsung.

## Sebelum membuka untuk publik

- [ ] Rotasi JWT_SECRET/Cloudinary secret yang pernah terekspos; JWT berubah membuat sesi lama perlu login ulang.
- [ ] Backup MySQL dan file upload; buktikan proses restore pada database terisolasi, bukan database produksi.
- [ ] Periksa database MySQL target Linux: kapitalisasi tabel sesuai schema, seluruh kolom/role/FK/unique constraint lengkap, baseline migrasi terdokumentasi. Jangan memperbaiki dengan db push/reset tanpa review.
- [ ] Kirim reset ke akun uji terdaftar, periksa Resend Logs, terima email, ganti password, login baru, dan pastikan token yang sama tidak dapat dipakai kembali.
- [ ] Upload foto program; cek foto tetap terlihat setelah redeploy. Uji bukti privat dari pemilik dan penolakan akses akun lain.
- [ ] Uji donasi pending, verifikasi satu kali, penyaluran, laporan serta pembatasan role dengan data uji terkendali. Pembayaran masih diverifikasi manual.
- [ ] Periksa healthcheck, error log, domain HTTPS dan rollback ke deployment sebelumnya.

Setelah rollback aplikasi, jangan mengembalikan database secara otomatis karena transaksi baru dapat hilang. Rekonsiliasi perubahan schema secara terpisah.

## Referensi

- Railway Variables: https://docs.railway.com/variables
- Railway Volumes (runtime, bukan build/pre-deploy): https://docs.railway.com/volumes
- Railway Start Command: https://docs.railway.com/deployments/start-command
- Railway SMTP/Hobby: https://docs.railway.com/networking/outbound-networking
- Resend domains: https://resend.com/docs/dashboard/domains/introduction
