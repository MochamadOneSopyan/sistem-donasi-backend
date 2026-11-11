// Explicit bootstrap only. Does not run on import/startup or overwrite existing accounts.
require('dotenv').config({ quiet: true });
const bcrypt = require('bcryptjs');
const { email: validateEmail, text } = require('../src/validation');
async function createAdmin(prisma, env = process.env) {
  const email = validateEmail(env.ADMIN_EMAIL);
  const nama = text(env.ADMIN_NAME || 'Admin Sistem', 'Nama');
  const password = env.ADMIN_INITIAL_PASSWORD;
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) throw new Error('ADMIN_INITIAL_PASSWORD wajib 12 karakter sampai 72 byte.');
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return { created: false };
  await prisma.user.create({ data: { nama, email, password: await bcrypt.hash(password, 10), role: 'ADMIN_SISTEM' }, select: { id: true } });
  return { created: true };
}
if (require.main === module) {
  const prisma = require('../src/db');
  createAdmin(prisma).then(result => console.log(result.created ? 'Admin Sistem berhasil dibuat.' : 'Akun sudah ada; tidak ada perubahan.'))
    .catch(() => { console.error('Bootstrap gagal. Periksa ADMIN_EMAIL, ADMIN_NAME, ADMIN_INITIAL_PASSWORD dan koneksi database.'); process.exitCode = 1; })
    .finally(() => prisma.$disconnect());
}
module.exports = { createAdmin };
