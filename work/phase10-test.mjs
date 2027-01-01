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
const real=Date.now
let now=Math.ceil(real()/60000)*60000
Date.now=()=>now
try{
for(const v of [0,1,2]){
 const uid='r'+v,d='d'+v,z='z'+v
 const a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 setup(uid,'user');setup(z,'user');setup(d,'owner',v)
 const online=()=>api(d,{online:true,loc:a,time:now})
 const quote=()=>api(uid,{action:'quote',a,b,v})
 const wallet=()=>api(uid,{action:'rewards'})
 const book=async(points=0,expected=200)=>{
  const q=await quote()
  const res=await api(uid,{action:'book',quoteId:q.quoteId,points,confirmed:true,cost:1,discount:999999,earned:1234},expected)
  return res.trips?.[0]
 }
 const finish=async t=>{
  for(const [phase,action] of [[1,'accept'],[2,'arrive'],[4,'begin'],[5,'finish']])await api(d,{id:t.id,phase,action,pin:t.pin})
  await api(d,{id:t.id,phase:5,action:'finish'},409)
  return (await api(uid)).trips[0]
 }
 await online()
 assert.equal((await wallet()).balance,0)
 await api(d,{action:'rewards'},403)
 for(const n of [5,-5,'5',1.5])await book(n,409)
 const first=await finish(await book())
 const earned=Math.floor(first.cost/500)
 assert.ok(earned>=5)
 await api(uid,{action:'rate',id:first.id,rating:5})
 assert.equal((await wallet()).balance,earned)
 assert.equal((await api(z,{action:'rewards'})).balance,0)
 await api(d,{online:false})
 assert.equal((await book(5)).phase,8)
 assert.equal((await wallet()).balance,earned)
 await online()
 const ride=await book(5)
 assert.equal(ride.cost,first.cost-50)
 assert.equal((await wallet()).held,5)
 assert.equal((await wallet()).balance,earned-5)
 await api(uid,{action:'cancel',phase:1,id:ride.id})
 assert.equal((await wallet()).balance,earned)
 const plan=async()=> (await api(uid,{action:'schedule',quoteId:(await quote()).quoteId,confirmed:true,points:5,at:now+25*60000})).plans[0]
 const temp=await plan()
 assert.equal(temp.cost,ride.cost)
 assert.equal((await wallet()).balance,earned-5)
 await book(5*Math.floor(earned/5),409)
 await api(uid,{action:'unschedule',id:temp.id,previous:temp.at,confirmed:true})
 assert.equal((await wallet()).balance,earned)
 const t=await plan()
 dispatch.stop();dispatch=createDispatch(db)
 assert.equal((await wallet()).held,5)
 now=t.at-11*60000;await online()
 now+=59000;await online();now+=1000
 let current
 for(let i=0;i<150;i++){
  current=(await api(uid)).trips[0]
  if(current.id===t.id)break
  await new Promise(r=>setTimeout(r,15))
 }
 assert.equal(current.id,t.id)
 assert.equal((await wallet()).held,5)
 const paid=await finish(current)
 assert.equal(paid.cost,first.cost-50)
 assert.equal(paid.cost-paid.fee,first.cost-first.fee)
 const w=await wallet()
 assert.equal(w.balance,earned-5+Math.floor(paid.cost/500))
 assert.equal(w.held,0);assert.equal(w.entries.length,2)
 db.prepare('UPDATE commission SET rate=0 WHERE vehicle=?').run(v)
 assert.equal((await quote()).wallet.limit,0)
 await book(5,409)
 db.prepare('UPDATE commission SET rate=10 WHERE vehicle=?').run(v)
 await api(d,{online:false})
 assert.equal((await wallet()).balance,w.balance)
 console.log('PASS',v,'earning, rating replay, isolation, manipulation, holds, refund, restart, scheduled spend, owner net, commission cap, no-driver release')
}
}finally{Date.now=real;dispatch.stop();db.close()}
