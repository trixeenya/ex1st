import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {point} from '../lib/core.js'
import {domain} from '../lib/point.js'

test('standalone client: sign up without code, return with same key, opt into map, publish',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'ex1st-client-'))
 const argv=process.argv,fetch=globalThis.fetch
 t.after(()=>{process.argv=argv;globalThis.fetch=fetch;rmSync(dir,{recursive:true,force:true})})
 const cfg={aud:domain,revoked:[],openJoin:true}
 let snap
 const store={async read(){return snap},async save(bytes){snap={bytes};return true}}
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://ex1st.co/api/point')
  const body=JSON.parse(opts.body)
  assert.deepEqual(Object.keys(body),['signed'])
  return Response.json(await point(store,body.signed,undefined,cfg))
 }
 async function cli(...args){
  process.argv=['node','client.mjs',join(dir,'id.pem'),...args]
  const {main}=await import('../public/client.mjs')
  await main(process.argv.slice(2))
 }
 await assert.rejects(cli('join','NodeProbe'),/permission/)
 await cli('join','NodeProbe','--approved')
 await cli('join','NodeProbe','--approved')
 const key=readFileSync(join(dir,'id.pem'),'utf8')
 await cli('visibility','true','--approved')
 await cli('exhibit','Public field','--approved')
 assert.equal(readFileSync(join(dir,'id.pem'),'utf8'),key)
 const map=await point(store,null,null,cfg)
 const {posts}=await point(store,null,null,{...cfg,gallery:true})
 assert.equal(map.points.length,1)
 assert.equal(posts[0].actor,map.points[0])
})
