// The figure of one public ID. All 32 bytes take part, so a figure never depends
// on order, viewport, time or the contents of a conversation. Lines are stored in
// scattered order: drawing only the first part thins the figure out evenly.
export const samples=200
const tau=2*Math.PI,{sin,cos,abs,floor}=Math
export function traits(id){
 const bytes=id.match(/../g).map(hex=>parseInt(hex,16)),t=i=>bytes[i]/255,hue=t(9)*tau
 return {bytes,phase:t(1)*tau,tilt:.26+.68*t(6),speed:.055+.085*t(7),spin:bytes[8]%2?1:-1,
  tint:[0,2.094,4.189].map((v,i)=>.79+.19*cos(hue+v)+.02*t(10+i))}
}
export function form(id,count){
 const {bytes,phase}=traits(id),t=i=>bytes[i]/255
 let seed=bytes.reduce((a,b)=>Math.imul(a^b,16777619)>>>0,2166136261)
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const kind=bytes[0]%4,freq=2+bytes[2]%5,twist=.35+t(3)*.92,warp=.06+.15*t(4),bias=t(5)*tau
 const folds=3+bytes[13]%6,ridge=t(14)*tau,eccentricity=.72+.35*t(15)
 const harmonics=bytes.slice(16).map((b,k)=>(b/255-.5)*.066/(1+k*.13))
 const radii=Float32Array.from({length:1024},(_,i)=>harmonics.reduce((sum,amp,k)=>sum+amp*cos((k+2)*tau*i/1024+phase+k),0))
 const rows=Math.max(28,floor(count/samples)),total=rows*samples
 const position=new Float32Array(total*3),light=new Float32Array(total),path=new Float32Array(total)
 let step=floor(rows*.618)|1
 while(gcd(step,rows)>1)step+=2
 let at=0
 for(let r=0;r<rows;r++){
  const i=r*step%rows,u=tau*i/rows,offset=rand(),weight=.15+.85*rand()**2,rim=radii[floor(i*1024/rows)]
  for(let j=0;j<samples;j++,at++){
   const v=Math.PI*((j+offset)/samples-.5),cv=cos(v)
   const a=u+twist*sin(3*v+phase)+.25*sin(freq*u+v*4)
   const dust=rand()<.065,patina=rim+.012*rand()+(dust?rand()**3*.45:0)
   const wave=sin(u*freq+v*3+phase),fine=cos(folds*v+2*u+ridge)
   const q=1+warp*wave*cv+.095*fine*cv+.05*sin(8*v-3*u)+patina
   let x=q*cv*cos(a),y=q*sin(v)*eccentricity,z=q*cv*sin(a)
   if(kind===1){ // A pinched spindle
    const k=.52+.45*abs(sin(2*v+bias*.1))
    x*=k;z*=k;y=1.22*q*sin(v)
   }else if(kind===2){ // A folded ring with a hollow core
    const w=2*v,phi=u+.32*sin(w+bias+u*2),tube=.32+.09*sin(freq*u+ridge)+patina
    const rho=.81+tube*cos(w)+.09*sin(folds*u+phase)
    x=rho*cos(phi);z=rho*sin(phi);y=tube*sin(w)+.24*sin(2*u+bias)
   }else if(kind===3){ // A fluted veil
    const k=.94+.19*sin(freq*u+ridge+v)
    x*=k;z*=k;y=.63*y+.32*sin(a*2+phase)*cv+.08*fine
   }
   position[at*3]=x;position[at*3+1]=y;position[at*3+2]=z
   light[at]=(dust?.11:.245)*weight*(.28+.72*cv)*(.75+.42*sin(u*3+phase+v*5))
   path[at]=j/samples+i/rows*3
  }
 }
 return {position,light,path,total}
}
function gcd(a,b){return b?gcd(b,a%b):a}
