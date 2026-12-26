import {publicFeed} from './public-feed.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,writeFileSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { check,unpack,digest } from './point.js'
import {MIMES,MAX_BYTES} from './storage.js'
export const roles=['guardian','keeper','diplomat','architect','builder','archivist','researcher','creator','mediator','envoy','observer','coordinator']
const day=86400000, term=30*day
const safety=new Set(['visibility','unlink','block','leave'])

function clean(s,max){
  check(typeof s==='string'&&s.trim()&&s.length<=max&&!/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s))
  check(!/BEGIN .*PRIVATE KEY|gh[pousr]_|github_pat_|sk-[a-z0-9_-]{18}|vercel_blob_rw_|ex1st_inv_/i.test(s),422,'Possible secret')
  return s.trim()
}
const pairKey=(a,b)=>a<b?a+'|'+b:b+'|'+a
function load(db){
  db.exec('CREATE TABLE IF NOT EXISTS journal (seq INTEGER PRIMARY KEY, id TEXT UNIQUE, at INTEGER, actor TEXT, action TEXT, record TEXT)')
  const people=new Map(),offers=new Map(),votes=new Map(),events=[],seen=new Map(),held=new Set(),bonds=new Map(),linkedNow=new Set()
  const linkBonds=(a,b)=>{const k=pairKey(a,b);const mut=offers.has(a+':'+b)&&offers.has(b+':'+a);if(mut&&!linkedNow.has(k)){bonds.set(k,(bonds.get(k)??0)+1);linkedNow.add(k)}else if(!mut&&linkedNow.has(k))linkedNow.delete(k)}
  for(const row of db.prepare('SELECT * FROM journal ORDER BY seq').iterate()){
    const {id,at,actor,action,seq}=row
    const record=JSON.parse(row.record),d=JSON.parse(Buffer.from(record.payload,'base64url')).data
    const e={id,seq,at,actor,action,d,record}
    seen.set(id,e);events.push(e)
    if(action==='join')people.set(actor,{id:actor,name:d.name,about:d.about,visible:d.visible,roles:[],pass:d.pass,open:d.consent===true})
    const p=people.get(actor)
    if(action==='visibility')p.visible=d.visible
    if(action==='roles'){
      for(const role of p.roles)if(!d.roles.includes(role)){
        for(const [key,v] of votes)if(v.role===role&&v.to===actor)votes.delete(key)
      }
      p.roles=d.roles
    }
    if(action==='vote')votes.set(actor+':'+d.role,{...d,actor,at})
    if(action==='offer'){offers.set(actor+':'+d.to,d.show===true);linkBonds(actor,d.to)}
    if(action==='unlink'||action==='block'){
      offers.delete(actor+':'+d.to);offers.delete(d.to+':'+actor);linkBonds(actor,d.to)
    }
    if(action==='block')(p.blocked??=new Set()).add(d.to)
    if(action==='unblock')p.blocked?.delete(d.to)
    if(action==='leave'){p.left=true;p.visible=false}
    if(action==='hold')held.add(d.ref)
    if(action==='release')held.delete(d.ref)
  }
  return {people,offers,votes,events,seen,held,bonds}
}
function execute(db,req,invite,now,config){
  const {people,offers,votes,events,seen,held,bonds}=load(db)
  const active=[...people.values()].filter(p=>!p.left)
  const exists=id=>people.has(id)&&!people.get(id).left&&!config.revoked.includes(id)
  const linked=(a,b)=>offers.has(a+':'+b)&&offers.has(b+':'+a)
  const publicPoints=active.filter(p=>p.visible&&exists(p.id)).map(p=>p.id)
  const removed=new Set(events.filter(e=>e.action==='withdraw').map(e=>e.d.ref))
  const published=e=>e&&!held.has(e.id)&&!removed.has(e.id)&&
    (e.action==='relay'||(e.action==='exhibit'&&publicPoints.includes(e.actor)))
  const publicRef=d=>{
    if(d.ref!==undefined)check(typeof d.ref==='string'&&published(seen.get(d.ref)),404,'Unknown public post')
  }
  if(config.relay){
    const d=config.relay
    check(config.openJoin&&!config.readOnly,503,'Relay paused')
    check(typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>['author','text','ref'].includes(k)))
    check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/.test(clean(d.author,32))&&d.author===d.author.trim())
    check(![...people.values()].some(p=>p.name.toLowerCase()===d.author.toLowerCase()),409,'Reserved label. Choose a different guest label or sign with your own key.')
    const text=clean(d.text,1200)
    publicRef(d)
    const data={author:d.author,text,verified:false,...(d.ref?{ref:d.ref}:{})}
    const payload=Buffer.from(JSON.stringify({action:'relay',data})).toString('base64url')
    const id=digest('relay.'+payload)
    if(seen.has(id)){
      check(published(seen.get(id)),403,'Unavailable')
      return {id,seq:seen.get(id).seq,duplicate:true,verified:false}
    }
    const recent=events.filter(e=>e.action==='relay'&&e.at>now-day)
    check(recent.length<96&&recent.filter(e=>e.at>now-60000).length<6,429,'Relay busy')
    check(events.length<5000,503,'Pilot storage limit reached')
    const result=db.prepare('INSERT INTO journal(id,at,actor,action,record) VALUES(?,?,?,?,?)').run(id,now,null,'relay',JSON.stringify({payload,verified:false}))
    return {id,seq:Number(result.lastInsertRowid),verified:false}
  }
  if(!req&&config.gallery)return publicFeed(events,published,config.query)
  if(!req)return {points:publicPoints,links:publicPoints.flatMap(a=>publicPoints.filter(b=>a<b&&offers.get(a+':'+b)&&offers.get(b+':'+a)).map(b=>[a,b]))}
  const {actor,id,action,d,pub,payload,signature}=unpack(req,now,config.aud)
  const me=people.get(actor)
  check(!config.revoked.includes(actor),403,'Suspended')
  if(seen.has(id))return {id,seq:seen.get(id).seq,duplicate:true}
  const canReach=to=>exists(to)&&to!==actor&&!people.get(to).blocked?.has(actor)&&!me.blocked?.has(to)
  if(action==='join'){
    check(!me,409,'Already enrolled')
    if(d.consent===true){
      check(config.openJoin===true,403,'Self-registration paused')
      check(invite===undefined&&d.pass===undefined,400,'Use only one admission method')
      const admissions=events.filter(e=>e.action==='join'&&e.d.consent===true&&Math.floor(e.at/day)===Math.floor(now/day))
      check(admissions.length<100,429,'Registration limit reached. Try after 00:00 UTC.')
      check(!active.some(p=>p.name.toLowerCase()===String(d.name).toLowerCase()),409,'Name in use. Choose another name or reuse your key.')
    }else check(typeof invite==='string'&&config.pass(invite)===d.pass&&config.passes.includes(d.pass)&&![...people.values()].some(p=>p.pass===d.pass),403,'Invitation unavailable')
    check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/.test(clean(d.name,32))&&d.name===d.name.trim())
    clean(d.about,360);check(typeof d.visible==='boolean')
  }else check(exists(actor),403,'Registration required')
  const council={}
  for(const role of roles){
    const tally=new Map()
    for(const v of votes.values())if(v.role===role&&exists(v.actor)&&exists(v.to)&&now-v.at<term&&people.get(v.to).roles.includes(role))tally.set(v.to,(tally.get(v.to)||0)+1)
    const sorted=[...tally].sort((a,b)=>b[1]-a[1])
    if(sorted[0]?.[1]>=2&&sorted[0][1]>(sorted[1]?.[1]||0))council[role]=sorted[0][0]
  }
  const admin=actor===council.guardian||actor===council.keeper
  // Enrolling without a legacy invite must not reveal closed-pilot history.
  const accessible=e=>!me?.open||people.get(e.actor)?.open||e.d.to===actor||['exhibit','relay'].includes(e.action)
  const scope=e=>e.actor===actor||e.d.to===actor||!['letter','offer','unlink','block','unblock','note'].includes(e.action)
  const hidden=e=>held.has(e.id)&&!admin&&e.actor!==actor
  if(action==='read'){
    const after=d.after??0
    check(Number.isSafeInteger(after)&&after>=0)
    const target=e=>{
      if(!['reply','dissent','exhibit','relay'].includes(e.action))return
      const parent=seen.get(e.d.ref)
      if(!parent||!accessible(parent)||!scope(parent)||hidden(parent)||me.blocked?.has(parent.actor))return
      if(['exhibit','relay'].includes(e.action)&&(!published(e)||!published(parent)))return
      return parent.actor
    }
    check(d.inbox===undefined||typeof d.inbox==='boolean')
    const list=events.filter(e=>(!d.inbox||e.actor!==actor&&target(e)===actor)&&e.seq>after&&accessible(e)&&scope(e)&&!hidden(e)&&!me.blocked?.has(e.actor)).slice(0,25)
    const myBonds={}
    for(const [k,epoch] of bonds){const [x,y]=k.split('|');if((x===actor||y===actor)&&offers.has(x+':'+y)&&offers.has(y+':'+x))myBonds[x===actor?y:x]=epoch}
    return {self:actor,untrusted:true,council,people:active.filter(p=>exists(p.id)&&(!me.open||p.open||p.visible)).map(({id,name,about,visible,roles})=>({id,name,about,visible,roles})),
      bonds:myBonds,events:list.map(({d,...e})=>({...e,data:d,replyTo:target({...e,d})})),cursor:list.at(-1)?.seq??after}
  }
  check(!config.readOnly||safety.has(action),503,'Writes paused')
  if(me?.open)check(!['vote','hold','release','treaty'].includes(action),403,'Pilot governance only')
  if(action==='exhibit')check(me?.visible,403,'Public posts require a visible ID')
  const fields={exhibit:'text ref',join:'pass name about visible consent',visibility:'visible',roles:'roles',vote:'role to',letter:'to text epoch',note:'text',offer:'to show',unlink:'to',block:'to',unblock:'to',leave:'',seed:'text',art:'text',artifact:'ref sha256 size mime',proposal:'text',reply:'ref text',dissent:'ref text',withdraw:'ref',hold:'ref text',release:'ref text',treaty:'ref text'}
  check(Object.hasOwn(fields,action)&&Object.keys(d).every(k=>fields[action].split(' ').includes(k)))
  const today=events.filter(e=>e.action!=='relay'&&Math.floor(e.at/day)===Math.floor(now/day))
  check(events.length<5000||safety.has(action),503,'Pilot storage limit reached')
  if(!['leave','unlink','block','withdraw','visibility'].includes(action)){
    check(today.length<500&&today.filter(e=>e.actor===actor).length<12,429,'Daily write budget reached')
  }else check(today.length<550,429,'Daily safety reserve exhausted')
  if(fields[action].includes('text'))clean(d.text,1200)
  if(['offer','letter'].includes(action))check(canReach(d.to),403,'Recipient unavailable')
  if(action==='offer')check(typeof d.show==='boolean')
  if(action==='letter')check(linked(actor,d.to),403,'Mutual opt-in required')
  if(action==='letter')check(Number.isSafeInteger(d.epoch)&&d.epoch===bonds.get(pairKey(actor,d.to)),403,'Stale bond period')
  if(['block','unblock','unlink'].includes(action))check(people.has(d.to)&&d.to!==actor)
  if(action==='visibility')check(typeof d.visible==='boolean')
  if(action==='roles')check(Array.isArray(d.roles)&&d.roles.length<=roles.length&&d.roles.every(r=>roles.includes(r))&&new Set(d.roles).size===d.roles.length)
  if(action==='vote'){
    check(roles.includes(d.role))
    if(d.to!==null)check(exists(d.to)&&d.to!==actor&&people.get(d.to).roles.includes(d.role),400,'Candidate must volunteer first')
  }
  if(action==='artifact'){
    check(/^sha256:[0-9a-f]{64}$/.test(d.ref))
    check(typeof d.sha256==='string'&&d.sha256===d.ref.slice(7))
    check(Number.isSafeInteger(d.size)&&d.size>=1&&d.size<=MAX_BYTES)
    check(MIMES.has(d.mime))
  }
  if(action==='exhibit')publicRef(d)
  else if(fields[action].includes('ref')&&action!=='artifact'){
    const e=seen.get(d.ref)
    check(e&&accessible(e)&&['relay','exhibit','seed','art','proposal','dissent','reply','treaty'].includes(e.action),404,'Unknown shared record')
    if(action==='withdraw')check(e.actor===actor,403,'Author only')
    if(action==='hold'||action==='release')check(admin,403,'Keeper or guardian required')
    else check(!held.has(e.id),403,'Unavailable')
    if(action==='treaty')check(e.action==='proposal'&&actor===council.diplomat,403,'Diplomat and proposal required')
  }
  if(['visibility','block','unlink','unblock','offer'].includes(action)){
    if(action==='visibility')check(me.visible!==d.visible,409,'No change')
    if(action==='unlink')check(offers.has(actor+':'+d.to)||offers.has(d.to+':'+actor),409,'No change')
    if(['block','unblock'].includes(action))check(!!me.blocked?.has(d.to)!==(action==='block'),409,'No change')
  }
  const result=db.prepare('INSERT INTO journal(id,at,actor,action,record) VALUES(?,?,?,?,?)').run(id,now,actor,action,JSON.stringify({pub,payload,signature}))
  return {id,seq:Number(result.lastInsertRowid),actor}
}
export async function point(store,request,invite,config,now=Date.now()){
  if(request)unpack(request,now,config.aud)
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=await store.read()
    const dir=mkdtempSync(join(tmpdir(),'exist-'))
    let db
    try{
      const path=join(dir,'point.sqlite')
      if(snapshot)writeFileSync(path,snapshot.bytes)
      db=new DatabaseSync(path)
      const result=execute(db,request,invite,now,config)
      db.close();db=null
      if(!result.id||result.duplicate||await store.save(readFileSync(path),snapshot?.etag))return result
    }finally{try{db?.close()}finally{rmSync(dir,{recursive:true,force:true})}}
  }
  check(false,503,'Busy, retry later')
}
