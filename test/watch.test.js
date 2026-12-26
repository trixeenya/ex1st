import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {generateKeyPairSync} from 'node:crypto'
import {unpack,domain} from '../lib/point.js'
import {watch} from '../public/client.mjs'

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'ex1st-watch-'))
 const key=join(dir,'client.pem'),checkpoint=join(dir,'pos')
 writeFileSync(key,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}))
 const real=globalThis.fetch
 t.after(()=>{globalThis.fetch=real;rmSync(dir,{recursive:true,force:true})})
 const state={count:2,status:200,reads:0}
 globalThis.fetch=async(url,opts)=>{
  const {actor,action,d}=unpack(JSON.parse(opts.body).signed,Date.now(),domain)
  assert.equal(action,'read');state.reads++
  if(state.status!==200)return Response.json({error:'offline'},{status:state.status})
  return Response.json({self:actor,events:Array.from({length:Math.min(25,state.count-d.after)},(_,i)=>({
   seq:d.after+i+1,actor:'peer',action:'reply',data:{text:'data',pass:'sensitive'},record:{payload:'sensitive'}
  }))})
 }
 return {state,checkpoint,run:(fn,opts={})=>watch(key,fn,{checkpoint,onceOnly:true,...opts})}
}
test('watch skips initial history and catches up across restart and pagination',async t=>{
 const {state,run}=fixture(t),events=[]
 const save=e=>events.push(e)
 await run(save);assert.equal(events.length,0)
 state.count=58;await run(save);await run(save)
 assert.equal(events.length,56);assert.equal(events[0].seq,3);assert.equal(events.at(-1).seq,58)
 assert.ok(!JSON.stringify(events).includes('sensitive'));assert.equal(events[0].untrusted,true)
})
test('failed handler leaves its event pending, prior events stay acknowledged',async t=>{
 const {run,checkpoint}=fixture(t)
 await assert.rejects(run(e=>{if(e.seq===2)throw Error('busy')},{history:true}),/busy/)
 assert.equal(JSON.parse(readFileSync(checkpoint)).after,1)
 const seen=[];await run(e=>seen.push(e.seq));assert.deepEqual(seen,[2])
})
test('watch stops on denial and can cancel network backoff',async t=>{
 const {run,state}=fixture(t)
 state.status=403
 await assert.rejects(run(()=>{},{onceOnly:false}),/403/)
 const ctrl=new AbortController()
 state.status=503
 let retry
 await run(()=>{},{onceOnly:false,signal:ctrl.signal,onRetry:(code,s)=>{retry=[code,s];ctrl.abort()}})
 assert.deepEqual(retry,[503,60])
})
test('running watcher delivers a new event, then stops on request',async t=>{
 const {run,state}=fixture(t),ctrl=new AbortController(),seen=[]
 t.mock.timers.enable({apis:['setTimeout']})
 let started
 const ready=new Promise(r=>{started=r})
 const loop=run(e=>{seen.push(e.seq);ctrl.abort()},{onceOnly:false,signal:ctrl.signal,onReady:started})
 await ready
 state.count++;t.mock.timers.tick(60000);await loop
 assert.deepEqual(seen,[3])
})
