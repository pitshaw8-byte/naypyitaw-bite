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
const dispatch=createDispatch(db,uid=>uid.startsWith('d')?'09000022222':'09000011111')
function setup(uid,role,v=0){
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({name:uid,v,plate:uid,brand:'Test',color:'blue'}))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,uid,v)
}
async function api(uid,b={},expected=200){
 let out
 await dispatch((code,value)=>{assert.equal(code,expected,uid+' '+JSON.stringify(value).slice(0,150));out=value},{id:uid},{role:uid.startsWith('d')?'owner':'user',uid,...b})
 return out
}
for(const v of [0,1,2]){
 const uid='r'+v,far='dFav'+v,near='dNear'+v,third='dLate'+v
 const a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 setup(uid,'user');setup('other'+v,'user')
 for(const d of [far,near,third])setup(d,'owner',v)
 const online=(d,loc)=>api(d,{loc,time:Date.now(),online:true})
 await online(far,b)
 const book=async favoriteRef=>{
  const q=await api(uid,{action:'quote',a,b,v})
  const t=(await api(uid,{action:'book',confirmed:true,quoteId:q.quoteId,favoriteRef})).trips[0]
  assert.equal(t.cost,q.cost)
  return t
 }
 const first=await book(),id=first.id
 const fav={action:'favoriteOwners',op:'save',id}
 await api(uid,fav,409)
 for(const [phase,action] of [[1,'accept'],[2,'arrive'],[4,'begin'],[5,'finish']])await api(far,{action,phase,id,pin:first.pin})
 await api('other'+v,fav,409)
 const [row]=(await api(uid,fav)).items
 assert.equal(row.available,true);assert.ok(!row.phone&&!row.loc&&!row.driver)
 assert.equal((await api(uid,fav)).items.length,1)
 await online(near,pos(16.776,96.159))
 for(const reason of ['decline','timeout','disconnect','offline','cancel']){
  await online(far,b);await online(near,pos(16.776,96.159));await api(third,{online:false})
  if(reason==='offline')await api(far,{online:false})
  const t=await book(row.ref)
  assert.equal(t.priority,reason!=='offline')
  if(t.priority)assert.equal(t.owner,'member'+far)
  await online(third,a)
  const decline=()=>api(far,{action:'decline',phase:1,id:t.id})
  if(reason==='decline')await decline()
  if(reason==='cancel'){
   const pending=decline()
   await api(uid,{action:'cancel',id:t.id,phase:0})
   await pending;assert.equal((await api(uid)).trips[0].phase,7);continue
  }
  if(reason==='disconnect')await api(far,{online:false})
  if(reason==='timeout'){
   const now=Date.now;Date.now=()=>now()+16000
   try{await api(uid)}finally{Date.now=now}
  }
  let next
  for(let i=0;i<100;i++){
   next=(await api(uid)).trips[0]
   if(next.phase!==0)break
   await new Promise(r=>setTimeout(r,20))
  }
  assert.equal(next.id,t.id);assert.equal(next.pin,t.pin);assert.equal(next.cost,t.cost)
  assert.ok(next.fallback,reason);assert.equal(next.owner,'member'+(reason==='offline'?near:third))
  await api(far,{action:'accept',phase:1,id:t.id},409)
  await api(uid,{action:'cancel',phase:1,id:t.id})
 }
 for(const d of [far,near,third])await api(d,{online:false})
 assert.equal((await book(row.ref)).phase,8)
 assert.deepEqual((await api(uid,{...fav,op:'remove',ref:row.ref})).items,[])
 console.log('PASS priority, decline, timeout, offline, cancellation, fresh nearest, isolation, no vehicle',v)
}
dispatch.stop();db.close()
