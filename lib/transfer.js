// Copy a verified journal into Postgres. Repeatable: existing rows must match
// exactly, and only missing newer rows are added, all in one transaction.
import {values,postgresSchema} from './journal.js'
import {verifyRow} from './verify.js'
import {digest} from './point.js'
export const fingerprint=rows=>digest(JSON.stringify(rows.map(values)))
export async function transfer(client,table,rows,{apply=false}={}){
 if(!rows.length)throw Error('The source journal is empty')
 rows.forEach(verifyRow)
 if(rows.some((r,i)=>i&&r.seq<=rows[i-1].seq))throw Error('Sequence is out of order')
 const read=async()=>{
  const {rows:[{name}]}=await client.query('SELECT to_regclass($1)::text AS name',[table])
  if(!name)return []
  return (await client.query(`SELECT seq,id,at,actor,action,record FROM ${table} ORDER BY seq`)).rows.map(r=>({...r,at:Number(r.at)}))
 }
 const difference=target=>{
  if(target.length>rows.length||fingerprint(target)!==fingerprint(rows.slice(0,target.length)))throw Error('The target already holds different rows. Nothing was changed.')
  return rows.slice(target.length)
 }
 if(!apply)return {source:rows.length,missing:difference(await read()).length,applied:false,fingerprint:fingerprint(rows)}
 await client.query('BEGIN')
 try{
  await client.query(postgresSchema(table))
  await client.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`)
  const missing=difference(await read())
  for(let i=0;i<missing.length;i+=500)await client.query(`INSERT INTO ${table}(seq,id,at,actor,action,record) SELECT seq,id,at,actor,action,record FROM json_to_recordset($1::json) AS r(seq integer,id text,at bigint,actor text,action text,record text)`,[JSON.stringify(missing.slice(i,i+500))])
  if(fingerprint(await read())!==fingerprint(rows))throw Error('Verification failed after copying')
  await client.query('COMMIT')
  return {source:rows.length,missing:missing.length,applied:true,fingerprint:fingerprint(rows)}
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
}
