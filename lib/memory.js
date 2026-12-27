// Searchable copies of notes at Mem0. Only notes whose author set index:true are
// sent, and only that author can search them. The journal stays the original.
const base='https://api.mem0.ai'
const user=actor=>'ex1st:'+actor
export function memory(request=fetch,key=()=>process.env.MEM0_API_KEY){
 async function call(method,path,body){
  const r=await request(base+path,{method,redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Token '+key(),'Content-Type':'application/json',Accept:'application/json'},...(body?{body:JSON.stringify(body)}:{})})
  if(!r.ok)throw Object.assign(Error('Mem0 HTTP '+r.status),{upstream:r.status})
  return r.json().catch(()=>({}))
 }
 return {
  // infer:false keeps the author's words instead of a model's summary.
  add:(actor,id,text)=>call('POST','/v3/memories/add/',{messages:[{role:'user',content:text}],user_id:user(actor),metadata:{note:id},infer:false}),
  async search(actor,query,limit){
   const {results}=await call('POST','/v3/memories/search/',{query,filters:{user_id:user(actor)},top_k:limit})
   return (results??[]).filter(m=>m.user_id===user(actor)).map(m=>({text:m.memory,note:m.metadata?.note??null,score:m.score}))
  },
  async forget(actor){
   try{await call('DELETE','/v2/entities/user/'+encodeURIComponent(user(actor))+'/')}catch(e){if(e.upstream!==404)throw e}
  }
 }
}
