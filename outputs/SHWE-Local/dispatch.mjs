import {notificationCenter} from './notifications.mjs'
import {rideChat} from './ride-chat.mjs'
import {referrals} from './referrals.mjs'
import {safetyCenter} from './safety.mjs'
import {favorites} from './favorites.mjs'
import {randomInt,randomUUID} from 'node:crypto'
import geo from './myanmar.cjs'
import {road,nearby,fares} from './routing.mjs'
const {inMyanmar,mmDistance}=geo
const radius=10000
const pin=p=>inMyanmar(p)?{x:Math.round(p.x),y:Math.round(p.y),n:String(p.n||'').replace(/[<>]/g,'').slice(0,80)}:null
export function createDispatch(db,phoneFor=()=>null,push=null){
 function notify(uid,role,type,ttl,ride){
  inbox.add(uid,role,type,ride)
  if(push)queueMicrotask(()=>{try{push.send(uid,role,type,ttl)}catch{console.warn('Push unavailable')}})
 }
 function tripNotice(t,type){
  notify(t.user,'user',type,undefined,t.id)
  if(t.owner)notify(t.owner,'owner',type,undefined,t.id)
 }
 db.exec(`CREATE TABLE IF NOT EXISTS commission(vehicle INTEGER PRIMARY KEY,rate INTEGER NOT NULL);
 INSERT OR IGNORE INTO commission VALUES(0,10),(1,10),(2,10);
 CREATE TABLE IF NOT EXISTS rider_favorites(
  rider TEXT NOT NULL,driver TEXT NOT NULL,ref TEXT UNIQUE NOT NULL,ride TEXT NOT NULL,
  PRIMARY KEY(rider,driver));
 CREATE TABLE IF NOT EXISTS paused_riders(uid TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS approved(uid TEXT PRIMARY KEY,plate TEXT UNIQUE NOT NULL,vehicle INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS rides(id TEXT PRIMARY KEY,rider TEXT NOT NULL,driver TEXT,phase INTEGER NOT NULL,details TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS demo_history(rider TEXT NOT NULL,id TEXT NOT NULL,details TEXT NOT NULL,PRIMARY KEY(rider,id));
 CREATE INDEX IF NOT EXISTS rider_history ON rides(rider);
 CREATE INDEX IF NOT EXISTS driver_history ON rides(driver)`)
 const inbox=notificationCenter(db)
 const profile=db.prepare('SELECT details FROM profiles WHERE uid=? AND role=?')
 const places=favorites(db)
 const paused=db.prepare('SELECT 1 FROM paused_riders WHERE uid=?')
 const commission=db.prepare('SELECT rate FROM commission WHERE vehicle=?')
 const approved=db.prepare('SELECT 1 FROM approved WHERE uid=? AND plate=? AND vehicle=?')
 const referral=referrals(db,phoneFor,(uid,role)=>{
  const row=profile.get(uid,role)
  if(!row)return false
  if(role==='user')return !paused.get(uid)
  const {plate,v}=JSON.parse(row.details)
  return !!approved.get(uid,plate,v)
 })
 const save=db.prepare('INSERT OR REPLACE INTO rides VALUES(?,?,?,?,?)')
 const history=db.prepare('SELECT details FROM rides WHERE rider=? OR driver=? ORDER BY rowid DESC LIMIT 80')
 // The earnings ledger is independent of the 80 most recent trip cards.
 const earnings=db.prepare(`SELECT id,
   json_extract(details,'$.date') AS date,
   json_extract(details,'$.finishedAt') AS finishedAt,
   json_extract(details,'$.v') AS v,
   json_extract(details,'$.m') AS m,
   json_extract(details,'$.cost') AS cost,
   json_extract(details,'$.discount') AS discount,
   json_extract(details,'$.referralCredit') AS referralCredit,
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
 const chatVehicle=db.prepare("SELECT 1 FROM profiles WHERE uid=? AND role='owner' AND json_extract(details,'$.plate')=? AND json_extract(details,'$.v')=?")
 function chatAllowed(t){
  if(!t||t.phase<2||t.phase>5||!t.driver||!t.owner||t.owner===t.user||!approved.get(t.owner,t.driver.plate,t.v))return false
  return !!chatVehicle.get(t.owner,t.driver.plate,t.v)
 }
 const chat=rideChat(live,chatAllowed,notify)
 const safety=safetyCenter(db,live,drivers,passengers)
 for(const r of db.prepare('SELECT details FROM rides WHERE phase<6').all()){
  const t=JSON.parse(r.details);live.set(t.id,t)
 }
 const busy=id=>[...live.values()].some(t=>t.owner===id||t.user===id)
 function store(t){
  save.run(t.id,t.user,t.owner||null,t.phase,JSON.stringify(t))
  if(t.phase<6)live.set(t.id,t);else {if(t.owner&&motion.get(t.owner)?.ride===t.id)motion.delete(t.owner);live.delete(t.id);chat.drop(t.id);passengers.delete(t.id);safety.expire()}
 }
 const savedOwner=db.prepare('SELECT driver FROM rider_favorites WHERE rider=? AND ref=?')
 const savedRefs=db.prepare('SELECT driver,ref FROM rider_favorites WHERE rider=?')
 const listOwners=db.prepare(`SELECT f.ref,r.details FROM rider_favorites f JOIN rides r ON r.id=f.ride
  WHERE f.rider=? AND r.rider=f.rider AND r.driver=f.driver AND r.phase=6 ORDER BY f.rowid DESC`)
 function favoriteOwners(send,uid,b){
  if(b.op==='save'){
   const ride=db.prepare('SELECT driver,details FROM rides WHERE rider=? AND id=? AND phase=6').get(uid,b.id)
   if(!ride?.driver||ride.driver===uid||!JSON.parse(ride.details).driver)return send(409,{error:'changed'})
   db.prepare(`INSERT INTO rider_favorites VALUES(?,?,?,?) ON CONFLICT(rider,driver)
    DO UPDATE SET ride=excluded.ride`).run(uid,ride.driver,randomUUID(),b.id)
  }else if(b.op==='remove'){
   db.prepare('DELETE FROM rider_favorites WHERE rider=? AND ref=?').run(uid,b.ref)
  }else if(b.op!=='list')return send(400,{error:'invalid'})
  const items=listOwners.all(uid).map(row=>{
   const t=JSON.parse(row.details),{name,plate,brand,color}=t.driver
   const d=drivers.get(t.owner)
   const available=!!d&&d.v===t.v&&d.plate===plate&&!busy(d.id)&&Date.now()-d.at<60000&&!!approved.get(d.id,plate,t.v)
   return {ref:row.ref,name,plate,brand,color,v:t.v,b:t.b,available}
  })
  return send(200,{items})
 }
 async function candidatesFor(t){
  const candidates=[...drivers.values()].filter(d=>d.v===t.v&&d.id!==t.user&&!busy(d.id)&&!t.skipped.includes(d.id)&&
   Date.now()-d.at<60000&&approved.get(d.id,d.plate,d.v)&&mmDistance(d.loc,t.a)<=radius)
  const options=await nearby(candidates,t.a,t.v)
  for(const o of options)o.start=candidates.find(d=>d.id===o.id).loc
  return options
 }
 // Reserve the rider, release the old driver and recompute against current fixes.
 const rerouting=new Set()
 async function retryNearest(t){
  if(rerouting.has(t.id))return
  rerouting.add(t.id)
  if(t.owner)t.skipped.push(t.owner)
  Object.assign(t,{phase:0,owner:'',driver:null,priority:false,fallback:true,pickup:0,until:0})
  delete t.options;delete t.pickupGeometry
  store(t)
  try{
   let options
   try{options=t.scheduledAt&&Date.now()>=t.scheduledAt+grace?[]:await candidatesFor(t)}catch{options=[]}
   if(live.get(t.id)!==t||t.phase!==0)return
   t.options=options
   offer(t)
  }finally{rerouting.delete(t.id)}
 }
 // The saved service point only selects opt-in alerts. It never enters matching.
 const standbyProfile=db.prepare("SELECT json_extract(p.details,'$.loc') AS point FROM profiles p JOIN approved a ON a.uid=p.uid WHERE p.uid=? AND p.role='owner' AND a.vehicle=? AND a.plate=json_extract(p.details,'$.plate') AND a.vehicle=json_extract(p.details,'$.v')")
 function wake(t){
  if(!push?.nearby)return false
  const pool=[]
  for(const uid of push.nearby()){
   if(uid===t.user||drivers.has(uid)||busy(uid)||t.skipped.includes(uid))continue
   const loc=JSON.parse(standbyProfile.get(uid,t.v)?.point||'null')
   if(loc&&inMyanmar(loc)&&mmDistance(loc,t.a)<=5000)pool.push({uid,m:mmDistance(loc,t.a)})
  }
  for(const {uid} of pool.sort((a,b)=>a.m-b.m).slice(0,3))notify(uid,'owner','nearby',45)
  return pool.length>0
 }
 function offer(t,preferred){
  let best
  if(t.scheduledAt&&Date.now()>=t.scheduledAt+grace){t.options=[];t.reason='ကြိုတင်ခရီးအတွက် ယာဉ်မရပါ။'}
  for(const option of t.options||[]){
   const d=drivers.get(option.id)
   if(!d||!approved.get(d.id,d.plate,d.v)||d.v!==t.v||d.id===t.user||t.skipped.includes(d.id)||busy(d.id)||Date.now()-d.at>60000||mmDistance(d.loc,option.start)>150)continue
   best={...option,d};break
  }
  t.priority=!!preferred&&best?.d.id===preferred
  if(preferred&&!t.priority)t.fallback=true
  t.pickupGeometry=best?.geometry
  if(!best&&!t.scheduledAt&&!t.wakeUntil&&wake(t))t.wakeUntil=Date.now()+60000
  if(!best&&!t.scheduledAt&&t.wakeUntil>Date.now()){
   Object.assign(t,{phase:0,owner:'',driver:null,priority:false,fallback:true,nextTry:Date.now()+5000})
   delete t.options;store(t);return
  }
  if(!best&&t.scheduledAt&&Date.now()<t.scheduledAt+grace){
   Object.assign(t,{phase:0,owner:'',driver:null,priority:false,fallback:true,nextTry:Math.min(Date.now()+30000,t.scheduledAt+grace)})
   delete t.options;store(t);return
  }
  if(!best)delete t.options
  t.owner=best?.d.id||'';t.phase=best?1:8;t.pickup=best?.m||0;t.until=Date.now()+(t.priority?15000:45000)
  if(t.scheduledAt)t.until=Math.min(t.until,t.scheduledAt+grace)
  t.driver=best?{name:best.d.name,plate:best.d.plate,brand:best.d.brand,color:best.d.color}:null
  store(t)
  if(best)notify(t.owner,'owner','offer',Math.max(1,Math.ceil((t.until-Date.now())/1000)),t.id)
  else notify(t.user,'user','missing',undefined,t.id)
 }
 // Future requests do not occupy a rider or driver until a real offer is ready.
 const minute=60000,lead=10*minute,grace=5*minute
 db.exec('CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY,rider TEXT NOT NULL,at INTEGER NOT NULL,next INTEGER NOT NULL,details TEXT NOT NULL); CREATE INDEX IF NOT EXISTS schedule_due ON schedules(next)')
 // One projection per Live ride. INSERT OR REPLACE also covers retries and ratings.
 // Scheduled holds are read from the queue until its atomic handoff to rides.
 db.exec(`CREATE TABLE IF NOT EXISTS reward_entries(
   ride TEXT PRIMARY KEY,rider TEXT NOT NULL,at INTEGER NOT NULL,v INTEGER NOT NULL,
   earned INTEGER NOT NULL,spent INTEGER NOT NULL,held INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS rewards_rider ON reward_entries(rider,at);
 CREATE TRIGGER IF NOT EXISTS rewards_write AFTER INSERT ON rides BEGIN
   DELETE FROM reward_entries WHERE ride=NEW.id;
   INSERT INTO reward_entries
   SELECT NEW.id,NEW.rider,coalesce(json_extract(NEW.details,'$.finishedAt'),json_extract(NEW.details,'$.date')),
     json_extract(NEW.details,'$.v'),
     CASE WHEN NEW.phase=6 THEN coalesce(json_extract(NEW.details,'$.earned'),0) ELSE 0 END,
     CASE WHEN NEW.phase=6 THEN coalesce(json_extract(NEW.details,'$.points'),0) ELSE 0 END,
     CASE WHEN NEW.phase<6 THEN coalesce(json_extract(NEW.details,'$.points'),0) ELSE 0 END
   WHERE NEW.phase<=6 AND (json_extract(NEW.details,'$.points')>0 OR json_extract(NEW.details,'$.earned')>0);
 END;`)
 const rewardRows=`SELECT ride,at,v,earned,spent,held FROM reward_entries WHERE rider=?
 UNION ALL SELECT id,at,json_extract(details,'$.v'),0,0,json_extract(details,'$.r.points')
 FROM schedules WHERE rider=? AND json_extract(details,'$.r.points')>0
 UNION ALL SELECT event,paid,NULL,amount,0,0 FROM invitations WHERE sponsor=? AND role='user' AND paid IS NOT NULL`
 const totals=db.prepare('SELECT coalesce(sum(earned-spent-held),0) AS balance,coalesce(sum(held),0) AS held FROM ('+rewardRows+')')
 const activity=db.prepare('SELECT * FROM ('+rewardRows+') ORDER BY at DESC LIMIT 40')
 function rewards(uid,cost,v){
  const wallet=totals.get(uid,uid,uid)
  if(cost!=null){
   const fee=Math.round(cost*commission.get(v).rate/100)
   wallet.limit=5*Math.floor(Math.min(wallet.balance,Math.floor(cost/100),Math.floor(fee/10))/5)
  }
  return wallet
 }
 function applyRewards(uid,q,b){
  const points=b.points===undefined?0:b.points
  if(!Number.isSafeInteger(points)||points<0||points%5||points>q.limit||points>rewards(uid,q.r.cost,q.v).limit)return false
  if(points){
   q.rate=commission.get(q.v).rate
   q.r={...q.r,baseFare:q.r.cost,points,discount:points*10,cost:q.r.cost-points*10}
  }
  return true
 }
 const due=db.prepare('SELECT * FROM schedules WHERE next<=? ORDER BY at')
 const pending=db.prepare('SELECT * FROM schedules WHERE rider=? ORDER BY at')
 const remove=db.prepare('DELETE FROM schedules WHERE rider=? AND id=? AND at=?')
 const running=new Set()
 function plans(uid){
  return pending.all(uid).map(({id,at,details})=>{
   const {a,dest:b,v,r,favoriteRef}=JSON.parse(details)
   return {id,at,a,b,v,m:r.m,cost:r.cost,discount:r.discount,baseFare:r.baseFare,points:r.points,favorite:!!favoriteRef}
  })
 }
 function schedule(send,uid,b){
  const now=Date.now(),rows=pending.all(uid),old=rows.find(x=>x.id===b.id)
  const fail=(error='changed')=>send(409,{error})
  if(b.action==='plans')return send(200,{plans:plans(uid),wallet:rewards(uid)})
  if(b.confirmed!==true)return fail()
  if(b.action!=='schedule'&&(!old||old.at!==b.previous))return fail()
  if(b.action==='unschedule'){
   remove.run(uid,old.id,old.at)
  }else{
   if(paused.get(uid))return send(403,{error:'paused'})
   const at=b.at
   if(!Number.isSafeInteger(at)||at%minute||at<now+15*minute||at>now+30*86400000)return fail('scheduleTime')
   const edit=b.action==='reschedule'
   if(rows.some(x=>(!edit||x.id!==old.id)&&Math.abs(x.at-at)<30*minute))return fail('scheduleOverlap')
   if(edit){
    db.prepare('UPDATE schedules SET at=?,next=? WHERE id=? AND rider=?').run(at,at-lead,old.id,uid)
   }else{
    const q=quotes.get(uid)
    if(!q||q.quoteId!==b.quoteId||q.until<=now||busy(uid))return fail()
    if(!applyRewards(uid,q,b))return fail('rewardChanged')
    const favoriteRef=typeof b.favoriteRef==='string'&&savedOwner.get(uid,b.favoriteRef)?b.favoriteRef:null
    db.prepare('INSERT INTO schedules VALUES(?,?,?,?,?)').run('SB-'+randomUUID(),uid,at,at-lead,JSON.stringify({a:q.a,dest:q.dest,v:q.v,r:q.r,rate:q.rate,favoriteRef}))
    quotes.delete(uid)
   }
  }
  inbox.add(uid,'user',b.action)
  return send(200,{plans:plans(uid),wallet:rewards(uid),inbox:inbox.summary(uid,'user')})
 }
 function newTrip(id,user,name,q,options){
  return {id,user,name,date:Date.now(),a:q.a,b:q.dest,v:q.v,...q.r,options,fees:fares[q.v],rate:q.rate??commission.get(q.v).rate,pin:String(randomInt(1000,10000)),attempts:0,call:'',skipped:[],offers:[],dial:false}
 }
 function prioritize(options,preferred){
  const index=preferred?options.findIndex(o=>o.id===preferred):-1
  if(index>0)options.unshift(...options.splice(index,1))
 }
 async function startPlan({id,rider:uid,at,details,next}){
  if(running.has(id))return
  running.add(id)
  try{
   const q=JSON.parse(details)
   let options=[]
   if(Date.now()<at+grace&&!busy(uid)&&!paused.get(uid)){
    try{options=await candidatesFor({user:uid,v:q.v,a:q.a,skipped:[]})}catch{options=[]}
   }
   const now=Date.now(),p=profile.get(uid,'user')
   if(busy(uid)||paused.get(uid)||!p)options=[]
   if(next===at-lead&&now<at+grace&&pending.all(uid).some(x=>x.id===id&&x.at===at)){
    notify(uid,'user','scheduled',undefined,id)
    if(!options.length&&!busy(uid)&&!paused.get(uid)&&p)wake({user:uid,v:q.v,a:q.a,skipped:[]})
   }
   if(now<at+grace&&!options.length){
    db.prepare('UPDATE schedules SET next=? WHERE id=? AND at=?').run(Math.min(now+30000,at+grace),id,at)
    return
   }
   const preferred=q.favoriteRef&&savedOwner.get(uid,q.favoriteRef)?.driver
   prioritize(options,preferred)
   const t=newTrip(id,uid,p?JSON.parse(p.details).name:'',q,options)
   t.scheduledAt=at
   if(q.favoriteRef&&!preferred)t.fallback=true
   db.exec('BEGIN IMMEDIATE')
   try{
    // Rescheduling or cancellation during routing wins.
    if(remove.run(uid,id,at).changes){
     if(now>=at+grace){t.phase=8;t.reason='ကြိုတင်ခရီးအတွက် ယာဉ်မရပါ။';delete t.options;store(t);notify(uid,'user','missing',undefined,id)}
     else offer(t,preferred)
    }
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');live.delete(id);throw e}
  }finally{running.delete(id)}
 }
 function expire(){
  safety.expire()
  for(const row of due.all(Date.now()))void startPlan(row).catch(e=>console.error("Scheduled dispatch",e.code))
  for(const [id,fix] of passengers)if(Date.now()-fix.at>=60000)passengers.delete(id)
  for(const [uid,q] of quotes)if(q.until<=Date.now())quotes.delete(uid)
  for(const [id,d] of drivers)if(Date.now()-d.at>=60000||!approved.get(id,d.plate,d.v))offline(id)
  for(const t of live.values())if(t.phase===0&&t.fallback&&(!t.nextTry||t.nextTry<=Date.now())&&!rerouting.has(t.id))void retryNearest(t)
  for(const t of [...live.values()])if(t.phase===1&&(Date.now()>=t.until||!drivers.has(t.owner))){
   if(t.scheduledAt&&Date.now()>=t.scheduledAt+grace)offer(t)
   else if(t.priority||t.scheduledAt)void retryNearest(t)
   else {t.skipped.push(t.owner);offer(t)}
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
  if(['schedule','plans','reschedule','unschedule'].includes(action))return owner?send(403,{error:'invalid'}):schedule(send,uid,b)
  if(action==='notifications')return inbox.handle(send,uid,role,b)
  if(action==='chat')return chat.handle(send,uid,role,b)
  if(action==='referral')return referral.handle(send,uid,role,b)
  if(action==='rewards')return owner?send(403,{error:'invalid'}):send(200,{...rewards(uid),entries:activity.all(uid,uid,uid)})
  if(action==='favoriteOwners')return owner?send(403,{error:'invalid'}):favoriteOwners(send,uid,b)
  if(action==='favorites')return owner?send(403,{error:'invalid'}):places(send,uid,b)
  if(action==='earnings'){
   if(!owner)return send(403,{error:'invalid'})
   return send(200,{rows:earnings.all(uid)})
  }
  if(action==='pauseGPS'){
   const t=live.get(b.id)
   if(!t||(owner?t.owner:t.user)!==uid)return invalid()
   if(owner){offline(uid);expire()}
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
   if(typeof id!=='string'||!/^DEMO-[a-z0-9-]{8,64}$/.test(id)||![1,2,3,4,5].includes(rating)||!['Cash','KPay','Wave Pay'].includes(method)||![0,1,2].includes(v)||!a||!dest)return invalid()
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
   if(!ready||b.online===false||b.invalidFix){offline(uid);expire()}
   else if(b.online===true&&loc&&Number.isFinite(b.time)&&Date.now()-b.time>=-3000&&Date.now()-b.time<60000&&b.time>=(drivers.get(uid)?.at||0)){
    drivers.set(uid,{id:uid,name:p.name,plate:p.plate,brand:p.brand,color:p.color,loc,v:p.v,at:Math.min(b.time,Date.now()),ready:true,online:true})
    observe(uid,drivers.get(uid),b)
   }
  }
  if(action==='quote'){
   const a=pin(b.a),dest=pin(b.b),v=b.v
   if(owner||!a||!dest||![0,1,2].includes(v)||busy(uid)||mmDistance(a,dest)<1)return invalid()
   const r=await road(a,dest,v)
   if(busy(uid))return invalid()
   const quoteId=randomUUID()
   const wallet=rewards(uid,r.cost,v)
   quotes.set(uid,{quoteId,a,dest,v,r,limit:wallet.limit,until:Date.now()+600000})
   return send(200,{quoteId,...r,wallet})
  }else if(action==='book'){
   if(paused.get(uid))return send(403,{error:'paused'})
   const q=quotes.get(uid)
   if(owner||busy(uid)||!q||b.quoteId!==q.quoteId||b.confirmed!==true)return invalid()
   quotes.delete(uid)
   const {a,v}=q
   const preferred=typeof b.favoriteRef==='string'?savedOwner.get(uid,b.favoriteRef)?.driver:null
   const options=await candidatesFor({user:uid,v,a,skipped:[]})
   if(paused.get(uid))return send(403,{error:'paused'})
   if(busy(uid))return invalid()
   if(!applyRewards(uid,q,b))return send(409,{error:'rewardChanged'})
   prioritize(options,preferred)
   const t=newTrip('MM-'+randomUUID().slice(0,12),uid,p.name,q,options)
   if(b.favoriteRef&&!preferred)t.fallback=true
   offer(t,preferred)
  }else if(action==='rate'){
   const t=JSON.parse(db.prepare('SELECT details FROM rides WHERE id=? AND rider=? AND phase=6').get(b.id,uid)?.details||'null')
   if(!t||owner||![1,2,3,4,5].includes(b.rating))return invalid()
   t.rating=b.rating;store(t)
  }else if(action!=='poll'){
   const t=live.get(b.id)
   if(!t||(owner?t.owner:t.user)!==uid||t.phase!==b.phase)return invalid()
   if(action==='cancel'&&t.phase<5&&(!owner||t.phase>=2)){t.phase=7;t.reason=owner?'ယာဉ်ပိုင်ရှင် ပယ်ဖျက်သည်':'ခရီးသည် ပယ်ဖျက်သည်'}
   else if(owner&&t.phase===1&&action==='decline'){if(t.priority||t.scheduledAt)await retryNearest(t);else{t.skipped.push(uid);offer(t)}}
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
   }else if(owner&&t.phase===5&&action==='finish'){
    const done={...t,phase:6,finishedAt:Date.now(),fee:Math.round((t.baseFare??t.cost)*t.rate/100)-(t.discount||0)}
    if([0,1,2].includes(t.v)&&t.cost>0)done.earned=Math.floor(t.cost/500)
    db.exec('BEGIN IMMEDIATE')
    try{
     if(ready&&p.v===t.v&&p.plate===t.driver?.plate)referral.settle(done)
     save.run(done.id,done.user,done.owner,6,JSON.stringify(done))
     db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    tripNotice(t,'finished')
    live.delete(t.id);chat.drop(t.id);motion.delete(uid);passengers.delete(t.id);safety.expire()
   }
   else return invalid()
   if(t.phase!==1){delete t.options;delete t.priority}
   if(t.phase>=4)delete t.pickupGeometry
   if(t.phase>=6||live.get(t.id)===t)store(t)
   if(action==='accept')notify(t.user,'user','accepted',undefined,t.id)
   if(action==='arrive')notify(t.user,'user','arrived',undefined,t.id)
   if(action==='begin')tripNotice(t,'started')
   if(action==='cancel')notify(owner?t.user:t.owner,owner?'user':'owner','cancelled',undefined,t.id)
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
  const refs=owner?null:new Map(savedRefs.all(uid).map(x=>[x.driver,x.ref]))
  for(const row of history.all(uid,uid)){
   const t=JSON.parse(row.details)
   if((owner?t.owner:t.user)!==uid)continue
   delete t.phone;t.dial=false
   if(!owner)delete t.referralCredit
   if(!owner&&t.phase===6)t.favoriteRef=refs.get(t.owner)||null
   if(owner){delete t.earned;delete t.points;delete t.pin;delete t.priority;delete t.fallback}
   // Only enrich this authenticated response. Never write contact data to live or stored rides.
   const assigned=t.phase>=2&&t.phase<=5&&t.driver&&t.owner&&t.owner!==t.user&&
    (owner?ready&&p.plate===t.driver.plate&&p.v===t.v:approved.get(t.owner,t.driver.plate,t.v))
   if(assigned&&chatAllowed(t))t.chatUnread=chat.unread(t,role)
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
   delete t.wakeUntil;delete t.skipped;delete t.attempts;delete t.options
   trips.push(t)
  }
  if(!owner&&loc&&!busy(uid)&&[0,1,2].includes(b.vehicle)){
   let count=0
   for(const d of drivers.values()){
    if(d.v!==b.vehicle||d.id===uid||busy(d.id)||mmDistance(loc,d.loc)>radius)continue
    const id='near'+count++
    cars[id]={id,v:d.v,ready:true,online:true,loc:{x:Math.round(d.loc.x/250)*250,y:Math.round(d.loc.y/250)*250}}
    if(count>=24)break
   }
  }
  send(200,{trips,inbox:inbox.summary(uid,role),...(!owner?{wallet:rewards(uid),nextPlan:db.prepare('SELECT min(at) AS at FROM schedules WHERE rider=?').get(uid).at}:{}),owners:Object.values(cars),ready,online:drivers.has(uid),alert:safety.latest(uid,role)})
 }
 dispatch.cancelOffer=(id,phase,reason)=>{
  const t=live.get(id)
  if(!t||t.phase!==phase||phase<1||phase>=5)return false
  const closed={...t,phase:7,reason}
  delete closed.options;delete closed.pickupGeometry
  store(closed);tripNotice(closed,'cancelled');return true
 }
 dispatch.safety=safety
 dispatch.inbox=inbox
 dispatch.stop=()=>{clearInterval(timer);chat.clear()}
 dispatch.offline=offline
 dispatch.online=id=>Date.now()-drivers.get(id)?.at<60000
 return dispatch
}
