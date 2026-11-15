const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { inspectUploads, finalizeReadiness } = require('./readiness');

test('upload readiness detects missing paths, mounted volume boundaries and symlink escapes', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'donasi-readiness-'));
  try {
    const mount = path.join(base, 'data');
    const inside = path.join(mount, 'uploads');
    const outside = path.join(base, 'data-other');
    await fs.mkdir(inside, { recursive: true });
    await fs.mkdir(outside);
    assert.equal((await inspectUploads({UPLOADS_DIR: 'relative'})).accessible, false);
    assert.equal((await inspectUploads({UPLOADS_DIR: path.join(base, 'missing')})).accessible, false);
    const env = {RAILWAY_ENVIRONMENT_ID: 'test', RAILWAY_VOLUME_MOUNT_PATH: mount};
    assert.equal((await inspectUploads({...env, UPLOADS_DIR: inside})).railwayVolumeCovered, true);
    assert.equal((await inspectUploads({...env, UPLOADS_DIR: outside})).railwayVolumeCovered, false);
    await fs.symlink(outside, path.join(mount, 'escape'));
    assert.equal((await inspectUploads({...env, UPLOADS_DIR: path.join(mount, 'escape')})).railwayVolumeCovered, false);
    assert.equal((await inspectUploads({RAILWAY_ENVIRONMENT_ID: 'test', UPLOADS_DIR: inside})).railwayVolumeCovered, false);
    assert.equal((await inspectUploads({UPLOADS_DIR: inside})).railwayVolumeCovered, null);
  } finally { await fs.rm(base, {recursive: true, force: true}); }
});

test('strict release checks fail on warnings and never claim external production verification', () => {
  const clean = {errors: [], warnings: []};
  assert.equal(finalizeReadiness(clean, true), false);
  assert.equal(clean.productionVerified, false);
  assert.equal(clean.status, 'local-checks-passed');
  assert.equal(finalizeReadiness({errors: [], warnings: ['pending review']}, true), true);
  assert.equal(finalizeReadiness({errors: ['blocked'], warnings: []}), true);
});

test('production CLI fails when checks are skipped and never prints environment secrets', () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/checkReadiness.js'), '--production', '--strict'], {
    encoding: 'utf8',
    env: {...process.env, NODE_ENV: 'production', DATABASE_URL: 'mysql://example/test', JWT_SECRET: 'fixture-only-private-secret-longer-than-32', CLIENT_URL: 'https://site.test', RESEND_API_KEY: 're_fixtureprivate', EMAIL_FROM: 'noreply@site.test', EMAIL_REPLY_TO: '', DEMO_MODE: 'false', UPLOADS_DIR: ''},
  });
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.productionVerified, false);
  assert.equal(report.database.tested, false);
  assert.equal(report.uploads.tested, false);
  assert.equal(result.stdout.includes('re_fixtureprivate'), false);
  assert.equal(result.stdout.includes('fixture-only-private-secret'), false);
});
