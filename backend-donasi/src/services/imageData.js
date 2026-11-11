const sharp = require('sharp');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { getUploadsDir, getUploadFilePath } = require('../uploadPaths');
async function decodeImage(dataUrl, maxBytes) {
  const match = typeof dataUrl === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || match[2].length > Math.ceil(maxBytes / 3) * 4) throw Object.assign(new Error('Gambar harus JPG, PNG atau WebP dengan ukuran yang diizinkan.'), { status: 400 });
  const input = Buffer.from(match[2], 'base64');
  if (!input.length || input.length > maxBytes) throw Object.assign(new Error('Ukuran gambar melebihi batas.'), { status: 400 });
  try {
    const image = sharp(input, { limitInputPixels: 20000000, failOn: 'warning' });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages || 1) > 1) throw new Error('Unsupported image');
    return await image.rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch { throw Object.assign(new Error('Isi file gambar tidak valid atau dimensinya terlalu besar.'), { status: 400 }); }
}
async function saveImage(dataUrl, folder, prefix, maxBytes) {
  const buffer = await decodeImage(dataUrl, maxBytes);
  const dir = path.join(getUploadsDir(), folder); await fs.mkdir(dir, { recursive: true });
  const name = `${prefix}-${crypto.randomUUID()}.webp`;
  await fs.writeFile(path.join(dir, name), buffer, { flag: 'wx' });
  return `/uploads/${folder}/${name}`;
}
async function removeImage(file, folder) {
  if (typeof file !== 'string' || !new RegExp(`^/uploads/${folder}/[a-zA-Z0-9._-]+\\.(jpg|jpeg|png|webp)$`).test(file)) return;
  try { await fs.unlink(getUploadFilePath(folder, path.basename(file))); } catch (error) { if (error.code !== 'ENOENT') console.warn('Pembersihan gambar tertunda.'); }
}
module.exports = { decodeImage, saveImage, removeImage };
