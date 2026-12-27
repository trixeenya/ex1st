// Local encounter only. The feed contains no words, credentials, or private events.
import {evolve} from './evolution.js'
import * as T from './vendor/three.js'
export function resonance(world){
 const history=new Map(),replay=location.hash==='#replay'
 let started=false,latest=0,order=0
 function remove(seq){
  const event=history.get(seq)
  if(event.shell){world.remove(event.shell);event.shell.geometry.dispose();event.shell.material.dispose()}
  if(event.mesh){
   world.remove(event.mesh);event.mesh.geometry.dispose();event.mesh.material.dispose()
  }
  history.delete(seq)
 }
 function feed(records,now){
  const present=new Set(records.map(e=>e.seq))
  for(const seq of history.keys())if(!present.has(seq))remove(seq)
  for(const e of records){
   if(history.has(e.seq))continue
   const start=matchMedia('(prefers-reduced-motion: reduce)').matches?-100:replay?Math.max(latest,now+.45):started?now:-100
   latest=start+4.8
   history.set(e.seq,{...e,start,index:order++})
  }
  started=true
 }
 function thread(e){
  const n=1550,positions=new T.Float32BufferAttribute(new Float32Array(n*3),3)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',positions)
  const material=new T.ShaderMaterial({
   transparent:true,depthWrite:false,blending:T.AdditiveBlending,
   uniforms:{progress:{value:-1},dpi:{value:1},hue:{value:new T.Vector3()}},
   vertexShader:`
    uniform float progress,dpi;
    varying float power;
    void main(){
     float u=float(gl_VertexID)/1550.;
     float pulse=exp(-180.*pow(abs(u-progress),2.));
     vec4 q=modelViewMatrix*vec4(position,1.);
     gl_Position=projectionMatrix*q;
     gl_PointSize=dpi*(1.15+4.8*pulse);
     power=(.12+.86*pulse)*smoothstep(.0,.25,min(u,1.-u));
    }`,
   fragmentShader:`
    uniform vec3 hue;
    varying float power;
    void main(){
     vec2 p=gl_PointCoord-.5;
     gl_FragColor=vec4(hue,power*exp(-13.*dot(p,p)));
    }`
  })
  const mesh=new T.Points(geometry,material)
  mesh.frustumCulled=false;world.add(mesh);e.mesh=mesh
 }
 // A fading, asymmetric shell leaves the body at the moment of publication.
 function shell(e,src,age,dpr){
  if(!world.parent||age>4){
   if(e.shell){world.remove(e.shell);e.shell.geometry.dispose();e.shell.material.dispose();delete e.shell}
   return
  }
  if(!e.shell){
   const pos=[]
   for(let i=0;i<4500;i++){
    const t=i*2.399963,z=2*i/4500-1,r=Math.sqrt(1-z*z)
    const k=.94+.12*Math.sin(t*3+z*6)+.06*Math.sin(i*19)
    pos.push(k*r*Math.cos(t),k*r*Math.sin(t),z*k)
   }
   const geometry=new T.BufferGeometry()
   geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
   const material=new T.ShaderMaterial({
    uniforms:{hue:{value:new T.Vector3(...src.userData.tint)},strength:{value:0},dpi:{value:dpr}},
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`uniform float dpi;
      void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=dpi*1.55;}`,
    fragmentShader:`uniform vec3 hue;uniform float strength;
      void main(){gl_FragColor=vec4(hue,strength*max(0.,1.-2.*length(gl_PointCoord-.5)));}`
   })
   e.shell=new T.Points(geometry,material);world.add(e.shell)
  }
  const s=e.shell
  s.position.copy(src.position)
  s.rotation.set(age*.19,e.index+age*.2,age*.08)
  s.scale.setScalar(src.scale.x*(.86+Math.pow(age,.7)*.55))
  s.material.uniforms.strength.value=.85*Math.sin(Math.min(age*2,1.57))*(1-age/4)**2
 }
 function draw(time,bodies,edges,dpr){
  const palette=new Map(bodies.map(b=>[b.userData.id,b.userData.tint]))
  for(const b of bodies){
   const u=b.material.uniforms
   u.pulse.value=0
   const stage=evolve(b.userData.id,history.values(),time,palette)
   u.growth.value.set(stage.fold,stage.echo,stage.bend)
   u.peer.value.set(...stage.tint)
  }
  for(const e of history.values()){
   const src=bodies.find(b=>b.userData.id===e.from),dst=bodies.find(b=>b.userData.id===e.to)
   const age=time-e.start
   if(!src||age<0)continue
   const flash=(b,t)=>{const v=b.material.uniforms.pulse;v.value=Math.max(v.value,Math.exp(-2*t*t))}
   flash(src,age-.6)
   if(e.shell&&!e.shell.parent)delete e.shell
   shell(e,src,age,dpr)
   if(!dst||!edges.some(({a,b})=>(a===src&&b===dst)||(a===dst&&b===src)))continue
   flash(dst,age-3.9)
   if(!e.mesh||!e.mesh.parent)thread(e)
   const {geometry,material}=e.mesh,u=material.uniforms
   u.hue.value.set(...src.userData.tint);u.dpi.value=dpr
   u.progress.value=(age-.4)/3.8
   const attr=geometry.attributes.position
   const a=src.position,b=dst.position,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1
   for(let i=0;i<attr.count;i++){
    const t=i/attr.count,arc=Math.sin(Math.PI*t)
    const angle=e.index*2.4+time*.18+t*3.8
    const r=arc*(.12+.24*Math.sin(t*3.14)+.035*Math.sin(i*34.24+time))
    const lateral=r*Math.cos(angle)
    attr.setXYZ(i,a.x+dx*t-dy/len*lateral,a.y+dy*t+dx/len*lateral,a.z+(b.z-a.z)*t+r*Math.sin(angle))
   }
   attr.needsUpdate=true
  }
 }
 return {feed,draw}
}
