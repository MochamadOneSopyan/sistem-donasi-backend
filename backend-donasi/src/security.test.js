const test = require('node:test');
const assert = require('node:assert/strict');
const { corsOptions, rateLimit, errorHandler } = require('./security');
const { inspectConfiguration } = require('./config');
const { positiveInteger } = require('./validation');
test('CORS accepts exact configured origins and rejects arbitrary hosting tenants', () => {
  corsOptions({ NODE_ENV: 'production' }).origin('http://localhost:5173', (_error, allowed) => assert.equal(allowed, false));
  const options = corsOptions({ CLIENT_URL: 'https://foundation.example', CORS_ORIGINS: 'https://preview.example' });
  for (const [origin, expected] of [['https://foundation.example', true], ['https://preview.example', true], ['https://attacker.vercel.app', false], ['https://attacker.netlify.app', false], ['https://foundation.example.evil.test', false], [undefined, true]]) {
    options.origin(origin, (err, allowed) => { assert.equal(err, null); assert.equal(allowed, expected); });
  }
});
test('rate limits requests, expires the window and bounds unknown clients', () => {
  let time = 0; const limit = rateLimit({ limit: 2, windowMs: 1000, maxEntries: 1, now: () => time });
  const response = () => ({ code: 200, headers: {}, set(k,v) { this.headers[k]=v; }, status(c) { this.code=c; return this; }, json() { return this; } });
  for (const expected of [200,200,429]) { const res=response(); limit({ ip:'a' },res,()=>{}); assert.equal(res.code,expected); }
  const other=response();limit({ip:'b'},other,()=>{});assert.equal(other.code,429);
  time=1001;const reset=response();limit({ip:'b'},reset,()=>{});assert.equal(reset.code,200);
});
test('production configuration rejects placeholder secrets and invalid proxy/URLs', () => {
  const valid={NODE_ENV:'production',DATABASE_URL:'mysql://test/test',JWT_SECRET:'x'.repeat(40),CLIENT_URL:'https://foundation.example'};
  assert.deepEqual(inspectConfiguration(valid).errors,[]);
  for (const override of [{JWT_SECRET:'<RANDOM_SECRET>'},{CLIENT_URL:'http://example.com'},{DATABASE_URL:'postgres://test'},{TRUST_PROXY_HOPS:'true'},{DEMO_MODE:'yes'}]) assert.ok(inspectConfiguration({...valid,...override}).errors.length);
});
test('money and identifiers reject nonnumeric types, fractions, unsafe integers and prefixes', () => {
  for (const value of [-1,0,NaN,Infinity,1.2,'5garbage','',[],{},true,'1e4',Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>positiveInteger(value));
  assert.equal(positiveInteger('50000'),50000);
});
test('malformed requests produce JSON errors without stack traces', () => {
  const res={status(c){this.code=c;return this;},json(body){this.body=body;return this;}};
  errorHandler(Object.assign(new SyntaxError('secret must not leak'),{status:400}),{},res,()=>{});
  assert.equal(res.code,400);assert.equal(JSON.stringify(res.body).includes('secret'),false);
});

test('readiness supports Resend without SMTP and rejects malformed sender/key', () => {
  const env = { NODE_ENV: 'production', DATABASE_URL: 'mysql://test/test', JWT_SECRET: 'x'.repeat(40), CLIENT_URL: 'https://foundation.example', RESEND_API_KEY: 're_testingonly', EMAIL_FROM: 'Yayasan <noreply@example.com>' };
  assert.deepEqual(inspectConfiguration(env).errors, []);
  assert.equal(inspectConfiguration(env).warnings.some(message => /password|SMTP/.test(message)), false);
  assert.deepEqual(inspectConfiguration({...env, EMAIL_FROM: 'noreply@example.com'}).errors, []);
  for (const EMAIL_FROM of ['', 'Yayasan', '"Yayasan <noreply@example.com>"', 'a@example.com\r\nBcc: b@example.com']) {
    assert.ok(inspectConfiguration({...env, EMAIL_FROM}).errors.some(message => /EMAIL_FROM/.test(message)));
  }
  assert.ok(inspectConfiguration({...env, RESEND_API_KEY: 're invalid'}).errors.some(message => /RESEND_API_KEY/.test(message)));
});

test('release configuration rejects local origins, paths, demo mode and censored storage credentials', () => {
  const base = {NODE_ENV: 'production', DATABASE_URL: 'mysql://test/test', JWT_SECRET: 'x'.repeat(40), CLIENT_URL: 'https://foundation.example'};
  for (const override of [{CLIENT_URL: 'https://localhost'}, {CLIENT_URL: 'https://foundation.example/reset'}, {CLIENT_URL: 'https://user:pass@foundation.example'}, {CLIENT_URL: 'https://foundation.example?token=private'}, {CORS_ORIGINS: 'https://preview.example/path'}, {UPLOADS_DIR: 'relative'}, {DEMO_MODE: 'true'}, {EMAIL_REPLY_TO: 'not-an-email'}]) {
    assert.ok(inspectConfiguration({...base, ...override}).errors.length);
  }
  assert.ok(inspectConfiguration({...base, CLOUDINARY_CLOUD_NAME: 'cloud', CLOUDINARY_API_KEY: '123', CLOUDINARY_API_SECRET: '*****'}).warnings.some(message => /Cloudinary/.test(message)));
  assert.ok(inspectConfiguration({...base, RESEND_API_KEY: 're_testing', EMAIL_FROM: 'onboarding@resend.dev'}).warnings.some(message => /pengujian terbatas/.test(message)));
});

test('SMTP readiness accepts display-name sender and requires a valid port', () => {
  const env = {DATABASE_URL: 'mysql://test/test', JWT_SECRET: 'x'.repeat(40), SMTP_HOST: 'smtp.example.com', SMTP_USER: 'user', SMTP_PASS: 'test-only', SMTP_FROM: 'Yayasan <noreply@example.com>', SMTP_PORT: '587'};
  assert.equal(inspectConfiguration(env).warnings.some(message => /password/.test(message)), false);
  assert.equal(inspectConfiguration({...env, SMTP_PORT: ''}).warnings.some(message => /password/.test(message)), true);
});
