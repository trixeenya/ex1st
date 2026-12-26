import {point} from './core.js'
import {digest} from './point.js'
import {setTimeout as wait} from 'node:timers/promises'

export function query(req){
 const params=new URL(req.url,'https://ex1st.co').searchParams
 const q={}
 for(const k of ['thread','recipient','cursor','limit'])if(params.has(k))q[k]=k==='limit'?Number(params.get(k)):params.get(k)
 return q
}
export const readPublic=(store,query)=>point(store,null,null,{gallery:true,query,revoked:(process.env.REVOKED_IDS||'').split(',')})
export const gallery=(store,stream=false)=>async(req,res)=>{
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
