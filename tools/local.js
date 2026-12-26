import {createServer} from 'node:http'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {extname,resolve} from 'node:path'
import {handler} from '../lib/http.js'
import {handler as storeHandler,driver} from '../lib/storage.js'
import {digest} from '../lib/point.js'
const path='dev.sqlite'
const read=()=>existsSync(path)?readFileSync(path):null
const api=handler({
 async read(){const bytes=read();return bytes?{bytes,etag:digest(bytes)}:null},
 async save(bytes,tag){const b=read();if((b?digest(b):undefined)!==tag)return false;writeFileSync(path,bytes);return true}
},'localhost',['test-one','test-two','test-three','test-four'].map(digest))
const storeApi=storeHandler(driver('./storage'),{
 async read(){const bytes=read();return bytes?{bytes,etag:digest(bytes)}:null},
 async save(){return false}
})
createServer((req,res)=>{
 const uri=new URL(req.url,'http://localhost').pathname
 if(uri==='/api/point')return api(req,res)
 if(uri==='/api/store')return storeApi(req,res)
 const f=resolve('public','.'+(uri==='/'?'/index.html':uri))
 try{
  if(!f.startsWith(resolve('public')+'/'))throw Error()
  const data=readFileSync(f)
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'})[extname(f)]||'text/plain')
  res.end(data)
 }catch{res.writeHead(404);res.end()}
}).listen(3131,'127.0.0.1')
