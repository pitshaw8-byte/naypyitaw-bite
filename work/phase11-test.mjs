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
db.exec('CREATE TABLE users(id TEXT PRIMARY KEY,phone TEXT)')
const phoneFor=id=>db.prepare('SELECT phone FROM users WHERE id=?').get(id)?.phone
let dispatch=createDispatch(db,phoneFor)

function setup(uid,role,v=0){
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({name:uid,v,plate:uid,brand:'Test',color:'blue'}))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,uid,v)
}
async function api(uid,b={},expected=200){
 let out
 await dispatch((code,value)=>{assert.equal(code,expected,uid+' '+JSON.stringify(value).slice(0,150));out=value},{id:uid},{role:uid.startsWith('d')?'owner':'user',uid,...b})
 return out
}
const info=(id)=>api(id,{action:'referral',op:'list'})
const join=(id,code,status=200)=>api(id,{action:'referral',op:'join',confirmed:true,code,amount:500000},status)
const online=(id,on=true)=>api(id,{online:on,loc:pos(16.7746,96.1588),time:Date.now()})
const balance=async uid=>(await api(uid,{action:'rewards'})).balance
const register=(uid,v,phone)=>{
 setup(uid,uid.startsWith('d')?'owner':'user',v)
 db.prepare('INSERT INTO users VALUES(?,?)').run(uid,phone||'09'+String(db.prepare('SELECT count(*) AS n FROM users').get().n).padStart(9,'0'))
}
async function ride(r,d,v,cancel=false,points=0){
 await online(d)
 const q=await api(r,{action:'quote',a:pos(16.7746,96.1588),b:pos(16.798,96.149),v})
 const t=(await api(r,{action:'book',quoteId:q.quoteId,confirmed:true,points})).trips[0]
 assert.equal(t.owner,'member'+d)
 const id=t.id
 if(cancel)await api(r,{action:'cancel',id,phase:1})
 else{
  for(const [phase,action] of [[1,'accept'],[2,'arrive'],[4,'begin'],[5,'finish']])await api(d,{action,phase,id,pin:t.pin})
  await api(d,{action:'finish',phase:5,id},409)
  await api(r,{action:'rate',id,rating:5})
 }
 await online(d,false)
 return (await api(d)).trips[0]
}
try{
for(const v of [0,1,2]){
 const r='new'+v,d='dNew'+v,u='inviter'+v,o='dInviter'+v,other='other'+v
 for(const uid of [r,d,u,o,other])register(uid,v)
 register('dup'+v,v,phoneFor(u))
 const uc=(await info(u)).code,oc=(await info(o)).code
 assert.ok(uc&&oc&&uc!==oc)
 await join(u,uc,400)
 await join('dup'+v,uc,400)
 await join(r,'SHZZZZZZZZ',400)
 await join(r,oc.toLowerCase())
 await join(r,uc,409)
 await join(o,(await info(r)).code,400)
 await join(d,uc)
 assert.equal((await info(o)).paid,0)
 await ride(r,d,v,true)
 assert.equal(await balance(u),0)
 assert.equal((await info(o)).earned,0)
 await ride(r,d,v)
 assert.equal(await balance(u),50)
 assert.equal((await info(o)).earned,500)
 assert.equal((await info(o)).paid,1)
 assert.equal((await info(r)).joined,'paid')
 assert.equal((await api(u,{action:'rewards'})).entries[0].v,null)
 dispatch.stop();dispatch=createDispatch(db,phoneFor)
 assert.equal((await info(o)).code,oc)
 assert.equal((await info(u)).code,uc)
 assert.equal(await balance(u),50)
 const done=await ride(u,o,v,false,5)
 assert.equal(done.discount,50)
 const base=Math.round(done.baseFare*done.rate/100)-50
 assert.equal(done.referralCredit,Math.min(base,500))
 assert.equal(done.fee,base-done.referralCredit)
 assert.equal((await info(o)).spent,done.referralCredit)
 assert.equal((await api(u)).trips[0].referralCredit,undefined)
 assert.equal(await balance(u),45+Math.floor(done.cost/500))
 const next=await ride(other,o,v)
 assert.equal((await info(o)).spent,Math.min(500,base+Math.round(next.cost*next.rate/100)))
 await join(other,uc,409)
 await ride(r,d,v)
 assert.equal((await info(u)).earned,50)
 assert.equal((await info(o)).earned,500)
 assert.ok(!(await info(u)).events.some(x=>x.uid||x.phone||x.guest))
 console.log('PASS',v,'codes, same phone, cycle, late join, cancelled ride, completed role pair, restart, no replay, points and commission credits')
}
}finally{dispatch.stop();db.close()}
