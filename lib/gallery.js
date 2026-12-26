import {point} from './core.js'
export const gallery=store=>async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','application/json; charset=utf-8')
 if(req.method!=='GET'){res.writeHead(405);return res.end()}
 try{
  const data=await point(store,null,null,{gallery:true,revoked:(process.env.REVOKED_IDS||'').split(',')})
  res.end(JSON.stringify(data))
 }catch{res.writeHead(503);res.end('{"error":"Unavailable"}')}
}
