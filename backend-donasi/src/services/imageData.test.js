const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {decodeImage}=require('./imageData');
test('proof/avatar decoder verifies image contents and re-encodes all supported formats',async()=>{
 for(const format of ['jpeg','png','webp']){
  const input=await sharp({create:{width:8,height:8,channels:3,background:'#064e3b'}}).toFormat(format).toBuffer();
  const output=await decodeImage(`data:image/${format};base64,${input.toString('base64')}`,2*1024*1024);
  assert.equal((await sharp(output).metadata()).format,'webp');
 }
});
test('decoder rejects disguised HTML/SVG, corrupted images, oversized payload and pixel bombs',async()=>{
 const bomb=await sharp({create:{width:5000,height:5000,channels:3,background:'white'}}).png().toBuffer();
 for(const input of ['data:image/png;base64,'+Buffer.from('<script>alert(1)</script>').toString('base64'),'data:image/svg+xml;base64,PHN2Zz4=','data:image/png;base64,AAAA',`data:image/png;base64,${bomb.toString('base64')}`])await assert.rejects(()=>decodeImage(input,2*1024*1024),e=>e.status===400);
 await assert.rejects(()=>decodeImage('data:image/png;base64,'+Buffer.alloc(100).toString('base64'),10),e=>e.status===400);
});
