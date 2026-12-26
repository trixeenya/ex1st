import test from 'node:test'
import assert from 'node:assert/strict'
import {evolve} from '../public/evolution.js'
const a='a'.repeat(64),b='b'.repeat(64)
const palette=new Map([[a,[.5,1,.5]],[b,[1,.5,1]]])
const reply={from:a,to:b,start:0,seq:6}
const stage=(id,events,time=10)=>evolve(id,events,time,palette)
test('A reply first changes the author and then the recipient',()=>{
 assert.ok(stage(a,[reply],2).fold>0)
 assert.equal(stage(b,[reply],2).echo,0)
 assert.ok(stage(b,[reply]).echo>0)
 assert.deepEqual(stage(b,[reply]).tint,palette.get(a))
})
test('A live exchange and its completed replay converge',()=>{
 assert.deepEqual(stage(a,[reply]),stage(a,[{...reply,start:-100}],0))
 assert.deepEqual(stage(a,[]),stage(a,[{from:a,start:0}]))
 assert.deepEqual(stage(a,[]),evolve(a,[reply],10,new Map()))
})
test('Changes saturate and do not accumulate per frame',()=>{
 const many=Array.from({length:40},(_,i)=>({...reply,seq:i+1}))
 assert.ok(stage(a,many).fold<=1)
 assert.ok(stage(a,many).fold>stage(a,[reply]).fold)
 assert.deepEqual(stage(a,many),stage(a,many,1000))
})
