const invalid = message => Object.assign(new Error(message), { status: 400 });
function positiveInteger(value, label = 'Nilai') {
  if (!['number', 'string'].includes(typeof value) || (typeof value === 'string' && !/^\d+$/.test(value.trim()))) throw invalid(`${label} harus angka bulat positif.`);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw invalid(`${label} harus angka bulat positif.`);
  return number;
}
function text(value, label, max = 191) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw invalid(`${label} wajib diisi dan maksimal ${max} karakter.`);
  return value.trim();
}
function email(value) {
  const result = text(value, 'Email', 191).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw invalid('Alamat email tidak valid.');
  return result;
}
module.exports = { positiveInteger, text, email, invalid };
