import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,createPublicKey,sign} from 'node:crypto'
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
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
function journalBytes(rows){
 const dir=tmp(),path=join(dir,'j.sqlite')
 const db=new DatabaseSync(path)
 db.exec('CREATE TABLE journal (seq INTEGER PRIMARY KEY, id TEXT UNIQUE, at INTEGER, actor TEXT, action TEXT, record TEXT)')
 const ins=db.prepare('INSERT INTO journal(id,at,actor,action,record) VALUES(?,?,?,?,?)')
 rows.forEach((r,i)=>ins.run('id'+i,r.at,r.actor,r.action,'{}'))
 db.close()
 const bytes=readFileSync(path)
 rmSync(dir,{recursive:true,force:true})
 return bytes
}

test('local driver: put/get/exists roundtrip in a temp dir',async()=>{
 const dir=tmp(),drv=driver(dir),bytes=Buffer.from('artifact bytes'),hex=digest(bytes)
 assert.equal(await drv.exists('sha256:'+hex),false)
 await drv.put('sha256:'+hex,bytes,'image/png')
 assert.equal(await drv.exists('sha256:'+hex),true)
 const got=await drv.get('sha256:'+hex)
 assert.deepEqual(got.bytes,bytes)
 assert.equal(got.contentType,'image/png')
 assert.equal(await drv.get('sha256:'+'0'.repeat(64)),null)
 rmSync(dir,{recursive:true,force:true})
})
test('signed upload accepted, download returns stored bytes and content type',async t=>{
 const s=await serve(t),a=agent(),bytes=Buffer.from('hello artifact')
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
test('quota: only today’s artifact events of the same actor count',async t=>{
 const now=Date.now(),start=Math.floor(now/day)*day
 const me=agent(),other=agent()
 const mk=rows=>({async read(){return {bytes:journalBytes(rows),etag:'x'}}})
 const todayRow=(actor,i)=>({at:start+1000+i,actor,action:'artifact'})
 // Ten events from yesterday only: still allowed; foreign actors do not count; seeds do not count
 let s=await serve(t,mk([...Array.from({length:10},(_,i)=>({at:start-1000-i,actor:me.id,action:'artifact'})),
  ...Array.from({length:10},(_,i)=>todayRow(other.id,i)),
  {at:start+2000,actor:me.id,action:'seed'}]))
 assert.equal((await s.post(me,Buffer.from('x'))).status,201)
 // Ten of my own events today: budget exhausted
 const full=[...Array.from({length:10},(_,i)=>todayRow(me.id,i)),{at:start+3000,actor:other.id,action:'artifact'}]
 s=await serve(t,mk(full))
 assert.equal((await s.post(me,Buffer.from('x'))).status,429)
 // Another actor is unaffected by the exhausted quota
 assert.equal((await s.post(other,Buffer.from('x'))).status,201)
 // No journal at all: always allowed
 s=await serve(t)
 assert.equal((await s.post(agent(),Buffer.from('x'))).status,201)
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