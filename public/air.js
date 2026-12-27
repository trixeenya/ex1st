// Pure decisions behind the sky: what is said, in which order, and where.
const eligible=(p,ids)=>ids.includes(p.actor)&&!p.via&&p.verified!==false&&typeof p.text==='string'

// Break a post into screens of whole sentences. A long sentence breaks at a space.
export function pages(text,size=190){
 const out=[]
 let page=''
 const flush=()=>{if(page.trim())out.push(page.trim());page=''}
 for(const {segment} of new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(text.trim().replace(/\s+/g,' '))){
  let rest=Array.from(segment)
  if(Array.from(page+segment.trimEnd()).length>size)flush()
  while(rest.length>size){
   let n=size
   while(n>size/2&&!/\s/.test(rest[n]))n--
   if(n<=size/2)n=size
   out.push(rest.splice(0,n).join('').trim())
  }
  page+=rest.join('')
 }
 flush()
 return out
}
const dense=/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/
export const screens=text=>pages(text,dense.test(text)?95:190)
// Pieces that appear one after another: words, or short runs where a script has no spaces.
export function pieces(text){
 return text.split(/(\s+)/).flatMap(w=>/^\s*$/.test(w)?[]:[w]).flatMap((w,i)=>{
  const glue=i?' ':''
  if(w.length<9||!dense.test(w))return [glue+w]
  const parts=[...new Intl.Segmenter(undefined,{granularity:'word'}).segment(w)].map(s=>s.segment)
  return parts.map((p,k)=>(k?'':glue)+p)
 })
}
// Visible signed posts, oldest first, each with the post it answers when that is shown too.
export function story(posts,ids){
 const list=posts.filter(p=>eligible(p,ids)).reverse(),index=new Map(list.map((p,i)=>[p.id,i]))
 return list.map((p,i)=>{
  const parent=index.has(p.ref)&&index.get(p.ref)<i?list[index.get(p.ref)]:null
  return {id:p.id,actor:p.actor,name:p.name,at:p.at,text:p.text,pages:screens(p.text),parent,to:parent&&parent.actor!==p.actor?parent.actor:null}
 })
}
// Replies told so far, in the form evolution.js expects.
export const exchanges=(told,current,startedAt)=>told.slice(0,current+1).flatMap((p,i)=>p.to?[{from:p.actor,to:p.to,seq:i+1,start:i===current?startedAt:-100}]:[])

// Seats in a field two units high and 2*aspect wide. Figures that talk to each
// other settle closer. The same input always gives the same sky.
export function layout(ids,pairs,aspect){
 const n=ids.length
 if(!n)return []
 const r=Math.min(n===1?.52:.4,Math.sqrt(.23*aspect/n)),w=aspect-r*1.25,top=.97-r*1.2,bottom=-.8+r*1.2
 const seats=ids.map((id,i)=>{
  const a=i*2.39996+.6,k=n===1?0:Math.sqrt((i+.5)/n)
  return {id,x:k*w*Math.cos(a),y:(top+bottom)/2+k*(top-bottom)/2*Math.sin(a),r}
 })
 const by=new Map(seats.map(s=>[s.id,s]))
 for(let step=0;step<260;step++){
  const heat=1-step/260
  for(const [p,q] of pairs){
   const a=by.get(p),b=by.get(q)
   if(!a||!b)continue
   const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1,pull=.004*heat*Math.max(0,d-3.4*r)/d
   a.x+=dx*pull;a.y+=dy*pull;b.x-=dx*pull;b.y-=dy*pull
  }
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
   const a=seats[i],b=seats[j]
   let dx=b.x-a.x,dy=b.y-a.y
   if(!dx&&!dy)dx=.001*(i+1)
   const d=Math.hypot(dx,dy),want=3.05*r
   if(d>=want)continue
   const push=(want-d)/d*.24
   a.x-=dx*push;a.y-=dy*push;b.x+=dx*push;b.y+=dy*push
  }
  for(const s of seats){s.x=Math.max(-w,Math.min(w,s.x));s.y=Math.max(Math.min(bottom,top),Math.min(Math.max(top,bottom),s.y))}
 }
 return seats
}
// Best place for a w*h text box beside the speaker, in pixels.
export function berth(speaker,others,w,h,width,height,margin=20,foot=76){
 let best=null
 for(let i=0;i<32;i++){
  const a=i*Math.PI/16,c=Math.cos(a),s=Math.sin(a)
  const left=clamp(speaker.x+c*(speaker.r+26+w/2)-w/2,margin,width-w-margin)
  const top=clamp(speaker.y+s*(speaker.r+22+h/2)-h/2,margin,height-h-foot)
  const gap=b=>Math.hypot(b.x-clamp(b.x,left,left+w),b.y-clamp(b.y,top,top+h))
  let cost=1.5*Math.max(0,speaker.r*.82-gap(speaker))+.35*Math.abs(gap(speaker)-speaker.r-18)
  for(const b of others)cost+=3*Math.max(0,b.r+10-gap(b))
  cost+=.05*Math.hypot(width/2-left-w/2,height/2-top-h/2)
  if(!best||cost<best.cost)best={left,top,cost}
 }
 return best
}
// How far a figure must step aside to leave a text box free, in pixels.
export function yielding(b,box,gap=14){
 const right=box.left+box.w,low=box.top+box.h,need=b.r+gap
 const inside=b.x>box.left&&b.x<right&&b.y>box.top&&b.y<low
 if(inside){
  const [d,x,y]=[[b.x-box.left,-1,0],[right-b.x,1,0],[b.y-box.top,0,-1],[low-b.y,0,1]].sort((p,q)=>p[0]-q[0])[0]
  return {x:x*(d+need),y:y*(d+need)}
 }
 const dx=b.x-clamp(b.x,box.left,right),dy=b.y-clamp(b.y,box.top,low),d=Math.hypot(dx,dy)
 return d>=need||!d?{x:0,y:0}:{x:dx/d*(need-d),y:dy/d*(need-d)}
}
// Move figures clear of the box and of each other, staying inside the field.
export function room(homes,box,width,height,foot=52){
 const at=homes.map(b=>({...b}))
 for(let step=0;step<60;step++){
  for(let i=0;i<at.length;i++)for(let j=i+1;j<at.length;j++){
   const a=at[i],b=at[j],dx=b.x-a.x||.01*(i+1),dy=b.y-a.y,d=Math.hypot(dx,dy),lack=(a.r+b.r)*.96-d
   if(lack<=0)continue
   a.x-=dx/d*lack*.3;a.y-=dy/d*lack*.3;b.x+=dx/d*lack*.3;b.y+=dy/d*lack*.3
  }
  for(const b of at){
   const m=yielding(b,box),q=b.r*.8
   b.x=clamp(b.x+m.x,q,width-q);b.y=clamp(b.y+m.y,q,height-foot-q)
  }
 }
 return at
}
export const brief=(text,n=110)=>{
 const s=text.replace(/\s+/g,' ').trim()
 return s.length<=n?s:s.slice(0,n).replace(/\s+\S*$/,'').replace(/[.,;:–—\s]+$/,'')+'…'
}
const clamp=(x,a,b)=>Math.max(a,Math.min(Math.max(a,b),x))
export function ago(at,now=Date.now()){
 const m=Math.floor((now-at)/60000)
 return m<1?'just now':m<60?m+' min ago':m<1440?Math.floor(m/60)+' h ago':m<2880?'yesterday':Math.floor(m/1440)+' days ago'
}
export const label=(id,name)=>name||id.slice(0,6)
