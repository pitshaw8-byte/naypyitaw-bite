import {safetyCenter} from './safety.mjs'
import {favorites} from './favorites.mjs'
import {randomInt,randomUUID} from 'node:crypto'
import geo from './myanmar.cjs'
import {road,nearby,fares} from './routing.mjs'
const {inMyanmar,mmDistance}=geo
const radius=10000
const pin=p=>inMyanmar(p)?{x:Math.round(p.x),y:Math.round(p.y),n:String(p.n||'').replace(/[<>]/g,'').slice(0,80)}:null
export function createDispatch(db,phoneFor=()=>null){
 db.exec(`CREATE TABLE IF NOT EXISTS commission(vehicle INTEGER PRIMARY KEY,rate INTEGER NOT NULL);
 INSERT OR IGNORE INTO commission VALUES(0,10),(1,10);
 CREATE TABLE IF NOT EXISTS paused_riders(uid TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS approved(uid TEXT PRIMARY KEY,plate TEXT UNIQUE NOT NULL,vehicle INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS rides(id TEXT PRIMARY KEY,rider TEXT NOT NULL,driver TEXT,phase INTEGER NOT NULL,details TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS demo_history(rider TEXT NOT NULL,id TEXT NOT NULL,details TEXT NOT NULL,PRIMARY KEY(rider,id));
 CREATE INDEX IF NOT EXISTS rider_history ON rides(rider);
 CREATE INDEX IF NOT EXISTS driver_history ON rides(driver)`)
 const profile=db.prepare('SELECT details FROM profiles WHERE uid=? AND role=?')
 const places=favorites(db)
 const paused=db.prepare('SELECT 1 FROM paused_riders WHERE uid=?')
 const commission=db.prepare('SELECT rate FROM commission WHERE vehicle=?')
 const approved=db.prepare('SELECT 1 FROM approved WHERE uid=? AND plate=? AND vehicle=?')
 const save=db.prepare('INSERT OR REPLACE INTO rides VALUES(?,?,?,?,?)')
 const history=db.prepare('SELECT details FROM rides WHERE rider=? OR driver=? ORDER BY rowid DESC LIMIT 80')
 // The earnings ledger is independent of the 80 most recent trip cards.
 const earnings=db.prepare(`SELECT id,
   json_extract(details,'$.date') AS date,
   json_extract(details,'$.finishedAt') AS finishedAt,
   json_extract(details,'$.v') AS v,
   json_extract(details,'$.m') AS m,
   json_extract(details,'$.cost') AS cost,
   json_extract(details,'$.rate') AS rate,
   json_extract(details,'$.fee') AS fee
   FROM rides WHERE driver=? AND phase=6`)
 const drivers=new Map(),live=new Map(),quotes=new Map(),passengers=new Map()
 // One transient sample per driver. Persist only the accumulated moving time.
 const motion=new Map()
 function offline(uid){motion.delete(uid);drivers.delete(uid)}
 function observe(uid,driver,b){
  const t=[...live.values()].find(r=>r.phase===5&&r.owner===uid)
  if(!t||driver.plate!==t.driver?.plate||driver.v!==t.v){motion.delete(uid);return}
  const {at,loc}=driver
  const prev=motion.get(uid)
  if(at<t.startedAt||prev&&at<=prev.at)return
  if(!Number.isFinite(b.accuracy)||b.accuracy<0||b.accuracy>50||Date.now()-at>10000){motion.delete(uid);return}
  const speed=Number.isFinite(b.speed)&&b.speed>=0?b.speed:null
  motion.set(uid,{ride:t.id,at,loc,accuracy:b.accuracy,speed})
  if(!prev||prev.ride!==t.id)return
  const dt=at-prev.at,m=mmDistance(prev.loc,loc),seconds=dt/1000
  if(dt<500||dt>10000||m<seconds||m>45*seconds)return
  // A reported stop takes precedence over jitter. With no speed use displacement above GPS noise.
  if(speed!==null&&speed<1||prev.speed!==null&&prev.speed<1)return
  if((speed===null||prev.speed===null)&&m<Math.max(4,Math.hypot(prev.accuracy,b.accuracy)))return
  t.movingMs=(t.movingMs||0)+dt
  store(t)
 }
 const safety=safetyCenter(db,live,drivers,passengers)
 for(const r of db.prepare('SELECT details FROM rides WHERE phase<6').all()){
  const t=JSON.parse(r.details);live.set(t.id,t)
 }
 const busy=id=>[...live.values()].some(t=>t.owner===id||t.user===id)
 function store(t){
  save.run(t.id,t.user,t.owner||null,t.phase,JSON.stringify(t))
  if(t.phase<6)live.set(t.id,t);else {if(t.owner&&motion.get(t.owner)?.ride===t.id)motion.delete(t.owner);live.delete(t.id);passengers.delete(t.id);safety.expire()}
 }
 function offer(t){
  let best
  for(const option of t.options||[]){
   const d=drivers.get(option.id)
   if(!d||!approved.get(d.id,d.plate,d.v)||d.v!==t.v||d.id===t.user||t.skipped.includes(d.id)||busy(d.id)||Date.now()-d.at>60000||mmDistance(d.loc,option.start)>150)continue
   best={...option,d};break
  }
  t.pickupGeometry=best?.geometry
  if(!best)delete t.options
  t.owner=best?.d.id||'';t.phase=best?1:8;t.pickup=best?.m||0;t.until=Date.now()+45000
  t.driver=best?{name:best.d.name,plate:best.d.plate,brand:best.d.brand,color:best.d.color}:null
  store(t)
 }
 function expire(){
  safety.expire()
  for(const [id,fix] of passengers)if(Date.now()-fix.at>=60000)passengers.delete(id)
  for(const [uid,q] of quotes)if(q.until<=Date.now())quotes.delete(uid)
  for(const [id,d] of drivers)if(Date.now()-d.at>=60000||!approved.get(id,d.plate,d.v))offline(id)
  for(const t of [...live.values()])if(t.phase===1&&(Date.now()>=t.until||!drivers.has(t.owner))){
   t.skipped.push(t.owner);offer(t)
  }
 }
 const timer=setInterval(expire,5000);timer.unref()
 async function dispatch(send,state,b){
  const uid=state?.id,role=b.role
  if(!uid||uid!==b.uid||!['owner','user'].includes(role))return send(403,{error:'expired'})
  const p=JSON.parse(profile.get(uid,role)?.details||'null')
  if(!p)return send(400,{error:'invalid'})
  const owner=role==='owner',ready=owner&&!!approved.get(uid,p.plate,p.v)
  const loc=pin(b.loc),action=b.action||'poll'
  expire()
  const invalid=()=>send(409,{error:'changed'})
  if(action==='driverPhoto'){
   const t=live.get(b.id)
   if(owner||!t||t.user!==uid||t.phase<2||t.phase>5||!t.driver||!approved.get(t.owner,t.driver.plate,t.v))return invalid()
   const driver=JSON.parse(profile.get(t.owner,'owner')?.details||'null')
   if(!driver||driver.v!==t.v||driver.plate!==t.driver.plate)return invalid()
   const photo=driver.photo
   return send(200,{photo:typeof photo==='string'&&photo.length<=260000&&/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(photo)?photo:null})
  }
  if(action==='safety')return safety.handle(send,uid,role,b)
  if(action==='favorites')return owner?send(403,{error:'invalid'}):places(send,uid,b)
  if(action==='earnings'){
   if(!owner)return send(403,{error:'invalid'})
   return send(200,{rows:earnings.all(uid)})
  }
  if(action==='pauseGPS'){
   const t=live.get(b.id)
   if(!t||(owner?t.owner:t.user)!==uid)return invalid()
   if(owner)offline(uid)
   else passengers.delete(t.id)
   return send(200,{})
  }
  if(action==='demoHistory'||action==='saveDemo'){
   if(owner)return invalid()
   if(action==='demoHistory'){
    const rows=db.prepare('SELECT details FROM demo_history WHERE rider=? ORDER BY rowid DESC LIMIT 80').all(uid)
    return send(200,{records:rows.map(row=>JSON.parse(row.details))})
   }
   const {id,rating,method,v}=b,a=pin(b.a),dest=pin(b.b)
   if(typeof id!=='string'||!/^DEMO-[a-z0-9-]{8,64}$/.test(id)||![1,2,3,4,5].includes(rating)||!['Cash','KPay','Wave Pay'].includes(method)||![0,1].includes(v)||!a||!dest)return invalid()
   const find=db.prepare('SELECT details FROM demo_history WHERE rider=? AND id=?')
   const existing=find.get(uid,id)
   if(existing)return send(200,{record:JSON.parse(existing.details)})
   const q=quotes.get(uid)
   const cached=q&&q.quoteId===b.quoteId&&q.v===v&&!mmDistance(q.a,a)&&!mmDistance(q.dest,dest)
   const r=cached?q.r:await road(a,dest,v)
   if(r.cost!==b.cost||r.m!==b.m)return invalid()
   const record={id,date:Date.now(),a,b:dest,v,rating,method,...r}
   if(Number.isFinite(b.demoMs)&&b.demoMs>0&&b.demoMs<=60000)record.demoMs=b.demoMs
   db.prepare('INSERT OR IGNORE INTO demo_history VALUES(?,?,?)').run(uid,id,JSON.stringify(record))
   return send(200,{record:JSON.parse(find.get(uid,id).details)})
  }
  if(owner){
   if(!ready||b.online===false||b.invalidFix)offline(uid)
   else if(b.online===true&&loc&&Number.isFinite(b.time)&&Date.now()-b.time>=-3000&&Date.now()-b.time<60000&&b.time>=(drivers.get(uid)?.at||0)){
    drivers.set(uid,{id:uid,name:p.name,plate:p.plate,brand:p.brand,color:p.color,loc,v:p.v,at:Math.min(b.time,Date.now()),ready:true,online:true})
    observe(uid,drivers.get(uid),b)
   }
  }
  if(action==='quote'){
   const a=pin(b.a),dest=pin(b.b),v=b.v
   if(owner||!a||!dest||![0,1].includes(v)||busy(uid)||mmDistance(a,dest)<1)return invalid()
   const r=await road(a,dest,v)
   if(busy(uid))return invalid()
   const quoteId=randomUUID()
   quotes.set(uid,{quoteId,a,dest,v,r,until:Date.now()+600000})
   return send(200,{quoteId,...r})
  }else if(action==='book'){
   if(paused.get(uid))return send(403,{error:'paused'})
   const q=quotes.get(uid)
   if(owner||busy(uid)||!q||b.quoteId!==q.quoteId||b.confirmed!==true)return invalid()
   quotes.delete(uid)
   const {a,dest,v,r}=q
   const candidates=[...drivers.values()].filter(d=>d.v===v&&d.id!==uid&&!busy(d.id)&&mmDistance(d.loc,a)<=radius)
   const options=await nearby(candidates,a,v)
   if(paused.get(uid))return send(403,{error:'paused'})
   if(busy(uid))return invalid()
   for(const o of options)o.start=candidates.find(d=>d.id===o.id).loc
   const t={id:'MM-'+randomUUID().slice(0,12),user:uid,name:p.name,date:Date.now(),a,b:dest,v,...r,options,fees:fares[v],rate:commission.get(v).rate,pin:String(randomInt(1000,10000)),attempts:0,call:'',skipped:[],offers:[],dial:false}
   offer(t)
  }else if(action==='rate'){
   const t=JSON.parse(db.prepare('SELECT details FROM rides WHERE id=? AND rider=? AND phase=6').get(b.id,uid)?.details||'null')
   if(!t||owner||![1,2,3,4,5].includes(b.rating))return invalid()
   t.rating=b.rating;store(t)
  }else if(action!=='poll'){
   const t=live.get(b.id)
   if(!t||(owner?t.owner:t.user)!==uid||t.phase!==b.phase)return invalid()
   if(action==='cancel'&&t.phase<5&&(!owner||t.phase>=2)){t.phase=7;t.reason=owner?'ယာဉ်ပိုင်ရှင် ပယ်ဖျက်သည်':'ခရီးသည် ပယ်ဖျက်သည်'}
   else if(owner&&t.phase===1&&action==='decline'){t.skipped.push(uid);offer(t)}
   else if(owner&&ready&&t.phase===1&&action==='accept'){
    if(t.v!==p.v||t.driver?.plate!==p.plate)return invalid()
    t.driver={name:p.name,plate:p.plate,brand:p.brand,color:p.color}
    t.phase=2
   }
   else if(owner&&t.phase===2&&action==='call')t.call='ring'
   else if(!owner&&t.phase===2&&t.call==='ring'&&action==='answer'){t.call='answered';t.phase=3}
   else if(!owner&&t.phase===2&&t.call==='ring'&&action==='miss')t.call='missed'
   else if(owner&&[2,3].includes(t.phase)&&action==='arrive'){t.phase=4;t.call=''}
   else if(owner&&t.phase===4&&action==='begin'){
    if(t.attempts>=5)return invalid()
    if(b.pin!==t.pin){t.attempts++;store(t);return send(400,{error:'ridePin'})}
    t.phase=5;t.startedAt=Date.now();t.movingMs=0
    motion.delete(uid)
    if(b.online&&drivers.get(uid)?.at===t.startedAt)observe(uid,drivers.get(uid),b)
   }else if(owner&&t.phase===5&&action==='finish'){t.phase=6;t.finishedAt=Date.now();t.fee=Math.round(t.cost*t.rate/100)}
   else return invalid()
   if(t.phase!==1)delete t.options
   if(t.phase>=4)delete t.pickupGeometry
   store(t)
  }
  if(!owner){
   const ride=[...live.values()].find(t=>t.user===uid)
   if(ride&&(action==='book'||b.shareRide===ride.id)){
    const rider=pin(b.passenger)
    if(!rider||!Number.isFinite(b.time)||b.time>Date.now()+3000||Date.now()-b.time>=60000)passengers.delete(ride.id)
    else if(b.time>=(passengers.get(ride.id)?.at||0)){
     passengers.set(ride.id,{x:rider.x,y:rider.y,at:Math.min(b.time,Date.now()),accuracy:Math.ceil(Math.max(0,Number(b.accuracy)||0))})
    }
   }
  }
  const trips=[],cars={}
  for(const row of history.all(uid,uid)){
   const t=JSON.parse(row.details)
   if((owner?t.owner:t.user)!==uid)continue
   delete t.phone;t.dial=false
   if(owner)delete t.pin
   // Only enrich this authenticated response. Never write contact data to live or stored rides.
   const assigned=t.phase>=2&&t.phase<=5&&t.driver&&t.owner&&t.owner!==t.user&&
    (owner?ready&&p.plate===t.driver.plate&&p.v===t.v:approved.get(t.owner,t.driver.plate,t.v))
   if(assigned){
    const phone=phoneFor(owner?t.user:t.owner)
    if(typeof phone==='string'&&/^09[0-9]{7,9}$/.test(phone)){t.phone=phone;t.dial=true}
    if(owner){
     const fix=passengers.get(t.id)
     if(fix)t.passenger={x:fix.x,y:fix.y,age:Date.now()-fix.at,accuracy:fix.accuracy}
    }
   }
   if(t.driver){
    if(!owner&&[2,3,4,5].includes(t.phase)){
     const d=drivers.get(t.owner)
     if(d&&d.v===t.v&&d.plate===t.driver.plate)cars[t.owner]={...d,id:'member'+t.owner,age:Date.now()-d.at}
    }
    if(!owner)delete t.pickupGeometry
    delete t.driver.phone;delete t.driver.loc;delete t.driver.at;delete t.driver.id
   }
   t.user=owner?'rider':'member'+uid;t.owner=t.owner?'member'+t.owner:''
   delete t.skipped;delete t.attempts;delete t.options
   trips.push(t)
  }
  if(!owner&&loc&&!busy(uid)&&[0,1].includes(b.vehicle)){
   let count=0
   for(const d of drivers.values()){
    if(d.v!==b.vehicle||d.id===uid||busy(d.id)||mmDistance(loc,d.loc)>radius)continue
    const id='near'+count++
    cars[id]={id,v:d.v,ready:true,online:true,loc:{x:Math.round(d.loc.x/250)*250,y:Math.round(d.loc.y/250)*250}}
    if(count>=24)break
   }
  }
  send(200,{trips,owners:Object.values(cars),ready,online:drivers.has(uid),alert:safety.latest(uid,role)})
 }
 dispatch.cancelOffer=(id,phase,reason)=>{
  const t=live.get(id)
  if(!t||t.phase!==phase||phase<1||phase>=5)return false
  const closed={...t,phase:7,reason}
  delete closed.options;delete closed.pickupGeometry
  store(closed);return true
 }
 dispatch.safety=safety
 dispatch.stop=()=>clearInterval(timer)
 dispatch.offline=offline
 dispatch.online=id=>Date.now()-drivers.get(id)?.at<60000
 return dispatch
}
