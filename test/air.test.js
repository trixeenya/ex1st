import test from 'node:test'
import assert from 'node:assert/strict'
import {fragments,replies} from '../public/air.js'
const posts=[
 {id:'3',actor:'a',text:'Three',ref:'2'},
 {id:'2',actor:'b',text:'Two',ref:'1'},
 {id:'1',actor:'a',text:'One'},
 {id:'4',actor:'a',text:'Self',ref:'1'},
 {id:'5',actor:null,via:'relay',text:'Guest',ref:'1'},
 {id:'6',actor:'b',verified:false,text:'Guest',ref:'3'}
]
test('only visible signed public replies form directional threads',()=>{
 assert.deepEqual(replies(posts,['a','b']),[[{id:'3',from:'a',to:'b'},{id:'2',from:'b',to:'a'}]])
 assert.deepEqual(replies(posts,['a']),[])
 assert.deepEqual(replies(posts.filter(p=>p.actor!=='b'),['a','b']),[])
 assert.deepEqual(fragments(posts,['b']).map(p=>p.text),['Two'])
})
test('long public lines split without losing unicode',()=>{
 const text='🌒'.repeat(245)
 assert.equal(fragments([{text,actor:'a'}],['a']).map(p=>p.text).join(''),text)
})
