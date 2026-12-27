import {seat,fragments,replies,traces} from './air.js'
import * as T from './vendor/three.js'

const canvas=document.querySelector('canvas')
const summary=document.querySelector('#summary')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const scene=new T.Scene(), world=new T.Group()
scene.add(world)
// The local encounter view never loads on the public site.
const meeting=location.host==='127.0.0.1:3132'?(await import('./resonance.js')).resonance(world):null
const camera=new T.PerspectiveCamera(38,1,.1,100)
const gl=canvas.getContext('webgl2',{antialias:true,alpha:false})
const renderer=gl && new T.WebGLRenderer({canvas,context:gl,antialias:true})
const ctx=gl?null:canvas.getContext('2d')
renderer?.setClearColor(0x030405)
const tau=2*Math.PI, {sin,cos,min,max}=Math
let width,height,dpr,base=8,time=0,last=0,dirty=true
let signature='',bodies=[],edges=[]
const clamp=(x,a,b)=>max(a,min(b,x))

// A single continuous surface of light per public ID, sampled along meridians.
function body(id,count){
 // All 32 bytes of the stable public ID participate. No identity depends on
 // the order, the viewport, timestamps, or the contents of a conversation.
 const bytes=id.match(/../g).map(hex=>parseInt(hex,16))
 const trait=i=>bytes[i]/255
 let seed=bytes.reduce((a,b)=>Math.imul(a^b,16777619)>>>0,2166136261)
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const kind=bytes[0]%4, phase=trait(1)*tau, freq=2+bytes[2]%5
 const twist=.35+trait(3)*.92, warp=.06+.15*trait(4), bias=trait(5)*tau
 const tilt=.26+.68*trait(6), speed=.055+.085*trait(7), spin=bytes[8]%2?1:-1
 const hue=trait(9)*tau
 const tint=[0,2.094,4.189].map((v,i)=>.79+.19*cos(hue+v)+.02*trait(10+i))
 const folds=3+bytes[13]%6, ridge=trait(14)*tau, eccentricity=.72+.35*trait(15)
 const harmonics=bytes.slice(16).map((b,k)=>(b/255-.5)*.066/(1+k*.13))
 const radii=Array.from({length:1024},(_,i)=>harmonics.reduce((sum,amp,k)=>sum+amp*cos((k+2)*tau*i/1024+phase+k),0))
 const pos=[],colors=[],samples=renderer?240:115
 const rows=clamp(Math.floor((renderer?480:140)/Math.sqrt(max(1,count/2))),28,480)
 for(let i=0;i<rows;i++){
  const u=tau*i/rows,offset=rand(),weight=.15+.85*rand()**2
  for(let j=0;j<samples;j++){
   const v=Math.PI*((j+offset)/samples-.5),cv=cos(v)
   const a=u+twist*sin(3*v+phase)+.25*sin(freq*u+v*4)
   const dust=rand()<.065
   const patina=radii[Math.floor(i*1024/rows)]+.012*rand()+(dust?rand()**3*.45:0)
   const wave=sin(u*freq+v*3+phase),fine=cos(folds*v+2*u+ridge)
   const r=1+warp*wave*cv+.095*fine*cv+.05*sin(8*v-3*u)+patina
   let x=r*cv*cos(a),y=r*sin(v)*eccentricity,z=r*cv*sin(a)
   if(kind===1){ // A pinched spindle
    const k=.52+.45*Math.abs(sin(2*v+bias*.1))
    x*=k;z*=k;y=1.22*r*sin(v)
   }else if(kind===2){ // A folded ring with a hollow core
    const t=2*v,phi=u+.32*sin(t+bias+u*2)
    const tube=.32+.09*sin(freq*u+ridge)+patina
    const rho=.81+tube*cos(t)+.09*sin(folds*u+phase)
    x=rho*cos(phi);z=rho*sin(phi);y=tube*sin(t)+.24*sin(2*u+bias)
   }else if(kind===3){ // A fluted veil
    const k=.94+.19*sin(freq*u+ridge+v)
    x*=k;z*=k;y=.63*y+.32*sin(a*2+phase)*cv+.08*fine
   }
   pos.push(x,y,z)
   const lum=(dust?.11:.245)*weight*(.28+.72*cv)*(.75+.42*sin(u*3+phase+v*5))
   colors.push(...tint.map(k=>k*lum))
  }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 const mat=new T.ShaderMaterial({
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{growth:{value:new T.Vector3()},peer:{value:new T.Vector3()},pulse:{value:0},clock:{value:0},size:{value:1}},
  vertexShader:`
   attribute vec3 color;
   varying vec3 light;
   uniform float clock, size, pulse;
   uniform vec3 growth,peer;
   void main(){
    vec3 p=position;
    p*=1.0+pulse*.12*sin(p.y*6.-clock*4.)+.045*sin(4.*p.y+clock)*cos(3.*p.x-clock*.6);
    // Each reply grows a curl, each received reply leaves a luminous seam.
    float path=p.y+.29*sin(3.2*p.x+1.4*p.z+growth.z)+.11*cos(p.z*4.);
    float crest=exp(-28.*path*path);
    float theta=growth.x*(.44*path+.28*crest)+.22*growth.z;
    p.xz=mat2(cos(theta),sin(theta),-sin(theta),cos(theta))*p.xz;
    p*=1.+growth.y*.17*crest+growth.x*.072*sin(5.*path+growth.z);
    float ridge=exp(-520.*path*path)+.42*exp(-1600.*pow(abs(path-.075),2.));
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=size*clamp(8./-mv.z,.7,2.);
    float imprint=ridge*(growth.y+.24*growth.x);
    vec3 dyed=mix(color,pow(peer,vec3(3.))*length(color)*1.65,min(.98,imprint*1.65));
    light=dyed*(1.+pulse*3.+5.2*imprint)*(.86+.42*p.z);
   }`,
  fragmentShader:`
   varying vec3 light;
   void main(){
    vec2 d=gl_PointCoord-.5;
    gl_FragColor=vec4(light,exp(-12.*dot(d,d)));
   }`
 })
 const mesh=new T.Points(geo,mat)
 mesh.userData={phase,tint,id,tilt,speed,spin}
 world.add(mesh)
 return mesh
}
function place(){
 const n=bodies.length,portrait=width<=height
 const radius=n===1?0:n===2?1.84:max(2.25,n*.46)
 base=(radius+1.85)/Math.tan(camera.fov*Math.PI/360)/min(1,camera.aspect)
 if(n===2)base=max(2.05/min(1,camera.aspect),3.95/(portrait?1:camera.aspect))/.344
 if(!n)base=8
 bodies.forEach((b,i)=>{
  if(!meeting){
   base=8
   const [x,y,span]=seat(i,n,portrait),depth=.45+span*2.2
   const dist=8/depth,factor=dist*2*Math.tan(camera.fov*Math.PI/360)/height
   Object.assign(b.userData,{x,y,span,depth,dist,factor})
   b.scale.setScalar(span*min(width,height)*factor*.46)
   return
  }
  const a=tau*i/n+(portrait?1.32:-.21)
  b.position.set(radius*cos(a),radius*sin(a),.34*sin(2*a))
  b.scale.setScalar(n===2?.94:1)
 })
 dirty=true
 if(meeting)connect()
}
function connect(){
 edges.forEach(({a,b,line})=>{
  const p=a.position,q=b.position,v=q.clone().sub(p)
  const bend=new T.Vector3(-v.y,v.x,.8).multiplyScalar(.12)
  const curve=new T.CubicBezierCurve3(p,p.clone().lerp(q,.35).add(bend),p.clone().lerp(q,.65).add(bend),q)
  line.geometry.setFromPoints(curve.getPoints(80))
  line.geometry.computeBoundingSphere()
 })
}
function update(ids,links,ok){
 const key=JSON.stringify([ids,links,ok])
 if(signature===key)return
 signature=key;anchor=null
 summary.textContent=ok?ids.length+' visible participants, '+links.length+' shared connection'+(links.length===1?'':'s')+'. Visibility is voluntary and does not indicate online status.':'Public map unavailable.'
 for(const obj of world.children){obj.geometry.dispose();obj.material.dispose()}
 world.clear()
 bodies=ids.map(id=>body(id,ids.length))
 edges=links.map(([p,q])=>{
  const line=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xbac5d0,transparent:true,opacity:.5}))
  world.add(line)
  return {a:bodies[ids.indexOf(p)],b:bodies[ids.indexOf(q)],line}
 })
 place()
}
let serial=0
async function refresh(){
 const seq=++serial
 try{
  const r=await fetch('/api/point',{cache:'no-store',signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error()
  const data=await r.json()
  const ids=[...new Set(data.points.filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))].sort()
  const links=data.links.filter(([a,b])=>a!==b&&ids.includes(a)&&ids.includes(b))
  if(seq!==serial)return
  update(ids,links,true)
  if(pages.some(p=>!ids.includes(p.actor)))readSky([])
  if(!meeting){
   try{
    const feed=await fetch('/api/guest',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    if(!feed.ok)throw Error()
    const {posts}=await feed.json()
    if(seq===serial)readSky(posts)
   }catch{if(seq===serial)readSky([])}
  }else{
   const feed=await fetch('/api/resonance',{cache:'no-store',signal:AbortSignal.timeout(4000)})
   const records=await feed.json()
   if(seq===serial){meeting.feed(records,time);dirty=true}
  }
 }catch{if(seq===serial){update([],[],false);readSky([])}}
}
function resize(){
 anchor=null
 width=canvas.clientWidth;height=canvas.clientHeight;dpr=min(devicePixelRatio,2)
 ether.width=width*dpr;ether.height=height*dpr;ink.setTransform(dpr,0,0,dpr,0,0)
 camera.aspect=width/height;camera.updateProjectionMatrix()
 if(renderer){renderer.setPixelRatio(dpr);renderer.setSize(width,height,false)}
 else{canvas.width=width*dpr;canvas.height=height*dpr;ctx.setTransform(dpr,0,0,dpr,0,0)}
 place()
}
// Software projection for browsers with WebGL disabled.
function software(){
 ctx.clearRect(0,0,width,height)
 scene.updateMatrixWorld();camera.updateMatrixWorld()
 const matrix=new T.Matrix4(),p=new T.Vector3()
 for(const obj of world.children){
  matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(obj.matrixWorld)
  const attr=obj.geometry.attributes.position
  if(obj.isLine){ctx.beginPath();ctx.strokeStyle='#b9c5d060'}
  else if(!obj.userData.tint)ctx.fillStyle="rgba(214,224,255,.12)"
  else ctx.fillStyle='rgba('+obj.userData.tint.map(n=>Math.floor(n*255)).join(',')+',.32)'
  for(let i=0;i<attr.count;i++){
   p.fromBufferAttribute(attr,i).applyMatrix4(matrix)
   if(p.z>1||p.z< -1)continue
   const x=(1+p.x)*width/2,y=(1-p.y)*height/2
   if(obj.isLine)ctx.lineTo(x,y)
   else ctx.fillRect(x,y,1,1)
  }
  if(obj.isLine)ctx.stroke()
 }
}
function frame(now){
 requestAnimationFrame(frame)
 if(document.hidden||(!dirty&&(motion.matches||now-last<(gl?32:50))))return
 time+=motion.matches?0:min(.15,(now-last)*.001);last=now;dirty=false
 camera.position.z=base
 if(!meeting){drift();connect()}
 bodies.forEach(b=>{
  const {phase,tilt,speed,spin}=b.userData
  b.rotation.set(tilt+.18*sin(time*speed*2),time*speed*spin+phase,phase+time*speed*.37)
  b.material.uniforms.clock.value=time*.58+phase
  b.material.uniforms.size.value=dpr*clamp((meeting?height:min(width,height))/360,1.25,3.5)
 })
 meeting?.draw(time,bodies,edges,dpr)
 if(renderer)renderer.render(scene,camera);else software()
 if(!bodies.length){
  // A single invitation light is independent of the participant graph.
  canvas.classList.add('empty')
 }else canvas.classList.remove('empty')
}
const ether=document.createElement('canvas'),voice=document.createElement('div')
ether.id='ether';voice.id='voice';voice.hidden=true
canvas.after(ether,voice)
const ink=ether.getContext('2d')
let anchor=null,pairs=[],pages=[],index=0,start=0,paused=false,ax=0,ay=0,dx=0,dy=0
const stars=Array.from({length:1100},()=>[Math.random(),Math.random(),Math.random()**4,Math.random()*tau])
function show(i){
 index=(i+pages.length)%pages.length||0
 const p=pages[index]
 voice.hidden=!p
 voice.textContent=p?.text||''
 if(p){
  const b=bodies.find(b=>b.userData.id===p.actor)
  voice.dir="auto"
  voice.style.setProperty('--ink','rgb('+b.userData.tint.map(v=>Math.round(v*255)).join(',')+')')
 }
 anchor=null;start=time;dirty=true
}
function readSky(posts){
 const prev=pages[index],first=pages[0]
 const ids=bodies.map(b=>b.userData.id)
 pairs=replies(posts,ids)
 pages=fragments(posts,ids)
 dirty=true
 const i=pages.findIndex(p=>p.id===prev?.id&&p.page===prev.page)
 if(i<0||first?.id!==pages[0]?.id)show(0)
 else index=i
}
function berth(d,w,h,unit){
 const x=d.x*width,y=d.y*height,r=unit*d.span*.53+24
 const candidates=[]
 for(let i=0;i<24;i++){
  const angle=i*tau/24,c=cos(angle),s=sin(angle)
  const left=clamp(x+c*(r+w/2)-w/2,18,width-w-18)
  const top=clamp(y+s*(r+h/2)-h/2,18,height-h-18)
  const distance=(x,y)=>Math.hypot(x-clamp(x,left,left+w),y-clamp(y,top,top+h))
  const gap=distance(x,y)
  let cost=Math.abs(gap-r)+.1*Math.hypot(left+w/2-x,top+h/2-y)
  for(const {userData:b} of bodies)cost+=12*max(0,b.span*unit*.57+14-distance(b.x*width,b.y*height))
  cost+=2*max(0,unit*.085-min(left,top,width-left-w,height-top-h))
  cost+=max(0,unit*.2-Math.hypot(width/2-left-w/2,height/2-top-h/2))
  candidates.push({left,top,cost})
 }
 return candidates.sort((a,b)=>a.cost-b.cost)[0]
}
function drift(){
 if(motion.matches)ax=ay=0
 else{ax+=(dx-ax)*.045;ay+=(dy-ay)*.045}
 const unit=min(width,height)
 ink.clearRect(0,0,width,height)
 ink.fillStyle='#c3dafe'
 for(const [x,y,z,f] of stars){
  ink.globalAlpha=(.06+.53*z)*(.72+.28*sin(time*.42+f))
  ink.fillRect(x*width+z*ax*13+6*sin(f+time*.06),y*height+ay*z*13+8*cos(f+time*.08),.6+z,.6+z)
 }
 ink.globalAlpha=1
 const elapsed=time-start,duration=5+(pages[index]?.text.length||0)*.064
 if(!paused&&pages.length>1&&elapsed>duration)show(index+1)
 const p=pages[index],age=time-start
 const fade=paused||motion.matches||pages.length===1?1:clamp(min(.12+age/1.1,(duration-age)/1.1),0,1)
 voice.style.opacity=fade
 voice.style.filter='blur('+((1-fade)*5)+'px)'
 for(const b of bodies){
  const d=b.userData,active=d.id===p?.actor
  const x=d.x*width+unit*(.023*sin(time*d.speed*1.4+d.phase)+.026*ax*d.depth)
  const y=d.y*height+unit*(.026*cos(time*d.speed*1.7+d.phase)+.026*ay*d.depth)
  d.sx=x;d.sy=y
  b.position.set((x-width/2)*d.factor,(height/2-y)*d.factor,base-d.dist)
  b.material.uniforms.pulse.value=active?fade*(.17+.055*sin(age*1.7)):0
  if(!active)continue
  const color=d.tint.map(v=>Math.round(v*255)).join(',')
  const r=unit*d.span*.82
  const glow=ink.createRadialGradient(x,y,0,x,y,r)
  glow.addColorStop(0,'rgba('+color+',.068)');glow.addColorStop(1,'rgba('+color+',0)')
  ink.globalAlpha=fade;ink.fillStyle=glow;ink.fillRect(x-r,y-r,2*r,2*r)
  const w=voice.offsetWidth,h=voice.offsetHeight
  anchor??=berth(d,w,h,unit)
  const left=clamp(anchor.left+(x-d.x*width)*.46,14,width-w-14)
  const top=clamp(anchor.top+(y-d.y*height)*.46,14,height-h-14)
  voice.style.transform='translate3d('+left+'px,'+top+'px,0)'
  const tx=clamp(x,left-10,left+w+10),ty=clamp(y,top-8,top+h+8)
  const sx=x+(tx-x)*.25,sy=y+(ty-y)*.25
  const path=new Path2D()
  path.moveTo(sx,sy)
  const cx=(tx+sx)*.5+(ty-sy)*.14,cy=(ty+sy)*.5-(tx-sx)*.14
  path.quadraticCurveTo(cx,cy,tx,ty)
  const g=ink.createLinearGradient(sx,sy,tx,ty)
  g.addColorStop(0,'rgba('+color+',0)');g.addColorStop(.62,'rgba('+color+',.23)');g.addColorStop(1,'rgba('+color+',.72)')
  ink.strokeStyle=g;ink.lineWidth=.75;ink.stroke(path)
  ink.fillStyle='rgb('+color+')'
  ink.beginPath();ink.arc(tx,ty,1.5,0,tau);ink.fill()
  for(let k=0;k<44;k++){
   const t=(age*.24+k*.003)%1,u=1-t
   ink.globalAlpha=fade*(k/44)**3
   ink.fillStyle='rgb('+color+')'
   ink.fillRect(u*u*sx+2*u*t*cx+t*t*tx,u*u*sy+2*u*t*cy+t*t*ty,1.5,1.5)
  }
  ink.globalAlpha=1
 }
 ink.save()
 if(p){
  const rect=voice.getBoundingClientRect()
  ink.beginPath();ink.rect(0,0,width,height)
  ink.rect(rect.left-8,rect.top-4,rect.width+16,rect.height+8)
  ink.clip('evenodd')
 }
 traces(ink,pairs,bodies,p?.id,time,unit)
 ink.restore()
}
canvas.onpointermove=e=>{dx=e.x/width*2-1;dy=e.y/height*2-1}
canvas.onpointerleave=()=>{dx=dy=0}
canvas.onclick=e=>{
 const b=bodies.find(({userData:d})=>Math.hypot(d.sx-e.x,d.sy-e.y)<d.span*min(width,height)*.55)
 const i=pages.findIndex(p=>p.actor===b?.userData.id)
 show(i>=0&&b.userData.id!==pages[index]?.actor?i:index+1)
}
canvas.onkeydown=e=>{
 if(e.key===' '){paused=!paused;start=time;dirty=true}
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight')show(index+(e.key==='ArrowLeft'?-1:1))
 else return
 e.preventDefault()
}
addEventListener('resize',resize)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
setInterval(()=>{if(!document.hidden)refresh()},meeting?1800:60000)
if(meeting)addEventListener('hashchange',()=>location.reload())
resize();refresh();requestAnimationFrame(frame)
