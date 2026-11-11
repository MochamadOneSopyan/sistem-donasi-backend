function inspectConfiguration(env = process.env) {
  const errors = [], warnings = [];
  if (!env.DATABASE_URL?.startsWith('mysql://')) errors.push('DATABASE_URL harus memakai MySQL.');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || /<|RANDOM_SECRET|changeme/i.test(env.JWT_SECRET)) errors.push('JWT_SECRET wajib berupa nilai acak minimal 32 karakter, bukan placeholder.');
  if (env.NODE_ENV === 'production' && !env.CLIENT_URL) errors.push('CLIENT_URL wajib diatur pada produksi.');
  for (const value of [env.CLIENT_URL, ...(env.CORS_ORIGINS || '').split(',')]) {
    if (!value) continue;
    try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || (env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new Error(); } catch { errors.push('CLIENT_URL/CORS_ORIGINS harus URL valid; produksi wajib HTTPS.'); }
  }
  if (env.TRUST_PROXY_HOPS && (!/^\d+$/.test(env.TRUST_PROXY_HOPS) || Number(env.TRUST_PROXY_HOPS) > 5)) errors.push('TRUST_PROXY_HOPS harus integer 0–5 sesuai proxy yang dikelola.');
  if (![undefined, '', 'true', 'false'].includes(env.DEMO_MODE)) errors.push('DEMO_MODE harus true atau false.');
  if (!['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'].every(key => env[key] && !env[key].includes('<'))) warnings.push('Pemulihan password belum siap: konfigurasi SMTP tidak lengkap.');
  if (!['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'].every(key => env[key] && !env[key].includes('<'))) warnings.push('Upload gambar program belum siap: konfigurasi Cloudinary tidak lengkap.');
  if (!env.UPLOADS_DIR && env.NODE_ENV === 'production') warnings.push('UPLOADS_DIR belum menunjuk penyimpanan persisten.');
  return { errors, warnings };
}
module.exports = { inspectConfiguration };
