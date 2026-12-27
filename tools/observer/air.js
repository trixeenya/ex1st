// Screen fractions. Keep an open channel between the near and distant forms.
export function seat(i,n,portrait){
 const wide=[[.16,.33,.31],[.78,.205,.20],[.36,.805,.235],[.865,.69,.265],[.405,.154,.135]]
 const tall=[[.26,.21,.355],[.775,.29,.29],[.73,.785,.375],[.22,.72,.27],[.55,.095,.18]]
 if(n===1)return portrait?[.5,.23,.48]:[.19,.5,.31]
 if(n===2)return portrait?[[.32,.206,.45],[.675,.789,.43]][i]:[[.166,.4,.30],[.838,.62,.275]][i]
 if(n<=5)return (portrait?tall:wide)[i]
 const top=i%2===0, count=Math.ceil((n-i%2)/2),j=Math.floor(i/2)
 const x=(j+.5)/count,y=.18+.063*Math.sin(i*2.4)
 return [x,top?y:1-y,Math.min(.235,.73/count)]
}
const eligible=(p,ids)=>ids.includes(p.actor)&&!p.via&&p.verified!==false&&typeof p.text==="string"
export function fragments(posts,ids){
 const parts=[]
 for(const p of posts){
  if(!eligible(p,ids))continue
  const segments=new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(p.text)
  let page=0
  for(const {segment} of segments){
   let words=Array.from(segment.trim().replace(/\s+/g,' '))
   while(words.length){
    let n=96
    if(words.length>n){
     while(n>48&&!/\s/.test(words[n]))n--
     if(n===48)n=96
    }
    const text=words.splice(0,n).join('').trim()
    if(text)parts.push({actor:p.actor,id:p.id,page:page++,text})
   }
  }
 }
 return parts
}

// A citation is an observation in this public window, never a mutual offer.
export function replies(posts,ids){
 const publicPosts=new Map(posts.filter(p=>eligible(p,ids)).map(p=>[p.id,p]))
 const pairs=new Map()
 for(const p of publicPosts.values()){
  const target=publicPosts.get(p.ref)
  if(!target||target.actor===p.actor)continue
  const key=[p.actor,target.actor].sort().join(':')
  if(!pairs.has(key))pairs.set(key,[])
  pairs.get(key).push({id:p.id,from:p.actor,to:target.actor})
 }
 return [...pairs.values()]
}

export function traces(ctx,pairs,bodies,current,time,unit){
 const actors=new Map(bodies.map(b=>[b.userData.id,b.userData]))
 ctx.save()
 for(const pair of pairs){
  const selected=pair.find(e=>e.id===current)
  const {from,to}=selected||pair[0],a=actors.get(from),b=actors.get(to)
  if(!a||!b)continue
  const dx=b.sx-a.sx,dy=b.sy-a.sy,len=Math.hypot(dx,dy)||1
  const amp=Math.min(unit*.09,len*.21)
  const color=a.tint.map(x=>Math.round(x*255)).join(',')
  const point=(t,j=0)=>{
   const arc=Math.sin(t*Math.PI)
   const s=arc*(amp*(.84+.12*Math.sin(.48*time+4*t+a.phase))+j)
   return [a.sx+dx*t-dy/len*s,a.sy+dy*t+dx/len*s]
  }
  const gradient=ctx.createLinearGradient(a.sx,a.sy,b.sx,b.sy)
  gradient.addColorStop(0,'transparent')
  gradient.addColorStop(.32,'rgb('+color+')')
  gradient.addColorStop(.68,'rgb('+b.tint.map(x=>Math.round(x*255)).join(',')+')')
  gradient.addColorStop(1,'transparent')
  ctx.strokeStyle=gradient;ctx.lineWidth=.85
  for(let j=0;j<3;j++){
   ctx.beginPath()
   for(let k=0;k<=70;k++)ctx.lineTo(...point(k/70,j*4*Math.sin(time*.5+k*.09)))
   ctx.globalAlpha=(selected?.74:.42)/(1+3*j)
   ctx.stroke()
  }
  const head=(time*.145+a.phase/6.29)%1
  ctx.fillStyle='rgb('+color+')'
  for(let k=0;k<96;k++){
   const t=(head-k*.0017+1)%1
   const [x,y]=point(t,(k%7-3)*Math.sin(k*11+time)*k*.04)
   ctx.globalAlpha=(1-k/96)*Math.sin(t*Math.PI)*(selected?1:.74)
   ctx.fillRect(x,y,k<8?2:1,k<8?2:1)
  }
 }
 ctx.restore()
}
