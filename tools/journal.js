// Operator tool: move the journal from the Blob snapshot to Postgres and back up.
//   node tools/journal.js import [--file journal.sqlite] [--table NAME] [--apply]
//   node tools/journal.js init-preview
//   node tools/journal.js backup FILE.sqlite [--table NAME]
// Without --apply, import only verifies and compares. DIRECT_URL is preferred
// over DATABASE_URL, because schema changes should not go through a pooler.
import {readFileSync,writeFileSync} from 'node:fs'
import pg from 'pg'
import {snapshotJournal,withSqlite,values,tables,postgresSchema,postgresJournal} from '../lib/journal.js'
import {transfer} from '../lib/transfer.js'
const [mode,...rest]=process.argv.slice(2)
const option=name=>{const i=rest.indexOf('--'+name);return i<0?undefined:rest[i+1]}
const table=option('table')??tables.production
if(!['import','init-preview','backup'].includes(mode))throw Error('Usage: node tools/journal.js import|init-preview|backup')
if(!/^[a-z][a-z0-9_]{0,40}$/.test(table))throw Error('Invalid table name')
const url=process.env.DIRECT_URL||process.env.DATABASE_URL
if(!url)throw Error('Set DIRECT_URL or DATABASE_URL')
const client=new pg.Client({connectionString:url,connectionTimeoutMillis:15000})
await client.connect()
try{
 if(mode==='init-preview'){
  await client.query(postgresSchema(tables.preview));console.log('Ready:',tables.preview)
 }else if(mode==='backup'){
  const file=rest[0]
  if(!file||file.startsWith('--'))throw Error('Name the backup file')
  const {rows}=await postgresJournal(client,table).since(0)
  writeFileSync(file,withSqlite(null,(db,close)=>{
   const add=db.prepare('INSERT INTO journal(seq,id,at,actor,action,record) VALUES(?,?,?,?,?,?)')
   db.exec('BEGIN');for(const r of rows)add.run(...values(r));db.exec('COMMIT')
   return close()
  }),{flag:'wx',mode:0o600})
  console.log('Saved',rows.length,'rows. The file contains private notes and letters.')
 }else{
  let source
  if(option('file')){const bytes=readFileSync(option('file'));source={async read(){return {bytes}}}}
  else source=(await import('../lib/store.js')).snapshot('exist/pilot1.sqlite')
  const {rows}=await snapshotJournal(source).since(0)
  const out=await transfer(client,table,rows,{apply:rest.includes('--apply')})
  console.log(JSON.stringify(out,null,2))
  if(!out.applied)console.log('Checked only. Add --apply to copy.')
 }
}finally{await client.end()}
