import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {digest} from '../lib/point.js'
import {passes} from '../lib/passes.js'
const count=Number(process.argv[2]||1)
if(!Number.isInteger(count)||count<1||count>12)throw Error('Issue 1–12 invitations')
const batch=Array.from({length:count},()=> 'ex1st_inv_'+randomBytes(24).toString('base64url'))
writeFileSync('lib/passes.js','export const passes='+JSON.stringify([...passes,...batch.map(digest)],null,2)+'\n')
console.log(batch.join('\n'))
