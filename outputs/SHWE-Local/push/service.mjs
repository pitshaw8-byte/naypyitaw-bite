import {generateVAPIDKeys,sendNotification} from 'web-push'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {ECDH} from 'node:crypto'

const providers=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']
function validate(raw){
 try{
  const url=new URL(raw.endpoint)
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||url.pathname==='/'||url.href.length>2400)return
  if(!providers.includes(url.hostname)&&!url.hostname.endsWith('.notify.windows.com')&&!url.hostname.endsWith('.push.apple.com'))return
  const {p256dh,auth}=raw.keys
  if(!/^[\w-]{87}$/.test(p256dh)||!/^[\w-]{22}$/.test(auth))return
  ECDH.convertKey(Buffer.from(p256dh,'base64url'),'prime256v1')
  return {endpoint:url.href,keys:{p256dh,auth}}
 }catch{return}
}
const kinds={offer:'booking',nearby:'booking',accepted:'booking',missing:'booking',scheduled:'booking',chat:'chat',arrived:'trip',started:'trip',finished:'trip',cancelled:'trip',test:'test',supportReply:'support',supportResolved:'support',supportReopened:'support'}
export function pushService(db,dir,origin,transport=sendNotification){
 const file=join(dir,'push-vapid.json')
 let keys
 try{keys=JSON.parse(readFileSync(file,'utf8'))}
 catch(e){
  if(e.code!=='ENOENT')throw e
  keys=generateVAPIDKeys()
  writeFileSync(file,JSON.stringify(keys),{flag:'wx',mode:0o600})
 }
 const vapidDetails={...keys,subject:process.env.SHWE_PUSH_SUBJECT||'https://github.com/pitshaw8-byte/naypyitaw-bite'}
 db.exec("CREATE TABLE IF NOT EXISTS push_clients(endpoint TEXT,role TEXT,uid TEXT NOT NULL,session TEXT NOT NULL,expires INTEGER NOT NULL,origin TEXT NOT NULL,sub TEXT NOT NULL,prefs TEXT NOT NULL,PRIMARY KEY(endpoint,role));CREATE INDEX IF NOT EXISTS push_uid ON push_clients(uid,role);CREATE INDEX IF NOT EXISTS push_session ON push_clients(session)")
 const rows=db.prepare('SELECT * FROM push_clients WHERE uid=? AND role=? AND expires>? AND origin=?')
 const del=db.prepare('DELETE FROM push_clients WHERE session=?')
 const prune=db.prepare('DELETE FROM push_clients WHERE expires<=?')
 const standby=db.prepare("SELECT DISTINCT uid FROM push_clients WHERE role='owner' AND origin=? AND expires>? AND json_extract(prefs,'$.nearby')=1 AND json_extract(prefs,'$.booking')=1")
 const tests=new Map()
 async function deliver(row,type,ttl){
  try{
   const payload=JSON.stringify({type,role:row.role,until:Date.now()+ttl*1000})
   await transport(JSON.parse(row.sub),payload,{vapidDetails,TTL:ttl,urgency:'high',timeout:8000,topic:row.role+'-'+kinds[type]})
   return true
  }catch(e){
   if([404,410].includes(e.statusCode))db.prepare('DELETE FROM push_clients WHERE endpoint=? AND session=?').run(row.endpoint,row.session)
   return false
  }
 }
 function send(uid,role,type,ttl=120){
  if(!uid||!kinds[type])return
  for(const row of rows.all(uid,role,Date.now(),origin)){
   const prefs=JSON.parse(row.prefs)
   if(prefs[kinds[type]]&&(type!=='nearby'||prefs.nearby))void deliver(row,type,ttl)
  }
 }
 async function handle(reply,state,session,b){
  const uid=state.id,role=b.role
  if(!uid||b.uid!==uid||!['owner','user'].includes(role)||!db.prepare('SELECT 1 FROM profiles WHERE uid=? AND role=?').get(uid,role))return reply(403,{error:'expired'})
  const now=Date.now()
  const row=rows.all(uid,role,now,origin).find(x=>x.session===session)
  if(b.op==='status')return reply(200,{key:keys.publicKey,prefs:row&&JSON.parse(row.prefs),matches:!!row&&row.endpoint===b.endpoint})
  if(b.op==='off'){
   db.prepare('DELETE FROM push_clients WHERE session=? AND role=?').run(session,role)
   return reply(200,{empty:!db.prepare('SELECT 1 FROM push_clients WHERE session=?').get(session)})
  }
  if(b.op==='test'&&row){
   if(now-(tests.get(session)||0)<15000)return reply(429,{error:'slow'})
   tests.set(session,now)
   const ok=await deliver(row,'test',60)
   return reply(ok?200:502,ok?{ok:true}:{error:'pushFailed'})
  }
  const sub=validate(b.subscription)
  if(b.op!=='on'||!sub||b.key!==keys.publicKey)return reply(400,{error:'invalid'})
  const prefs={booking:b.booking===true,trip:b.trip===true,chat:b.chat===true,support:b.support===true,nearby:role==='owner'&&b.booking===true&&b.nearby===true}
  db.prepare("DELETE FROM push_clients WHERE (endpoint=? AND session<>?) OR (session=? AND role=?)").run(sub.endpoint,session,session,role)
  db.prepare("INSERT INTO push_clients VALUES(?,?,?,?,?,?,?,?)").run(sub.endpoint,role,uid,session,state.until,origin,JSON.stringify(sub),JSON.stringify(prefs))
  return reply(200,{prefs})
 }
 return {send,handle,nearby:()=>standby.all(origin,Date.now()).map(x=>x.uid),
  revoke:s=>del.run(s),reset:id=>db.prepare('DELETE FROM push_clients WHERE uid=?').run(id),
  clean:()=>{prune.run(Date.now());for(const [k,t] of tests)if(Date.now()-t>15000)tests.delete(k)}}
}
