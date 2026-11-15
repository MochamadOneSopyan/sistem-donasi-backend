const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function withController(db, sendMail, run) {
  const dbPath = require.resolve("../db");
  const mailPath = require.resolve("nodemailer");
  const controllerPath = require.resolve("./authController");
  const previous = [dbPath, mailPath, controllerPath].map((path) => require.cache[path]);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
  require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: { createTransport: () => ({ sendMail }) } };
  delete require.cache[controllerPath];
  try {
    await run(require("./authController"));
  } finally {
    [dbPath, mailPath, controllerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
}

test("pendaftaran publik tidak dapat membuat akun pengurus", async () => {
  const db = { user: { findUnique: () => { throw new Error("Database tidak boleh diakses"); } } };
  await withController(db, async () => {}, async (controller) => {
    const res = response();
    await controller.register({ body: { nama: "Seseorang", email: "a@example.com", password: "password123", role: "ADMIN_SISTEM" } }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Peran/);
  });
});

test("tautan pemulihan hanya dikirim lewat email dan tidak dapat dipakai dua kali", async () => {
  const keys = ["JWT_SECRET", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "CLIENT_URL"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    JWT_SECRET: "test-secret-for-password-recovery",
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "587",
    SMTP_USER: "user",
    SMTP_PASS: "pass",
    SMTP_FROM: "Yayasan <noreply@example.com>",
    CLIENT_URL: "https://frontend.example.com",
  });
  let password = "existing-password-hash";
  let sentMail;
  const db = { user: {
    findUnique: async ({ where }) => where.email === "a@example.com" || where.id === 7 ? { id: 7, email: "a@example.com", password } : null,
    updateMany: async ({ where, data }) => {
      if (where.id !== 7 || where.password !== password) return { count: 0 };
      password = data.password;
      return { count: 1 };
    },
  } };
  try {
    await withController(db, async (message) => { sentMail = message; }, async (controller) => {
      const forgot = response();
      await controller.forgotPassword({ body: { email: "a@example.com" } }, forgot);
      assert.equal(forgot.statusCode, 200);
      assert.equal(forgot.body.resetUrl, undefined);
      assert.equal(sentMail.to, "a@example.com");
      assert.match(sentMail.subject, /kata sandi/i);
      assert.match(sentMail.text, /15 menit/);
      assert.match(sentMail.text, /abaikan email ini/i);
      const token = sentMail.text.match(/reset-password\/([^\s]+)/)[1];
      assert.match(sentMail.html, new RegExp(`href="https://frontend\\.example\\.com/reset-password/${token}"`));
      assert.match(sentMail.html, /15 menit/);

      const loginToken = jwt.sign({ id: 7, role: "DONATUR" }, process.env.JWT_SECRET);
      const wrongPurpose = response();
      await controller.resetPasswordWithToken({ body: { token: loginToken, passwordBaru: "new-password" } }, wrongPurpose);
      assert.equal(wrongPurpose.statusCode, 400);

      const reset = response();
      await controller.resetPasswordWithToken({ body: { token, passwordBaru: "new-password" } }, reset);
      assert.equal(reset.statusCode, 200);

      const replay = response();
      await controller.resetPasswordWithToken({ body: { token, passwordBaru: "another-password" } }, replay);
      assert.equal(replay.statusCode, 400);

      sentMail = undefined;
      const unknown = response();
      await controller.forgotPassword({ body: { email: "unknown@example.com" } }, unknown);
      assert.equal(unknown.statusCode, 200);
      assert.equal(unknown.body.message, forgot.body.message);
      assert.equal(sentMail, undefined);
    });
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('successful login for all 13 roles preserves bcrypt and issues account JWT only', async () => {
  const { ALL_ROLES } = require('../roles');
  const bcrypt = require('bcryptjs');
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'login-matrix-test-secret';
  const password = 'test-only-random-passphrase';
  const hash = await bcrypt.hash(password, 10);
  let role;
  const db = { user: { findUnique: async () => ({ id: 17, nama: 'Test', email: 'test@example.invalid', role, password: hash, penerimaBantuan: { status: 'DISETUJUI' } }) } };
  try {
    await withController(db, async () => {}, async controller => {
      for (role of ALL_ROLES) {
        const res = response();
        await controller.login({ body: { email: 'test@example.invalid', password } }, res);
        assert.equal(res.statusCode, 200, role);
        assert.equal(res.body.user.role, role);
        assert.equal(res.body.user.password, undefined);
        assert.ok(Array.isArray(res.body.user.permissions));
        const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
        assert.equal(decoded.id, 17); assert.equal(decoded.role, role); assert.equal(decoded.purpose, undefined);
        assert.equal(decoded.exp - decoded.iat, 86400);
      }
    });
  } finally { if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret; }
});

test('Resend HTTPS sends the reset template, handles failure, and requires a sender', async () => {
  const keys = ['RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO', 'CLIENT_URL', 'JWT_SECRET'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const originalFetch = global.fetch;
  const originalError = console.error;
  Object.assign(process.env, {
    RESEND_API_KEY: 're_test', EMAIL_FROM: 'Yayasan <noreply@example.com>',
    EMAIL_REPLY_TO: 'contact@example.com', CLIENT_URL: 'https://frontend.example.com', JWT_SECRET: 'test-recovery-secret',
  });
  let calls = 0;
  let providerOk = true;
  global.fetch = async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer re_test');
    assert.ok(options.signal instanceof AbortSignal);
    const mail = JSON.parse(options.body);
    assert.deepEqual(mail.to, ['a@example.com']);
    assert.equal(mail.from, process.env.EMAIL_FROM);
    assert.equal(mail.reply_to, 'contact@example.com');
    assert.match(mail.text, /https:\/\/frontend.example.com\/reset-password\//);
    assert.match(mail.html, /15 menit/);
    return { ok: providerOk, status: providerOk ? 200 : 403 };
  };
  const db = { user: { findUnique: async ({where}) => where.email === 'a@example.com' ? {id: 7, email: 'a@example.com', password: 'hash'} : null } };
  try {
    await withController(db, () => { throw new Error('SMTP must not be used'); }, async controller => {
      const success = response();
      await controller.forgotPassword({body: {email: 'a@example.com'}}, success);
      assert.equal(success.statusCode, 200);
      assert.equal(success.body.resetUrl, undefined);
      const unknown = response();
      await controller.forgotPassword({body: {email: 'unknown@example.com'}}, unknown);
      assert.equal(unknown.body.message, success.body.message);
      assert.equal(calls, 1);
      providerOk = false;
      console.error = () => {};
      const failed = response();
      await controller.forgotPassword({body: {email: 'a@example.com'}}, failed);
      assert.equal(failed.statusCode, 503);
      assert.equal(failed.body.resetUrl, undefined);
      delete process.env.EMAIL_FROM;
      const missing = response();
      await controller.forgotPassword({body: {email: 'a@example.com'}}, missing);
      assert.equal(missing.statusCode, 503);
      assert.equal(calls, 2);
    });
  } finally {
    global.fetch = originalFetch;
    console.error = originalError;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('recovery failures log only safe codes, never reset tokens or transport details', async () => {
  const keys = ['RESEND_API_KEY', 'EMAIL_FROM', 'CLIENT_URL', 'JWT_SECRET'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const previousError = console.error;
  const messages = [];
  Object.assign(process.env, {RESEND_API_KEY: 're_testonly', EMAIL_FROM: 'noreply@example.com', CLIENT_URL: 'invalid-origin', JWT_SECRET: 'test-only-recovery-secret'});
  console.error = (...args) => messages.push(args);
  try {
    await withController({user: {findUnique: async () => ({id: 7, email: 'a@example.com', password: 'hash'})}}, async () => {}, async controller => {
      const res = response();
      await controller.forgotPassword({body: {email: 'a@example.com'}}, res);
      assert.equal(res.statusCode, 503);
      const logs = JSON.stringify(messages);
      assert.match(logs, /ERR_INVALID_URL/);
      assert.equal(logs.includes('reset-password'), false);
      assert.equal(logs.includes('eyJ'), false);
      assert.equal(logs.includes('invalid-origin'), false);
    });
  } finally {
    console.error = previousError;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
