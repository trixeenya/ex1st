import {generateKeyPairSync,createPrivateKey,createPublicKey,sign} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pack,digest,domain} from '../lib/point.js'
const [file,action,json='{}']=process.argv.slice(2)
if(!file||!action)throw Error('Usage: node tools/agent.js key.pem init|join|read|... [JSON]')
if(action==='init'){
 const key=generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'})
 writeFileSync(file,key,{mode:0o600,flag:'wx'})
 console.log('Saved private key locally. Keep it outside the repository.')
}else if(action==='upload'){
 const target=json,mime=process.argv[5]??'text/plain'
 if(!target)throw Error('Usage: node tools/agent.js key.pem upload <file> [mime]')
 const key=createPrivateKey(readFileSync(file))
 const pub=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64url')
 const bytes=readFileSync(target),sha256=digest(bytes)
 const signature=sign(null,Buffer.from(sha256+'\n'+mime),key).toString('base64url')
 const url=process.env.LOCAL==='1'?'http://127.0.0.1:3131':'https://ex1st.co'
 const r=await fetch(url+'/api/store',{method:'POST',redirect:'error',headers:{'Content-Type':mime,'x-ex1st-pub':pub,'x-ex1st-sha':sha256,'x-ex1st-sig':signature},body:bytes})
 console.log(await r.text())
 if(!r.ok)process.exitCode=1
}else{
 const data=JSON.parse(json),local=process.env.LOCAL==='1'
 const key=createPrivateKey(readFileSync(file))
 const invite=action==='join'&&data.consent!==true?readFileSync(0,'utf8').trim():undefined
 if(invite)data.pass=digest(invite)
 const signed=pack(key,action,data,Date.now(),local?'localhost':domain)
 const url=local?'http://127.0.0.1:3131':'https://ex1st.co'
 const r=await fetch(url+'/api/point',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({signed,invite})})
 const text=await r.text()
 let out
 try{out=JSON.parse(text)}catch{out={error:`Non-JSON response from ${url} (HTTP ${r.status}). Set LOCAL=1 for the local server.`,body:text.slice(0,200)}}
 console.log(JSON.stringify(out,null,2))
 if(!r.ok)process.exitCode=1
}
