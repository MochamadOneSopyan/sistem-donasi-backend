const prisma = require("../db");
const PDFDocument = require("pdfkit");
const ExcelJS = require("exceljs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const { saveImage, removeImage } = require("../services/imageData");
const { positiveInteger, text } = require("../validation");
const path = require("path");
const { getUploadsDir, getUploadFilePath } = require("../uploadPaths");
const { getSixMonthStart, summarizeSixMonths } = require("../utils/donationTrend");
const { can } = require("../roles");

const donationInclude = {
  donatur: { select: { id: true, nama: true, email: true } },
  program: { select: { id: true, judul: true } },
};

function proofTokenFor(donationId) {
  return jwt.sign({ purpose: "donation-proof", donationId }, process.env.JWT_SECRET, { expiresIn: "24h" });
}

function donationResponse(res, donation, statusCode = 201) {
  return res.status(statusCode).json({
    message: statusCode === 200 ? "Permintaan donasi ini sudah tercatat." : "Donasi berhasil dicatat! Menunggu verifikasi dari pengurus yayasan.",
    data: donation,
    proofToken: proofTokenFor(donation.id),
  });
}

// Account identity is resolved by middleware; proof capabilities authorize anonymous records only.
function ownsDonation(req, donation) {
  return donation.donaturId != null && req.user?.id === donation.donaturId && can(req.user.role, "donation.view");
}
function hasAnonymousProof(req, donation) {
  if (donation.donaturId != null) return false;
  try {
    const proof = jwt.verify(req.headers?.["x-donation-proof-token"], process.env.JWT_SECRET, { algorithms: ["HS256"] });
    return proof.purpose === "donation-proof" && proof.donationId === donation.id;
  } catch { return false; }
}
function replayDonation(req, res, donation) {
  if (!ownsDonation(req, donation) && !hasAnonymousProof(req, donation)) {
    return res.status(req.user ? 403 : 401).json({ message: "Bukti kepemilikan transaksi diperlukan." });
  }
  return donationResponse(res, donation, 200);
}

const simpanFileBukti = dataUrl => saveImage(dataUrl, 'bukti', 'bukti', 10 * 1024 * 1024);

// ==========================================
// MODUL DONATUR
// ==========================================

// 1. Donatur Mengirim Donasi Online (Publik & Terdaftar)
// BUG FIX: Donasi disimpan dengan status PENDING dulu.
// Saldo program HANYA bertambah saat admin verifikasi donasi menjadi BERHASIL.
exports.createDonasi = async (req, res) => {
  let savedProof;
  try {
    if (req.user && !can(req.user.role, "donation.create")) return res.status(403).json({ message: "Role Anda tidak dapat membuat donasi." });
    const { programId, jumlah, metodePembayaran, requestId } = req.body;
    const validProgramId = positiveInteger(programId, "Program");
    const validAmount = positiveInteger(jumlah, "Nominal donasi");
    if (metodePembayaran !== undefined && !["QRIS", "TRANSFER_BANK"].includes(metodePembayaran)) return res.status(400).json({ message: "Metode pembayaran tidak valid." });

    if (!Number.isSafeInteger(validProgramId) || validProgramId <= 0 || !Number.isSafeInteger(validAmount) || validAmount < 10000 || validAmount > 1000000000) {
      return res
        .status(400)
        .json({ message: "Program dan nominal donasi bulat antara Rp 10.000 dan Rp 1.000.000.000 wajib diisi." });
    }
    if (requestId !== undefined && (typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) {
      return res.status(400).json({ message: "ID permintaan donasi tidak valid." });
    }
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({ message: "Konfigurasi server belum siap untuk menerima donasi." });
    }

    if (requestId) {
      const existing = await prisma.donasi.findUnique({ where: { requestId }, include: donationInclude });
      if (existing) {
        if (existing.programId !== validProgramId || Number(existing.jumlah) !== validAmount) {
          return res.status(409).json({ message: "ID permintaan sudah digunakan untuk donasi berbeda." });
        }
        return replayDonation(req, res, existing);
      }
    }

    const payloadDonasi = {
      programId: validProgramId,
      jumlah: validAmount,
      metodePembayaran: metodePembayaran || "QRIS",
      status: "PENDING",
      ...(requestId ? { requestId } : {}),
    };

    if (req.user) payloadDonasi.donaturId = req.user.id;

    if (req.body.buktiPembayaran) {
      const savedPath = await simpanFileBukti(req.body.buktiPembayaran);
      savedProof = savedPath;
      if (savedPath) {
        payloadDonasi.buktiPembayaran = savedPath;
      }
    }

    const donasi = await prisma.$transaction(async tx => {
      const programs = await tx.$queryRaw`SELECT id FROM \`programdonasi\` WHERE id = ${validProgramId} FOR UPDATE`;
      if (!programs.length) throw Object.assign(new Error('Program donasi tidak ditemukan.'), { status: 404 });
      return tx.donasi.create({ data: payloadDonasi, include: donationInclude });
    });

    return donationResponse(res, donasi);
  } catch (error) {
    await removeImage(savedProof, "bukti");
    if ([400, 404].includes(error.status)) return res.status(error.status).json({ message: error.message });
    if (error.code === "P2003") return res.status(400).json({ message: "Program donasi tidak ditemukan." });
    if (error.code === "P2002" && req.body?.requestId) {
      const existing = await prisma.donasi.findUnique({ where: { requestId: req.body.requestId }, include: donationInclude });
      if (existing && existing.programId === Number(req.body.programId) && Number(existing.jumlah) === Number(req.body.jumlah)) {
        return replayDonation(req, res, existing);
      }
      return res.status(409).json({ message: "ID permintaan sudah digunakan untuk donasi berbeda." });
    }
    console.error("Error createDonasi:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 1b. Donatur / Admin Mengunggah Bukti Pembayaran untuk Donasi yang Sudah Ada
exports.uploadBuktiDonasi = async (req, res) => {
  let savedProof;
  try {
    const id = Number(req.params.id);
    const { buktiPembayaran } = req.body;

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID donasi tidak valid." });
    }

    if (!buktiPembayaran) {
      return res
        .status(400)
        .json({ message: "Data bukti pembayaran wajib diisi." });
    }

    const donasi = await prisma.donasi.findUnique({
      where: { id },
    });

    if (!donasi) {
      return res.status(404).json({ message: "Data donasi tidak ditemukan." });
    }

    const isAdmin = can(req.user?.role, "donation.proof.manage");
    const authorized = isAdmin || (ownsDonation(req, donasi) && can(req.user.role, "donation.proof.upload")) || hasAnonymousProof(req, donasi);
    if (!authorized) return res.status(req.user ? 403 : 401).json({ message: "Anda tidak memiliki akses untuk mengunggah bukti donasi ini." });
    if (donasi.status !== "PENDING" && !isAdmin) {
      return res.status(409).json({ message: "Bukti donasi yang sudah diverifikasi tidak dapat diubah." });
    }

    const savedPath = await simpanFileBukti(buktiPembayaran);
    savedProof = savedPath;
    if (!savedPath) {
      return res
        .status(400)
        .json({ message: "Gagal memproses file gambar bukti pembayaran." });
    }

    const changed = await prisma.donasi.updateMany({
      where: { id, ...(isAdmin ? {} : { status: "PENDING" }) },
      data: { buktiPembayaran: savedPath },
    });
    if (changed.count !== 1) {
      await removeImage(savedProof, 'bukti');
      return res.status(409).json({ message: "Donasi sudah diproses; bukti tidak dapat diubah." });
    }
    savedProof = null; // The new file is now referenced by a committed record.
    await removeImage(donasi.buktiPembayaran, 'bukti');
    const updated = await prisma.donasi.findUnique({ where: { id }, include: donationInclude });

    res.status(200).json({
      message: "Bukti pembayaran berhasil disimpan ke database yayasan!",
      data: updated,
    });
  } catch (error) {
    await removeImage(savedProof, "bukti");
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error("Error uploadBuktiDonasi:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

exports.getBuktiDonasi = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: "ID donasi tidak valid." });
    const donation = await prisma.donasi.findUnique({ where: { id }, select: { donaturId: true, buktiPembayaran: true } });
    if (!donation) return res.status(404).json({ message: "Donasi tidak ditemukan." });
    if (!(can(req.user.role, "summary.view") && can(req.user.role, "donation.view")) && !ownsDonation(req, donation)) {
      return res.status(403).json({ message: "Anda tidak memiliki akses ke bukti ini." });
    }
    const file = donation.buktiPembayaran;
    if (!file || !/^\/uploads\/bukti\/bukti-[a-zA-Z0-9._-]+\.(jpg|png|webp)$/.test(file)) {
      return res.status(404).json({ message: "Bukti pembayaran tidak tersedia." });
    }
    res.set("Cache-Control", "private, no-store");
    return res.sendFile(getUploadFilePath("bukti", path.basename(file)));
  } catch (error) {
    console.error("Error getBuktiDonasi:", error);
    return res.status(500).json({ message: "Gagal memuat bukti pembayaran." });
  }
};

exports.deleteBuktiDonasi = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: "ID donasi tidak valid." });
    const donation = await prisma.donasi.findUnique({ where: { id }, select: { buktiPembayaran: true } });
    if (!donation) return res.status(404).json({ message: "Donasi tidak ditemukan." });
    await prisma.donasi.update({ where: { id }, data: { buktiPembayaran: null } });
    const file = donation.buktiPembayaran;
    if (file && /^\/uploads\/bukti\/bukti-[a-zA-Z0-9._-]+\.(jpg|png|webp)$/.test(file)) {
      fs.promises.unlink(getUploadFilePath("bukti", path.basename(file))).catch((error) => {
        if (error.code !== "ENOENT") console.error("Gagal menghapus berkas bukti:", error);
      });
    }
    return res.status(200).json({ message: "Bukti pembayaran berhasil dihapus." });
  } catch (error) {
    console.error("Error deleteBuktiDonasi:", error);
    return res.status(500).json({ message: "Gagal menghapus bukti pembayaran." });
  }
};

