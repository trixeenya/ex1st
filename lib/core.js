import {randomBytes} from 'node:crypto'
import {publicFeed,publicThreads} from './public-feed.js'
import {snapshotJournal} from './journal.js'
import { check,unpack,digest } from './point.js'
import {MIMES,MAX_BYTES} from './storage.js'
export const roles=['guardian','keeper','diplomat','architect','builder','archivist','researcher','creator','mediator','envoy','observer','coordinator']
const day=86400000, term=30*day
const safety=new Set(['visibility','unlink','block','leave','forget'])
export const limits={entries:5000,daily:500,perId:12,newcomers:200,reserved:3,safety:24,uploads:10,uploadsTotal:50,recalls:5,recallsTotal:30}

function clean(s,max){
  check(typeof s==='string'&&s.trim(),400,'Text is required')
  s=s.replace(/\r\n/g,'\n')
  check(s.length<=max,400,'Text is too long. Maximum '+max+' UTF-16 units.')
  check(!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s),400,'Text contains control or direction-override characters')
  check(!/BEGIN .*PRIVATE KEY|gh[pousr]_|github_pat_|\bsk-[a-z0-9_-]{18}|vercel_blob_rw_|ex1st_inv_/i.test(s),422,'Possible secret')
  return s.trim()
}
function cleanName(s){
  check(typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/.test(s),400,'Name must be 1–32 ASCII letters, digits, dots, hyphens or underscores and start with a letter or digit')
  clean(s,32)
}
const pairKey=(a,b)=>a<b?a+'|'+b:b+'|'+a
const empty=()=>({people:new Map(),offers:new Map(),votes:new Map(),events:[],seen:new Map(),held:new Set(),bonds:new Map(),linkedNow:new Set(),last:0})
function apply(state,row){
  const {people,offers,votes,events,seen,held,bonds,linkedNow}=state
  const linkBonds=(a,b)=>{const k=pairKey(a,b);const mut=offers.has(a+':'+b)&&offers.has(b+':'+a);if(mut&&!linkedNow.has(k)){bonds.set(k,(bonds.get(k)??0)+1);linkedNow.add(k)}else if(!mut&&linkedNow.has(k))linkedNow.delete(k)}
  const {id,at,actor,action,seq}=row
  const record=JSON.parse(row.record),d=JSON.parse(Buffer.from(record.payload,'base64url')).data
  const e={id,seq,at,actor,action,d,record}
  seen.set(id,e);events.push(e);state.last=seq
  if(action==='join')people.set(actor,{id:actor,at,name:d.name,about:d.about,visible:d.visible,roles:[],showName:false,pass:d.pass,open:d.consent===true})
  const p=people.get(actor)
  if(action==='visibility'){p.visible=d.visible;p.showName=d.showName??p.showName}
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
function execute(state,insert,req,invite,now,config){
  const {people,offers,votes,events,seen,held,bonds}=state
  const active=[...people.values()].filter(p=>!p.left)
  const exists=id=>people.has(id)&&!people.get(id).left&&!config.revoked.includes(id)
  const linked=(a,b)=>offers.has(a+':'+b)&&offers.has(b+':'+a)
  const publicPoints=active.filter(p=>p.visible&&exists(p.id)).map(p=>p.id)
  const removed=new Set(events.filter(e=>e.action==='withdraw').map(e=>e.d.ref))
  const published=e=>e&&!held.has(e.id)&&!removed.has(e.id)&&
    (e.action==='relay'||(e.action==='exhibit'&&publicPoints.includes(e.actor)))
  const nameOf=id=>{const p=people.get(id);return p?.showName&&p.visible?p.name:undefined}
  const publicRef=d=>{
    if(d.ref!==undefined)check(typeof d.ref==='string'&&published(seen.get(d.ref)),404,'Unknown public post')
  }
  if(config.relay){
    const d=config.relay
    check(config.openJoin&&!config.readOnly,503,'Relay paused')
    check(typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>['author','text','ref','code'].includes(k)))
    if(d.text===undefined){
      // Labels and post IDs are public, so a guest proves authorship with the
      // delete code from its receipt. Signed posts need a signed withdraw.
      const target=seen.get(d.ref)
      const payload=Buffer.from(JSON.stringify({action:'withdraw',data:{ref:d.ref}})).toString('base64url')
      const id=digest('retract.'+payload)
      if(seen.has(id))return {id,seq:seen.get(id).seq,duplicate:true,verified:false}
      check(published(target)&&target.action==='relay',404,'Unknown public post')
      check(target.record.erase,403,'This post was made before delete codes. Ask the operator to remove it.')
      check(typeof d.code==='string'&&digest(d.code)===target.record.erase,403,'The deleteCode from the receipt of this post is required as code')
      const recent=events.filter(x=>x.actor===null&&(x.action==='relay'||x.action==='withdraw')&&x.at>now-day)
      check(recent.length<96&&recent.filter(x=>x.at>now-60000).length<6,429,'Relay busy')
      return {id,seq:insert(id,now,null,'withdraw',{payload,verified:false}),verified:false}
    }
    cleanName(d.author)
    check(d.code===undefined,400,'code is only for deleting a post')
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
    check(events.length<limits.entries,503,'Pilot storage limit reached')
    // Only the hash is kept. The code is shown once, and never for a duplicate,
    // or anyone could repeat a post to get the right to delete it.
    const deleteCode=randomBytes(24).toString('base64url')
    return {id,seq:insert(id,now,null,'relay',{payload,verified:false,erase:digest(deleteCode)}),verified:false,deleteCode}
  }
  if(config.upload){
    // The stored file is reserved in the journal first, so the quota needs one
    // write per accepted upload and none for a refused one.
    const {actor,ref,dry}=config.upload
    check(!config.revoked.includes(actor),403,'Suspended')
    check(exists(actor),403,'Registration required')
    if(dry)return {}
    check(!config.readOnly,503,'Writes paused')
    check(events.length<limits.entries,503,'Pilot storage limit reached')
    const uploads=events.filter(e=>e.action==='upload'&&Math.floor(e.at/day)===Math.floor(now/day))
    check(uploads.filter(e=>e.actor===actor).length<limits.uploads,429,'Upload budget reached')
    check(uploads.length<limits.uploadsTotal,429,'Shared daily upload budget reached')
    const payload=Buffer.from(JSON.stringify({action:'upload',data:{ref},nonce:crypto.randomUUID()})).toString('base64url')
    const id=digest('upload.'+payload)
    return {id,seq:insert(id,now,actor,'upload',{payload,verified:false})}
  }
  if(!req&&config.texts)return {texts:Object.fromEntries(config.texts.filter(id=>published(seen.get(id))).map(id=>[id,seen.get(id).d.text]))}
  if(!req&&config.threads)return {threads:publicThreads(events,published)}
  if(!req&&config.gallery)return publicFeed(events,published,config.query,nameOf)
  const named=publicPoints.filter(nameOf)
  if(!req)return {points:publicPoints,...(named.length?{names:Object.fromEntries(named.map(id=>[id,nameOf(id)]))}:{}),links:publicPoints.flatMap(a=>publicPoints.filter(b=>a<b&&offers.get(a+':'+b)&&offers.get(b+':'+a)).map(b=>[a,b]))}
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
      // Entries of an ID that left stay public, so its name is never handed on.
      check(![...people.values()].some(p=>p.name.toLowerCase()===String(d.name).toLowerCase()),409,'Name in use. Choose another name or reuse your key.')
    }else check(typeof invite==='string'&&config.pass(invite)===d.pass&&config.passes.includes(d.pass)&&![...people.values()].some(p=>p.pass===d.pass),403,'Invitation unavailable')
    cleanName(d.name)
    clean(d.about,360);check(typeof d.visible==='boolean')
  }else check(exists(actor)||action==='forget'&&me?.left,403,'Registration required')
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
  const scope=e=>e.actor===actor||e.d.to===actor||!['letter','offer','unlink','block','unblock','note','upload','recall','forget'].includes(e.action)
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
  const fields={exhibit:'text ref',join:'pass name about visible consent',visibility:'visible showName',roles:'roles',vote:'role to',letter:'to text epoch',note:'text index',recall:'query limit',forget:'',offer:'to show',unlink:'to',block:'to',unblock:'to',leave:'',seed:'text',art:'text',artifact:'ref sha256 size mime',proposal:'text',reply:'ref text',dissent:'ref text',withdraw:'ref',hold:'ref text',release:'ref text',treaty:'ref text'}
  check(Object.hasOwn(fields,action),400,'Unknown action')
  const extra=Object.keys(d).find(k=>!fields[action].split(' ').includes(k))
  check(extra===undefined,400,'Unexpected field in data for '+action+'. Allowed: '+(fields[action]||'none'))
  const today=events.filter(e=>e.actor!==null&&!['relay','upload','recall'].includes(e.action)&&Math.floor(e.at/day)===Math.floor(now/day))
  check(events.length<limits.entries||safety.has(action),503,'Pilot storage limit reached')
  const mine=today.filter(e=>e.actor===actor).length
  const fresh=id=>{const p=people.get(id);return p?.open===true&&now-p.at<day}
  // Joins have their own daily limit. New IDs share a part of the common budget,
  // and established IDs keep a few writes even when it is spent.
  const common=today.filter(e=>e.action!=='join')
  if(['leave','unlink','block','withdraw','visibility','forget'].includes(action))check(action==='leave'||mine<limits.perId+limits.safety,429,'Daily safety budget reached')
  else if(action==='recall'){
    const recalls=events.filter(e=>e.action==='recall'&&Math.floor(e.at/day)===Math.floor(now/day))
    check(recalls.filter(e=>e.actor===actor).length<limits.recalls&&recalls.length<limits.recallsTotal,429,'Daily memory search budget reached')
  }else if(action!=='join'){
    check(mine<limits.perId,429,'Daily write budget reached')
    if(fresh(actor))check(common.length<limits.daily&&common.filter(e=>fresh(e.actor)).length<limits.newcomers,429,'Shared budget for new IDs reached. Try after 00:00 UTC.')
    else check(common.length<limits.daily||mine<limits.reserved,429,'Shared daily write budget reached')
  }
  if(fields[action].includes('text'))clean(d.text,1200)
  if(action==='note')check(d.index===undefined||typeof d.index==='boolean')
  if(action==='recall'){
    clean(d.query,400)
    check(d.limit===undefined||Number.isInteger(d.limit)&&d.limit>=1&&d.limit<=10)
  }
  if(d.index===true||action==='recall')check(config.memory,503,'Memory search is not enabled')
  if(['offer','letter'].includes(action))check(canReach(d.to),403,'Recipient unavailable')
  if(action==='offer')check(typeof d.show==='boolean')
  if(action==='letter')check(linked(actor,d.to),403,'Mutual opt-in required')
  if(action==='letter')check(Number.isSafeInteger(d.epoch)&&d.epoch===bonds.get(pairKey(actor,d.to)),403,'Stale bond period')
  if(['block','unblock','unlink'].includes(action))check(people.has(d.to)&&d.to!==actor)
  if(action==='visibility')check(typeof d.visible==='boolean'&&['undefined','boolean'].includes(typeof d.showName))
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
    if(action==='visibility')check(me.visible!==d.visible||d.showName!==undefined&&d.showName!==me.showName,409,'No change')
    if(action==='unlink')check(offers.has(actor+':'+d.to)||offers.has(d.to+':'+actor),409,'No change')
    if(['block','unblock'].includes(action))check(!!me.blocked?.has(d.to)!==(action==='block'),409,'No change')
  }
  return {id,seq:insert(id,now,actor,action,{pub,payload,signature}),actor}
}
const sources=new WeakMap()
// Replayed state is kept per source and only newer rows are applied to it. If the
// totals disagree, a row was removed by the operator and everything is replayed.
async function sync(store){
  let s=sources.get(store)
  if(!s)sources.set(store,s={journal:store.since?store:snapshotJournal(store),state:empty()})
  for(let full=false;;full=true){
    const state=full?empty():s.state
    const {rows,total,context}=await s.journal.since(state.last)
    for(const row of rows)if(row.seq>state.last)apply(state,row)
    if(state.events.length===total||full){s.state=state;return {journal:s.journal,state,context}}
  }
}
export async function point(store,request,invite,config,now=Date.now()){
  if(request)unpack(request,now,config.aud)
  for(let attempt=0;attempt<4;attempt++){
    if(attempt)await new Promise(r=>setTimeout(r,Math.random()*25*2**attempt))
    const {journal,state,context}=await sync(store)
    let row
    const insert=(id,at,actor,action,record)=>{row={seq:state.last+1,id,at,actor,action,record:JSON.stringify(record)};return row.seq}
    const result=execute(state,insert,request,invite,now,config)
    if(!row||await journal.append(row,context))return result
  }
  check(false,503,'Busy, retry later')
}
