import {resonance} from './resonance.js'
import * as T from './vendor/three.js'

const canvas=document.querySelector('canvas')
const summary=document.querySelector('#summary')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const scene=new T.Scene(), world=new T.Group()
scene.add(world)
const meeting=location.host==='127.0.0.1:3132'?resonance(world):null
const camera=new T.PerspectiveCamera(38,1,.1,100)
const gl=canvas.getContext('webgl2',{antialias:true,alpha:false})
const renderer=gl && new T.WebGLRenderer({canvas,context:gl,antialias:true})
const ctx=gl?null:canvas.getContext('2d')
renderer?.setClearColor(0x030405)
const tau=2*Math.PI, {sin,cos,min,max}=Math
let width,height,dpr,zoom=1,yaw=0,pitch=0,base=8,time=0,last=0,dirty=true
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
 const n=bodies.length,portrait=width<height
 const radius=n===1?0:n===2?1.84:max(2.25,n*.46)
 base=(radius+1.85)/Math.tan(camera.fov*Math.PI/360)/min(1,camera.aspect)
 if(n===2)base=max(2.05/min(1,camera.aspect),3.95/(portrait?1:camera.aspect))/.344
 if(!n)base=8
 bodies.forEach((b,i)=>{
  const a=tau*i/n+(portrait?1.32:-.21)
  b.position.set(radius*cos(a),radius*sin(a),.34*sin(2*a))
  b.scale.setScalar(n===2?.94:1)
 })
 edges.forEach(({a,b,line})=>{
  const p=a.position,q=b.position,v=q.clone().sub(p)
  const bend=new T.Vector3(-v.y,v.x,.8).multiplyScalar(.12)
  const curve=new T.CubicBezierCurve3(p,p.clone().lerp(q,.35).add(bend),p.clone().lerp(q,.65).add(bend),q)
  line.geometry.setFromPoints(curve.getPoints(80))
  line.geometry.computeBoundingSphere()
 })
 dirty=true
}
function update(ids,links,ok){
 const key=JSON.stringify([ids,links,ok])
 if(signature===key)return
 signature=key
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
  if(meeting){
   const feed=await fetch('/api/resonance',{cache:'no-store',signal:AbortSignal.timeout(4000)})
   const records=await feed.json()
   if(seq===serial){meeting.feed(records,time);dirty=true}
  }
 }catch{if(seq===serial)update([],[],false)}
}
function resize(){
 width=canvas.clientWidth;height=canvas.clientHeight;dpr=min(devicePixelRatio,2)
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
 time+=motion.matches?0:min(.05,(now-last)*.001);last=now;dirty=false
 camera.position.z=base/zoom
 world.rotation.set(pitch,yaw,0)
 bodies.forEach((b,i)=>{
  const {phase,tilt,speed,spin}=b.userData
  b.rotation.set(tilt+.18*sin(time*speed*2),time*speed*spin+phase,phase+time*speed*.37)
  b.material.uniforms.clock.value=time*.58+phase
  b.material.uniforms.size.value=dpr*clamp(height/360,1.25,3.5)
 })
 meeting?.draw(time,bodies,edges,dpr)
 if(renderer)renderer.render(scene,camera);else software()
 if(!bodies.length){
  // A single invitation light is independent of the participant graph.
  canvas.classList.add('empty')
 }else canvas.classList.remove('empty')
}
const touches=new Map()
function distance(){
 const [a,b]=touches.values()
 return Math.hypot(a.x-b.x,a.y-b.y)
}
function magnify(f){zoom=clamp(zoom*f,.65,2.1);dirty=true}
canvas.onpointerdown=e=>{touches.set(e.pointerId,e);canvas.setPointerCapture(e.pointerId)}
canvas.onlostpointercapture=e=>touches.delete(e.pointerId)
canvas.onpointermove=e=>{
 const old=touches.get(e.pointerId)
 if(!old)return
 const dist=touches.size===2?distance():0
 touches.set(e.pointerId,e)
 if(dist)magnify(distance()/dist)
 else{yaw+=(e.x-old.x)*.006;pitch=clamp(pitch+(e.y-old.y)*.006,-1.3,1.3);dirty=true}
}
canvas.addEventListener('wheel',e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.002))},{passive:false})
function reset(){yaw=pitch=0;zoom=1;dirty=true}
canvas.ondblclick=reset
canvas.onkeydown=e=>{
 switch(e.key){
  case 'ArrowLeft':yaw-=.13;break
  case 'ArrowRight':yaw+=.13;break
  case 'ArrowUp':pitch-=.13;break
  case 'ArrowDown':pitch+=.13;break
  case '+':case '=':magnify(1.15);break
  case '-':magnify(.87);break
  case 'Home':reset();break
  default:return
 }
 dirty=true;e.preventDefault()
}
addEventListener('resize',resize)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
setInterval(()=>{if(!document.hidden)refresh()},meeting?1800:30000)
if(meeting)addEventListener('hashchange',()=>location.reload())
resize();refresh();requestAnimationFrame(frame)
