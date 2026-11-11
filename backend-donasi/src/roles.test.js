const test = require("node:test");
const assert = require("node:assert/strict");
const { authorize, isAdmin } = require("./middleware/authMiddleware");
const { can, STAFF_ROLES, ALL_ROLES, PERMISSIONS, ROLE_GROUPS, GROUP_PERMISSIONS } = require("./roles");


function run(middleware, role) {
  let status = 200;
  let nextCalled = false;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  middleware({ user: role ? { role } : undefined }, res, () => { nextCalled = true; });
  return nextCalled ? 200 : status;
}

test("hanya Admin Sistem boleh mengelola pengguna dan role", () => {
  for (const role of ALL_ROLES) {
    for (const permission of ["user.view", "user.create", "user.update", "user.delete", "user.password.reset", "user.role.assign"]) {
      assert.equal(can(role, permission), role === "ADMIN_SISTEM", `${role} ${permission}`);
    }
    assert.equal(run(isAdmin, role), role === "ADMIN_SISTEM" ? 200 : 403);
    assert.equal(can(role, "unknown"), false);
    assert.equal(can(role, "publication.manage"), false);
  }
});

test("semua anggota kelompok memiliki permission identik termasuk alias", () => {
  assert.equal(Object.keys(ROLE_GROUPS).length, 6);
  assert.deepEqual(Object.values(ROLE_GROUPS).flat().sort(), [...ALL_ROLES].sort());
  for (const [group, roles] of Object.entries(ROLE_GROUPS)) {
    for (const role of roles) {
      for (const permission of Object.keys(PERMISSIONS)) assert.equal(can(role, permission), can(roles[0], permission), `${group}: ${role} ${permission}`);
      for (const permission of GROUP_PERMISSIONS[group]) assert.equal(run(authorize(permission), role), 200);
    }
  }
});

test("kelompok baru memperoleh hak yang disepakati dan menolak akses kelompok lain", () => {
  for (const role of ["KETUA", "PENGAWAS", "PEMBINA"]) {
    for (const permission of ["program.delete", "assistance.verify", "assistance.decide", "donation.view"]) assert.equal(can(role, permission), true);
    for (const permission of ["assistance.distribute", "donation.verify", "user.create"]) assert.equal(can(role, permission), false);
  }
  for (const role of ["SEKRETARIS", "BENDAHARA"]) {
    for (const permission of ["donation.verify", "donation.proof.manage", "donor.view", "recipient.view", "assistance.view", "report.export"]) assert.equal(can(role, permission), true);
    for (const permission of ["program.create", "assistance.decide", "assistance.distribute"]) assert.equal(can(role, permission), false);
  }
  for (const role of ["BIDANG_SOSIAL", "BIDANG_PENDIDIKAN", "BIDANG_KESEHATAN", "BIDANG_INFORMATIKA", "HUMAS"]) {
    for (const permission of ["program.delete", "assistance.verify", "assistance.decide", "assistance.distribute", "report.export"]) assert.equal(can(role, permission), true);
    for (const permission of ["donation.view", "donation.verify", "donor.view", "user.role.assign"]) assert.equal(can(role, permission), false);
  }
});

test("donatur, penerima, dan tamu ditolak dari endpoint pengurus", () => {
  for (const permission of ["program.create", "program.update", "program.delete", "donation.verify", "recipient.view", "assistance.decide", "user.create", "user.delete", "report.export"]) {
    assert.equal(run(authorize(permission), "DONATUR"), 403);
    assert.equal(run(authorize(permission), "PENERIMA_BANTUAN"), 403);
    assert.equal(run(authorize(permission), undefined), 401);
  }
});

test("permission yang salah ketik langsung error saat route dibuat", () => {
  assert.throws(() => authorize("PERMISSION_NGASAL"), /tidak dikenal/);
});

test("hanya 13 role murni sesuai Use Case Diagram dan Excel", () => {
  assert.equal(ALL_ROLES.length, 13);
  assert.equal(ALL_ROLES.includes("PENGURUS"), false);
  assert.equal(STAFF_ROLES.includes("DONATUR"), false);

});
