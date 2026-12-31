import {randomBytes,randomUUID} from 'node:crypto'
import geo from './myanmar.cjs'

export function safetyCenter(db,live,drivers,passengers){
 db.exec(`CREATE TABLE IF NOT EXISTS sos_alerts(
 id TEXT PRIMARY KEY,uid TEXT NOT NULL,role TEXT NOT NULL,ride TEXT NOT NULL,
 created INTEGER NOT NULL,updated INTEGER NOT NULL,status TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS open_alert ON sos_alerts(uid,role) WHERE status IN ('open','ack')`)
 const open=db.prepare("SELECT * FROM sos_alerts WHERE uid=? AND role=? AND status IN ('open','ack')")
 const latest=db.prepare("SELECT id,status,updated FROM sos_alerts WHERE uid=? AND role=? ORDER BY rowid DESC LIMIT 1")
 const links=new Map(),positions=new Map()
 const xy=p=>({x:Math.round(p.x),y:Math.round(p.y)})
 const fresh=fix=>fix&&Date.now()-fix.at<60000&&fix.at<=Date.now()+3000
 function remove(uid,role){
  for(const [k,v] of links)if(v.uid===uid&&(!role||role===v.role))links.delete(k)
 }
 function valid(s){
  const t=live.get(s.ride)
  return t&&t.phase>=2&&t.phase<=5&&t[s.role]===s.uid&&Date.now()<s.until
 }
 function read(code){
  const s=links.get(code)
  if(!s||!valid(s)){links.delete(code);return null}
  const t=live.get(s.ride)
  const candidate=drivers.get(t.owner)
  const car=candidate&&candidate.v===t.v&&candidate.plate===t.driver?.plate&&fresh(candidate)?candidate:null
  const f=s.role==='user'?passengers.get(t.id):car
  const p=f?.loc||f
  return {role:s.role,phase:t.phase,...(t.phase===5?{movingMs:t.movingMs||0}:{}),v:t.v,a:xy(t.a),b:xy(t.b),geometry:t.geometry,
   pickup:t.phase<4?t.pickupGeometry:undefined,
   driver:{name:t.driver?.name||'',plate:t.driver?.plate||'',brand:t.driver?.brand||'',color:t.driver?.color||''},
   vehicle:car?{...xy(car.loc),age:Math.max(0,Date.now()-car.at)}:null,
   fix:fresh(f)?{...xy(p),age:Math.max(0,Date.now()-f.at),accuracy:f.accuracy||null}:null,until:s.until}
 }
 function getLink(uid,role){
  for(const [token,s] of links)if(s.uid===uid&&s.role===role&&valid(s))return {token,until:s.until}
  return null
 }
 function handle(send,uid,role,b){
  const now=Date.now()
  const t=[...live.values()].find(t=>t[role]===uid&&t.phase>=2&&t.phase<=5)
  const existing=open.get(uid,role)
  if(b.op==='start'){
   if(!t||b.id!==t.id)return send(409,{error:'changed'})
   remove(uid,role)
   links.set(randomBytes(32).toString('hex'),{uid,role,ride:t.id,until:now+14400000})
  }else if(b.op==='stop')remove(uid,role)
  else if(b.op==='help'){
   if(!existing){
    const id=randomUUID()
    db.prepare("INSERT INTO sos_alerts VALUES(?,?,?,?,?,?,'open')").run(id,uid,role,t?.id||'',now,now)
    if(geo.inMyanmar(b.point)&&Number.isFinite(b.time)&&fresh({at:b.time}))positions.set(id,{...xy(b.point),at:b.time})
   }
  }else if(b.op==='safe'){
   if(!existing||existing.id!==b.alertId)return send(409,{error:'changed'})
   db.prepare("UPDATE sos_alerts SET status='safe',updated=? WHERE id=?").run(now,existing.id)
   positions.delete(existing.id)
  }else if(b.op!=='status')return send(400,{error:'invalid'})
  send(200,{link:getLink(uid,role),alert:latest.get(uid,role)||null})
 }
 function alerts(){
  return db.prepare(`SELECT s.id,s.role,s.ride,s.created,s.updated,s.status,json_extract(p.details,'$.name') AS name,u.phone
   FROM sos_alerts s JOIN users u ON u.id=s.uid JOIN profiles p ON p.uid=s.uid AND p.role=s.role
   WHERE s.status IN ('open','ack') ORDER BY s.created DESC`).all().map(a=>{
    const f=positions.get(a.id)
    return {...a,point:fresh(f)?xy(f):null}
   })
 }
 function resolve(id,action){
  const ack=action==='ack'
  const result=db.prepare("UPDATE sos_alerts SET status=?,updated=? WHERE id=? AND status=?").run(ack?'ack':'closed',Date.now(),id,ack?'open':'ack')
  if(result.changes&&!ack)positions.delete(id)
  return !!result.changes
 }
 function expire(){
  for(const [k,v] of links)if(!valid(v))links.delete(k)
  for(const [id,v] of positions)if(!fresh(v))positions.delete(id)
 }
 return {handle,read,remove,alerts,resolve,expire,latest:(uid,role)=>latest.get(uid,role)||null}
}

