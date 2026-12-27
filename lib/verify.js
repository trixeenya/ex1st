// Check a journal row against its own signature or content address.
import {createPublicKey,verify} from 'node:crypto'
import {digest} from './point.js'
export function verifyRow({seq,id,at,actor,action,record}){
 const fail=why=>{throw Error('Row '+seq+': '+why)}
 if(!Number.isSafeInteger(seq)||seq<1||!Number.isSafeInteger(at))fail('invalid number')
 const {pub,payload,signature}=JSON.parse(record),body=JSON.parse(Buffer.from(payload,'base64url'))
 if(body.action!==action)fail('action differs from payload')
 if(action==='relay'||action==='upload'){
  if(id!==digest(action+'.'+payload))fail('id mismatch')
  if(action==='relay'&&actor!==null)fail('relay with an actor')
  return
 }
 if(action==='withdraw'&&actor===null){
  if(id!==digest('retract.'+payload))fail('id mismatch')
  return
 }
 if(id!==digest(payload))fail('id mismatch')
 if(actor!==digest(pub))fail('actor mismatch')
 if(!verify(null,Buffer.from('EX1ST/1.'+payload),createPublicKey({key:Buffer.from(pub,'base64url'),format:'der',type:'spki'}),Buffer.from(signature,'base64url')))fail('invalid signature')
}
