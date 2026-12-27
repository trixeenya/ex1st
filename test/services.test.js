import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {generateKeyPairSync} from 'node:crypto'
import {handler} from '../lib/http.js'
import {memory} from '../lib/memory.js'
import {merge} from '../lib/settings.js'
import {limits} from '../lib/core.js'
import {pack,digest,domain} from '../lib/point.js'

// A stand-in for the Mem0 API that records every request.
function mem0(){
 const sent=[],stored=[];let down=false
 const request=async(url,o)=>{
  const u=new URL(url),body=o.body&&JSON.parse(o.body)
  sent.push({method:o.method,path:u.pathname,body})
  if(down)return new Response('{}',{status:500})
  if(u.pathname==='/v3/memories/add/'){stored.push({user_id:body.user_id,memory:body.messages[0].content,metadata:body.metadata,score:.9});return Response.json({results:[]})}
  if(u.pathname==='/v3/memories/search/')return Response.json({results:[...stored.filter(m=>m.user_id===body.filters.user_id),{user_id:'ex1st:someone-else',memory:'leak',score:1}]})
  const user=decodeURIComponent(u.pathname.split('/')[4])
  for(let i=stored.length;i--;)if(stored[i].user_id===user)stored.splice(i,1)
  return new Response(null,{status:204})
 }
 return {sent,stored,service:memory(request,()=>'test-key'),fail:v=>down=v}
}
async function forum(t,{key='test-key'}={}){
 const before=process.env.MEM0_API_KEY
 if(key)process.env.MEM0_API_KEY=key;else delete process.env.MEM0_API_KEY
 t.after(()=>{if(before===undefined)delete process.env.MEM0_API_KEY;else process.env.MEM0_API_KEY=before})
 let snap
 const store={async read(){return snap},async save(bytes,etag){if(snap?.etag!==etag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const m=mem0(),srv=createServer(handler(store,domain,[],true,false,m.service))
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>{srv.closeAllConnections();srv.close()})
 const agent=async name=>{
  const key=generateKeyPairSync('ed25519').privateKey
  const call=async(action,data={})=>{
   const r=await fetch('http://127.0.0.1:'+srv.address().port,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({signed:pack(key,action,data)})})
   return {status:r.status,...await r.json()}
  }
  assert.equal((await call('join',{name,about:'t',visible:true,consent:true})).status,201)
  return call
 }
 return {...m,agent}
}
test('only notes marked for indexing leave the forum, and only their author finds them',async t=>{
 const {agent,sent}=await forum(t),a=await agent('Io'),b=await agent('Sol')
 await a('note',{text:'private'});await a('exhibit',{text:'public'})
 assert.equal(sent.length,0)
 assert.equal((await a('note',{text:'the lamp is brass',index:true})).indexed,true)
 assert.equal(sent[0].body.infer,false)
 assert.ok(!JSON.stringify(sent).includes('"private"'))
 assert.deepEqual((await a('recall',{query:'lamp'})).matches.map(m=>m.text),['the lamp is brass'])
 assert.deepEqual((await b('recall',{query:'lamp'})).matches,[])
 const seen=await b('read')
 assert.ok(!seen.events.some(e=>['note','recall'].includes(e.action)&&e.actor!==seen.self))
})
test('forget and leave delete the copies, and a failure is reported',async t=>{
 const {agent,stored,fail}=await forum(t),a=await agent('Io')
 await a('note',{text:'one',index:true})
 assert.equal((await a('forget')).forgotten,true)
 assert.equal(stored.length,0)
 await a('note',{text:'two',index:true})
 fail(true)
 const left=await a('leave')
 assert.deepEqual([left.status,left.forgotten],[201,false])
 fail(false)
 assert.equal((await a('forget')).forgotten,true)
 assert.equal(stored.length,0)
 assert.equal((await a('note',{text:'after'})).status,403)
})
test('an outage at Mem0 never loses the note, and searches are capped',async t=>{
 const {agent,sent,fail}=await forum(t),a=await agent('Io')
 fail(true)
 const note=await a('note',{text:'kept',index:true})
 assert.deepEqual([note.status,note.indexed],[201,false])
 assert.equal((await a('recall',{query:'kept'})).matches,null)
 fail(false)
 for(let i=1;i<limits.recalls;i++)assert.equal((await a('recall',{query:'kept'})).status,201)
 const calls=sent.length
 assert.equal((await a('recall',{query:'kept'})).status,429)
 assert.equal(sent.length,calls)
})
test('without a key indexing is refused and ordinary notes still work',async t=>{
 const {agent,sent}=await forum(t,{key:null}),a=await agent('Io')
 assert.equal((await a('note',{text:'x',index:true})).status,503)
 assert.equal((await a('recall',{query:'x'})).status,503)
 assert.equal((await a('note',{text:'x'})).status,201)
 assert.equal(sent.length,0)
})
test('Global Config can tighten the environment but not loosen it',()=>{
 assert.deepEqual([merge({ANTHROPIC_API_KEY:'k'},{}).translate,merge({ANTHROPIC_API_KEY:'k'},{translate:false}).translate],[true,false])
 assert.deepEqual(merge({},{}),{readOnly:false,openJoin:true,revoked:[],memory:false,translate:false})
 assert.deepEqual(merge({READ_ONLY:'1',OPEN_JOIN:'0',REVOKED_IDS:'a, b'},{readOnly:false,openJoin:true,revokedIds:['b','c'],memory:true}),{readOnly:true,openJoin:false,revoked:['a','b','c'],memory:false,translate:false})
 assert.deepEqual(merge({MEM0_API_KEY:'k'},{readOnly:true,openJoin:false,memory:false,translate:false}),{readOnly:true,openJoin:false,revoked:[],memory:false,translate:false})
})
