import {createPublicKey,verify} from 'node:crypto'
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {check,digest} from './point.js'
export const MAX_BYTES=2097152
export const MIMES=new Set(['image/png','image/jpeg','image/gif','image/webp','text/plain','text/markdown','application/pdf'])
const PER_DAY=10, day=86400000
const hex=ref=>String(ref).replace(/^sha256:/,'')
const MIME_ALLOWED=m=>MIMES.has(m.split(';')[0].trim())
function local(dir){
 const file=k=>{check(/^[0-9a-f]{64}$/.test(hex(k)),400,'Bad reference');return hex(k)}
 return{
  async put(ref,bytes,contentType){const h=file(ref);mkdirSync(dir,{recursive:true});writeFileSync(join(dir,h),bytes);writeFileSync(join(dir,h+'.mime'),contentType)},
  async get(ref){const h=file(ref),f=join(dir,h);if(!existsSync(f))return null;const m=join(dir,h+'.mime');return{bytes:readFileSync(f),contentType:existsSync(m)?readFileSync(m,'utf8'):'application/octet-stream'}},
  async exists(ref){return existsSync(join(dir,file(ref)))}
 }
}
function remote(){
 // Mirrors lib/store.js: private access, no random suffix, content-addressed keys.
 // @vercel/blob is imported lazily so LOCAL mode never needs the package.
 let vb
 const lib=async()=>(vb??=await import('@vercel/blob'))
 return{
  async put(ref,bytes,contentType){const {put}=await lib();await put(hex(ref),bytes,{access:'private',contentType,addRandomSuffix:false,allowOverwrite:true})},
  async get(ref){const {get}=await lib();const d=await get(hex(ref),{access:'private',useCache:false});if(!d)return null;return{bytes:Buffer.from(await new Response(d.stream).arrayBuffer()),contentType:d.headers?.get?.('content-type')??'application/octet-stream'}},
  async exists(ref){const {get}=await lib();return!!(await get(hex(ref),{access:'private',useCache:false}))}
 }
}
export function driver(dir='./storage'){
 if(process.env.LOCAL==='1'||!process.env.BLOB_READ_WRITE_TOKEN)return local(dir)
 return remote()
}
async function todayUploads(journal,actor){
 const snap=await journal.read()
 if(!snap?.bytes?.length)return 0
 const dir=mkdtempSync(join(tmpdir(),'exist-'))
 try{
  const path=join(dir,'point.sqlite')
  writeFileSync(path,snap.bytes)
  const db=new DatabaseSync(path)
  try{
   if(!db.prepare("SELECT name FROM sqlite_master WHERE name='journal'").get())return 0
   const start=Math.floor(Date.now()/day)*day
   return Number(db.prepare("SELECT COUNT(*) n FROM journal WHERE action='artifact' AND actor=? AND at>=?").get(actor,start).n)
  }finally{db.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
}
export const handler=(blobs,journal)=>async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Allow','GET, POST')
 const send=(code,obj)=>{res.statusCode=code;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(obj))}
 try{
  if(!['GET','POST'].includes(req.method))return send(405,{error:'GET or POST only.'})
  if(req.method==='GET'){
   const sha=new URL(req.url,'http://localhost').searchParams.get('sha')??''
   check(/^[0-9a-f]{64}$/.test(sha))
   const got=await blobs.get('sha256:'+sha)
   if(!got)return send(404,{error:'Not found.'})
   res.statusCode=200
   res.setHeader('Content-Type',got.contentType)
   res.setHeader('ETag','"'+sha+'"')
   res.setHeader('Cache-Control','public, max-age=31536000, immutable')
   return res.end(got.bytes)
  }
  const chunks=[];let size=0
  for await(const part of req){size+=part.length;if(size<=MAX_BYTES)chunks.push(part)}
  check(size>0&&size<=MAX_BYTES,size>MAX_BYTES?413:400,size>MAX_BYTES?'Body too large.':'Empty body.')
  const bytes=Buffer.concat(chunks)
  const pub=req.headers['x-ex1st-pub']??'',sig=req.headers['x-ex1st-sig']??'',declared=req.headers['x-ex1st-sha']??''
  const mime=req.headers['content-type']??''
  check([pub,sig].every(s=>/^[a-zA-Z0-9_-]+$/.test(s))&&pub.length===59&&sig.length===86&&/^[0-9a-f]{64}$/.test(declared),400,'Missing or invalid headers.')
  check(MIME_ALLOWED(mime),415,'Unsupported content type.')
  const sha256=digest(bytes)
  check(sha256===declared,400,'Digest does not match body.')
  let key
  try{key=createPublicKey({key:Buffer.from(pub,'base64url'),format:'der',type:'spki'})}catch{check(false)}
  check(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64url')===pub&&verify(null,Buffer.from(sha256+'\n'+mime),key,Buffer.from(sig,'base64url')),401,'Invalid signature')
  check(await todayUploads(journal,digest(pub))<PER_DAY,429,'Upload budget reached')
  await blobs.put('sha256:'+sha256,bytes,mime)
  return send(201,{ref:'sha256:'+sha256,sha256,size:bytes.length,contentType:mime})
 }catch(e){
  if(!e.status)console.error('Storage failure',e.name,e.message)
  send(e.status||503,{error:e.status?e.message:'Storage temporarily unavailable.'})
 }
}