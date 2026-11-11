const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { authenticateToken, optionalAuthenticate, authorize } = require('./authMiddleware');

const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
test('access identity comes from database; expired, deleted, blocked and purpose tokens fail closed', async () => {
  const dbPath = require.resolve('../db');
  const previous = require.cache[dbPath];
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'isolated-authentication-test-secret';
  let account = { id: 9, role: 'SEKRETARIS' };
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { user: { findUnique: async () => account } } };
  const token = (payload, options) => jwt.sign(payload, process.env.JWT_SECRET, options);
  async function run(value, middleware = authenticateToken) {
    const req = { headers: value ? { authorization: `Bearer ${value}` } : {} };
    const res = response(); let passed = false;
    await middleware(req, res, () => { passed = true; });
    return { req, res, passed };
  }
  try {
    const stale = token({ id: 9, role: 'ADMIN_SISTEM' });
    const resolved = await run(stale);
    assert.equal(resolved.passed, true);
    assert.equal(resolved.req.user.role, 'SEKRETARIS');
    let advanced = false;
    authorize('user.create')(resolved.req, resolved.res, () => { advanced = true; });
    assert.equal(advanced, false); assert.equal(resolved.res.statusCode, 403);
    for (const value of [null, 'invalid', token({ id: 9 }, { expiresIn: -1 }), token({ id: 9, purpose: 'password-reset' }), token({ purpose: 'donation-proof', donationId: 1 }), token({ role: 'ADMIN_SISTEM' })]) {
      const result = await run(value); assert.equal(result.res.statusCode, 401); assert.equal(result.passed, false);
    }
    account = null; assert.equal((await run(stale)).res.statusCode, 401);
    account = { id: 9, role: 'PENERIMA_BANTUAN', penerimaBantuan: { status: 'DITOLAK' } };
    assert.equal((await run(stale)).res.statusCode, 401);
    account.penerimaBantuan.status = 'DISETUJUI'; assert.equal((await run(stale)).passed, true);
    assert.equal((await run(null, optionalAuthenticate)).passed, true);
    assert.equal((await run('invalid', optionalAuthenticate)).res.statusCode, 401);
  } finally {
    if (previous) require.cache[dbPath] = previous; else delete require.cache[dbPath];
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});

test('new sessions are invalid after password hash changes; password never reaches req.user', async()=>{
 const dbPath=require.resolve('../db'), previous=require.cache[dbPath], previousSecret=process.env.JWT_SECRET;
 process.env.JWT_SECRET='password-session-fingerprint-test-secret';
 let password='test-hash-before';
 require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{user:{findUnique:async()=>({id:9,role:'DONATUR',password})}}};
 const fingerprint=require('node:crypto').createHash('sha256').update(password).digest('hex');
 const token=jwt.sign({id:9,sessionFingerprint:fingerprint},process.env.JWT_SECRET);
 try {
  const req={headers:{authorization:`Bearer ${token}`}};let called=false;
  await authenticateToken(req,response(),()=>{called=true;});assert.equal(called,true);assert.equal(req.user.password,undefined);
  password='test-hash-after';const denied=response();await authenticateToken(req,denied,()=>assert.fail('stale session accepted'));assert.equal(denied.statusCode,401);
 } finally {if(previous)require.cache[dbPath]=previous;else delete require.cache[dbPath];if(previousSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previousSecret;}
});
