// Reconstruct from the currently permitted events. No browser-side memory of
// revoked connections. One fixed identity can have many stages over time.
export function evolve(id, events, time, palette){
 let sent=0,received=0,bend=0,shine=0
 const tint=[0,0,0]
 for(const e of events){
  if(!e.to||!(e.from===id||e.to===id))continue
  const outgoing=e.from===id
  const peer=outgoing?e.to:e.from, rgb=palette.get(peer)
  if(!rgb)continue
  const age=time-e.start-(outgoing?.4:3.4)
  if(age<=0)continue
  const f=Math.min(1,age/1.6)
  const weight=f*f*(3-2*f)
  if(outgoing)sent+=weight
  else received+=weight
  const phase=(parseInt(peer.slice(-6),16)%4096)*Math.PI/2048
  bend+=weight*Math.sin(phase+e.seq*2.39996)*(outgoing?1:-1)
  const k=weight*(outgoing?.42:1)
  shine+=k
  for(let i=0;i<3;i++)tint[i]+=rgb[i]*k
 }
 return {fold:1-Math.exp(-.43*sent),echo:1-Math.exp(-.46*received),
  bend:Math.tanh(bend*.48),tint:tint.map(v=>v/Math.max(shine,1e-6))}
}
