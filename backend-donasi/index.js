const express = require("express");
const cors = require("cors");
require("dotenv").config();

const apiRoutes = require("./src/routes/api");
const { getUploadsDir } = require("./src/uploadPaths");

const app = express();

const { corsOptions, securityHeaders, errorHandler } = require('./src/security');
const { inspectConfiguration } = require('./src/config');
app.disable('x-powered-by');
if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
app.use(securityHeaders);
app.use(cors(corsOptions()));

app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true, limit: "15mb" }));
app.use((req, res, next) => {
  if (req.body == null) req.body = {};
  if (typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ message: 'Body permintaan harus berupa objek.' });
  next();
});

// Bukti pembayaran berisi data transaksi pribadi dan hanya dilayani lewat API berizin.
app.use("/uploads/bukti", (_req, res) => res.status(403).json({ message: "Bukti pembayaran memerlukan akses akun." }));
// Gambar publik lainnya tetap tersedia.
app.use("/uploads", express.static(getUploadsDir()));

// Schema migrations and account provisioning are explicit operator actions.

// Hubungkan Rute API
app.use("/api", apiRoutes);

app.get("/", (req, res) => {
  res.json({
    message: "API Sistem Donasi Yayasan Siap Digunakan!",
  });
});

app.use((_req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan.' }));
app.use(errorHandler);

const PORT = process.env.PORT || 3000;

async function start() {
  const { errors, warnings } = inspectConfiguration();
  if (errors.length) throw new Error(errors.join(' '));
  warnings.forEach(message => console.warn(message));
  await require('./src/db').$connect();
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server berjalan di http://0.0.0.0:${PORT}`);
  });
}

if (require.main === module) start().catch(async (error) => {
  console.error("Server tidak dapat dimulai. Periksa konfigurasi dan koneksi database.");
  await require("./src/db").$disconnect();
  process.exitCode = 1;
});

module.exports = app;
