const test = require("node:test");
const assert = require("node:assert/strict");

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

function withController(fakePrisma, run) {
  const dbPath = require.resolve("../db");
  const controllerPath = require.resolve("./donasiController");
  const originalDb = require.cache[dbPath];
  const originalController = require.cache[controllerPath];
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-secret-with-enough-entropy-for-unit-tests";
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePrisma };
  delete require.cache[controllerPath];
  const controller = require("./donasiController");
  return Promise.resolve().then(() => run(controller)).finally(() => {
    if (originalDb) require.cache[dbPath] = originalDb; else delete require.cache[dbPath];
    if (originalController) require.cache[controllerPath] = originalController; else delete require.cache[controllerPath];
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  });
}

test("permintaan donasi berulang memakai transaksi yang sama tanpa menaikkan saldo", async () => {
  let stored = null;
  let creates = 0;
  const db = { donasi: {
    findUnique: async ({ where }) => stored?.requestId === where.requestId ? stored : null,
    create: async ({ data }) => { creates++; stored = { id: 21, ...data }; return stored; },
  } };
  db.$transaction = async fn => fn({ ...db, $queryRaw: async () => [{ id: 3 }] });
  await withController(db, async (controller) => {
    const requestId = "123e4567-e89b-42d3-a456-426614174000";
    const req = { body: { programId: 3, jumlah: 20000, requestId }, headers: {} };
    const first = response();
    const second = response();
    await controller.createDonasi(req, first);
    req.headers["x-donation-proof-token"] = first.body.proofToken;
    await controller.createDonasi(req, second);
    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 200);
    assert.equal(first.body.data.id, second.body.data.id);
    assert.equal(creates, 1);
    assert.ok(first.body.proofToken);
  });
});

test("verifikasi ganda hanya menambah dana program sekali", async () => {
  let status = "PENDING";
  let balance = 0;
  const donation = { id: 7, jumlah: 50000, programId: 2 };
  const db = {
    donasi: {
      updateMany: async ({ where, data }) => {
        if (where.id !== 7 || status !== "PENDING") return { count: 0 };
        status = data.status;
        return { count: 1 };
      },
      findUnique: async () => ({ ...donation, status }),
    },
    programDonasi: { update: async ({ data }) => { balance += data.terkumpul.increment; } },
  };
  db.$transaction = async (fn) => fn(db);
  await withController(db, async (controller) => {
    const req = { params: { id: "7" }, body: { status: "BERHASIL" } };
    const first = response();
    const second = response();
    await Promise.all([controller.verifikasiDonasi(req, first), controller.verifikasiDonasi(req, second)]);
    assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 409]);
    assert.equal(balance, 50000);
  });
});

test("laporan publik tidak meminta identitas penerima dan menampilkan selisih dana", async () => {
  let disbursementSelect;
  const db = {
    donasi: {
      aggregate: async () => ({ _sum: { jumlah: 100000 }, _count: { id: 1 } }),
      findMany: async () => [],
    },
    penyaluranBantuan: {
      aggregate: async () => ({ _sum: { jumlahBantuan: 120000 }, _count: { id: 1 } }),
      findMany: async (query) => {
        if (query.take) disbursementSelect = query.select;
        return [];
      },
    },
    programDonasi: { findMany: async () => [] },
  };
  await withController(db, async (controller) => {
    const res = response();
    await controller.getLaporanTransparansi({}, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.sisaSaldo, -20000);
    assert.deepEqual(Object.keys(disbursementSelect).sort(), ["id", "jumlahBantuan", "program", "tanggalSalur"]);
    assert.ok(res.body.data.laporanDibuatPada);
  });
});

