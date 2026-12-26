import {get,put} from '@vercel/blob'
export function snapshot(path){
  return {
    async read(){
      const data=await get(path,{access:'private',useCache:false})
      if(!data)return null
      // Blob hands back weak etags (W/"..."); ifMatch needs the strong form.
      const etag=(data.blob.etag??data.headers?.get?.('etag'))?.replace(/^W\//,'')
      if(!etag||!data.stream)throw Error('Incomplete snapshot')
      return {etag,bytes:Buffer.from(await new Response(data.stream).arrayBuffer())}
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
