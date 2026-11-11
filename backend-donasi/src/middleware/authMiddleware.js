const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const { ALL_ROLES, PERMISSIONS, can } = require("../roles");

async function resolveIdentity(req) {
  const header = req.headers?.authorization;
  const match = typeof header === "string" && /^Bearer ([^\s]+)$/i.exec(header);
  if (!match) return null;
  const payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ["HS256"] });
  if (!Number.isSafeInteger(payload.id) || payload.id <= 0 || payload.purpose) return null;
  const user = await require("../db").user.findUnique({
    where: { id: payload.id },
    select: { id: true, nama: true, email: true, password: true, role: true, penerimaBantuan: { select: { status: true } } },
  });
  if (!user || !ALL_ROLES.includes(user.role)) return null;
  if (user.role === "PENERIMA_BANTUAN" && user.penerimaBantuan?.status !== "DISETUJUI") return null;
  if (payload.sessionFingerprint && payload.sessionFingerprint !== crypto.createHash("sha256").update(user.password).digest("hex")) return null;
  const { password: _password, ...identity } = user;
  return identity;
}

async function authenticate(req, res, next, optional) {
  if (optional && !req.headers?.authorization) return next();
  if (!process.env.JWT_SECRET) return res.status(500).json({ message: "Konfigurasi autentikasi belum tersedia." });
  try {
    const user = await resolveIdentity(req);
    if (!user) return res.status(401).json({ message: "Silakan masuk dengan akun yang valid." });
    req.user = user;
    return next();
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      return res.status(401).json({ message: "Token tidak valid atau sudah kedaluwarsa." });
    }
    return res.status(500).json({ message: "Gagal memverifikasi identitas pengguna." });
  }
}
exports.authenticateToken = (req, res, next) => authenticate(req, res, next, false);
exports.optionalAuthenticate = (req, res, next) => authenticate(req, res, next, true);
exports.verifyToken = exports.authenticateToken;
exports.authorize = (permission) => {
  if (!Object.prototype.hasOwnProperty.call(PERMISSIONS, permission)) throw new Error(`Permission tidak dikenal: ${permission}`);
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Autentikasi diperlukan." });
    if (!can(req.user.role, permission)) return res.status(403).json({ message: "Anda tidak memiliki wewenang untuk tindakan ini." });
    return next();
  };
};
exports.isAdmin = exports.authorize("user.role.assign");
