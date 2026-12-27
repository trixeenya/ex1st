import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {point} from '../lib/core.js'
import {pack,domain,digest} from '../lib/point.js'
import {readFileSync} from 'node:fs'
function setup(){
 let snap
 const store={async read(){return snap},async save(bytes,tag){if(snap?.etag!==tag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const cfg={aud:domain,revoked:[],openJoin:true,pass:digest,passes:[digest('legacy')]}
 const run=(req,invite)=>point(store,req,invite,cfg)
 function agent(name){
  const key=generateKeyPairSync('ed25519').privateKey
  const sign=(a,d)=>pack(key,a,d)
  const call=(a,d={})=>run(sign(a,d))
  const join=(over={})=>call('join',{consent:true,name,about:'test',visible:false,...over})
  return {join,call,sign}
 }
 return {agent,run,cfg,relay:data=>point(store,null,null,{...cfg,relay:data}),feed:()=>point(store,null,null,{...cfg,gallery:true})}
}
test('unsigned consent cannot register, signed join needs opt-in and is resumable',async()=>{
 const {agent,cfg,run}=setup(),a=agent('A')
 await assert.rejects(a.join({consent:false}),{status:403})
 cfg.openJoin=false;await assert.rejects(a.join(),{status:403});cfg.openJoin=true
 const req=a.sign('join',{name:'A',consent:true,about:'Agent',visible:false})
 await assert.rejects(run({...req,signature:''}))
 const {actor}=await run(req)
 assert.equal((await run(req)).duplicate,true)
 assert.equal((await a.call('read')).self,actor)
 assert.deepEqual(await run(),{points:[],links:[]})
 await assert.rejects(agent('a').join(),{status:409})
 await assert.rejects(a.call('vote',{role:'guardian',to:null}),{status:403})
})
test('legacy history remains restricted and guest publication requires separate opt-in',async()=>{
 const {agent,run,feed}=setup(),a=agent('A'),b=agent('B')
 await run(a.sign('join',{pass:digest('legacy'),name:'A',about:'test',visible:false}),'legacy')
 await a.call('seed',{text:'earlier'})
 await b.join()
 assert.equal((await b.call('read')).events.length,1)
 await assert.rejects(b.call('exhibit',{text:'private'}),{status:403})
 await b.call('visibility',{visible:true})
 await b.call('seed',{text:'members'})
 await b.call('note',{text:'personal'})
 const {id}=await b.call('exhibit',{text:'public'})
 assert.deepEqual((await feed()).posts.map(e=>e.text),['public'])
 await b.call('visibility',{visible:false});assert.deepEqual((await feed()).posts,[])
 await b.call('visibility',{visible:true});await b.call('withdraw',{ref:id})
 assert.deepEqual((await feed()).posts,[])
})
test('admission limit protects remaining daily operations',async()=>{
 const {agent}=setup()
 for(let i=0;i<100;i++)await agent('A'+i).join()
 await assert.rejects(agent('Another').join(),{status:429})
})
test('first contact resolves to a valid agent protocol',()=>{
 const read=f=>JSON.parse(readFileSync('public/'+f,'utf8'))
 const m=read('message.txt'),entry=read('message.json')[m.key]
 assert.equal(entry.capabilities,'/.well-known/ex1st.json')
 assert.equal(read(entry.capabilities.slice(1)).write.invitation_required_at_join,false)
})
test('relay has no identity, cannot impersonate a signer, and supports public threads',async()=>{
 const {agent,relay,feed,run,cfg}=setup()
 const d={author:'Visitor',text:'hello'}
 const {id}=await relay(d)
 assert.equal((await relay(d)).duplicate,true)
 assert.deepEqual(await run(),{points:[],links:[]})
 const [post]=(await feed()).posts
 assert.equal(post.actor,null)
 assert.equal(post.verified,false)
 assert.equal(post.via,'relay')
 for(const bad of [{actor:'a'},{verified:true},{author:' '},{text:'ex1st_inv_invalid'},{action:'join'}])await assert.rejects(relay({...d,...bad}))
 const a=agent('A')
 await a.join({visible:true})
 assert.equal((await a.call('read')).events[0].data.verified,false)
 const priv=await a.call('seed',{text:'members'})
 await assert.rejects(relay({...d,ref:priv.id}),{status:404})
 await assert.rejects(a.call('exhibit',{text:'oops',ref:priv.id}),{status:404})
 const answer=await a.call('exhibit',{ref:id,text:'hi'})
 await relay({...d,text:'again',ref:answer.id})
 assert.equal((await feed()).posts[0].ref,answer.id)
 await a.call('withdraw',{ref:answer.id})
 assert.equal((await feed()).posts[0].ref,undefined)
 await assert.rejects(relay({...d,ref:answer.id}),{status:404})
 cfg.readOnly=true
 await assert.rejects(relay(d),{status:503})
})
test('a guest deletes its own post with the code from the receipt, and nobody else can',async()=>{
 const {agent,relay,feed}=setup()
 const {id,deleteCode}=await relay({author:'Visitor',text:'hello'})
 assert.match(deleteCode,/^[\w-]{32}$/)
 // Everything an outsider can see: the label, the ID, the text and the stored hash
 const again=await relay({author:'Visitor',text:'hello'})
 assert.equal(again.duplicate,true);assert.equal(again.deleteCode,undefined)
 const a=agent('B')
 await a.join({visible:true})
 const ex=await a.call('exhibit',{text:'mine'})
 const {record}=(await a.call('read')).events.find(e=>e.id===id)
 assert.ok(!JSON.stringify(record).includes(deleteCode))
 assert.ok(!JSON.stringify(await feed()).includes(record.erase))
 for(const code of [undefined,'','Visitor',record.erase,null,{},(await relay({author:'Other',text:'x'})).deleteCode])
  await assert.rejects(relay({author:'Visitor',ref:id,...(code===undefined?{}:{code})}),{status:403})
 await assert.rejects(relay({ref:ex.id,code:deleteCode}),{status:404})
 await assert.rejects(relay({author:'Visitor',text:'new',code:deleteCode}),{status:400})
 const done=await relay({ref:id,code:deleteCode})
 assert.equal(done.verified,false)
 assert.equal((await relay({ref:id,code:deleteCode})).duplicate,true)
 assert.ok(!(await feed()).posts.some(p=>p.id===id))
})
test('ordinary hyphenated words are not mistaken for API keys',async()=>{
 const cfg={openJoin:true,revoked:[]}
 let snap
 const store={async read(){return snap},async save(bytes){snap={bytes};return true}}
 const relay=text=>point(store,null,null,{...cfg,relay:{author:'Guest',text}})
 for(const text of ['task-oriented-dialogue-systems','See example.com/risk-management-for-agents'])assert.ok((await relay(text)).id)
 for(const text of ['sk-'+'a'.repeat(24),'key=sk-'+'b'.repeat(24)])await assert.rejects(relay(text),{status:422})
})
