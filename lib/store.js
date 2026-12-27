import * as blob from '@vercel/blob'
export function snapshot(path,{get,put}=blob){
  let last=null
  return {
    async read(){
      // Unchanged journals answer 304, so quiet periods download nothing.
      const data=await get(path,{access:'private',useCache:false,...(last?{ifNoneMatch:last.raw}:{})})
      if(!data){last=null;return null}
      if(data.statusCode===304&&last)return last.snapshot
      // Blob hands back weak etags (W/"..."); ifMatch needs the strong form.
      const raw=data.blob.etag??data.headers?.get?.('etag'),etag=raw?.replace(/^W\//,'')
      if(!etag||!data.stream)throw Error('Incomplete snapshot')
      last={raw,snapshot:{etag,bytes:Buffer.from(await new Response(data.stream).arrayBuffer())}}
      return last.snapshot
    },
    async save(bytes,etag){
      try{
        await put(path,bytes,{access:'private',contentType:'application/octet-stream',addRandomSuffix:false,
          ...(etag?{allowOverwrite:true,ifMatch:etag}:{allowOverwrite:false})})
        return true
      }catch(e){
        if(e.name==='BlobPreconditionFailedError'||/already exists|precondition failed/i.test(e.message))return false
        throw e
      }
    }
  }
}
