const { positiveInteger, text, email: validateEmail } = require("../validation");
const prisma = require("../db");
const bcrypt = require("bcryptjs");
const { saveImage, removeImage } = require("../services/imageData");
const { ASSIGNABLE_STAFF_ROLES, STAFF_ROLES, isFullAccess, can, PERMISSION_ROLES } = require("../roles");

// 1. PENGURUS MEMBUAT AKUN PENGURUS BARU
exports.tambahPengurus = async (req, res) => {
  try {
    const { nama, email, password } = req.body;
    const role = req.body.role;
    if (!can(req.user?.role, "user.role.assign")) return res.status(403).json({ message: "Anda tidak dapat menetapkan role pengguna." });

    if (!ASSIGNABLE_STAFF_ROLES.includes(role)) {
      return res.status(400).json({ message: "Jabatan / role pengurus tidak valid." });
    }

    if (!nama || !email || typeof password !== "string" || password.length < 6) {
      return res
        .status(400)
        .json({ message: "Nama, email, dan password wajib diisi." });
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "Email sudah digunakan oleh pengguna lain!" });
    }

    try { text(nama, "Nama"); validateEmail(email); if (Buffer.byteLength(password) > 72) throw new Error("Password maksimal 72 byte."); } catch { return res.status(400).json({ message: "Data akun tidak valid." }); }
    const hashedPassword = await bcrypt.hash(password, 10);

    const newAdmin = await prisma.user.create({
      data: {
        nama,
        email,
        password: hashedPassword,
        role,
      },
    });

    res.status(201).json({
      message: "Akun pengurus baru berhasil dibuat!",
      data: {
        id: newAdmin.id,
        nama: newAdmin.nama,
        email: newAdmin.email,
        role: newAdmin.role,
      },
    });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Gagal membuat akun pengurus", error: "Operasi gagal diproses." });
  }
};

