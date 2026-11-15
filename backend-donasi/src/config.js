const path = require('node:path');
function inspectConfiguration(env = process.env) {
  const errors = [], warnings = [];
  if (!env.DATABASE_URL?.startsWith('mysql://')) errors.push('DATABASE_URL harus memakai MySQL.');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || /<|RANDOM_SECRET|changeme|GANTI_DENGAN|YOUR_SECRET/i.test(env.JWT_SECRET)) errors.push('JWT_SECRET wajib berupa nilai acak minimal 32 karakter, bukan placeholder.');
  if (env.NODE_ENV === 'production' && !env.CLIENT_URL) errors.push('CLIENT_URL wajib diatur pada produksi.');
  for (const value of [env.CLIENT_URL, ...(env.CORS_ORIGINS || '').split(',')]) {
    if (!value) continue;
    try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || (env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new Error(); if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) throw new Error(); if (env.NODE_ENV === 'production' && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname)) throw new Error(); } catch { errors.push('CLIENT_URL/CORS_ORIGINS harus origin tanpa path/query; produksi wajib HTTPS dan bukan localhost.'); }
  }
  if (env.TRUST_PROXY_HOPS && (!/^\d+$/.test(env.TRUST_PROXY_HOPS) || Number(env.TRUST_PROXY_HOPS) > 5)) errors.push('TRUST_PROXY_HOPS harus integer 0–5 sesuai proxy yang dikelola.');
  if (env.NODE_ENV === 'production' && env.DEMO_MODE === 'true') errors.push('DEMO_MODE harus false pada produksi.');
  if (env.UPLOADS_DIR && !path.isAbsolute(env.UPLOADS_DIR)) errors.push('UPLOADS_DIR harus berupa path absolut.');
  if (![undefined, '', 'true', 'false'].includes(env.DEMO_MODE)) errors.push('DEMO_MODE harus true atau false.');
  if (env.EMAIL_REPLY_TO && !/^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/.test(env.EMAIL_REPLY_TO)) errors.push('EMAIL_REPLY_TO harus berupa alamat email yang valid.');
  if (env.RESEND_API_KEY) {
    if (!/^re_\S+$/.test(env.RESEND_API_KEY) || /GANTI_|PLACEHOLDER|YOUR_API/i.test(env.RESEND_API_KEY)) errors.push('RESEND_API_KEY harus berupa API key Resend yang valid tanpa spasi.');
    const from = (env.EMAIL_FROM || '').trim();
    if (!/^(?:[^<>\r\n]+ <[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)$/.test(from)) errors.push('EMAIL_FROM harus berupa alamat email atau Nama <alamat@email.com>.');
  } else if (!['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].every(key => env[key]?.trim() && !/<|GANTI_|PLACEHOLDER/.test(env[key])) || !/^(?:[^<>\r\n]+ <[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)$/.test(env.SMTP_FROM || '') || !Number.isInteger(Number(env.SMTP_PORT)) || Number(env.SMTP_PORT) <= 0 || Number(env.SMTP_PORT) > 65535) {
    warnings.push('Pemulihan password belum siap: isi RESEND_API_KEY dan EMAIL_FROM, atau lengkapi konfigurasi SMTP.');
  }
  if (env.RESEND_API_KEY && /@resend\.dev>?$/.test(env.EMAIL_FROM || '')) warnings.push('Pengirim resend.dev hanya untuk pengujian terbatas, bukan seluruh pengguna produksi.');
  if (!['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'].every(key => env[key]?.trim() && !/<|GANTI_|PLACEHOLDER|^[*•●]+$/.test(env[key].trim()))) warnings.push('Upload gambar program belum siap: konfigurasi Cloudinary tidak lengkap.');
  if (!env.UPLOADS_DIR && env.NODE_ENV === 'production') warnings.push('UPLOADS_DIR belum menunjuk penyimpanan persisten.');
  return { errors, warnings };
}
module.exports = { inspectConfiguration };
