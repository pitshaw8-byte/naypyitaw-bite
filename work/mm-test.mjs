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
const pairs=[]
for(let i=0;i<cities.length;i++){
 const r='r'+i,d='d'+i,v=i%2,a=pos(...cities[i]),b={x:a.x+600,y:a.y+200}
 setup(r,'user');setup(d,'owner',v)
 await api(d,{online:true,loc:{x:a.x+50,y:a.y},time:Date.now()})
 const q=await api(r,{action:'quote',a,b,v})
 assert.equal((await api(d)).trips.length,0)
 assert.equal((await api(r)).trips.length,0)
 await api(r,{action:'book',quoteId:q.quoteId},409)
 await api(r,{action:'book',confirmed:true,quoteId:'invalid'},409)
 const confirm={action:'book',confirmed:true,quoteId:q.quoteId,cost:1}
 const trip=(await api(r,confirm)).trips[0]
 assert.equal(trip.cost,q.cost)
 assert.equal(trip.geometry,q.geometry)
 await api(r,confirm,409)
 assert.equal(trip.owner,'member'+d)
 assert.equal(trip.phase,1)
 assert.ok(trip.cost>0)
 assert.equal((await api(d)).trips[0].pin,undefined)
 pairs.push({r,d,trip})
}
setup('new','user')
const y=pos(16.8,96.16)
const q=await api('new',{action:'quote',v:0,a:y,b:{...y,x:y.x+500}})
assert.equal((await api('new',{action:'book',quoteId:q.quoteId,confirmed:true})).trips[0].phase,8)
await api('new',{action:'book',quoteId:q.quoteId,confirmed:true},409)
await api('new',{action:'quote',v:0,a:y,b:pos(13.75,100.5)},409)
await api('new',{action:'accept',phase:1,id:pairs[0].trip.id},409)
for(const {r,d,trip} of pairs){
 const id=trip.id
 for(const [uid,phase,action] of [[d,1,'accept'],[d,2,'call'],[r,2,'answer'],[d,3,'arrive'],[d,4,'begin'],[d,5,'finish']])await api(uid,{action,phase,id,pin:trip.pin})
 assert.equal((await api(r)).trips[0].phase,6)
}
console.log('PASS Myanmar service areas, profile checks, adjacent countries, 16 concurrent bookings, busy drivers, access checks and completion')

for(const v of [0,1,2]){
 const uid='test'+v,near='dNear'+v,far='dFar'+v,other='dOther'+v
 const a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 setup(uid,'user')
 const quote=await api(uid,{action:'quote',a,b,v})
 for(const [id,kind,loc] of [[far,v,b],[other,v===2?1:1-v,a],[near,v,pos(16.776,96.159)]]){
  setup(id,'owner',kind)
  await api(id,{online:true,loc,time:Date.now()})
  assert.equal((await api(id)).trips.length,0)
 }
 db.prepare('UPDATE commission SET rate=? WHERE vehicle=?').run(12+v,v)
 const trip=(await api(uid,{action:'book',confirmed:true,quoteId:quote.quoteId})).trips[0]
 assert.equal(trip.rate,12+v)
 db.prepare('UPDATE commission SET rate=10 WHERE vehicle=?').run(v)
 assert.equal(trip.owner,'member'+near)
 assert.equal((await api(near)).trips.length,1)
 for(const id of [far,other])assert.equal((await api(id)).trips.length,0)
 const id=trip.id
 const photo='data:image/jpeg;base64,/9j/abcd'
 const readPhoto={id,action:'driverPhoto'}
 db.prepare("UPDATE profiles SET details=json_set(details,'$.photo',?,'$.vehiclePhoto','private','$.identity','private') WHERE uid=?").run(photo,near)
 await api(uid,readPhoto,409)
 assert.ok(!trip.phone&&!trip.dial)
 await api(near,{id,phase:1,action:'accept'})
 assert.equal((await api(uid)).trips[0].phone,'09000022222')
 assert.equal((await api(near)).trips[0].phone,'09000011111')
 assert.deepEqual(await api(uid,readPhoto),{photo})
 await api(near,readPhoto,409)
 await api('new',readPhoto,409)
 db.prepare('DELETE FROM approved WHERE uid=?').run(near)
 await api(uid,readPhoto,409)
 assert.ok(!(await api(uid)).trips[0].phone)
 assert.ok(!(await api(near)).trips[0].phone)
 db.prepare('INSERT INTO approved VALUES(?,?,?)').run(near,near,v)
 assert.deepEqual(await api(uid,readPhoto),{photo})
 assert.ok(!db.prepare('SELECT details FROM rides WHERE id=?').get(id).details.includes('base64'))
 await api(uid,{shareRide:id,passenger:a,time:Date.now(),accuracy:20})
 assert.ok((await api(near)).trips[0].passenger)
 for(const driver of [far,other])assert.equal((await api(driver)).trips.length,0)
 await api(near,{id,phase:2,action:'arrive'})
 await api(near,{id,phase:4,action:'begin',pin:trip.pin})
 const realNow=Date.now
 let now=realNow()+100
 Date.now=()=>now
 try{
  async function sample(dx,dt,expected,speed=null,accuracy=3){
   now+=dt
   const out=await api(near,{online:true,time:now,loc:{x:a.x+dx,y:a.y},speed,accuracy})
   assert.equal(out.trips[0].movingMs,expected)
   assert.equal((await api(uid)).trips[0].movingMs,expected)
  }
  await sample(0,0,0)
  await sample(1,2000,0)
  await sample(15,2000,2000)
  await sample(15,0,2000)
  await sample(15,2000,2000)
  await sample(20,2000,2000,0)
  await sample(30,2000,2000,5)
  await sample(40,2000,4000,5)
  await sample(60,11000,4000)
  await sample(1000,2000,4000)
  await sample(1020,2000,4000,null,90)
  await sample(1040,2000,4000)
  await api(near,{action:'pauseGPS',id})
  await sample(1060,2000,4000)
  await sample(1080,2000,6000)
  await api(near,{id,phase:5,action:'finish'})
  await api(uid,readPhoto,409)
  console.log('PASS restricted profile portrait before, during and after ride',v)
  const finished=(await api(uid)).trips[0]
  assert.ok(!finished.phone&&!finished.dial)
  assert.equal(finished.movingMs,6000)
  assert.equal(finished.cost,trip.cost)
  console.log('PASS vehicle',v,'GPS motion total, stops, duplicates, weak fixes, gaps, pause and final fare')
 }finally{Date.now=realNow}
 assert.equal((await api(near)).trips[0].passenger,undefined)
 assert.equal((await api(near)).trips[0].fee,Math.round(trip.cost*(12+v)/100))
 await api(near,{online:true,loc:a,time:Date.now()})
 const again=await api(uid,{action:'quote',a,b,v})
 const second=(await api(uid,{action:'book',quoteId:again.quoteId,confirmed:true})).trips[0]
 await api(near,{id:second.id,phase:1,action:'accept'})
 assert.ok((await api(uid)).trips[0].dial)
 await api(uid,{id:second.id,phase:2,action:'cancel'})
 for(const who of [uid,near])assert.ok((await api(who)).trips.every(t=>!t.dial&&!t.phone))
 console.log('PASS both account numbers removed on cancellation',v)
 for(const driver of [near,far,other])await api(driver,{online:false})
}
console.log('PASS Call finds nearest current driver of requested type for both vehicles')
db.close()
