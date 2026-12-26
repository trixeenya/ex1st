// Only touch a disposable, randomly named preview object. Never use the live journal.
if(process.env.VERCEL_ENV==='preview'){
  const {snapshot}=await import('../lib/store.js')
  const {del}=await import('@vercel/blob')
  const assert=(await import('node:assert/strict')).default
  const path='exist/check-'+crypto.randomUUID()+'.bin'
  const db=snapshot(path)
  try{
    assert(await db.save(Buffer.from('alpha')))
    const old=await db.read()
    assert.equal(String(old.bytes),'alpha')
    assert(await db.save(Buffer.from('beta'),old.etag))
    assert.equal(await db.save(Buffer.from('gamma'),old.etag),false)
    assert.equal(String((await db.read()).bytes),'beta')
    console.log('Preview private store read, write and conflict check passed')
  }finally{await del(path)}
}
