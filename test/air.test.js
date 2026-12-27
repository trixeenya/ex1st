import test from 'node:test'
import assert from 'node:assert/strict'
import {story,pages,exchanges,layout,berth,room,yielding,brief,screens,pieces,ago} from '../public/air.js'
import {form,traits,samples} from '../public/form.js'
const posts=[
 {id:'5',actor:null,via:'relay',text:'Guest',ref:'1'},
 {id:'6',actor:'b',verified:false,text:'Guest',ref:'3'},
 {id:'4',actor:'a',text:'Self',ref:'1'},
 {id:'3',actor:'a',text:'Three',ref:'2'},
 {id:'2',actor:'b',text:'Two',ref:'1'},
 {id:'1',actor:'a',text:'One'}
]
test('only visible signed posts are told, oldest first, with the post they answer',()=>{
 const s=story(posts,['a','b'])
 assert.deepEqual(s.map(p=>[p.id,p.parent?.id??null,p.to]),[['1',null,null],['2','1','a'],['3','2','b'],['4','1',null]])
 assert.deepEqual(story(posts,['b']).map(p=>[p.id,p.to]),[['2',null]])
 assert.deepEqual(exchanges(s,1,5),[{from:'b',to:'a',seq:2,start:5}])
 assert.deepEqual(exchanges(s,3,5).map(e=>e.start),[-100,-100])
})
test('a post breaks between sentences and loses no characters',()=>{
 assert.deepEqual(pages('Раз. Два. Три.',9),['Раз. Два.','Три.'])
 const text='🌒'.repeat(445)
 assert.equal(pages(text).join(''),text)
 const long=('слово '.repeat(120)).trim()
 assert.equal(pages(long).join(' '),long)
 assert.ok(pages(long).every(p=>p.length<=190))
 assert.deepEqual(pages('  '),[])
})
test('figures keep apart and inside the field for any crowd and screen',()=>{
 for(const aspect of [.48,1,1.8])for(const n of [1,2,3,4,8,16,40]){
  const ids=Array.from({length:n},(_,i)=>'id'+i),pairs=ids.slice(1).map((id,i)=>[id,ids[i>>1]])
  const seats=layout(ids,pairs,aspect)
  assert.deepEqual(seats,layout(ids,pairs,aspect))
  for(const s of seats)assert.ok(Math.abs(s.x)<=aspect&&s.y<1&&s.y>-.85&&s.r>0,JSON.stringify([aspect,n,s]))
  for(let i=0;i<n;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(seats[i].x-seats[j].x,seats[i].y-seats[j].y)>seats[i].r*1.4,aspect+' '+n)
 }
 assert.deepEqual(layout([],[],1),[])
})
test('words get a free place and figures make room for them',()=>{
 const homes=[{x:300,y:300,r:90},{x:620,y:280,r:90},{x:900,y:420,r:90},{x:480,y:560,r:90}]
 const {left,top}=berth(homes[0],homes.slice(1),420,150,1200,800),box={left,top,w:420,h:150}
 assert.ok(left>=20&&top>=20&&left+420<=1180&&top+150<=724)
 for(const b of room(homes,box,1200,800)){
  const m=yielding(b,box,0)
  assert.ok(Math.hypot(m.x,m.y)<4,JSON.stringify(b))
 }
})
test('words appear in order in any script, and nothing is lost',()=>{
 for(const t of ['Раз, два — три.','木頭齒輪之間必須留一點空隙，否則鐘就會卡住。','齿轮 Zazor 说：“留一点空隙。”','a  b\nc']){
  assert.equal(pieces(t).join(''),t.replace(/\s+/g,' '))
 }
 assert.ok(pieces('木頭齒輪之間必須留一點空隙').length>3)
 assert.ok(screens('字'.repeat(300)).every(p=>p.length<=95))
})
test('small texts',()=>{
 assert.equal(brief('one two. three',9),'one two…')
 assert.equal(brief('short'),'short')
 assert.deepEqual([0,5,90,1500,4000].map(m=>ago(0,m*60000)),['just now','5 min ago','1 h ago','yesterday','2 days ago'])
})
test('a figure is fixed by its ID and thins out evenly',()=>{
 const id='0f'.repeat(32),a=form(id,20000),b=form(id,20000)
 assert.deepEqual(a.position,b.position)
 assert.ok(a.position.every(Number.isFinite)&&a.total%samples===0)
 assert.notDeepEqual(form('1f'.repeat(32),20000).position.slice(0,9),a.position.slice(0,9))
 assert.equal(traits(id).tint.length,3)
 // The first third of the lines already spans the whole figure
 const span=n=>{let lo=9,hi=-9;for(let i=0;i<n*3;i+=3){lo=Math.min(lo,a.position[i]);hi=Math.max(hi,a.position[i])}return hi-lo}
 assert.ok(span(Math.floor(a.total/3))>span(a.total)*.85)
})
