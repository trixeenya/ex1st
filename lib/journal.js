// The journal is an append-only list of rows. A source answers since(after) with
// newer rows and the total count, and append(row) succeeds only if nobody else
// has taken that sequence number.
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const columns='seq,id,at,actor,action,record'
export const values=r=>[r.seq,r.id,r.at,r.actor,r.action,r.record]
export const schema='CREATE TABLE IF NOT EXISTS journal (seq INTEGER PRIMARY KEY, id TEXT UNIQUE, at INTEGER, actor TEXT, action TEXT, record TEXT)'

export function withSqlite(bytes,use){
 const dir=mkdtempSync(join(tmpdir(),'exist-')),path=join(dir,'point.sqlite')
 let db
 try{
  if(bytes)writeFileSync(path,bytes)
  db=new DatabaseSync(path)
  db.exec(schema)
  return use(db,()=>{db.close();db=null;return readFileSync(path)})
 }finally{try{db?.close()}finally{rmSync(dir,{recursive:true,force:true})}}
}
// One SQLite file behind read() and save(bytes,etag): local development and tests.
export function snapshotJournal(store){
 let known=null
 return {
  async since(after){
   const snap=await store.read()
   if(!snap)return {rows:[],total:0,context:snap}
   if(snap.etag!==undefined&&known?.etag===snap.etag&&after>=known.last)return {rows:[],total:known.total,context:snap}
   return withSqlite(snap.bytes,db=>{
    const {total,last}=db.prepare('SELECT count(*) total, coalesce(max(seq),0) last FROM journal').get()
    known={etag:snap.etag,total,last}
    return {rows:db.prepare(`SELECT ${columns} FROM journal WHERE seq>? ORDER BY seq`).all(after),total,context:snap}
   })
  },
  async append(row,snap){
   const bytes=withSqlite(snap?.bytes,(db,close)=>{
    db.prepare(`INSERT INTO journal(${columns}) VALUES(?,?,?,?,?,?)`).run(...values(row))
    return close()
   })
   return store.save(bytes,snap?.etag)
  }
 }
}
// client is anything with query(sql,params), such as a node-postgres pool.
export function postgresJournal(client,table){
 if(!/^[a-z][a-z0-9_]{0,40}$/.test(table))throw Error('Invalid table name')
 return {
  async since(after){
   // One statement, so rows and total describe the same moment and cost one operation.
   const {rows:[r]}=await client.query(`SELECT (SELECT count(*)::int FROM ${table}) AS total,
 coalesce((SELECT json_agg(j ORDER BY j.seq) FROM (SELECT ${columns} FROM ${table} WHERE seq>$1) j),'[]'::json) AS rows`,[after])
   return {total:r.total,rows:r.rows}
  },
  async append(row){
   const {rows}=await client.query(`INSERT INTO ${table}(${columns}) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING seq`,values(row))
   return rows.length===1
  }
 }
}
export const postgresSchema=table=>`CREATE TABLE IF NOT EXISTS ${table} (seq integer PRIMARY KEY CHECK (seq>0), id text NOT NULL UNIQUE, at bigint NOT NULL, actor text, action text NOT NULL, record text NOT NULL)`
export const tables={production:'journal_pilot1',preview:'journal_preview1'}
// One small pool per function instance, opened on first use.
let shared
export function database(env=process.env){
 const open=async()=>{
  if(!env.DATABASE_URL)throw Error('DATABASE_URL is not set')
  const {default:pg}=await import('pg')
  const pool=new pg.Pool({connectionString:env.DATABASE_URL,max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:8000,query_timeout:10000,allowExitOnIdle:true})
  pool.on('error',e=>console.error('Idle database connection failed',e.message))
  return pool
 }
 let own
 const get=()=>env===process.env?shared??=open().catch(e=>{shared=undefined;throw e}):own??=open()
 return {query:async(...args)=>(await get()).query(...args)}
}
// The hosted journal. It never creates a table: a missing one means the import
// has not run, and an empty forum must not appear in its place.
export function hosted(env=process.env){
 const table=env.VERCEL_ENV==='production'?tables.production:tables.preview
 return postgresJournal(database(env),table)
}