test("bukti pembayaran hanya dapat dibaca pemilik akun atau pengurus", async () => {
  const db = { donasi: { findUnique: async () => ({ donaturId: 4, buktiPembayaran: "/uploads/bukti/bukti-1234-1.jpg" }) } };
  await withController(db, async (controller) => {
    const forbidden = response();
    await controller.getBuktiDonasi({ params: { id: "7" }, user: { id: 5, role: "DONATUR" } }, forbidden);
    assert.equal(forbidden.statusCode, 403);

    const owner = { ...response(), set(name, value) { this.headers ??= {}; this.headers[name] = value; return this; }, sendFile(file) { this.file = file; return this; } };
    await controller.getBuktiDonasi({ params: { id: "7" }, user: { id: 4, role: "DONATUR" } }, owner);
    assert.match(owner.file, /uploads\/bukti\/bukti-1234-1\.jpg$/);
    assert.equal(owner.headers["Cache-Control"], "private, no-store");
  });
});

test('requestId alone cannot disclose another donation or mint its proof capability', async () => {
  const stored = { id: 21, programId: 3, jumlah: 20000, donaturId: 4 };
  await withController({ donasi: { findUnique: async () => stored } }, async controller => {
    for (const user of [undefined, { id: 5, role: 'DONATUR' }]) {
      const res = response();
      await controller.createDonasi({ body: { programId: 3, jumlah: 20000, requestId: '123e4567-e89b-42d3-a456-426614174000' }, headers: {}, user }, res);
      assert.equal(res.statusCode, user ? 403 : 401);
      assert.equal(res.body.data, undefined); assert.equal(res.body.proofToken, undefined);
    }
  });
});

test('anonymous proof cannot replace ownership of an account donation', async () => {
  const jwt = require('jsonwebtoken');
  await withController({ donasi: { findUnique: async () => ({ id: 21, donaturId: 4, status: 'PENDING' }) } }, async controller => {
    const proof = jwt.sign({ purpose: 'donation-proof', donationId: 21 }, process.env.JWT_SECRET);
    const res = response();
    await controller.uploadBuktiDonasi({ params: { id: '21' }, body: { buktiPembayaran: 'not-written' }, headers: { 'x-donation-proof-token': proof }, user: { id: 5, role: 'DONATUR' } }, res);
    assert.equal(res.statusCode, 403);
  });
});

test('distribution rejects malformed amounts before accessing database', async () => {
  await withController({}, async controller => {
    for (const jumlah of [-10, 0, '500x', 'Infinity', [], 12.5]) {
      const res=response(); await controller.createPenyaluran({body:{programId:1,penerimaId:2,jumlah}},res); assert.equal(res.statusCode,400);
    }
  });
});

test('distribution uses profile PK exclusively and requires approved recipient and existing program', async () => {
  let status='DISETUJUI'; let program={id:1};let saved;
  const tx={ $queryRaw: async (strings,...ids)=>{if(strings.join('').includes('penerimabantuan')){assert.equal(ids[0],2);return[{id:2,status}];}return [{id:1}];}, programDonasi:{findUnique:async()=>program},penyaluranBantuan:{create:async({data})=>{saved=data;return{id:3,...data};}} };
  await withController({$transaction:async fn=>fn(tx)},async controller=>{
    const req={body:{programId:1,penerimaId:2,jumlah:50000,keterangan:'Bantuan pangan'}};
    const ok=response();await controller.createPenyaluran(req,ok);assert.equal(ok.statusCode,201);assert.equal(saved.penerimaId,2);assert.equal(saved.jumlahBantuan,50000);
    status='VERIFIKASI';const pending=response();await controller.createPenyaluran(req,pending);assert.equal(pending.statusCode,409);
    status='DISETUJUI';program=null;const missing=response();await controller.createPenyaluran(req,missing);assert.equal(missing.statusCode,404);
  });
});

test('donation cannot create an orphan when its program is missing',async()=>{
 const db={$transaction:async fn=>fn({$queryRaw:async()=>[],donasi:{create:async()=>assert.fail('orphan write')}})};
 await withController(db,async controller=>{const res=response();await controller.createDonasi({headers:{},body:{programId:99,jumlah:20000}},res);assert.equal(res.statusCode,404);});
});
