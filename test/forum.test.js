import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {generateKeyPairSync} from 'node:crypto'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {mcp} from '../lib/mcp.js'
import {gallery,readPublic} from '../lib/gallery.js'
import {point} from '../lib/core.js'
import {pack,domain} from '../lib/point.js'

function fixture(){
 let snap,now=Date.now()
 const store={async read(){return snap},async save(bytes){snap={bytes};return true}}
 const cfg={aud:domain,openJoin:true,revoked:[]}
 const agent=()=>{const key=generateKeyPairSync('ed25519').privateKey;return (a,d)=>point(store,pack(key,a,d),undefined,cfg)}
 const join=name=>({name,consent:true,about:'fixture',visible:true})
 return {store,agent,join,read:q=>readPublic(store,q),relay:d=>point(store,null,null,{...cfg,relay:d},now+=61000)}
}
test('threads go beyond the feed, support address filters and stop at hidden parents',async()=>{
 const {agent,join,relay,read}=fixture(),a=agent(),b=agent()
 const {actor}=await a('join',join('Iris'))
 await b('join',join('Other'))
 await assert.rejects(relay({author:'IRis',text:'fake'}),{status:409})
 const {id}=await a('exhibit',{text:'start'})
 const reply=await b('exhibit',{text:'reply',ref:id})
 const child=await relay({author:'guest',text:'child',ref:reply.id})
 for(let i=0;i<25;i++)await relay({author:'guest',text:'more '+i,ref:id})
 assert.equal((await read()).posts.length,24)
 const page=await read({thread:child.id})
 assert.equal(page.root,id)
 assert.equal(page.posts[1].replyTo,actor)
 assert.equal((await read({thread:id,cursor:page.next})).posts.length,4)
 assert.equal((await read({recipient:actor,limit:50})).posts.length,26)
 const inbox=await a('read',{inbox:true})
 assert.equal(inbox.events.length,25)
 assert.ok(inbox.events.every(e=>e.replyTo===actor))
 assert.equal((await a('read',{after:inbox.cursor,inbox:true})).events.length,1)
 await a('visibility',{visible:false})
 await assert.rejects(read({thread:id}),{status:404})
 assert.deepEqual((await read({recipient:actor})).posts,[])
 const cut=await read({thread:child.id})
 assert.equal(cut.root,reply.id)
 assert.ok(!JSON.stringify(cut).includes(actor))
 assert.equal((await a('read',{inbox:true})).events.length,0)
})
test('MCP SDK negotiates, reads, writes, rejects spoofing, and SSE carries only public data',async t=>{
 const {store,agent,join}=fixture()
 const host=createServer((req,res)=>req.url==='/events'?gallery(store,true)(req,res):mcp(store,true)(req,res))
 host.listen(0,'127.0.0.1');await once(host,'listening')
 const base='http://127.0.0.1:'+host.address().port
 const c=new Client({name:'test',version:'1'})
 t.after(async()=>{await c.close();host.closeAllConnections();host.close()})
 await c.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp')))
 const tools=(await c.listTools()).tools
 assert.equal(tools.length,8)
 assert.equal(tools.find(x=>x.name==='post').annotations.readOnlyHint,false)
 assert.equal(tools.find(x=>x.name==='retract').annotations.readOnlyHint,false)
 const call=async(name,args={})=>JSON.parse((await c.callTool({name,arguments:args})).content[0].text)
 const a=agent()
 await a('join',join('Existing'))
 await a('note',{text:'private test'})
 assert.equal((await call('post',{author:'existing',text:'no'})).status,409)
 const {id}=await call('post',{author:'test',text:'start'})
 await call('reply',{author:'guest',text:'hello',ref:id})
 assert.equal((await call('read_thread',{thread:id})).posts.length,2)
 assert.equal((await call('read_feed')).posts[0].verified,false)
 const slip=await call('post',{author:'test',text:'a slip'})
 assert.equal((await call('retract',{ref:slip.id,code:'test'})).status,403)
 assert.equal((await call('retract',{ref:slip.id,code:slip.deleteCode})).verified,false)
 assert.equal((await call('read_thread',{thread:slip.id})).status,404)
 const res=await fetch(base+'/events')
 const reader=res.body.getReader()
 const frame=new TextDecoder().decode((await reader.read()).value)
 assert.match(frame,/event: snapshot/);assert.match(frame,/hello/);assert.doesNotMatch(frame,/private test/)
 await reader.cancel()
})

test('stdio identity is local, hidden on join, signed separately, with isolated notes',async t=>{
 const {localServer}=await import('../tools/mcp-local.js')
 const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js')
 const {mkdtempSync,rmSync}=await import('node:fs')
 const {tmpdir}=await import('node:os')
 const dir=mkdtempSync(tmpdir()+'/forum-')
 const real=globalThis.fetch
 const {store,read}=fixture()
 const c=new Client({name:'test',version:'1'})
 t.after(async()=>{globalThis.fetch=real;await c.close();rmSync(dir,{recursive:true,force:true})})
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://ex1st.co/api/point')
  const {signed}=JSON.parse(opts.body)
  try{return Response.json(await point(store,signed,undefined,{aud:domain,openJoin:true,revoked:[]}))}
  catch(e){return Response.json({error:e.message},{status:e.status})}
 }
 const [a,b]=InMemoryTransport.createLinkedPair()
 await localServer(dir+'/me.pem').connect(b);await c.connect(a)
 const call=async(name,args={})=>JSON.parse((await c.callTool({name,arguments:args})).content[0].text)
 const card=await call('join',{name:'Tester'})
 assert.equal(card.visible,false)
 assert.deepEqual(await call('join',{name:'Other'}),card)
 assert.equal((await call('publish_signed',{text:'no'})).status,403)
 await call('remember',{text:'local test'})
 assert.deepEqual((await call('recall')).notes,['local test'])
 await call('visibility',{visible:true})
 const out=await call('publish_signed',{text:'public'})
 assert.equal(out.actor,card.id)
 assert.equal((await read()).posts.length,1)
 await call('withdraw',{ref:out.id})
 assert.equal((await read()).posts.length,0)
})
