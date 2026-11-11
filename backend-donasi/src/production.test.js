const test=require('node:test');
const assert=require('node:assert/strict');
const bcrypt=require('bcryptjs');
const ExcelJS=require('exceljs');
test('HTTP black-box real handlers: login, donation, assistance, distribution and export with mock database',async()=>{
 const dbPath=require.resolve('./db'),previousDb=require.cache[dbPath],oldSecret=process.env.JWT_SECRET;
 process.env.JWT_SECRET='local-test-secret-longer-than-32-characters';
 const password=await bcrypt.hash('test-only-passphrase',10);
 const users=[{id:7,role:'DONATUR'},{id:2,role:'BENDAHARA'},{id:3,role:'PENERIMA_BANTUAN'},{id:4,role:'KETUA'},{id:5,role:'HUMAS'}].map(u=>({...u,nama:'Synthetic user',email:`test${u.id}@example.invalid`,password,penerimaBantuan:{status:'DISETUJUI'}}));
 const donations=[],applications=[],distributions=[];let balance=0;
 const select=(obj,fields)=>!obj?null:fields?Object.fromEntries(Object.keys(fields).filter(k=>k in obj).map(k=>[k,obj[k]])):obj;
 const db={ $queryRaw:async()=>[{id:3,status:'DISETUJUI'}],user:{findUnique:async({where,select:fields})=>select(users.find(u=>where.id===u.id||where.email===u.email),fields)},
 programDonasi:{findMany:async()=>[],findUnique:async()=>({id:1}),update:async({data})=>{balance+=data.terkumpul.increment;}},
 donasi:{findUnique:async({where,select:fields})=>select(donations.find(d=>where.id===d.id||(where.requestId&&where.requestId===d.requestId)),fields),create:async({data})=>{const d={id:1,...data};donations.push(d);return d;},findMany:async({where}={})=>donations.filter(d=>!where||d.donaturId===where.donaturId),updateMany:async({where,data})=>{const d=donations.find(d=>where.id===d.id&&(!where.status||where.status===d.status));if(!d)return{count:0};Object.assign(d,data);return{count:1};}},
 pengajuanBantuan:{findFirst:async({where})=>applications.find(a=>a.userId===where.userId&&a.status===where.status),create:async({data})=>{const a={id:1,...data,user:{nama:'Synthetic user'}};applications.push(a);return a;},findUnique:async()=>applications[0],updateMany:async({where,data})=>{const a=applications.find(a=>where.id===a.id&&where.status===a.status);if(!a)return{count:0};Object.assign(a,data);return{count:1};}},
 penyaluranBantuan:{create:async({data})=>{const d={id:1,...data,tanggalSalur:new Date(),program:{judul:'Synthetic program'},penerima:{user:{nama:'Synthetic recipient'}}};distributions.push(d);return d;},findMany:async()=>distributions}};
 db.$transaction=async fn=>fn(db);require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:db};
 const app=require('../index');const server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject);});const base=`http://127.0.0.1:${server.address().port}/api`;
 const send=(path,method='GET',body,token)=>fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});
 const login=async id=>{const r=await send('/auth/login','POST',{email:`test${id}@example.invalid`,password:'test-only-passphrase'});assert.equal(r.status,200);return(await r.json()).token;};
 try{
  const pub=await send('/program');assert.equal(pub.status,200);assert.equal(pub.headers.get('x-content-type-options'),'nosniff');
  const cors=await fetch(base+'/program',{headers:{Origin:'https://evil.vercel.app'}});assert.equal(cors.headers.get('access-control-allow-origin'),null);
  assert.equal((await send('/admin/donasi')).status,401);assert.equal((await send('/auth/login','POST',{email:'missing@example.invalid',password:'wrong'})).status,401);
  const donor=await login(7),finance=await login(2),applicant=await login(3),leader=await login(4),operator=await login(5);
  assert.equal((await send('/donasi','POST',{programId:1,jumlah:20000,requestId:'123e4567-e89b-42d3-a456-426614174099'},donor)).status,201);assert.equal(balance,0);
  assert.equal((await send('/donasi/1/verifikasi','PUT',{status:'BERHASIL'},donor)).status,403);
  assert.equal((await send('/donasi/1/verifikasi','PUT',{status:'BERHASIL'},finance)).status,200);assert.equal(balance,20000);
  assert.equal((await send('/donasi/1/verifikasi','PUT',{status:'BERHASIL'},finance)).status,409);assert.equal(balance,20000);
  assert.equal((await(await send('/donasi/saya','GET',undefined,donor)).json()).data.length,1);
  assert.equal((await send('/pengajuan','POST',{judul:'Bantuan',deskripsi:'Data sintetis',jumlahDiajukan:10000},applicant)).status,201);
  assert.equal((await send('/admin/pengajuan/1/verifikasi','PUT',{status:'DISETUJUI'},finance)).status,403);
  assert.equal((await send('/admin/pengajuan/1/verifikasi','PUT',{status:'DISETUJUI'},leader)).status,200);
  assert.equal((await send('/penyaluran','POST',{programId:1,penerimaId:3,jumlah:-100},operator)).status,400);
  assert.equal((await send('/penyaluran','POST',{programId:1,penerimaId:3,jumlah:10000},operator)).status,201);
  const pdf=await send('/laporan/pdf','GET',undefined,finance);assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  const excel=await send('/laporan/excel','GET',undefined,finance);assert.equal(excel.status,200);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await excel.arrayBuffer()));assert.equal(workbook.worksheets[0].rowCount,2);
  const malformed=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{broken'});assert.equal(malformed.status,400);assert.equal((await malformed.text()).includes('SyntaxError'),false);
  const missing=await send('/does-not-exist');assert.equal(missing.status,404);assert.match(missing.headers.get('content-type'),/json/);
 }finally{await new Promise(resolve=>server.close(resolve));if(previousDb)require.cache[dbPath]=previousDb;else delete require.cache[dbPath];if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;}
});
