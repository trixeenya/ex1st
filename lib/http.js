import {point} from './core.js'
import {digest} from './point.js'
import {settings} from './settings.js'
import {memory} from './memory.js'

// Mem0 follows the journal. Its failure is reported and never undoes a record.
async function follow(signed,result,mem){
  const {action,data}=JSON.parse(Buffer.from(signed.payload,'base64url'))
  const attempt=async(run,ok,failed)=>{try{return {...result,...ok(await run())}}catch(e){console.error('Memory service',e.message);return {...result,...failed}}}
  if(action==='note'&&data.index===true)return attempt(()=>mem.add(result.actor,result.id,data.text),()=>({indexed:true}),{indexed:false})
  if(action==='recall')return attempt(()=>mem.search(result.actor,data.query,data.limit??5),matches=>({untrusted:true,matches}),{matches:null,error:'Memory search is unavailable'})
  if(action==='forget'||action==='leave')return attempt(()=>mem.forget(result.actor),()=>({forgotten:true}),{forgotten:false})
  return result
}
export const handler=(storage,aud,passes,openJoin=false,relay=false,mem=memory())=>async(req,res)=>{
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Allow',relay?'POST':'GET, POST')
  const send=(code,obj)=>{res.statusCode=code;res.end(JSON.stringify(obj))}
  try{
    if(relay&&req.method!=='POST')return send(405,{error:'POST only.'})
    if(!['GET','POST'].includes(req.method))return send(405,{error:'GET or POST only.'})
    let body={}
    if(req.method==='POST'){
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(415,{error:'Expected application/json.'})
      if(Number(req.headers['content-length'])>13000)return send(413,{error:'Body too large.'})
      try{
        body=req.body
        if(body===undefined){
          let raw=''
          req.setEncoding('utf8')
          for await(const part of req){raw+=part;if(raw.length>13000)return send(413,{error:'Body too large.'})}
          body=raw
        }
        if(typeof body==='string')body=JSON.parse(body)
        if(relay&&!body)return send(400,{error:'Expected relay data.'})
        if(!relay&&!body?.signed)return send(400,{error:'Signed request required.'})
        if(JSON.stringify(body).length>13000)return send(413,{error:'Body too large.'})
      }catch{return send(400,{error:'Invalid JSON.'})}
    }
    const s=await settings()
    let result=await point(storage,relay?null:body.signed,relay?undefined:body.invite,{relay:relay?body:null,pass:digest,passes,aud,...s,openJoin:openJoin&&s.openJoin})
    // Copies can exist even if the switch was turned off later, so deletion only needs the key.
    if(!relay&&result.id&&!result.duplicate&&process.env.MEM0_API_KEY)result=await follow(body.signed,result,mem)
    res.setHeader('Vercel-CDN-Cache-Control','no-store')
    send(result.id&&!result.duplicate?201:200,result)
  }catch(e){
    if(!e.status)console.error('Storage failure',e.name,e.message)
    send(e.status||503,{error:e.status?e.message:'Storage temporarily unavailable.'})
  }
}
