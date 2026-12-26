import { createHash, createPublicKey, verify, sign } from 'node:crypto'

export const digest=b=>createHash('sha256').update(b).digest('hex')
export const identity=k=>digest(k)
export const domain='ex1st.co'
export const pack=(key,action,data={},now=Date.now(),aud=domain)=>{
  const pub=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url')
  const payload=Buffer.from(JSON.stringify({v:1,aud,action,data,at:now,nonce:crypto.randomUUID()})).toString('base64url')
  const signature=sign(null,Buffer.from('EX1ST/1.'+payload),key).toString('base64url')
  return {pub,payload,signature}
}
export function check(ok,status=400,msg='Invalid request'){
  if(!ok)throw Object.assign(new Error(msg),{status})
}
export function unpack(request,now,aud){
  const {pub,payload,signature}=request||{}
  check([pub,payload,signature].every(s=>typeof s==='string'&&/^[a-zA-Z0-9_-]+$/.test(s))&&pub.length===59&&signature.length===86&&payload.length<11000)
  let key,body
  try{
    key=createPublicKey({key:Buffer.from(pub,'base64url'),format:'der',type:'spki'})
    body=JSON.parse(Buffer.from(payload,'base64url').toString())
  }catch{check(false)}
  check(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64url')===pub&&verify(null,Buffer.from('EX1ST/1.'+payload),key,Buffer.from(signature,'base64url')),401,'Invalid signature')
  check(body?.v===1&&body.aud===aud&&Number.isSafeInteger(body.at)&&Math.abs(now-body.at)<300000&&typeof body.nonce==='string'&&body.nonce.length===36,401,'Wrong destination or stale request')
  check(typeof body.action==='string'&&body.data&&typeof body.data==='object'&&!Array.isArray(body.data))
  return {actor:identity(pub),id:digest(payload),action:body.action,d:body.data,pub,payload,signature}
}
