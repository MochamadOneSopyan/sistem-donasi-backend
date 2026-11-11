const DEFAULT_ORIGINS = Object.freeze([
  'https://yayasanmuliakaryabersama.netlify.app',
  'https://sistem-donasi-yayasan.vercel.app',
  'https://sistem-donasi-frontend-production.up.railway.app',
  'https://www.yayasanmuliakaryabersama.my.id',
  'https://yayasanmuliakaryabersama.my.id',
  'http://localhost:5173', 'http://localhost:3000', 'http://localhost:5174',
]);
function allowedOrigins(env = process.env) {
  const origins = DEFAULT_ORIGINS.filter(origin => env.NODE_ENV !== 'production' || origin.startsWith('https://'));
  for (const value of [env.CLIENT_URL, ...(env.CORS_ORIGINS || '').split(',')]) {
    if (!value?.trim()) continue;
    try { const url = new URL(value.trim()); if (['http:', 'https:'].includes(url.protocol)) origins.push(url.origin); } catch { /* configuration validator reports invalid origins */ }
  }
  return new Set(origins);
}
function corsOptions(env = process.env) {
  const origins = allowedOrigins(env);
  return { origin(origin, callback) { callback(null, !origin || origins.has(origin)); }, credentials: false };
}
function securityHeaders(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  if (req.headers.authorization || req.path.startsWith('/api/auth/')) res.set('Cache-Control', 'no-store');
  if (process.env.NODE_ENV === 'production' && req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}
// Per-process, bounded abuse protection. Use edge/distributed limits for multi-replica deployment.
function rateLimit({ limit, windowMs = 15 * 60 * 1000, maxEntries = 10000, now = Date.now }) {
  const entries = new Map();
  return (req, res, next) => {
    const time = now();
    if (entries.size >= maxEntries) for (const [key, entry] of entries) if (entry.until <= time) entries.delete(key);
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = entries.get(key);
    if (!entry || entry.until <= time) {
      if (!entry && entries.size >= maxEntries) return res.status(429).json({ message: 'Terlalu banyak permintaan. Silakan coba lagi nanti.' });
      entry = { count: 0, until: time + windowMs }; entries.set(key, entry);
    }
    entry.count++;
    if (entry.count > limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.until - time) / 1000))));
      return res.status(429).json({ message: 'Terlalu banyak permintaan. Silakan coba lagi nanti.' });
    }
    next();
  };
}
function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError && error.status === 400 ? 400 : 500;
  res.status(status).json({ message: status === 413 ? 'Ukuran permintaan terlalu besar.' : status === 400 ? 'Format JSON tidak valid.' : 'Terjadi kesalahan pada server.' });
}
module.exports = { allowedOrigins, corsOptions, securityHeaders, rateLimit, errorHandler };
