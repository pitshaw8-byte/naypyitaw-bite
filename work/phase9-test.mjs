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
const min=60000
try{
for(const v of [0,1,2]){
 const uid='r'+v,d='d'+v,z='z'+v,far='dfar'+v
 const a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 setup(uid,'user');setup(z,'user');setup(d,'owner',v);setup(far,'owner',v)
 const online=(id,loc)=>api(id,{online:true,loc,time:now})
 const quote=()=>api(uid,{action:'quote',a,b,v})
 const q=await quote()
 const at=now+25*min
 const body={action:'schedule',quoteId:q.quoteId,confirmed:true,at,cost:1,v:1-v}
 await api(uid,{...body,confirmed:false},409)
 for(const delta of [1,14,43201])await api(uid,{...body,at:now+delta*min},409)
 await api(d,body,403)
 const [t]=(await api(uid,body)).plans
 assert.equal(t.cost,q.cost);assert.equal(t.v,v)
 await api(uid,body,409)
 assert.deepEqual((await api(z,{action:'plans'})).plans,[])
 const change={action:'reschedule',id:t.id,previous:at,at:at+5*min,confirmed:true}
 await api(z,change,409)
 const edited=(await api(uid,change)).plans[0]
 await api(uid,change,409)
 const q2=await quote()
 await api(uid,{...body,quoteId:q2.quoteId},409)
 const temp=(await api(uid,{...body,quoteId:q2.quoteId,at:at+70*min})).plans[1]
 const cancel={action:'unschedule',id:temp.id,previous:temp.at,confirmed:true}
 await api(z,cancel,409);await api(uid,cancel)
 dispatch.stop();dispatch=createDispatch(db)
 assert.equal((await api(uid,{action:'plans'})).plans[0].at,edited.at)
 now=edited.at-11*min
 await online(d,a)
 assert.equal((await api(d)).trips.length,0)
 now=edited.at-10*min
 await api(uid)
 assert.equal((await api(uid)).trips.length,0)
 now+=31000;await online(d,a);await online(far,b)
 now+=31000
 await Promise.all([api(uid),api(uid),api(d)])
 const waitFor=async phase=>{
  for(let i=0;i<120;i++){
   const x=(await api(uid)).trips[0]
   if(x?.phase===phase)return x
   await new Promise(r=>setTimeout(r,15))
  }
  throw Error('waiting for '+phase)
 }
 const trip=await waitFor(1)
 assert.equal(trip.id,t.id);assert.equal(trip.scheduledAt,edited.at);assert.equal(trip.cost,q.cost)
 assert.equal(trip.owner,'member'+d)
 assert.equal(db.prepare('SELECT count(*) n FROM rides WHERE rider=?').get(uid).n,1)
 assert.equal((await api(d)).trips[0].scheduledAt,edited.at)
 await api(d,{action:'decline',phase:1,id:t.id})
 assert.equal((await api(uid)).trips[0].owner,'member'+far)
 await api(far,{action:'accept',phase:1,id:t.id})
 await api(uid,{action:'cancel',phase:2,id:t.id})
 const later=async()=> (await api(uid,{...body,quoteId:(await quote()).quoteId,at:now+35*min-2000})).plans[0]
 const next=await later()
 now=next.at-10*min-5000;await online(d,a)
 now+=5000
 await api(uid,{action:'unschedule',confirmed:true,id:next.id,previous:next.at})
 await new Promise(r=>setTimeout(r,100))
 assert.equal((await api(uid)).trips.length,1)
 now+=2000
 const missed=await later()
 now=missed.at+6*min
 assert.equal((await waitFor(8)).id,missed.id)
 const old='done-'+v
 db.prepare('INSERT INTO rides VALUES(?,?,?,?,?)').run(old,uid,far,6,JSON.stringify({user:uid,owner:far,phase:6,v,id:old,b,driver:{name:far,plate:far}}))
 const [fav]=(await api(uid,{action:'favoriteOwners',op:'save',id:old})).items
 const plan=(await api(uid,{...body,quoteId:(await quote()).quoteId,at:now+25*min,favoriteRef:fav.ref})).plans[0]
 now=plan.at-10*min-5000
 await online(far,b);await online(d,a)
 now+=5000
 const priority=await waitFor(1)
 assert.ok(priority.priority);assert.equal(priority.owner,'member'+far)
 now+=16000
 const fallback=await waitFor(1)
 assert.equal(fallback.owner,'member'+d)
 assert.equal(fallback.id,priority.id)
 await api(d,{action:'decline',phase:1,id:plan.id})
 assert.equal((await api(uid)).trips[0].phase,0)
 now=plan.at+6*min
 await waitFor(8)
 console.log('PASS scheduled favourite, timeout, fallback, exhaustion',v)
 console.log('PASS vehicle',v,'validation, isolation, duplicate, price, edit, restart, retry, matching, cancel race, expiry')
}
}finally{Date.now=real;dispatch.stop();db.close()}
