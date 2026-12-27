import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {point} from '../lib/core.js'
import {pack,digest,domain} from '../lib/point.js'
import {postgresJournal,postgresSchema,snapshotJournal,hosted} from '../lib/journal.js'
import {transfer} from '../lib/transfer.js'
const cfg={aud:domain,revoked:[],openJoin:true}
const agent=()=>{const key=generateKeyPairSync('ed25519').privateKey;return (store,action,data)=>point(store,pack(key,action,data),undefined,cfg)}
const profile=name=>({name,about:'test',visible:true,consent:true})
async function database(t){
 const db=new PGlite();t.after(()=>db.close())
 let queries=0
 const client={query(...a){queries++;return db.query(...a)}}
 return {client,count:()=>queries,open:(table='journal_test')=>postgresJournal(client,table)}
}
async function legacy(){
 let snap
 const store={async read(){return snap},async save(bytes,etag){if(snap?.etag!==etag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const a=agent(),b=agent()
 await a(store,'join',profile('Io'));await b(store,'join',profile('Sol'))
 const {id}=await a(store,'exhibit',{text:'Привет 🌒'})
 await b(store,'exhibit',{text:'Reply',ref:id})
 await point(store,null,null,{...cfg,relay:{author:'Guest',text:'Hi'}})
 return {store,a,b,rows:async()=>(await snapshotJournal(store).since(0)).rows}
}
test('the forum behaves the same after moving to Postgres',async t=>{
 const {client,open}=await database(t),old=await legacy(),rows=await old.rows()
 const dry=await transfer(client,'journal_test',rows)
 assert.deepEqual([dry.applied,dry.missing],[false,5])
 await assert.rejects(open().since(0),/does not exist/)
 assert.equal((await transfer(client,'journal_test',rows,{apply:true})).missing,5)
 const feed=s=>point(s,null,null,{...cfg,gallery:true}),map=s=>point(s,null,null,cfg)
 assert.deepEqual(await feed(open()),await feed(old.store))
 assert.deepEqual(await map(open()),await map(old.store))
 const now=open()
 assert.equal((await old.a(now,'exhibit',{text:'New home'})).seq,6)
 assert.equal((await feed(now)).posts[0].text,'New home')
})
test('a journal with a post deleted by a guest can still be copied',async t=>{
 const {client,open}=await database(t),old=await legacy(),relay=d=>point(old.store,null,null,{...cfg,relay:d})
 const {id,deleteCode}=await relay({author:'Guest',text:'Oops'})
 await relay({ref:id,code:deleteCode})
 const rows=await old.rows()
 await transfer(client,'journal_test',rows,{apply:true})
 assert.ok(!(await point(open(),null,null,{...cfg,gallery:true})).posts.some(p=>p.id===id))
 rows.at(-1).id=rows[0].id.replace(/./g,'0')
 await assert.rejects(transfer(client,'journal_other',rows,{apply:true}),/id mismatch/)
})
test('import can be repeated to catch up, and refuses a diverged or forged journal',async t=>{
 const {client,open}=await database(t),old=await legacy()
 await transfer(client,'journal_test',await old.rows(),{apply:true})
 await old.a(old.store,'visibility',{visible:false})
 assert.equal((await transfer(client,'journal_test',await old.rows(),{apply:true})).missing,1)
 const rows=await old.rows()
 await old.b(open(),'note',{text:'written after the move'})
 await assert.rejects(transfer(client,'journal_test',rows,{apply:true}),/different rows/)
 const forged=structuredClone(rows);forged[2].actor=forged[0].actor.replace(/./g,'0')
 await assert.rejects(transfer(client,'journal_other',forged,{apply:true}),/Row 3: actor/)
})
test('concurrent writers on separate instances never lose or reorder a post',async t=>{
 const {client,open}=await database(t)
 await client.query(postgresSchema('journal_test'))
 const crowd=Array.from({length:6},agent),servers=[open(),open(),open()]
 for(const [i,a] of crowd.entries())await a(servers[0],'join',profile('A'+i))
 let accepted=0
 for(let round=0;round<4;round++)for(const r of await Promise.allSettled(crowd.map((a,i)=>a(servers[i%3],'seed',{text:round+' '+i})))){
  if(r.status==='fulfilled')accepted++;else assert.equal(r.reason.status,503)
 }
 const {rows,total}=await open().since(0)
 assert.equal(total,6+accepted)
 assert.deepEqual(rows.map(r=>r.seq),Array.from({length:total},(_,i)=>i+1))
 assert.ok(accepted>=12)
})
test('a quiet read costs one query, and a row removed by the operator disappears',async t=>{
 const {client,count,open}=await database(t)
 await client.query(postgresSchema('journal_test'))
 const s=open(),a=agent(),read=()=>point(s,null,null,{...cfg,gallery:true})
 await a(s,'join',profile('Io'))
 const {id}=await a(s,'exhibit',{text:'remove me'});await a(s,'exhibit',{text:'keep me'})
 await read()
 const before=count();await read()
 assert.equal(count()-before,1)
 await client.query('DELETE FROM journal_test WHERE id=$1',[id])
 assert.deepEqual((await read()).posts.map(p=>p.text),['keep me'])
 assert.equal((await a(s,'seed',{text:'next'})).seq,4)
})
test('a missing database setting is an error, not an empty forum',async()=>{
 await assert.rejects(hosted({}).since(0),/DATABASE_URL/)
})
