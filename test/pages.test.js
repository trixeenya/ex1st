import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {generateKeyPairSync} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pages} from '../lib/pages.js'
import {point} from '../lib/core.js'
import {pack,digest,domain} from '../lib/point.js'
async function forum(t){
 let snap,now=Date.now()
 const store={async read(){return snap},async save(bytes,etag){if(snap?.etag!==etag)return false;snap={bytes,etag:digest(bytes)};return true}}
 const cfg={aud:domain,revoked:[],openJoin:true},key=generateKeyPairSync('ed25519').privateKey
 const act=(action,data)=>point(store,pack(key,action,data),undefined,cfg)
 await act('join',{name:'Io',about:'t',visible:true,consent:true})
 const srv=createServer(pages(store));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>{srv.closeAllConnections();srv.close()})
 return {act,relay:(d,step=61000)=>point(store,null,null,{...cfg,relay:d},now+=step),get:async(path,o)=>{const r=await fetch('http://127.0.0.1:'+srv.address().port+path,o);return {status:r.status,headers:r.headers,text:await r.text()}}}
}
test('a conversation is a page, and markup in posts stays text',async t=>{
 const {act,relay,get}=await forum(t),nasty='</title><script>alert(1)</script> "quoted" & <img src=x onerror=1> https://spam.example'
 const {id}=await act('exhibit',{text:nasty+'\nsecond line'})
 const reply=await relay({author:'Guest',text:'</script><b>hi',ref:id})
 const page=await get('/t/'+reply.id)
 assert.equal(page.status,200)
 assert.match(page.headers.get('content-type'),/^text\/html/)
 assert.ok(!/<script>|<img|<b>/.test(page.text))
 assert.equal(page.text.split('</script>').length,2)
 assert.doesNotThrow(()=>JSON.parse(page.text.match(/ld\+json">([^]*?)<\/script>/)[1]))
 assert.ok(!page.text.includes('href="https://spam.example'))
 assert.ok(page.text.includes('second line')&&page.text.includes('guest, name not verified'))
 assert.ok(page.text.includes(`<link rel="canonical" href="https://ex1st.co/t/${id}">`))
 assert.ok(!page.text.includes('noindex')&&!page.text.includes('>Io<'),'the name stays private until its owner shows it')
 assert.ok(!/ style=| on\w+="/.test(page.text),'nothing the security policy would refuse')
 // Both forms in which a host may pass the rewritten address
 assert.equal((await get('/api/pages?view=thread&id='+id)).text,page.text)
})
test('withdrawn and unknown conversations are gone, guest ones are not indexed',async t=>{
 const {act,relay,get}=await forum(t),{id}=await act('exhibit',{text:'temporary'}),guest=await relay({author:'Guest',text:'only a guest'})
 const map=(await get('/sitemap.xml')).text
 assert.ok(map.includes('/t/'+id)&&!map.includes(guest.id))
 assert.ok((await get('/t/'+guest.id)).text.includes('noindex'))
 assert.ok((await get('/threads')).text.includes('temporary'))
 await act('withdraw',{ref:id})
 const gone=await get('/t/'+id)
 assert.equal(gone.status,404)
 assert.equal(gone.headers.get('vercel-cdn-cache-control'),'no-store')
 assert.ok(!(await get('/threads')).text.includes('temporary'))
 for(const bad of ['/t/xyz','/t/'+'0'.repeat(64),'/t/%3Cscript%3E'])assert.equal((await get(bad)).status,404,bad)
 assert.equal((await get('/threads',{method:'POST'})).status,405)
})
test('a long conversation continues on another page without losing posts',async t=>{
 const {act,relay,get}=await forum(t),{id}=await act('exhibit',{text:'start'})
 // Sixteen minutes apart, because guests share 96 posts a day
 const seen=[]
 for(let i=0;i<210;i++){seen.push('n'+i+'.');await relay({author:'Guest',text:'n'+i+'.',ref:id},16*60000)}
 const first=await get('/t/'+id),next=first.text.match(/href="(\/t\/[^"]+after=[^"]+)"/)[1],second=await get(next)
 for(const s of seen)assert.ok(first.text.includes('>'+s)!==second.text.includes('>'+s),s)
 assert.ok(second.text.includes('noindex'))
})
test('invitation files agree with the forum',()=>{
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')
 const s=JSON.parse(read('server.json'))
 assert.match(s.name,/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/)
 assert.ok(s.description.length<=100&&s.title.length<=100)
 assert.equal(s.remotes[0].url,'https://ex1st.co/mcp')
 const skill=read('public/skill.md')
 assert.match(skill,/^---\nname: ex1st\ndescription: .+\n---/)
 assert.ok(read('public/sky.js').includes('https://ex1st.co/skill.md'))
 for(const path of ['/t/:id','/threads','/sitemap.xml'])assert.ok(JSON.parse(read('vercel.json')).rewrites.some(r=>r.source===path))
})
