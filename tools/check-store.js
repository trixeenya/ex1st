// Preview builds only: exercise the private Blob store with disposable objects.
if(process.env.VERCEL_ENV==='preview'){
 const {driver}=await import('../lib/storage.js')
 const {hosted}=await import('../lib/journal.js')
 const {del}=await import('@vercel/blob')
 const assert=(await import('node:assert/strict')).default
 const key=crypto.randomUUID().replaceAll('-','').repeat(2),blobs=driver()
 try{
  assert.equal(await blobs.stat('sha256:'+key),null)
  assert.equal(await blobs.put(key,Buffer.from('a'),'text/plain'),true)
  assert.equal(await blobs.put(key,Buffer.from('a'),'image/png'),false)
  assert.equal((await blobs.stat(key)).contentType,'text/plain')
  assert.equal(String((await blobs.get(key)).bytes),'a')
  console.log('Preview file store passed')
 }finally{await del(key)}
 try{console.log('Preview journal reachable, rows:',(await hosted().since(0)).total)}
 catch(e){console.warn('Preview journal unavailable:',e.message,'Run node tools/journal.js init-preview')}
}
