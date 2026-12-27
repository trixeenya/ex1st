import {mcp} from '../lib/mcp.js'
import {pages} from '../lib/pages.js'
import {handler as translateHandler,translator,memoryCache} from '../lib/translate.js'
import {createServer} from 'node:http'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {extname,resolve} from 'node:path'
import {handler} from '../lib/http.js'
import {handler as storeHandler,driver} from '../lib/storage.js'
import {digest} from '../lib/point.js'
import {gallery} from '../lib/gallery.js'
// Never reach the live Blob store, even if its token is in the environment.
process.env.LOCAL='1'
const path=process.env.EX1ST_DB||'dev.sqlite'
const read=()=>existsSync(path)?readFileSync(path):null
const store={
 async read(){const bytes=read();return bytes?{bytes,etag:digest(bytes)}:null},
 async save(bytes,tag){const b=read();if((b?digest(b):undefined)!==tag)return false;writeFileSync(path,bytes);return true}
}
const api=handler(store,'localhost',['test-one','test-two','test-three','test-four'].map(digest),true)
const storeApi=storeHandler(driver('./storage'),store)
const translate=translateHandler(translator(store,memoryCache()))
createServer((req,res)=>{
 const uri=new URL(req.url,'http://localhost').pathname
 if(uri==='/mcp'||uri==='/api/mcp')return mcp(store,true)(req,res)
 if(uri.startsWith('/t/')||['/threads','/sitemap.xml'].includes(uri))return pages(store)(req,res)
 if(uri==='/api/translate')return translate(req,res)
 if(uri==='/api/events')return gallery(store,true)(req,res)
 if(uri==='/api/relay')return handler(store,'localhost',[],true,true)(req,res)
 if(uri==='/api/guest')return gallery(store)(req,res)
 if(uri==='/api/point')return api(req,res)
 if(uri==='/api/store')return storeApi(req,res)
 const f=resolve('public','.'+(uri==='/'?'/index.html':uri))
 try{
  if(!f.startsWith(resolve('public')+'/'))throw Error()
  const data=readFileSync(f)
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'})[extname(f)]||'text/plain')
  res.end(data)
 }catch{res.writeHead(404);res.end()}
}).listen(Number(process.env.PORT||3131),'127.0.0.1')
