const express = require("express");
const router = express.Router();

const authController = require("../controllers/authController");
const programController = require("../controllers/programController");
const donasiController = require("../controllers/donasiController");
const adminController = require("../controllers/adminController");
const { authenticateToken, optionalAuthenticate, authorize } = require("../middleware/authMiddleware");
const { rateLimit } = require("../security");
const loginLimit = rateLimit({ limit: 30 });
const recoveryLimit = rateLimit({ limit: 5 });
const registrationLimit = rateLimit({ limit: 10 });
const donationLimit = rateLimit({ limit: 30 });
const programImageUpload = require("../middleware/programImageUpload");
const blockDemoDonations = (_req, res, next) => {
  if (process.env.DEMO_MODE === "true") {
    return res.status(503).json({ message: "Donasi belum dibuka pada situs demo." });
  }
  next();
};

// --- ROUTES AUTENTIKASI ---
router.post("/auth/register", registrationLimit, authController.register);
router.post("/auth/login", loginLimit, authController.login);
router.post("/auth/forgot-password", recoveryLimit, authController.forgotPassword);
router.post("/auth/reset-password", recoveryLimit, authController.resetPasswordWithToken);

// --- ROUTES PROFIL PENGGUNA (Login Wajib) ---
router.get("/profil", authenticateToken, adminController.getProfilSendiri);
router.put("/profil", authenticateToken, adminController.updateProfilSendiri);
router.put("/profil/ganti-password", authenticateToken, adminController.gantiPasswordSendiri);
router.put("/profil/foto", authenticateToken, adminController.uploadFotoProfil);
router.delete("/profil/foto", authenticateToken, adminController.hapusFotoProfil);

// --- ROUTES PROGRAM DONASI ---
router.get("/program", optionalAuthenticate, programController.getAllProgram);
router.post("/program", authenticateToken, authorize("program.create"), programImageUpload, programController.createProgram);
router.put("/program/:id", authenticateToken, authorize("program.update"), programImageUpload, programController.updateProgram);
router.delete("/program/:id", authenticateToken, authorize("program.delete"), programController.deleteProgram);

// --- ROUTES DONASI ---
router.post("/donasi", blockDemoDonations, donationLimit, optionalAuthenticate, donasiController.createDonasi);
router.put("/donasi/:id/bukti", optionalAuthenticate, donasiController.uploadBuktiDonasi);
router.get("/donasi/:id/bukti", authenticateToken, donasiController.getBuktiDonasi);
router.delete("/donasi/:id/bukti", authenticateToken, authorize("donation.proof.manage"), donasiController.deleteBuktiDonasi);
router.get("/donasi/saya", authenticateToken, authorize("donation.view"), donasiController.getRiwayatDonatur);
router.get("/donasi/transparansi", donasiController.getLaporanTransparansi);

// Admin verifikasi donasi (FIX BUG: saldo hanya bertambah setelah diverifikasi)
router.put("/donasi/:id/verifikasi", authenticateToken, authorize("donation.verify"), donasiController.verifikasiDonasi);

// --- ROUTES PENYALURAN ---
router.post("/penyaluran", authenticateToken, authorize("assistance.distribute"), donasiController.createPenyaluran);
router.get("/penyaluran/saya", authenticateToken, authorize("assistance.received.view"), donasiController.getPenyaluranSaya);

// --- ROUTES PENGAJUAN BANTUAN ---
// Penerima: buat & lihat pengajuan milik sendiri
router.post("/pengajuan", authenticateToken, authorize("assistance.create"), adminController.buatPengajuan);
router.get("/pengajuan/saya", authenticateToken, authorize("assistance.view"), adminController.getPengajuanSaya);
router.patch("/pengajuan/:id/batalkan", authenticateToken, authorize("assistance.cancel"), adminController.batalkanPengajuan);

// Admin: lihat semua & verifikasi pengajuan
router.get("/admin/pengajuan", authenticateToken, authorize("recipient.view"), authorize("assistance.view"), adminController.getAllPengajuan);
router.put("/admin/pengajuan/:id/verifikasi", authenticateToken, authorize("assistance.decide"), adminController.verifikasiPengajuan);

// --- ROUTES MANAJEMEN USER & PENGURUS (KHUSUS ADMIN SISTEM) ---
router.get("/admin/pengurus", authenticateToken, authorize("user.view"), adminController.getDaftarPengurus);
router.post("/admin/pengurus", authenticateToken, authorize("user.create"), adminController.tambahPengurus);
router.put("/admin/pengurus/:id/reset-password", authenticateToken, authorize("user.password.reset"), adminController.resetPasswordPengurus);
router.get("/admin/summary-keuangan", authenticateToken, authorize("summary.view"), adminController.getSummaryKeuangan);

// Manajemen penerima, donatur, dan donasi
router.get("/admin/penerima", authenticateToken, authorize("recipient.view"), adminController.getDaftarPenerima);
router.get("/admin/donatur", authenticateToken, authorize("donor.view"), adminController.getDaftarDonatur);
router.get("/admin/donasi", authenticateToken, authorize("summary.view"), authorize("donation.view"), donasiController.getAllDonasi);
router.get("/admin/penerima-pending", authenticateToken, authorize("recipient.view"), adminController.getPenerimaBantuanPending);
router.put("/admin/verifikasi-penerima/:id", authenticateToken, authorize("assistance.verify"), adminController.verifikasiPenerimaBantuan);
router.put("/admin/user/:id", authenticateToken, authorize("user.update"), adminController.updateUser);
router.delete("/admin/user/:id", authenticateToken, authorize("user.delete"), adminController.hapusUser);

// --- ROUTES EXPORT LAPORAN ---
router.get("/laporan/pdf", authenticateToken, authorize("report.export"), donasiController.exportPDF);
router.get("/laporan/excel", authenticateToken, authorize("report.export"), donasiController.exportExcel);

// --- ROUTE HEALTH CHECK DATABASE ---
router.get("/health/db", async (req, res) => {
  try {
    const prisma = require("../db.js");
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (err) {
    res.status(500).json({ status: "error", message: "Database tidak tersedia." });
  }
});

module.exports = router;
