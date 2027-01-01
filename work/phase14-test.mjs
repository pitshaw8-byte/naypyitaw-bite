import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {profiles} from '../outputs/SHWE-Local/profile.mjs'
import {createDispatch} from '../outputs/SHWE-Local/dispatch.mjs'
import geo from '../outputs/SHWE-Local/myanmar.cjs'
import check from '../outputs/SHWE-Local/profile.cjs'
const pos=(lat,lon)=>({x:Math.round((lon-96.053)*104800),y:Math.round((19.843-lat)*111200)})
const cities=[[25.38,97.4],[19.67,97.21],[16.89,97.63],[22.65,93.61],[21.88,95.98],[14.08,98.19],[17.34,96.48],[20.15,94.93],[21.97,96.08],[16.49,97.62],[20.15,92.9],[20.79,97.04],[16.8,96.16],[16.78,94.73],[19.75,96.11],[10,98.55]]
for(const c of cities){
 const point=pos(...c)
 assert.ok(geo.inMyanmar(point),c.toString())
 assert.equal(check({name:'Test',v:0,home:point},'user').home,undefined)
 assert.equal(check({name:'Test',v:0,loc:point},'owner').loc,undefined)
}
for(const c of [[13.75,100.5],[24.85,93.93],[25.04,102.7],[0,0],[20.1,99.9]])assert.equal(geo.inMyanmar(pos(...c)),false,c.toString())
const db=new DatabaseSync(':memory:')
profiles(db)
let dispatch=createDispatch(db,uid=>uid.startsWith('d')?'09000022222':'09000011111')
function setup(uid,role,v=0){
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({name:uid,v,plate:uid,brand:'Test',color:'blue'}))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,uid,v)
}
async function api(uid,b={},expected=200){
 let out
 await dispatch((code,value)=>{assert.equal(code,expected,uid+' '+JSON.stringify(value).slice(0,150));out=value},{id:uid},{role:uid.startsWith('d')?'owner':'user',uid,...b})
 return out
}
const list=(uid,op='list',ref,expected=200,role=uid.startsWith('d')?'owner':'user')=>api(uid,{action:'notifications',op,ref,role},expected)
try{
for(const v of [0,1,2]){
 const r='r'+v,d='d'+v,other='z'+v
 setup(r,'user');setup(r,'owner',v);setup(d,'owner',v);setup(other,'user')
 const a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 await api(d,{online:true,loc:a,time:Date.now()})
 const q=await api(r,{action:'quote',a,b,v})
 const t=(await api(r,{action:'book',quoteId:q.quoteId,confirmed:true})).trips[0]
 const id=t.id
 assert.equal((await list(r)).unread,0)
 assert.equal((await list(d)).items[0].kind,'offer')
 await api(d,{id,action:'accept',phase:1})
 const accepted=(await list(r)).items[0]
 assert.equal(accepted.kind,'accepted')
 assert.equal((await api(r)).inbox.unread,1)
 await list(other,'read',accepted.ref,409)
 await list(r,'all',accepted.ref,409,'owner')
 assert.equal((await list(r,'list',null,200,'owner')).items.length,0)
 assert.equal((await list(r,'read',accepted.ref)).unread,0)
 assert.equal((await list(r,'unread',accepted.ref)).unread,1)
 const {epoch}=await api(d,{id,action:'chat',op:'read'})
 for(let turn=0;turn<2;turn++)await api(d,{id,action:'chat',op:'send',text:'PRIVATE_BODY_1234',key:'chat_test_key_001',epoch})
 const readAll=await list(r,'all',accepted.ref)
 assert.equal(readAll.items.length,2)
 assert.equal(readAll.unread,1)
 assert.equal(readAll.items[0].kind,'chat')
 assert.equal((await list(r,'read',readAll.items[0].ref)).unread,0)
 assert.equal((await api(r)).trips[0].chatUnread,1)
 assert.equal((await list(d)).unread,1)
 for(const [phase,action] of [[2,'arrive'],[4,'begin'],[5,'finish']])await api(d,{id,phase,action,pin:t.pin})
 const result=await list(r)
 assert.deepEqual(result.items.map(n=>n.kind),['finished','started','arrived','chat','accepted'])
 assert.equal(result.unread,3)
 assert.ok(!JSON.stringify(db.prepare('SELECT * FROM shwe_notices').all()).includes('PRIVATE_BODY'))
 dispatch.stop();dispatch=createDispatch(db)
 assert.deepEqual(await list(r),result)
 assert.equal((await list(r,'all',result.items[0].ref)).unread,0)
 await api(d,{online:false})
 console.log('PASS role isolation, snapshot mark-all, read/unread, chat privacy, push off, restart',v)
}
const at=Math.ceil(Date.now()/60000)*60000+1800000
const q=await api('r1',{action:'quote',v:1,a:pos(16.7746,96.1588),b:pos(16.798,96.149)})
const plan=await api('r1',{action:'schedule',confirmed:true,at,quoteId:q.quoteId})
assert.equal(plan.inbox.unread,1)
const change=await api('r1',{action:'reschedule',confirmed:true,id:plan.plans[0].id,previous:at,at:at+60000})
assert.equal(change.inbox.unread,2)
const cancel=await api('r1',{action:'unschedule',confirmed:true,id:plan.plans[0].id,previous:at+60000})
assert.equal(cancel.inbox.unread,3)
assert.deepEqual((await list('r1')).items.slice(0,3).map(x=>x.kind),['unschedule','reschedule','schedule'])
console.log('PASS scheduled notification lifecycle')
const {notificationCenter}=await import('../outputs/SHWE-Local/notifications.mjs')
const box=notificationCenter(db)
for(let n=0;n<210;n++)box.add('r0','user','chat')
assert.equal((await list('r0')).items.length,200)
assert.equal((await list('r0')).unread,200)
assert.equal((await list('r1')).items.length,8)
console.log('PASS 200 item cap')
}finally{dispatch.stop();db.close()}
