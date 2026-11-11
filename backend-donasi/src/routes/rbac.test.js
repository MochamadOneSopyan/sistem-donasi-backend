const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { ALL_ROLES } = require('../roles');

// Exercise the real route and authorization stack. Terminal handlers are sentinels:
// an unauthorized call must never reach business logic or mutate records.
test('13 roles: protected API CRUD, finance, assistance and user-management boundaries', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousDemo = process.env.DEMO_MODE;
  process.env.JWT_SECRET = 'rbac-http-isolated-test-secret';
  delete process.env.DEMO_MODE;
  const paths = ['../db', '../controllers/authController', '../controllers/adminController', '../controllers/donasiController', '../controllers/programController', './api'].map(require.resolve);
  const previous = paths.map(p => require.cache[p]);
  let role;
  let reached = 0;
  const handler = (_req, res) => { reached++; res.status(204).end(); };
  try {
    require.cache[paths[0]] = { id: paths[0], filename: paths[0], loaded: true, exports: { user: { findUnique: async () => ({ id: 7, role, penerimaBantuan: { status: 'DISETUJUI' } }) } } };
    for (const path of paths.slice(1, 5)) {
      const actual = require(path);
      require.cache[path] = { id: path, filename: path, loaded: true, exports: Object.fromEntries(Object.keys(actual).map(key => [key, handler])) };
    }
    delete require.cache[paths[5]];
    const app = express(); app.use(express.json()); app.use('/api', require('./api'));
    const server = await new Promise((resolve, reject) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); s.on('error', reject); });
    const root = `http://127.0.0.1:${server.address().port}/api`;
    const full = ['ADMIN_SISTEM'];
    const leaders = ['KETUA', 'PENGAWAS', 'PEMBINA'];
    const finance = ['SEKRETARIS', 'BENDAHARA'];
    const sectors = ['BIDANG_SOSIAL', 'BIDANG_PENDIDIKAN', 'BIDANG_KESEHATAN', 'BIDANG_INFORMATIKA', 'HUMAS'];
    const cases = [
      ['POST', '/program', [...full, ...leaders, ...sectors]],
      ['PUT', '/program/1', [...full, ...leaders, ...sectors]],
      ['DELETE', '/program/1', [...full, ...leaders, ...sectors]],
      ['GET', '/admin/donasi', [...full, ...leaders, ...finance]],
      ['PUT', '/donasi/1/verifikasi', [...full, ...finance]],
      ['DELETE', '/donasi/1/bukti', [...full, ...finance]],
      ['GET', '/admin/pengajuan', [...full, ...leaders, ...finance, ...sectors]],
      ['PUT', '/admin/pengajuan/1/verifikasi', [...full, ...leaders, ...sectors]],
      ['PUT', '/admin/verifikasi-penerima/1', [...full, ...leaders, ...sectors]],
      ['POST', '/penyaluran', [...full, ...sectors]],
      ['POST', '/pengajuan', ['PENERIMA_BANTUAN']],
      ['PATCH', '/pengajuan/1/batalkan', ['PENERIMA_BANTUAN']],
      ['GET', '/penyaluran/saya', ['PENERIMA_BANTUAN']],
      ['GET', '/admin/pengurus', full], ['POST', '/admin/pengurus', full],
      ['PUT', '/admin/user/1', full], ['DELETE', '/admin/user/1', full],
      ['PUT', '/admin/pengurus/1/reset-password', full],
      ['GET', '/laporan/pdf', ALL_ROLES.filter(r => !['DONATUR', 'PENERIMA_BANTUAN'].includes(r))],
      ['GET', '/laporan/excel', ALL_ROLES.filter(r => !['DONATUR', 'PENERIMA_BANTUAN'].includes(r))],
    ];
    try {
      for (const current of ALL_ROLES) {
        role = current;
        const token = jwt.sign({ id: 7, role: 'ADMIN_SISTEM' }, process.env.JWT_SECRET);
        for (const [method, path, allowed] of cases) {
          const before = reached;
          const res = await fetch(root + path, { method, headers: { Authorization: `Bearer ${token}` } });
          assert.equal(res.status, allowed.includes(current) ? 204 : 403, `${current} ${method} ${path}`);
          assert.equal(reached - before, allowed.includes(current) ? 1 : 0);
        }
      }
      for (const [method, path] of cases) assert.equal((await fetch(root + path, { method })).status, 401, `${method} ${path} guest`);
    } finally { await new Promise(resolve => server.close(resolve)); }
  } finally {
    paths.forEach((p, i) => { if (previous[i]) require.cache[p] = previous[i]; else delete require.cache[p]; });
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
    if (previousDemo === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = previousDemo;
  }
});
