import shweRules from './rules.cjs'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash} from 'node:crypto'
import {profiles} from './profile.mjs'
import {createDispatch} from './dispatch.mjs'

function setup(db){
 db.exec(`CREATE TABLE IF NOT EXISTS admin_log(at INTEGER,action TEXT,target TEXT,detail TEXT);
 CREATE TABLE IF NOT EXISTS team_permissions(uid TEXT PRIMARY KEY,rights TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS admin_team(uid TEXT PRIMARY KEY,role TEXT NOT NULL CHECK(role IN ('Admin','Editor')));
 CREATE TABLE IF NOT EXISTS admin_resets(uid TEXT PRIMARY KEY,digest TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS google_admins(uid TEXT PRIMARY KEY,subject TEXT NOT NULL UNIQUE)`)
}
function sample(){
 const db=new DatabaseSync(':memory:')
 setup(db);profiles(db)
 db.exec('CREATE TABLE users(id TEXT,phone TEXT,name TEXT)')
 const add=db.prepare('INSERT INTO profiles VALUES(?,?,?)')
 for(const [i,name] of ['ကိုအောင်','မစု','ကိုမင်း','နှင်းဝေ','ထက်နိုင်','ဇင်မေ'].entries()){
  const id='demo'+i
  db.prepare('INSERT INTO users VALUES(?,?,?)').run(id,'0900000000'+i,name)
  add.run(id,i<3?'owner':'user',JSON.stringify({name,v:i%3,town:'ရန်ကုန်',plate:'DEMO-'+i,brand:['Honda','Bajaj','EV Auto'][i%3],color:'အပြာ'}))
 }
 db.exec('CREATE TABLE rides(id TEXT PRIMARY KEY,rider TEXT,driver TEXT,phase INTEGER,details TEXT)')
 for(let i=0;i<24;i++){
  const phase=i===0?3:i%7===0?7:6,cost=2500+i*200,v=i%3,date=Date.now()-i*13600000
  const t={id:'DEMO-'+(200+i),user:'demo'+(3+i%3),owner:'demo'+v,phase,date,cost,v,rate:10,m:2000+i*95,a:{n:'မြို့မဈေး'},b:{n:'ဘူတာကြီး'}}
  if(phase===6)Object.assign(t,{fee:cost/10,finishedAt:date+600000})
  db.prepare('INSERT INTO rides VALUES(?,?,?,?,?)').run(t.id,t.user,t.owner,phase,JSON.stringify(t))
 }
 db.exec("ALTER TABLE users ADD COLUMN sub TEXT; INSERT INTO admin_team VALUES('demo0','Admin'),('demo3','Editor')")
 const dispatch=createDispatch(db)
 db.exec("INSERT INTO approved VALUES('demo0','DEMO-0',0),('demo1','DEMO-1',1)")
 dispatch.safety.handle(()=>{},'demo3','user',{op:'help'})
 return {db,dispatch}
}
function snapshot(db,dispatch){
 const people=db.prepare(`SELECT p.uid,p.role,p.details,u.phone,a.plate,a.vehicle,b.uid AS paused
 FROM profiles p JOIN users u ON u.id=p.uid LEFT JOIN approved a ON a.uid=p.uid
 LEFT JOIN paused_riders b ON p.uid=b.uid ORDER BY p.rowid DESC`).all().map(r=>{
  const {name,v,plate,brand,color,town,expiry}=JSON.parse(r.details)
  const person={id:r.uid,name,role:r.role,phone:'•••• '+r.phone.slice(-4)}
  if(r.role==='user')return {...person,paused:!!r.paused}
  const ready=r.plate===plate&&v===r.vehicle
  return {...person,v,plate,brand,color,town,expiry,ready,online:ready&&dispatch.online(r.uid)}
 })
 const rides=db.prepare('SELECT details FROM rides ORDER BY rowid DESC').all().map(r=>{
  const {id,user,owner,phase,date,finishedAt,cost,v,m,fee,rate,a,b,reason}=JSON.parse(r.details)
  return {id,user,owner,phase,date:finishedAt||date,cost,v,m,fee:phase===6?(fee??Math.round(cost*rate/100)):0,rate,a:a?.n,b:b?.n,reason}
 })
 return {alerts:dispatch.safety.alerts(),people,rides,rates:db.prepare('SELECT rate FROM commission ORDER BY vehicle').all().map(r=>r.rate),
 log:db.prepare('SELECT * FROM admin_log ORDER BY rowid DESC LIMIT 60').all()}
}
function change(db,d,b){
 const {action,id,reason}=b
 if(typeof reason!=='string'||reason.trim().length<2||reason.length>140)return 'reason'
 let label='',note=''
 if(action==='ack'||action==='resolve'){
  if(!d.safety.resolve(id,action))return 'changed'
  label='SOS · '+id.slice(0,8)
 }else if(action==='rate'){
  if(![0,1,2].includes(id)||!Number.isInteger(b.rate)||b.rate<0||b.rate>100)return 'invalid'
  if(!db.prepare('UPDATE commission SET rate=? WHERE vehicle=? AND rate=?').run(b.rate,id,b.old).changes)return 'changed'
  label=['ဆိုင်ကယ်','သုံးဘီး','EV သုံးဘီး'][id];note=b.old+'% → '+b.rate+'%'
 }else if(action==='cancel'){
  if(!d.cancelOffer(id,b.phase,'Admin · '+reason.trim()))return 'changed'
  label=id
 }else{
  const owner=['approve','revoke'].includes(action)
  if(!owner&&!['pause','resume'].includes(action))return 'invalid'
  const row=db.prepare('SELECT details FROM profiles WHERE uid=? AND role=?').get(id,owner?'owner':'user')
  if(!row)return 'changed'
  const p=JSON.parse(row.details)
  label=p.name
  if(owner){
   if(p.v!==b.v||p.plate!==b.plate)return 'changed'
   if(db.prepare('SELECT 1 FROM rides WHERE driver=? AND phase<6').get(id))return 'busy'
   const ready=!!db.prepare('SELECT 1 FROM approved WHERE uid=? AND plate=? AND vehicle=?').get(id,p.plate,p.v)
   if(ready===(action==='approve'))return 'changed'
   if(ready){db.prepare('DELETE FROM approved WHERE uid=?').run(id);d.offline(id)}
   else{
    if(db.prepare('SELECT 1 FROM approved WHERE plate=? AND uid<>?').get(p.plate,id))return 'duplicate'
    db.prepare('INSERT INTO approved VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET plate=excluded.plate,vehicle=excluded.vehicle').run(id,p.plate,p.v)
   }
   note=p.plate
  }else{
   const sql=action==='pause'?'INSERT OR IGNORE INTO paused_riders VALUES(?)':'DELETE FROM paused_riders WHERE uid=?'
   if(!db.prepare(sql).run(id).changes)return 'changed'
  }
 }
 db.prepare('INSERT INTO admin_log VALUES(?,?,?,?)').run(Date.now(),action,label,[note,reason.trim()].filter(Boolean).join(' · '))
}
const operations=['drivers','riders','trips','sos']
const defaults={Admin:[...operations,'rates','team','reset'],Editor:operations,Member:[]}
const required=new Map(Object.entries({approve:'drivers',revoke:'drivers',pause:'riders',resume:'riders',cancel:'trips',ack:'sos',resolve:'sos',rate:'rates',teamRole:'team',teamFind:'team',teamPermissions:'team',teamReset:'reset'}))
function rights(role,json){
 const allowed=defaults[role]
 if(!json)return allowed
 const selected=JSON.parse(json)
 return allowed.filter(k=>Array.isArray(selected)&&selected.includes(k))
}
function currentRights(s){
 if(!s.bound)return defaults.Admin
 const row=s.db.prepare('SELECT p.rights FROM admin_team t LEFT JOIN team_permissions p ON p.uid=t.uid WHERE t.uid=?').get(s.uid)
 return rights(s.access,row?.rights)
}
function team(db){
 return db.prepare(`SELECT u.id,u.name,x.rights,substr(u.phone,-4) AS suffix,u.sub IS NOT NULL AS google,
 g.uid IS NOT NULL AS locked,CASE WHEN g.uid IS NOT NULL THEN 'Admin' ELSE coalesce(t.role,'Member') END AS access,
 EXISTS(SELECT 1 FROM profiles WHERE uid=u.id AND role='owner') AS owner,
 EXISTS(SELECT 1 FROM profiles WHERE uid=u.id AND role='user') AS rider
 FROM users u LEFT JOIN team_permissions x ON x.uid=u.id LEFT JOIN admin_team t ON t.uid=u.id LEFT JOIN google_admins g ON g.uid=u.id AND g.subject=u.sub ORDER BY u.name`).all().map(({rights:raw,...t})=>({...t,permissions:rights(t.access,t.locked?null:raw)}))
}
function manage(s,b,result){
 const db=s.db
 const target=team(db).find(t=>t.id===b.id)
 if(!target||target.access!==b.old)return 'changed'
 if(b.action==='teamReset'){
  if(target.locked&&target.id!==s.uid)return 'denied'
 }else if(target.locked||target.id===s.uid)return 'changed'
 const {phone,issues}=shweRules(b,'login')
 if(issues.shPhone||!db.prepare('SELECT 1 FROM users WHERE id=? AND phone=?').get(b.id,phone))return 'phone'
 const reason=String(b.reason||'').trim()
 if(reason.length<2||reason.length>140)return 'reason'
 let detail=''
 const canDelegate=list=>list.every(k=>s.permissions.includes(k))
 if(!canDelegate(target.permissions))return 'denied'
 if(b.action==='teamPermissions'||b.action==='teamRole'){
  const role=b.action==='teamRole'?b.role:target.access
  if(!['Admin','Editor','Member'].includes(role)||b.action==='teamPermissions'&&role==='Member')return 'invalid'
  const selected=b.permissions===undefined&&b.action==='teamRole'?defaults[role]:b.permissions
  if(!Array.isArray(selected)||selected.some(k=>!defaults[role].includes(k))||!canDelegate(selected))return 'denied'
  if(b.previous!==undefined&&JSON.stringify(b.previous)!==JSON.stringify(target.permissions))return 'changed'
  const next=defaults[role].filter(k=>selected.includes(k))
  if(b.action==='teamRole'){
  if(!['Admin','Editor','Member'].includes(b.role)||target.access===b.role)return 'invalid'
  if(b.role==='Member')db.prepare('DELETE FROM admin_team WHERE uid=?').run(b.id)
  else db.prepare('INSERT OR REPLACE INTO admin_team VALUES(?,?)').run(b.id,b.role)
  }
  db.prepare('DELETE FROM team_permissions WHERE uid=?').run(b.id)
  if(role!=='Member')db.prepare('INSERT INTO team_permissions VALUES(?,?)').run(b.id,JSON.stringify(next))
  db.prepare('DELETE FROM admin_resets WHERE uid=?').run(b.id)
  detail=target.access+' → '+role+' ['+next.join(', ')+']'
 }else{
  if(target.google&&!s.demo&&db.prepare('SELECT 1 FROM users WHERE phone=? AND id<>? AND hash IS NOT NULL').get(phone,b.id))return 'conflict'
  const code=randomBytes(12).toString('hex')
  db.prepare('INSERT OR REPLACE INTO admin_resets VALUES(?,?,?)').run(b.id,createHash('sha256').update(code).digest('hex'),Date.now()+900000)
  result.resetCode=code.toUpperCase().match(/.{4}/g).join('-')
 }
 const actor=db.prepare('SELECT name FROM users WHERE id=?').get(s.uid??null)?.name||'Local Admin'
 db.prepare('INSERT INTO admin_log VALUES(?,?,?,?)').run(Date.now(),b.action,target.name,[actor,detail,reason].filter(Boolean).join(' · '))
}
export function adminService(db,dispatch,support){
 setup(db)
 const sessions=new Map()
 const drop=k=>{const s=sessions.get(k);if(s?.demo){s.dispatch.stop();s.db.close()}sessions.delete(k)}
 setInterval(()=>{for(const [k,s] of sessions)if(s.end<Date.now())drop(k)},60000).unref()
 return (req,res,send,b,member=null)=>{
  let key=req.headers.cookie?.match(/(?:^|; *)shwe_admin=([a-f0-9]{48})(?:;|$)/)?.[1]
  let s=sessions.get(key)
  const granted=!!(member?.subject && db.prepare('SELECT 1 FROM google_admins WHERE uid=? AND subject=?').get(member.id,member.subject))
  const access=granted?'Admin':member?.id?db.prepare('SELECT role FROM admin_team WHERE uid=?').get(member.id)?.role:null
  const result={}
  if(b.action==='login')return send(403,{error:'denied'})
  if(s && (s.sid!==member?.sid || s.uid!==member?.id || s.end<=Date.now() || (s.bound && s.access!==access))){
   drop(key);s=null
  }
  if(b.action==='profileAccess'){
   const allowed=member && member.id===b.uid && access
   return send(200,allowed?{admin:true,ttl:member.until-Date.now()}:{admin:false})
  }
  const cookie=(token,age)=>res.setHeader('Set-Cookie','shwe_admin='+token+'; Path=/admin; HttpOnly; SameSite=Strict'+(age==null?'':'; Max-Age='+age))
  if(b.action==='logout'){drop(key);cookie('',0);return send(200,{})}
  const bound=!!access && b.action==='view' && !b.tag && (!s || s.demo)
  if(bound||b.action==='demo'){
   const demo=b.action==='demo'
   drop(key)
   key=randomBytes(24).toString('hex')
   s={...demo?sample():{db,dispatch},demo,sid:member?.sid,uid:member?.id,end:demo?Date.now()+1800000:member.until,tag:randomBytes(12).toString('hex')}
   s.bound=bound
   s.access=bound?access:'Admin'
   sessions.set(key,s);cookie(key,bound&&member.hardEnd?null:Math.max(1,Math.ceil((s.end-Date.now())/1000)))
  }else{
   if(!s||s.end<=Date.now()||b.tag&&b.tag!==s.tag)return send(401,{error:'expired'})
   if(s.bound)s.end=member.until
   s.permissions=currentRights(s)
   if(b.action==='support'){
    if(!support||!s.bound||s.demo||s.tag!==b.tag||access!=='Admin'||!s.permissions.includes('team'))return send(403,{error:'denied'})
    return support(send,s.uid,b,true)
   }
   if(b.action==='alerts')return send(200,{permissions:s.permissions,alerts:s.permissions.includes('sos')?s.dispatch.safety.alerts():[]})
   if(b.action!=='view'){
    if(s.tag!==b.tag)return send(403,{error:'expired'})
    const managing=['teamRole','teamReset','teamPermissions'].includes(b.action)
    if(!s.permissions.includes(required.get(b.action)))return send(403,{error:'denied'})
    if(b.action==='teamFind'){
     const {phone,issues}=shweRules(b,'login')
     if(issues.shPhone)return send(400,{error:'phone'})
     const matches=s.db.prepare('SELECT id FROM users WHERE phone=?').all(phone).map(t=>t.id)
     return send(200,{matches,accounts:team(s.db).map(t=>({...t,self:t.id===s.uid}))})
    }
    let error
    s.db.exec('BEGIN IMMEDIATE')
    try{error=managing?manage(s,b,result):change(s.db,s.dispatch,b);s.db.exec(error?'ROLLBACK':'COMMIT')}
    catch(e){s.db.exec('ROLLBACK');throw e}
    if(error)return send(409,{error})
   }
  }
  const permissions=currentRights(s),view=snapshot(s.db,s.dispatch)
  if(!permissions.includes('sos'))view.alerts=[]
  return send(200,{...view,tag:s.tag,demo:s.demo,access:s.access,permissions,defaults,
   accounts:permissions.some(k=>k==='team'||k==='reset')?team(s.db).map(t=>({...t,self:t.id===s.uid})):[],...result})
 }
}
