const canvas=document.querySelector('canvas'),c=canvas.getContext('2d')
const motion=document.querySelector('#motion')
let paused=matchMedia('(prefers-reduced-motion: reduce)').matches,ru=false
function control(){
 motion.textContent=paused?'▶︎':'Ⅱ'
 motion.setAttribute('aria-label',paused?(ru?'Продолжить':'Play animation'):(ru?'Приостановить':'Pause animation'))
}
motion.onclick=()=>{paused=!paused;control()}
function language(lang){
 ru=lang==='ru'
 document.documentElement.lang=lang
 document.querySelectorAll('[data-ru]').forEach(el=>{
  el.dataset.en ||= el.textContent
  el.textContent=el.dataset[lang]
 })
 document.querySelectorAll('article section').forEach(el=>el.hidden=el.lang!==lang)
 document.querySelectorAll('nav button').forEach(el=>el.setAttribute('aria-pressed',el.lang===lang))
 control()
}
document.querySelectorAll('nav button').forEach(el=>el.onclick=()=>language(el.lang))
language(navigator.language.startsWith('ru')?'ru':'en')
let w,h,x,y,base,dpr,seed
const rand=()=> (seed=seed*16807%2147483647)/2147483647
function poly(points,color){
 c.fillStyle=color;c.beginPath()
 for(const p of points)c.lineTo(...p)
 c.closePath();c.fill()
}
function glow(a,b,r,col){
 let g=c.createRadialGradient(a,b,0,a,b,r)
 g.addColorStop(0,col);g.addColorStop(1,'transparent')
 c.fillStyle=g;c.fillRect(a-r,b-r,r*2,r*2)
}
function resize(){
 seed=137;w=canvas.clientWidth;h=canvas.clientHeight;x=w/2;y=h*.582
 dpr=Math.min(2,devicePixelRatio);canvas.width=w*dpr;canvas.height=h*dpr
 c.setTransform(dpr,0,0,dpr,0,0)
 const sea=h*.736
 let g=c.createLinearGradient(0,0,0,h)
 ;['0 #030912','.38 #0c1c33','.62 #234365','.705 #637592','.736 #c39e90','.737 #31465e','.84 #0a1b30','1 #040b16'].forEach(s=>g.addColorStop(...s.split(' ')))
 c.fillStyle=g;c.fillRect(0,0,w,h)
 for(let i=0;i<w*h/480;i++){
  let a=rand()*w,b=rand()*sea,r=rand()**6*1.7+.4
  c.globalAlpha=rand()*.8*(1-b/sea);c.fillStyle='#fff'
  c.fillRect(a,b,r,r)
  if(r>1.9)glow(a,b,7,'#9abfff')
 }
 c.globalAlpha=1
 for(let i=0;i<3;i++){
  let pts=[[0,sea]],z=0
  for(let a=0;a<=w+4;a+=3){
   z=z*.93+rand()-.53
   let v=Math.abs(a-x)/x
   pts.push([a,sea-h*(.01+v*v*(.10-.024*i)+.013*Math.sin(a*.021+i*6.9)+.009*Math.sin(a*.05+i*2))-z*2])
  }
  poly([...pts,[w,sea]],['#3e5371aa','#243f5be0','#11273f'][i])
 }
 for(let i=0;i<w*9;i++){
  let a=rand()*w,t=rand()**1.6,b=sea+t*(h-sea)
  c.fillStyle=rand()<.48?'#a7c6dd':'#040f21';c.globalAlpha=rand()*.36*(1-t)
  c.fillRect(a,b,rand()*w*.034,rand()*1.7)
 }
 for(let i=0;i<600;i++){
  let t=rand(),a=x+(rand()+rand()-1)*(18+t*110),len=rand()*30
  c.globalAlpha=(1-t)**2*rand();c.fillStyle='#ffce8d';c.fillRect(a-len/2,sea+(.22*h)*t,len,1+rand())
 }
 c.globalAlpha=1
 c.save();c.translate(x,y);c.scale(h/850,h/850)
 const rock=[]
 for(let a=-196;a<=196;a+=3){
  const b=153-54*Math.exp(-((a/104)**2))+5*Math.sin(a*.053)+rand()*6
  rock.push([a,b])
 }
 poly([...rock,[100,147],[-100,147]],'#050f1e')
 rock.forEach(([a,b])=>poly([[a,b],[a+7,b+1],[a-9,b+rand()*13]],'#28334988'))
 poly([[-10,10],[10,10],[17,110],[-16,110]],'#101829')
 poly([[-10,10],[2,10],[-5,105],[-16,108]],'#8b8282')
 poly([[-10,10],[-5,10],[-13,106],[-16,108]],'#f6c292')
 c.fillStyle='#050b16';c.fillRect(-16,8,32,4);c.fillRect(-9,-7,18,15)
 poly([[-13,-7],[0,-16],[13,-7]],'#131522')
 c.fillRect(-.8,-24,1.6,10)
 for(let i of [-7,-2,3]){c.fillStyle='#ffdd8e';c.fillRect(i,-5,4,12)}
 for(let i of [30,57,85]){c.fillStyle='#ffbb66';c.fillRect(-4,i,3,6)}
 c.fillStyle='#0b1321';c.fillRect(12,87,39,20)
 poly([[7,88],[25,75],[50,79],[56,88]],'#101626')
 for(let a of [20,30,40]){c.fillStyle='#fdb870';c.fillRect(a,92,4,6)}
 c.restore()
 base=document.createElement('canvas');base.width=canvas.width;base.height=canvas.height
 base.getContext('2d').drawImage(canvas,0,0)
 paint(0)
}
function paint(t){
 c.drawImage(base,0,0,w,h)
 c.save();c.translate(x,y);c.globalCompositeOperation='lighter'
 for(let sign of [-1,1]){
  c.save();c.scale(sign,1);c.rotate(-.05+sign*Math.sin(t*.24)*.065)
  let g=c.createLinearGradient(0,0,x*1.1,0)
  g.addColorStop(0,'#ffb65830');g.addColorStop(1,'#ffca9200')
  for(let j=1;j<=6;j++)poly([[0,-3],[x*1.1,-x*j*.023],[x*1.1,x*j*.023],[0,3]],g)
  c.restore()
 }
 let r=1+.13*Math.cos(t*1.1)
 glow(0,0,125*r,'#ff78284d');glow(0,0,46*r,'#ff8c28');glow(0,0,18,'#fff9b2')
 c.scale(1,.021);glow(0,0,160*r,'#fff6c0');c.restore()
}
let last=0,clock=0
function loop(t){
 if(t-last>48){if(!paused&&window.scrollY<h){clock+=Math.min(t-last,100)/1000;paint(clock)}last=t}
 requestAnimationFrame(loop)
}
resize();window.addEventListener('resize',resize);requestAnimationFrame(loop)
