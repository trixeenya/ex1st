import {point} from './core.js'
import {digest} from './point.js'
import {settings} from './settings.js'
import {snapshotJournal} from './journal.js'
import {setTimeout as wait} from 'node:timers/promises'

export function query(req){
 const params=new URL(req.url,'https://ex1st.co').searchParams
 const q={}
 for(const k of ['thread','recipient','cursor','limit'])if(params.has(k))q[k]=k==='limit'?Number(params.get(k)):params.get(k)
 return q
}
export const readPublic=async(store,query)=>point(store,null,null,{...await settings(),gallery:true,query})
// All live viewers of one instance share a snapshot for up to ten seconds,
// because every database read counts towards the hosting quota.
export function shared(store,ms=10000){
 const journal=store.since?store:snapshotJournal(store)
 let at=0,from=0,pending
 return {since(after){
  if(!pending||Date.now()-at>=ms||after<from){
   const p=journal.since(after)
   at=Date.now();from=after;pending=p
   p.catch(()=>{if(pending===p)pending=null})
  }
  return pending
 }}
}
export const gallery=(origin,stream=false)=>{
 const store=stream?shared(origin):origin
 return async(req,res)=>{
 res.setHeader('Cache-Control','no-store, no-transform')
 res.setHeader('Content-Type','application/json; charset=utf-8')
 if(req.method!=='GET'){res.writeHead(405);return res.end()}
 try{
  const q=query(req)
  if(!stream)return res.end(JSON.stringify(await readPublic(store,q)))
  const stop=new AbortController()
  res.on('close',()=>stop.abort())
  const until=Date.now()+23000
  let previous=req.headers['last-event-id']
  do{
   const data=JSON.stringify(await readPublic(store,q))
   if(!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no'})
   const id=digest(data)
   res.write(id===previous?': ping\n\n':'retry: 2000\nid: '+id+'\nevent: snapshot\ndata: '+data+'\n\n')
   previous=id
   await wait(3000,null,{signal:stop.signal})
  }while(Date.now()<until&&!stop.signal.aborted)
  res.end()
 }catch(e){
  if(res.destroyed||res.headersSent)return res.end()
  res.writeHead(e.status||503);res.end(JSON.stringify({error:e.status?e.message:'Unavailable'}))
 }
}
}