// 2. Admin Verifikasi Donasi (BERHASIL / GAGAL)
// Saldo program hanya bertambah saat admin set status BERHASIL
exports.verifikasiDonasi = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID donasi tidak valid." });
    }

    if (!["BERHASIL", "GAGAL"].includes(status)) {
      return res.status(400).json({
        message: "Status tidak valid! Harus 'BERHASIL' atau 'GAGAL'.",
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.donasi.updateMany({ where: { id, status: "PENDING" }, data: { status } });
      if (changed.count !== 1) return null;
      const donation = await tx.donasi.findUnique({
        where: { id },
        include: { program: { select: { id: true, judul: true } }, donatur: { select: { id: true, nama: true } } },
      });
      if (status === "BERHASIL") {
        await tx.programDonasi.update({
          where: { id: donation.programId },
          data: { terkumpul: { increment: donation.jumlah } },
        });
      }
      return donation;
    });

    if (!updated) {
      const existing = await prisma.donasi.findUnique({ where: { id }, select: { status: true } });
      return res.status(existing ? 409 : 404).json({
        message: existing ? `Donasi sudah diproses sebelumnya dengan status: ${existing.status}` : "Data donasi tidak ditemukan.",
      });
    }

    res.status(200).json({
      message: `Donasi berhasil diverifikasi sebagai ${status}!`,
      data: updated,
    });
  } catch (error) {
    console.error("Error verifikasiDonasi:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 3. Ambil Riwayat Donasi Pribadi Donatur Login
exports.getRiwayatDonatur = async (req, res) => {
  try {
    const donaturId = req.user.id;

    const riwayat = await prisma.donasi.findMany({
      where: { donaturId },
      include: {
        program: {
          select: { judul: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ data: riwayat });
  } catch (error) {
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 4. Rekap Transparansi Dana (Publik / Donatur / Masyarakat)
exports.getLaporanTransparansi = async (req, res) => {
  try {
    const reportTime = new Date();
    const totalDonasi = await prisma.donasi.aggregate({
      where: { status: "BERHASIL" },
      _sum: { jumlah: true },
      _count: { id: true },
    });

    const totalPenyaluran = await prisma.penyaluranBantuan.aggregate({
      _sum: { jumlahBantuan: true },
      _count: { id: true },
    });

    const totalTerhimpun = totalDonasi._sum.jumlah || 0;
    const totalTersalurkan = totalPenyaluran._sum.jumlahBantuan || 0;
    const sisaSaldo = totalTerhimpun - totalTersalurkan;

    // Hanya transaksi yang sudah diverifikasi; bulan mengikuti waktu Jakarta.
    const firstMonth = getSixMonthStart(reportTime);
    const [donasiEnamBulan, penyaluranEnamBulan] = await Promise.all([
      prisma.donasi.findMany({
        where: { status: "BERHASIL", createdAt: { gte: firstMonth, lte: reportTime } },
        select: { jumlah: true, createdAt: true },
      }),
      prisma.penyaluranBantuan.findMany({
        where: { tanggalSalur: { gte: firstMonth, lte: reportTime } },
        select: { jumlahBantuan: true, tanggalSalur: true },
      }),
    ]);
    const trenDonasi = summarizeSixMonths(donasiEnamBulan, reportTime, penyaluranEnamBulan);

    // Ambil daftar penyaluran terbaru untuk transparansi publik
    const penyaluranTerbaru = await prisma.penyaluranBantuan.findMany({
      take: 8,
      orderBy: { tanggalSalur: "desc" },
      select: {
        id: true,
        jumlahBantuan: true,
        tanggalSalur: true,
        program: { select: { id: true, judul: true } },
      },
    });

    // Ambil program dengan kalkulasi dana tersalurkan
    const programs = await prisma.programDonasi.findMany({
      include: {
        donasi: {
          where: { status: "BERHASIL" },
          select: { jumlah: true },
        },
        penyaluranBantuan: {
          select: { jumlahBantuan: true, tanggalSalur: true },
        },
      },
      orderBy: { id: "asc" },
    });

    const programRealisasi = programs.map((p) => {
      const terkumpul = p.donasi.reduce(
        (a, b) => a + Number(b.jumlah || 0),
        0,
      );
      const tersalurkan = p.penyaluranBantuan.reduce(
        (a, b) => a + Number(b.jumlahBantuan || 0),
        0,
      );
      return {
        id: p.id,
        judul: p.judul,
        deskripsi: p.deskripsi,
        imageUrl: p.imageUrl,
        targetDana: p.targetDana,
        terkumpul,
        tersalurkan,
        persenTersalurkan:
          terkumpul > 0
            ? Math.min(100, Math.round((tersalurkan / terkumpul) * 100))
            : 0,
        jumlahPenyaluran: p.penyaluranBantuan.length,
      };
    });

    res.status(200).json({
      success: true,
      data: {
        totalTerhimpun,
        totalTersalurkan,
        sisaSaldo,
        totalTransaksiBerhasil: totalDonasi._count.id || 0,
        totalPenyaluranCount: totalPenyaluran._count.id || 0,
        laporanDibuatPada: reportTime.toISOString(),
        trenDonasi,
        penyaluranTerbaru,
        programRealisasi,
      },
      // Backward compatibility jika ada kode lama yang membaca root
      totalTerhimpun,
      totalTersalurkan,
    });
  } catch (error) {
    console.error("Error getLaporanTransparansi:", error);
    res.status(500).json({ success: false, error: "Operasi gagal diproses." });
  }
};

// ==========================================
// MODUL PENGURUS (ADMIN) & REPORTING
// ==========================================

// 5. Pengurus Menyalurkan Bantuan ke Penerima
exports.createPenyaluran = async (req, res) => {
  try {
    const { programId, penerimaId, jumlah, jumlahBantuan, keterangan } = req.body;
    const validProgramId = positiveInteger(programId, 'Program');
    const validPenerimaId = positiveInteger(penerimaId, 'Penerima');
    const nominalBantuan = positiveInteger(jumlahBantuan ?? jumlah, 'Jumlah bantuan');
    const description = keterangan === undefined ? 'Penyaluran Bantuan' : text(keterangan, 'Keterangan', 191);
    // penerimaId is the profile PK used by the form, never an ambiguous userId.
    const penyaluran = await prisma.$transaction(async tx => {
      const programs = await tx.$queryRaw`SELECT id FROM \`programdonasi\` WHERE id = ${validProgramId} FOR UPDATE`;
      if (!programs.length) throw Object.assign(new Error('Program tidak ditemukan.'), { status: 404 });
      const recipients = await tx.$queryRaw`SELECT id, status FROM \`penerimabantuan\` WHERE id = ${validPenerimaId} FOR UPDATE`;
      if (!recipients.length) throw Object.assign(new Error('Penerima tidak ditemukan.'), { status: 404 });
      if (recipients[0].status !== 'DISETUJUI') throw Object.assign(new Error('Akun penerima belum disetujui.'), { status: 409 });
      const program = await tx.programDonasi.findUnique({ where: { id: validProgramId }, select: { id: true } });
      if (!program) throw Object.assign(new Error('Program tidak ditemukan.'), { status: 404 });
      return tx.penyaluranBantuan.create({ data: { programId: validProgramId, penerimaId: validPenerimaId, jumlahBantuan: nominalBantuan, keterangan: description } });
    });

    res.status(201).json({
      message: "Penyaluran bantuan berhasil dicatat!",
      data: penyaluran,
    });
  } catch (error) {
    if ([400, 404, 409].includes(error.status)) return res.status(error.status).json({ message: error.message });
    console.error("Error createPenyaluran:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 5b. Ambil Riwayat Penyaluran Pribadi Penerima Bantuan
exports.getPenyaluranSaya = async (req, res) => {
  try {
    const userId = req.user.id;
    const profilPenerima = await prisma.penerimaBantuan.findFirst({
      where: { userId },
    });

    if (!profilPenerima) {
      return res.status(200).json({ data: [] });
    }

    const riwayat = await prisma.penyaluranBantuan.findMany({
      where: { penerimaId: profilPenerima.id },
      include: {
        program: {
          select: { id: true, judul: true },
        },
      },
      orderBy: { tanggalSalur: "desc" },
    });

    res.status(200).json({ data: riwayat });
  } catch (error) {
    console.error("Error getPenyaluranSaya:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 6. Export Laporan Program ke PDF
exports.exportPDF = async (req, res) => {
  try {
    const penyaluranList = await prisma.penyaluranBantuan.findMany({
      include: {
        program: { select: { judul: true } },
        penerima: { select: { user: { select: { nama: true } } } },
      },
      orderBy: { id: "desc" },
    });

    const doc = new PDFDocument({ margin: 30 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=laporan-penyaluran.pdf",
    );

    doc.pipe(res);

    doc
      .fontSize(16)
      .text("LAPORAN PENYALURAN BANTUAN YAYASAN MULIA KARYA BERSAMA", {
        align: "center",
      });
    doc.moveDown();
    doc
      .fontSize(10)
      .text(`Tanggal Cetak: ${new Date().toLocaleDateString("id-ID")}`);
    doc.moveDown();

    if (penyaluranList.length === 0) {
      doc.fontSize(10).text("Belum ada data penyaluran bantuan.");
    } else {
      penyaluranList.forEach((item, index) => {
        const namaProgram = item.program?.judul || "Program Donasi";
        const namaPenerima = item.penerima?.user?.nama || "Penerima Bantuan";
        const nominal = (item.jumlahBantuan || 0).toLocaleString("id-ID");

        doc
          .fontSize(10)
          .text(
            `${index + 1}. Program: ${namaProgram} | Penerima: ${namaPenerima} | Bantuan: Rp ${nominal}`,
          );
      });
    }

    doc.end();
  } catch (error) {
    console.error("Error exportPDF:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 7. Export Laporan ke Excel
exports.exportExcel = async (req, res) => {
  try {
    const penyaluranList = await prisma.penyaluranBantuan.findMany({
      include: {
        program: { select: { judul: true } },
        penerima: { select: { user: { select: { nama: true } } } },
      },
      orderBy: { id: "desc" },
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Penyaluran Bantuan");

    worksheet.columns = [
      { header: "No", key: "no", width: 5 },
      { header: "Nama Program", key: "program", width: 25 },
      { header: "Nama Penerima", key: "penerima", width: 20 },
      { header: "Jumlah Bantuan (Rp)", key: "jumlah", width: 20 },
      { header: "Keterangan", key: "keterangan", width: 30 },
      { header: "Tanggal Salur", key: "tanggal", width: 15 },
    ];

    penyaluranList.forEach((item, index) => {
      const tgl = item.tanggalSalur || item.createdAt || new Date();
      const formattedDate = new Date(tgl).toISOString().split("T")[0];

      worksheet.addRow({
        no: index + 1,
        program: item.program?.judul || "-",
        penerima: item.penerima?.user?.nama || "-",
        jumlah: item.jumlahBantuan || 0,
        keterangan: item.keterangan || "-",
        tanggal: formattedDate,
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=laporan-penyaluran.xlsx",
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Error exportExcel:", error);
    res.status(500).json({ error: "Operasi gagal diproses." });
  }
};

// 8. Ambil Semua Transaksi Donasi Masuk (Khusus Admin)
exports.getAllDonasi = async (req, res) => {
  try {
    const listDonasi = await prisma.donasi.findMany({
      include: {
        donatur: {
          select: {
            id: true,
            nama: true,
            email: true,
            role: true,
          },
        },
        program: {
          select: {
            id: true,
            judul: true,
            targetDana: true,
            terkumpul: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({
      success: true,
      data: listDonasi,
    });
  } catch (error) {
    console.error("Error getAllDonasi:", error);
    res.status(500).json({ success: false, error: "Operasi gagal diproses." });
  }
};
