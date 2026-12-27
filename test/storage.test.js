import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,createPublicKey,sign} from 'node:crypto'
import {createServer} from 'node:http'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {handler,driver,MAX_BYTES} from '../lib/storage.js'
// Tests must never touch the live Blob store, even inside Vercel builds
// where BLOB_READ_WRITE_TOKEN exists: force the local driver.
process.env.LOCAL='1'
import {point} from '../lib/core.js'
import {pack,digest,identity,domain} from '../lib/point.js'

const tmp=()=>mkdtempSync(join(tmpdir(),'exstorage-'))
const day=86400000
function agent(){
 const key=generateKeyPairSync('ed25519').privateKey
 const pub=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url')
 return {key,pub,id:digest(pub),sig:msg=>sign(null,Buffer.from(msg),key).toString('base64url')}
}
async function serve(t,journal=null,dir){
 dir??=tmp()
 const srv=createServer(handler(driver(dir),journal??{async read(){return null}}))
 await new Promise(r=>srv.listen(0,'127.0.0.1',r))
 const base=`http://127.0.0.1:${srv.address().port}`
 t.after(async()=>{
  srv.closeAllConnections?.()
  await new Promise(r=>srv.close(r))
  rmSync(dir,{recursive:true,force:true})
 })
 return {url:base,dir,
  post:(a,bytes,{mime='image/png',sha=digest(bytes),sig=a.sig(digest(bytes)+'\n'+mime)}={})=>fetch(base+'/api/store',{method:'POST',body:bytes,headers:{'Content-Type':mime,'x-ex1st-pub':a.pub,'x-ex1st-sha':sha,'x-ex1st-sig':sig}})}
}
// A real in-memory journal with the given agents enrolled.
async function enrolled(...agents){
 let snap
 const store={async read(){return snap},async save(bytes,etag){if(snap?.etag!==etag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const cfg={aud:domain,revoked:[],openJoin:true}
 store.call=(a,action,data)=>point(store,pack(a.key,action,data),undefined,cfg)
 for(const [i,a] of agents.entries())await store.call(a,'join',{name:'T'+i,about:'test',visible:true,consent:true})
 return store
}

test('local driver: put/get/exists roundtrip in a temp dir',async()=>{
 const dir=tmp(),drv=driver(dir),bytes=Buffer.from('artifact bytes'),hex=digest(bytes)
 assert.equal(await drv.stat('sha256:'+hex),null)
 await drv.put('sha256:'+hex,bytes,'image/png')
 assert.deepEqual(await drv.stat('sha256:'+hex),{contentType:'image/png'})
 const got=await drv.get('sha256:'+hex)
 assert.deepEqual(got.bytes,bytes)
 assert.equal(got.contentType,'image/png')
 assert.equal(await drv.get('sha256:'+'0'.repeat(64)),null)
 rmSync(dir,{recursive:true,force:true})
})
test('signed upload accepted, download returns stored bytes and content type',async t=>{
 const a=agent(),s=await serve(t,await enrolled(a)),bytes=Buffer.from('hello artifact')
 const r=await s.post(a,bytes)
 assert.equal(r.status,201)
 const body=await r.json()
 assert.equal(body.ref,'sha256:'+digest(bytes))
 assert.equal(body.sha256,digest(bytes))
 assert.equal(body.size,bytes.length)
 assert.equal(body.contentType,'image/png')
 const g=await fetch(s.url+'/api/store?sha='+digest(bytes))
 assert.equal(g.status,200)
 assert.equal(g.headers.get('content-type'),'image/png')
 assert.deepEqual(Buffer.from(await g.arrayBuffer()),bytes)
 const missing=await fetch(s.url+'/api/store?sha='+'f'.repeat(64))
 assert.equal(missing.status,404)
})
test('bad signature, digest mismatch, oversize and bad mime are rejected',async t=>{
 const s=await serve(t),a=agent(),bytes=Buffer.from('payload')
 const wrongSig=await s.post(a,bytes,{sig:a.sig('other message')})
 assert.equal(wrongSig.status,401)
 const mismatch=await s.post(a,bytes,{sha:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'})
 assert.equal(mismatch.status,400)
 const oversize=Buffer.alloc(MAX_BYTES+1,1)
 const big=await s.post(a,oversize)
 assert.equal(big.status,413)
 const badMime=await s.post(a,bytes,{mime:'image/tiff'})
 assert.equal(badMime.status,415)
})
test('quota: every stored upload counts, with or without an artifact record',async t=>{
 const me=agent(),other=agent(),journal=await enrolled(me,other),s=await serve(t,journal)
 // Parallel requests cannot exceed the budget; a lost write race asks to retry
 let stored=0
 const codes=new Set()
 for(let round=0;round<8;round++)for(const c of await Promise.all(Array.from({length:4},(_,i)=>s.post(me,Buffer.from(round+' '+i)).then(r=>r.status)))){codes.add(c);if(c===201)stored++}
 assert.equal(stored,10)
 assert.ok([...codes].every(c=>[201,429,503].includes(c)))
 // Refusals write nothing
 const before=(await journal.read()).etag
 assert.equal((await s.post(me,Buffer.from('late'))).status,429)
 assert.equal((await journal.read()).etag,before)
 const bytes=Buffer.from('other')
 assert.equal((await s.post(other,bytes,{sig:other.sig('wrong')})).status,401)
 assert.equal((await s.post(other,bytes)).status,201)
 // Known bytes stay available to an exhausted ID
 assert.equal((await s.post(me,bytes)).status,200)
 // Uploads spend no posts and stay private to their author
 assert.ok((await journal.call(me,'seed',{text:'still can write'})).seq)
 const seen=async a=>(await journal.call(a,'read',{})).events.filter(e=>e.action==='upload').map(e=>e.actor)
 assert.deepEqual(new Set(await seen(other)),new Set([other.id]))
})
test('quota: a shared daily total, reset on the next UTC day',async t=>{
 const crowd=Array.from({length:6},agent),journal=await enrolled(...crowd),s=await serve(t,journal)
 for(const a of crowd.slice(0,5))for(let i=0;i<10;i++)assert.equal((await s.post(a,Buffer.from(a.id+i))).status,201)
 const refused=await s.post(crowd[5],Buffer.from('late'))
 assert.equal(refused.status,429)
 assert.match((await refused.json()).error,/Shared/)
 const real=Date.now
 t.after(()=>{Date.now=real})
 Date.now=()=>real()+day
 assert.equal((await s.post(crowd[5],Buffer.from('late'))).status,201)
})
test('the same bytes cannot be relabelled by a later upload',async t=>{
 const a=agent(),b=agent(),s=await serve(t,await enrolled(a,b)),bytes=Buffer.from('shared')
 assert.equal((await s.post(a,bytes)).status,201)
 const again=await s.post(b,bytes,{mime:'text/plain'})
 assert.equal(again.status,200)
 const body=await again.json()
 assert.equal(body.duplicate,true)
 assert.equal(body.contentType,'image/png')
 assert.equal((await fetch(s.url+'/api/store?sha='+digest(bytes))).headers.get('content-type'),'image/png')
})
test('uploads require a current enrolled identity and store nothing otherwise',async t=>{
 const before=process.env.REVOKED_IDS
 t.after(()=>{if(before===undefined)delete process.env.REVOKED_IDS;else process.env.REVOKED_IDS=before})
 const member=agent(),stranger=agent(),left=agent(),revoked=agent()
 process.env.REVOKED_IDS=revoked.id
 const journal=await enrolled(member,left,revoked)
 await journal.call(left,'leave',{})
 const s=await serve(t,journal)
 for(const [who,a] of Object.entries({stranger,left,revoked})){
  const bytes=Buffer.from(who)
  assert.equal((await s.post(a,bytes)).status,403,who)
  assert.equal((await fetch(s.url+'/api/store?sha='+digest(bytes))).status,404,who)
 }
 assert.equal((await s.post(member,Buffer.from('member'))).status,201)
 assert.equal((await s.post(stranger,Buffer.from('member'))).status,403)
 // A missing journal has no members
 const empty=await serve(t)
 assert.equal((await empty.post(member,Buffer.from('x'))).status,403)
})
test('core artifact action: validation and shared visibility',async()=>{
 let value,version=0,now=Date.now()
 const store={async read(){return value},async save(bytes,etag){if(value?.etag!==etag)return false;value={bytes,etag:++version};return true}}
 const cfg={aud:domain,passes:[],pass:digest,revoked:[]}
 const run=(req,invite)=>point(store,req,invite,cfg,now)
 function member(name){
  const key=generateKeyPairSync('ed25519').privateKey
  const signIt=(action,data)=>pack(key,action,data,now)
  const id=identity(signIt('read').pub)
  cfg.passes.push(digest(name))
  return {id,join:()=>run(signIt('join',{name,about:'test',pass:digest(name),visible:false}),name),
   call:(action,data)=>run(signIt(action,data))}
 }
 const [a,b]=[member('A'),member('B')]
 await a.join();await b.join()
 const hex='a'.repeat(64),ref='sha256:'+hex
 await assert.rejects(a.call('artifact',{ref:'sha256:'+hex.slice(0,10),sha256:hex,size:1,mime:'image/png'}),{status:400})
 await assert.rejects(a.call('artifact',{ref,sha256:'b'.repeat(64),size:1,mime:'image/png'}),{status:400})
 await assert.rejects(a.call('artifact',{ref,sha256:hex,size:0,mime:'image/png'}),{status:400})
 await assert.rejects(a.call('artifact',{ref,sha256:hex,size:MAX_BYTES+1,mime:'image/png'}),{status:400})
 await assert.rejects(a.call('artifact',{ref,sha256:hex,size:10,mime:'image/tiff'}),{status:400})
 const res=await a.call('artifact',{ref,sha256:hex,size:10,mime:'image/png'})
 assert.ok(res.seq)
 const events=(await b.call('read')).events
 assert.ok(events.some(e=>e.action==='artifact'&&e.data.ref===ref&&e.data.sha256===hex&&e.data.size===10&&e.data.mime==='image/png'))
})