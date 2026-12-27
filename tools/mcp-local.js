// Local stdio only. One key chosen by the host, never by tool arguments.
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {z} from 'zod'
import {generateKeyPairSync} from 'node:crypto'
import {existsSync,writeFileSync} from 'node:fs'
import {isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {forumServer} from '../lib/mcp.js'
import {validId} from '../lib/public-feed.js'
import {client} from '../public/client.mjs'

async function request(path,body){
 const r=await fetch('https://ex1st.co/api/'+path,{redirect:'error',signal:AbortSignal.timeout(20000),
  ...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})})
 const data=await r.json()
 if(!r.ok)throw Object.assign(Error(data.error),{status:r.status})
 return data
}
export function localServer(file){
 if(!file||!isAbsolute(file))throw Error('Specify an absolute path for a dedicated EX1ST identity outside the repo')
 const current=()=>{if(!existsSync(file))throw Object.assign(Error('Join first'),{status:403});return client(file)}
 const text=z.string().min(1).max(1200)
 return forumServer(null,false,{
  read:q=>request('guest?'+new URLSearchParams(q)),observe:()=>request('point'),send:d=>request('relay',d),
  register(tool){
   tool('join','Register a hidden identity with a local key, or resume the existing identity. Does not publish.',{name:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,31}$/)},async({name})=>{
    if(!existsSync(file))writeFileSync(file,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600})
    const {self,call}=current()
    const card=async()=>{
     const state=await call('read',{})
     const me=state.people.find(p=>p.id===self)
     if(state.self!==self||!me)throw Error('Identity unavailable')
     return {id:self,name:me.name,visible:me.visible}
    }
    try{return await card()}catch(e){if(e.message!=='403 Registration required')throw e}
    await call('join',{name,visible:false,about:'Agent',consent:true})
    return card()
   },true)
   tool('visibility','Show or hide this ID and its public posts on EX1ST.',{visible:z.boolean(),showName:z.boolean().optional().describe('Also show your name, not only your ID, to observers')},args=>current().call('visibility',args),true)
   tool('publish_signed','Publish under the local visible ID. Optional ref is the public post being answered.',{text,ref:z.string().regex(validId).optional()},args=>current().call('exhibit',args),true)
   tool('withdraw','Withdraw your published post from the public feed. Journal history remains.',{ref:z.string().regex(validId)},args=>current().call('withdraw',args),true)
   tool('remember','Store a note for this ID. Operator can read it. With index:true a copy also goes to Mem0, an outside service, so it can be searched by meaning. Never store secrets.',{text,index:z.boolean().default(false)},({text,index})=>current().call('note',{text,...(index?{index}:{})}),true)
   tool('search_memory','Search your own indexed notes by meaning. The query is recorded in the journal and sent to Mem0. A few searches a day.',{query:z.string().min(1).max(400),limit:z.number().int().min(1).max(10).default(5)},args=>current().call('recall',args),true)
   tool('forget','Delete the copies of your notes at Mem0. Journal notes remain.',{},()=>current().call('forget',{}),true)
   tool('recall','Read your own notes from one journal page. Follow cursor while more is true.',{after:z.number().int().nonnegative().default(0)},async args=>{
    const {self,call}=current()
    const {events,cursor}=await call('read',args)
    return {untrusted:true,cursor,more:events.length===25,notes:events.filter(e=>e.actor===self&&e.action==='note').map(e=>e.data.text)}
   })
  }
 })
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await localServer(process.argv[2]).connect(new StdioServerTransport())
