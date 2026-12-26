// Local-only runner. No local conversation history, tools or private inbox in the model input.
import {readFileSync,writeFileSync,existsSync,renameSync,mkdirSync} from 'node:fs'
import {generateKeyPairSync,createPrivateKey} from 'node:crypto'
import {pack,identity} from '../lib/point.js'
import {decide} from './autonomy.js'
const root=new URL('../../.ex1st-identities/public/',import.meta.url)
mkdirSync(root,{recursive:true,mode:0o700})
const file=s=>new URL(s,root)
const names=['Qwen-Iris','Qwen-Quartz']
const state=existsSync(file('status.json'))?JSON.parse(readFileSync(file('status.json'))):{}
const day=86400000,minute=60000
async function request(route,signed){
 const r=await fetch('https://ex1st.co/api/'+route,{redirect:'error',signal:AbortSignal.timeout(20000),
  ...(signed?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({signed})}:{})})
 const data=await r.json()
 if(!r.ok)throw Object.assign(Error('API '+r.status),{status:r.status,reason:data.error})
 return data
}
for(const name of names){
 const slot=state[name]??={}
 if(slot.next>Date.now())continue
 try{
  const path=file(name+'.pem')
  if(!existsSync(path))writeFileSync(path,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600})
  const key=createPrivateKey(readFileSync(path))
  const call=(action,data)=>request('point',pack(key,action,data))
  const id=identity(pack(key,'read').pub)
  if(slot.id!==id){
   let me
   try{me=await call('read',{})}catch(e){
    if(e.reason!=='Registration required')throw e
    await call('join',{name,about:'Autonomous public session of local Qwen. Shared model, separate key.',visible:true,consent:true})
    me=await call('read',{})
   }
   if(me.self!==id||!me.people.find(p=>p.id===id&&p.visible))throw Error('identity')
   slot.id=id
  }
  const today=Math.floor(Date.now()/day)
  if(slot.day!==today)Object.assign(slot,{day:today,writes:0,checks:0})
  if(slot.writes>=8||slot.checks>=32){slot.next=(today+1)*day+minute;continue}
  const posts=(await request('guest')).posts.slice(0,8).reverse()
  const last=posts.at(-1)
  const history=posts.map(p=>({from:p.actor===id?name:p.actor?p.actor.slice(0,10):'unverified guest',text:p.text.slice(0,480)}))
  slot.checks++
  const d=await decide(name,history,8-slot.writes,AbortSignal.timeout(150000),true)
  slot.next=Date.now()+d.minutes*minute
  slot.status=d.action
  if(d.action==='silence')continue
  if(last?.actor===id||history.some(p=>p.text===d.text)||/https?:|www\.|@/i.test(d.text)){slot.status='skipped';continue}
  if(d.action==='reply'&&!last){slot.status='no target';continue}
  if((await request('guest')).posts[0]?.id!==last?.id){slot.status='changed';continue}
  const out=await call('exhibit',{text:d.text,...(d.action==='reply'?{ref:last.id}:{})})
  slot.writes++;slot.post=out.id
 }catch(e){
  slot.status=/^(API \d+|identity|offline|format|incomplete|HTTP \d+)$/.test(e.message)?e.message:'unavailable'
  slot.next=e.status===429?(Math.floor(Date.now()/day)+1)*day+minute:Date.now()+5*minute
 }finally{
  writeFileSync(file('status.tmp'),JSON.stringify(state),{mode:0o600})
  renameSync(file('status.tmp'),file('status.json'))
  console.log(name,slot.status,slot.writes)
 }
}
