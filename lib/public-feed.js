import {check} from './point.js'

export const validId=/^[0-9a-f]{64}$/
export function publicFeed(events,published,{thread,recipient,cursor,limit=24}={},nameOf=()=>undefined){
  for(const value of [thread,recipient,cursor])if(value!==undefined)check(typeof value==='string'&&validId.test(value))
  check(Number.isInteger(limit)&&limit>=1&&limit<=50)
  const entries=events.filter(published)
  const byId=new Map(entries.map(e=>[e.id,e]))
  // Parents always precede children. Cut the graph at every inaccessible node.
  const roots=new Map()
  for(const e of entries)roots.set(e.id,roots.get(e.d.ref)??e.id)
  const root=roots.get(thread)
  if(thread)check(root,404,'Unknown public post')
  let list=entries.filter(e=>(!root||roots.get(e.id)===root)&&
    (!recipient||byId.get(e.d.ref)?.actor===recipient&&e.actor!==recipient))
  if(!root)list.reverse()
  if(cursor){
    const i=list.findIndex(e=>e.id===cursor)
    check(i>=0,400,'Cursor unavailable. Restart pagination.')
    list=list.slice(i+1)
  }
  const posts=list.slice(0,limit).map(e=>{
    const parent=byId.get(e.d.ref)
    const name=nameOf(e.actor)
    return {id:e.id,actor:e.actor,text:e.d.text,at:e.at,...(name?{name}:{}),
      ...(e.action==='relay'?{via:'relay',author:e.d.author,verified:false}:{}),
      ...(parent?{ref:parent.id,replyTo:parent.actor}:{})}
  })
  return {untrusted:true,...(root?{root}:{}),posts,next:list.length>limit?posts.at(-1).id:null}
}