// 2. MENGAMBIL DAFTAR PENGURUS
exports.getDaftarPengurus = async (req, res) => {
  try {
    const pengurus = await prisma.user.findMany({
      where: { role: { in: STAFF_ROLES } },
      select: {
        id: true,
        nama: true,
        email: true,
        role: true,

        createdAt: true,

      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ data: pengurus });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Gagal mengambil data pengurus", error: "Operasi gagal diproses." });
  }
};

// 3. MENGAMBIL DAFTAR PENERIMA BANTUAN (SEMUA STATUS)
exports.getDaftarPenerima = async (req, res) => {
  try {
    const penerima = await prisma.user.findMany({
      where: { role: "PENERIMA_BANTUAN" },
      select: {
        id: true,
        nama: true,
        email: true,
        role: true,

        createdAt: true,

        penerimaBantuan: true,
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ data: penerima });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mengambil data penerima bantuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 4. MENGAMBIL DAFTAR DONATUR
exports.getDaftarDonatur = async (req, res) => {
  try {
    const donatur = await prisma.user.findMany({
      where: { role: "DONATUR" },
      select: {
        id: true,
        nama: true,
        email: true,
        role: true,

        createdAt: true,

      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ data: donatur });
  } catch (error) {
    res
      .status(500)
      .json({ message: "Gagal mengambil data donatur.", error: "Operasi gagal diproses." });
  }
};

// 5. MENGAMBIL DAFTAR PENERIMA BANTUAN PENDING (VERIFIKASI)
exports.getPenerimaBantuanPending = async (req, res) => {
  try {
    const listPending = await prisma.penerimaBantuan.findMany({
      where: {
        status: "VERIFIKASI",
      },
      include: {
        user: {
          select: {
            id: true,
            nama: true,
            email: true,
            createdAt: true,

          },
        },
      },
      orderBy: { id: "desc" },
    });

    res.json({ data: listPending });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mengambil daftar penerima bantuan pending.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 6. MEMVERIFIKASI (DISETUJUI / DITOLAK) PENERIMA BANTUAN
exports.verifikasiPenerimaBantuan = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!["DISETUJUI", "DITOLAK"].includes(status)) {
      return res.status(400).json({
        message: "Status tidak valid! Harus 'DISETUJUI' atau 'DITOLAK'.",
      });
    }

    const updatedProfil = await prisma.penerimaBantuan.update({
      where: { id: Number(id) },
      data: { status },
      include: { user: { select: { id: true, nama: true, email: true, role: true } } },
    });

    res.json({
      message: `Akun penerima bantuan ${updatedProfil.user.nama} berhasil di-update menjadi ${status}!`,
      data: updatedProfil,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal melakukan verifikasi penerima bantuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 7. RESET PASSWORD USER (Dapat digunakan untuk Pengurus, Donatur, & Penerima Bantuan)
exports.resetPasswordPengurus = async (req, res) => {
  try {
    const { id } = req.params;
    const { passwordBaru } = req.body;

    if (typeof passwordBaru !== "string" || passwordBaru.length < 6 || Buffer.byteLength(passwordBaru) > 72) {
      return res.status(400).json({
        message: "Password baru minimal 6 karakter.",
      });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: Number(id) },
    });

    if (!targetUser) {
      return res.status(404).json({
        message: "Pengguna tidak ditemukan.",
      });
    }

    const hashedPassword = await bcrypt.hash(passwordBaru, 10);

    await prisma.user.update({
      where: { id: Number(id) },
      data: { password: hashedPassword },
    });

    res.json({
      message: `Password untuk ${targetUser.nama} berhasil diperbarui!`,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mereset password pengguna.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 8. EDIT / UPDATE AKUN USER
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { nama, email, alamat, noHp, alasan, role } = req.body;
    let data;
    try { data = { ...(nama !== undefined ? { nama: text(nama, "Nama") } : {}), ...(email !== undefined ? { email: validateEmail(email) } : {}) }; } catch (error) { return res.status(400).json({ message: error.message }); }

    // Jabatan hanya boleh diganti untuk akun pengurus, dan hanya ke role pengurus yang valid.
    const target = role === undefined ? null : await prisma.user.findUnique({ where: { id: Number(id) }, select: { role: true } });
    if (role !== undefined && !target) return res.status(404).json({ message: "Pengguna tidak ditemukan." });
    if (target && role !== target.role) {
      if (!can(req.user?.role, "user.role.assign")) return res.status(403).json({ message: "Anda tidak dapat mengubah role pengguna." });
      if (!STAFF_ROLES.includes(target.role) || !ASSIGNABLE_STAFF_ROLES.includes(role)) {
        return res.status(400).json({ message: "Jabatan / role pengurus tidak valid." });
      }
      if (Number(id) === req.user?.id && isFullAccess(target.role) && !isFullAccess(role)) {
        return res.status(400).json({ message: "Anda tidak dapat menurunkan hak akses akun Anda sendiri." });
      }
      data.role = role;
    }

    const updatedUser = await prisma.user.update({
      where: { id: Number(id) },
      data,
      select: { id: true, nama: true, email: true, role: true },
    });

    if (updatedUser.role === "PENERIMA_BANTUAN") {
      await prisma.penerimaBantuan.updateMany({
        where: { userId: Number(id) },
        data: {
          alamat: alamat || "-",
          noHp: noHp || "-",
          alasan: alasan || "-",
        },
      });
    }

    res.json({
      message: `Data pengguna ${updatedUser.nama} berhasil diperbarui!`,
      data: updatedUser,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal memperbarui data pengguna.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 9. HAPUS AKUN USER
exports.hapusUser = async (req, res) => {
  try {
    const { id } = req.params;

    const userId = Number(id);
    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).json({ message: "ID pengguna tidak valid." });
    if (userId === req.user.id) return res.status(403).json({ message: "Anda tidak dapat menghapus akun sendiri." });
    try {
      await prisma.$transaction(async (tx) => {
        // Lock the account while checking history and deleting its optional profile.
        await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
        const donations = await tx.donasi.count({ where: { donaturId: userId } });
        const applications = await tx.pengajuanBantuan.count({ where: { userId } });
        const distributions = await tx.penyaluranBantuan.count({ where: { penerima: { userId } } });
        if (donations || applications || distributions) throw Object.assign(new Error("Pengguna memiliki riwayat transaksi/bantuan dan tidak dapat dihapus."), { historyConflict: true });
        await tx.penerimaBantuan.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
      });
    } catch (error) {
      if (error.historyConflict || error.code === "P2003") return res.status(409).json({ message: "Pengguna memiliki riwayat transaksi/bantuan dan tidak dapat dihapus." });
      throw error;
    }

    res.json({ message: "Akun pengguna berhasil dihapus dari sistem!" });
  } catch (error) {
    res.status(500).json({
      message: "Gagal menghapus akun pengguna.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 10. MENDAPATKAN RINGKASAN KEUANGAN (TOTAL MASUK, KELUAR, SALDO)
exports.getSummaryKeuangan = async (req, res) => {
  try {
    const donasiMasuk = await prisma.donasi.aggregate({
      where: { status: "BERHASIL" },
      _sum: { jumlah: true },
    });

    const penyaluranKeluar = await prisma.penyaluranBantuan.aggregate({
      _sum: { jumlahBantuan: true },
    });

    // Hitung donasi pending
    const donasiPending = await prisma.donasi.count({
      where: { status: "PENDING" },
    });

    const totalMasuk = donasiMasuk._sum.jumlah || 0;
    const totalKeluar = penyaluranKeluar._sum.jumlahBantuan || 0;
    const sisaSaldo = totalMasuk - totalKeluar;

    res.status(200).json({
      success: true,
      data: {
        totalMasuk,
        totalKeluar,
        sisaSaldo,
        donasiPending,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Gagal mengambil ringkasan keuangan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// ==========================================
// FITUR PENGAJUAN BANTUAN
// ==========================================

// 11. Penerima mengajukan permohonan bantuan
exports.buatPengajuan = async (req, res) => {
  try {
    const userId = req.user.id;
    const { judul, deskripsi, jumlahDiajukan } = req.body;

    if (req.user.role !== "PENERIMA_BANTUAN") {
      return res.status(403).json({ message: "Hanya penerima bantuan yang dapat membuat pengajuan." });
    }

    if (typeof judul !== "string" || !judul.trim() || judul.trim().length > 191 || typeof deskripsi !== "string" || !deskripsi.trim() || deskripsi.length > 10000) {
      return res.status(400).json({
        message: "Judul, deskripsi, dan jumlah yang diajukan wajib diisi.",
      });
    }

    let nominal;
    try { nominal = positiveInteger(jumlahDiajukan, "Nominal pengajuan"); } catch (error) { return res.status(400).json({ message: error.message }); }
    if (nominal <= 0) {
      return res.status(400).json({
        message: "Jumlah yang diajukan harus lebih dari 0.",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      // Kunci akun pemohon agar dua permintaan serentak tidak membuat dua pengajuan aktif.
      const users = await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${userId} FOR UPDATE`;
      if (users.length === 0) return { missingUser: true };

      const active = await tx.pengajuanBantuan.findFirst({
        where: { userId, status: "MENUNGGU" },
        select: { id: true },
      });
      if (active) return { activeId: active.id };

      const pengajuan = await tx.pengajuanBantuan.create({
        data: {
          userId,
          judul: judul.trim(),
          deskripsi: deskripsi.trim(),
          jumlahDiajukan: nominal,
          status: "MENUNGGU",
        },
        include: {
          user: { select: { id: true, nama: true, email: true } },
        },
      });
      return { pengajuan };
    });

    if (result.missingUser) return res.status(404).json({ message: "Akun pemohon tidak ditemukan." });
    if (result.activeId) {
      return res.status(409).json({ message: "Anda masih memiliki pengajuan yang menunggu. Batalkan pengajuan tersebut sebelum membuat pengajuan lain." });
    }

    res.status(201).json({
      message: "Pengajuan bantuan berhasil dikirim! Menunggu verifikasi admin.",
      data: result.pengajuan,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal membuat pengajuan bantuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 12. Penerima melihat daftar pengajuannya sendiri
exports.getPengajuanSaya = async (req, res) => {
  try {
    const userId = req.user.id;

    const pengajuanList = await prisma.pengajuanBantuan.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ data: pengajuanList });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mengambil data pengajuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// Penerima dapat membatalkan pengajuan sendiri selama belum diputuskan.
exports.batalkanPengajuan = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ message: "ID pengajuan tidak valid." });
    if (req.user.role !== "PENERIMA_BANTUAN") return res.status(403).json({ message: "Hanya pemohon yang dapat membatalkan pengajuan." });

    const changed = await prisma.pengajuanBantuan.updateMany({
      where: { id, userId: req.user.id, status: "MENUNGGU" },
      data: { status: "DIBATALKAN" },
    });
    if (changed.count !== 1) {
      const existing = await prisma.pengajuanBantuan.findUnique({ where: { id }, select: { userId: true, status: true } });
      if (!existing) return res.status(404).json({ message: "Pengajuan tidak ditemukan." });
      if (existing.userId !== req.user.id) return res.status(403).json({ message: "Anda tidak memiliki akses ke pengajuan ini." });
      return res.status(409).json({ message: "Pengajuan yang sudah diproses tidak dapat dibatalkan." });
    }
    const updated = await prisma.pengajuanBantuan.findUnique({ where: { id } });
    return res.status(200).json({ message: "Pengajuan berhasil dibatalkan.", data: updated });
  } catch (error) {
    console.error("Gagal membatalkan pengajuan:", error);
    return res.status(500).json({ message: "Gagal membatalkan pengajuan." });
  }
};

// 13. Admin melihat semua pengajuan bantuan
exports.getAllPengajuan = async (req, res) => {
  try {
    const { status } = req.query;

    if (status && !["MENUNGGU", "DISETUJUI", "DITOLAK", "DIBATALKAN"].includes(status)) return res.status(400).json({ message: "Filter status tidak valid." });
    const where = status ? { status } : {};

    const pengajuanList = await prisma.pengajuanBantuan.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            nama: true,
            email: true,
            penerimaBantuan: {
              select: { alamat: true, noHp: true, status: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ data: pengajuanList });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mengambil data pengajuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 14. Admin verifikasi pengajuan bantuan (DISETUJUI / DITOLAK)
exports.verifikasiPengajuan = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, catatanAdmin } = req.body;
    if (catatanAdmin != null && (typeof catatanAdmin !== "string" || catatanAdmin.length > 10000)) return res.status(400).json({ message: "Catatan maksimal 10000 karakter." });

    if (!["DISETUJUI", "DITOLAK"].includes(status)) {
      return res.status(400).json({
        message: "Status tidak valid! Harus 'DISETUJUI' atau 'DITOLAK'.",
      });
    }

    const applicationId = Number(id);
    if (!Number.isSafeInteger(applicationId) || applicationId <= 0) return res.status(400).json({ message: "ID pengajuan tidak valid." });
    const changed = await prisma.pengajuanBantuan.updateMany({
      where: { id: applicationId, status: "MENUNGGU" },
      data: { status, catatanAdmin: catatanAdmin || null },
    });
    if (changed.count !== 1) {
      const existing = await prisma.pengajuanBantuan.findUnique({ where: { id: applicationId }, select: { status: true } });
      return res.status(existing ? 409 : 404).json({
        message: existing ? `Pengajuan sudah diproses sebelumnya dengan status: ${existing.status}` : "Data pengajuan tidak ditemukan.",
      });
    }
    const updated = await prisma.pengajuanBantuan.findUnique({
      where: { id: applicationId },
      include: {
        user: { select: { id: true, nama: true, email: true } },
      },
    });

    res.status(200).json({
      message: `Pengajuan bantuan dari ${updated.user.nama} berhasil di-${status.toLowerCase()}!`,
      data: updated,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal memverifikasi pengajuan bantuan.",
      error: "Operasi gagal diproses.",
    });
  }
};

// ==========================================
// FITUR PROFIL PENGGUNA
// ==========================================

// 15. User update profil sendiri
exports.updateProfilSendiri = async (req, res) => {
  try {
    const userId = req.user.id;
    const { nama, noHp, alamat } = req.body;

    if (typeof nama !== "string" || !nama.trim() || nama.length > 191 || (noHp != null && (typeof noHp !== "string" || noHp.length > 191)) || (alamat != null && (typeof alamat !== "string" || alamat.length > 191))) {
      return res.status(400).json({ message: "Nama tidak boleh kosong." });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { nama, noHp: noHp || null, alamat: alamat || null },
      select: {
        id: true,
        nama: true,
        email: true,
        noHp: true,
        alamat: true,
        role: true,

      },
    });

    res.status(200).json({
      message: "Profil berhasil diperbarui!",
      data: updated,
    });
  } catch (error) {
    res.status(500).json({
      message: "Gagal memperbarui profil.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 16. User ganti password sendiri
exports.gantiPasswordSendiri = async (req, res) => {
  try {
    const userId = req.user.id;
    const { passwordLama, passwordBaru } = req.body;

    if (!passwordLama || !passwordBaru) {
      return res.status(400).json({
        message: "Password lama dan password baru wajib diisi.",
      });
    }

    if (typeof passwordBaru !== "string" || passwordBaru.length < 6 || Buffer.byteLength(passwordBaru) > 72) {
      return res.status(400).json({
        message: "Password baru minimal 6 karakter.",
      });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });

    const isMatch = await bcrypt.compare(passwordLama, user.password);
    if (!isMatch) {
      return res
        .status(400)
        .json({ message: "Password lama tidak sesuai!" });
    }

    const hashedBaru = await bcrypt.hash(passwordBaru, 10);

    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedBaru },
    });

    res
      .status(200)
      .json({ message: "Password berhasil diperbarui!" });
  } catch (error) {
    res.status(500).json({
      message: "Gagal mengganti password.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 17. Ambil profil sendiri
exports.getProfilSendiri = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        nama: true,
        email: true,
        noHp: true,
        alamat: true,
        role: true,
        fotoProfil: true,

        createdAt: true,
        penerimaBantuan: {
          select: {
            alamat: true,
            noHp: true,
            alasan: true,
            status: true,
          },
        },
        pengajuanBantuan: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
    });

    if (user) {
      user.permissions = Object.keys(PERMISSION_ROLES).filter((permission) => can(user.role, permission));

    }

    res.status(200).json({ data: user });
  } catch (error) {
    console.error("Error getProfilSendiri:", error);
    res.status(500).json({
      message: "Gagal mengambil data profil.",
      error: "Operasi gagal diproses.",
    });
  }
};

// 18. Avatar operations use the existing schema, never runtime DDL.
const profileFields = { id: true, nama: true, email: true, noHp: true, alamat: true, role: true, fotoProfil: true };
exports.uploadFotoProfil = async (req, res) => {
  let file;
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { fotoProfil: true } });
    if (!user) return res.status(401).json({ message: 'Akun tidak tersedia.' });
    file = await saveImage(req.body.fotoProfil, 'avatars', `avatar-${req.user.id}`, 2 * 1024 * 1024);
    const updated = await prisma.user.update({ where: { id: req.user.id }, data: { fotoProfil: file }, select: profileFields });
    file = null;
    await removeImage(user.fotoProfil, 'avatars');
    return res.json({ message: 'Foto profil berhasil diperbarui!', data: updated });
  } catch (error) {
    await removeImage(file, 'avatars');
    return res.status(error.status === 400 ? 400 : 500).json({ message: error.status === 400 ? error.message : 'Gagal memperbarui foto profil.' });
  }
};
exports.hapusFotoProfil = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { fotoProfil: true } });
    if (!user) return res.status(401).json({ message: 'Akun tidak tersedia.' });
    const updated = await prisma.user.update({ where: { id: req.user.id }, data: { fotoProfil: null }, select: profileFields });
    await removeImage(user.fotoProfil, 'avatars');
    return res.json({ message: 'Foto profil berhasil dihapus.', data: updated });
  } catch { return res.status(500).json({ message: 'Gagal menghapus foto profil.' }); }
};
