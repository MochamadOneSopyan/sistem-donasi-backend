// Read-only preflight. Never prints environment values, credentials or user records.
require('dotenv').config({ quiet: true });
const { inspectConfiguration } = require('../src/config');
const { inspectUploads, finalizeReadiness } = require('../src/readiness');
async function check() {
  const production = process.argv.includes('--production');
  const report = inspectConfiguration(production ? { ...process.env, NODE_ENV: 'production' } : process.env);
  if (production && process.env.NODE_ENV !== 'production') report.errors.push('NODE_ENV aktual harus production untuk pemeriksaan rilis.');
  report.scope = production ? 'production-environment' : 'local-environment';
  report.uploads = { tested: false };
  if (process.argv.includes('--uploads')) {
    report.uploads = await inspectUploads();
    if (!report.uploads.accessible) report.errors.push(report.uploads.error);
    if (report.uploads.railwayVolumeCovered === false) report.errors.push('UPLOADS_DIR tidak berada di volume Railway yang terpasang.');
  } else if (production) report.warnings.push('Penyimpanan belum diperiksa; gunakan --uploads.');
  if (production && !process.argv.includes('--database')) report.warnings.push('Database belum diperiksa; gunakan --database.');
  report.database = { tested: false };
  if (process.argv.includes('--database')) {
    const prisma = require('../src/db');
    try {
      await prisma.$queryRaw`SELECT 1`;
      const [settings] = await prisma.$queryRaw`SELECT @@lower_case_table_names AS caseMode`;
      const caseInsensitive = Number(settings.caseMode) !== 0;
      const sameTable = (a, b) => caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
      const columns = await prisma.$queryRaw`SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`;
      const required = { user: ['id', 'role', 'fotoProfil'], programdonasi: ['id', 'imageUrl', 'imagePublicId'], donasi: ['id', 'requestId'], penerimabantuan: ['id', 'userId'], pengajuanbantuan: ['id', 'status'], penyaluranbantuan: ['id', 'penerimaId'] };
      const missing = Object.entries(required).flatMap(([table, names]) => names.filter(name => !columns.some(c => sameTable(c.TABLE_NAME, table) && c.COLUMN_NAME === name)).map(name => `${table}.${name}`));
      const casingDifferences = Object.keys(required).filter(table => columns.some(c => sameTable(c.TABLE_NAME, table) && c.TABLE_NAME !== table));
      const foreignKeys = await prisma.$queryRaw`SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`;
      const [roleColumn] = await prisma.$queryRaw`SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user' AND COLUMN_NAME = 'role'`;
      const roleType = roleColumn?.COLUMN_TYPE || '';
      const missingRoles = require('../src/roles').ALL_ROLES.filter(role => !roleType.includes(`'${role}'`));
      const [orphanCounts] = await prisma.$queryRaw`SELECT
        (SELECT COUNT(*) FROM donasi d LEFT JOIN user u ON u.id = d.donaturId WHERE d.donaturId IS NOT NULL AND u.id IS NULL) AS donationUser,
        (SELECT COUNT(*) FROM donasi d LEFT JOIN programdonasi p ON p.id = d.programId WHERE p.id IS NULL) AS donationProgram,
        (SELECT COUNT(*) FROM penerimabantuan r LEFT JOIN user u ON u.id = r.userId WHERE u.id IS NULL) AS recipientUser,
        (SELECT COUNT(*) FROM penyaluranbantuan d LEFT JOIN programdonasi p ON p.id = d.programId WHERE p.id IS NULL) AS distributionProgram,
        (SELECT COUNT(*) FROM penyaluranbantuan d LEFT JOIN penerimabantuan r ON r.id = d.penerimaId WHERE r.id IS NULL) AS distributionRecipient,
        (SELECT COUNT(*) FROM pengajuanbantuan a LEFT JOIN user u ON u.id = a.userId WHERE u.id IS NULL) AS applicationUser`;
      const integrity = Object.fromEntries(Object.entries(orphanCounts).map(([key, value]) => [key, Number(value)]));
      if (Object.values(integrity).some(count => count > 0)) report.errors.push('Ditemukan relasi orphan; perlu rekonsiliasi data, jangan menghapus otomatis.');
      report.database = { tested: true, connected: true, orphanCounts: integrity, migrationHistoryPresent: columns.some(c => c.TABLE_NAME === "_prisma_migrations"), tableCaseMode: Number(settings.caseMode), missingColumns: missing, missingRoles, foreignKeyCount: foreignKeys.length, casingDifferences };
      if (!report.database.migrationHistoryPresent) report.warnings.push('Histori migrasi belum tersedia; perlukan baseline dan backup sebelum migrasi.');
      if (missingRoles.length) report.errors.push('Enum role database belum memuat semua 13 role.');
      if (foreignKeys.length < 6) report.warnings.push('Foreign key aktual kurang dari enam relasi schema; perlu audit integritas sebelum migrasi.');
      if (casingDifferences.length) report.warnings.push('Nama tabel aktual berbeda kapitalisasi; verifikasi ulang saat pindah ke MySQL Linux yang case-sensitive.');
      if (missing.length) report.errors.push('Schema database belum memenuhi kolom wajib. Tinjau migrasi secara manual.');
    } catch (error) {
      report.database = { tested: true, connected: false, code: /^[A-Z]\d{4}$/.test(error.code || '') ? error.code : 'CONNECTION_FAILED' };
      report.errors.push('Koneksi database gagal; rincian koneksi tidak ditampilkan.');
    } finally { await prisma.$disconnect(); }
  }
  const failed = finalizeReadiness(report, process.argv.includes('--strict'));
  console.log(JSON.stringify(report, null, 2));
  if (failed) process.exitCode = 1;
}
check().catch(() => { console.error('Pemeriksaan gagal; tidak ada data yang diubah.'); process.exitCode = 1; });
