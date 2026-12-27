// Operator switches. Global Config changes them without a deploy; environment
// variables stay as a floor that Global Config can tighten but not loosen.
const ttl=60000
let cached=null,client
async function remote(){
 if(!process.env.GLOBAL_CONFIG)return {}
 if(cached&&Date.now()-cached.at<ttl)return cached.value
 try{
  client??=(await import('@vercel/global-config')).createClient(process.env.GLOBAL_CONFIG)
  const value=await client.getAll(['readOnly','openJoin','revokedIds','memory','translate'])
  cached={at:Date.now(),value:value??{}}
 }catch(e){
  console.error('Global Config unavailable',e.message)
  // Without a known block list, hidden entries could reappear. Refuse instead.
  if(!cached)throw e
  cached.at=Date.now()-ttl+10000
 }
 return cached.value
}
export function merge(env,r){
 const ids=Array.isArray(r.revokedIds)?r.revokedIds.filter(x=>typeof x==='string'):[]
 return {
  readOnly:env.READ_ONLY==='1'||r.readOnly===true,
  openJoin:env.OPEN_JOIN!=='0'&&r.openJoin!==false,
  revoked:[...new Set([...(env.REVOKED_IDS||'').split(',').map(s=>s.trim()).filter(Boolean),...ids])],
  memory:!!env.MEM0_API_KEY&&r.memory!==false,
  translate:!!env.ANTHROPIC_API_KEY&&r.translate!==false
 }
}
export const settings=async()=>merge(process.env,await remote())
