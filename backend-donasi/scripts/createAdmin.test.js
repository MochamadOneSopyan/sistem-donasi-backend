const test=require('node:test');const assert=require('node:assert/strict');const {createAdmin}=require('./createAdmin');
test('explicit bootstrap never overwrites an existing account',async()=>{
 let writes=0;const db={user:{findUnique:async()=>({id:7}),create:async()=>{writes++;}}};
 assert.deepEqual(await createAdmin(db,{ADMIN_EMAIL:'test@example.invalid',ADMIN_INITIAL_PASSWORD:'synthetic-test-passphrase'}),{created:false});assert.equal(writes,0);
});
test('explicit bootstrap validates required environment before accessing database',async()=>{
 const db={user:{findUnique:async()=>assert.fail('database accessed for invalid configuration')}};
 await assert.rejects(()=>createAdmin(db,{}));await assert.rejects(()=>createAdmin(db,{ADMIN_EMAIL:'test@example.invalid',ADMIN_INITIAL_PASSWORD:'short'}));
});
