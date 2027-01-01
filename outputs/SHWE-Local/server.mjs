import {pushService} from './push/service.mjs'
import {adminService} from './admin.mjs'
import {supportCenter} from './support.mjs'
import {profiles} from './profile.mjs'
import {createDispatch} from './dispatch.mjs'
import {startRouting,preview,RoutingError,online} from './routing.mjs'
import {createSMS} from './sms.mjs'
import shweRules from './rules.cjs'
import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {jwtVerify,createRemoteJWKSet} from 'jose'
const client=process.env.SHWE_GOOGLE_CLIENT_ID||''
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const dir=join(process.env.LOCALAPPDATA,'SHWE','Accounts')
mkdirSync(dir,{recursive:true})
const db=new DatabaseSync(join(dir,'profiles.sqlite'))
db.exec('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,sub TEXT UNIQUE,phone TEXT NOT NULL,name TEXT NOT NULL,salt TEXT,hash BLOB); CREATE UNIQUE INDEX IF NOT EXISTS phone_login ON users(phone) WHERE sub IS NULL')
const handleProfile=profiles(db)
const riderPhone=db.prepare('SELECT phone FROM users WHERE id=?')
const origin=process.env.SHWE_ORIGIN||'http://localhost:43127'
const push=pushService(db,dir,origin)
const dispatch=createDispatch(db,id=>riderPhone.get(id)?.phone,push)
const support=supportCenter(db,dispatch.inbox,push)
const admin=adminService(db,dispatch,support)
const sessions=new Map(),rand=()=>randomBytes(24).toString('hex'),derive=promisify(scrypt)
const site=new URL(origin)
function localMapsKey(){
 try{return readFileSync(join(process.env.LOCALAPPDATA,'SHWE','maps-browser.key'),'utf8').replace(/^\uFEFF/,'').trim()}
 catch(e){if(e.code!=='ENOENT')console.warn('SHWE Maps configuration unavailable');return ''}
}
const trafficKey=process.env.SHWE_MAPS_BROWSER_KEY||localMapsKey()
if(trafficKey&&!/^[a-zA-Z0-9_-]{20,128}$/.test(trafficKey))throw Error('Invalid Maps browser key')
const familyOrigin=process.env.SHWE_FAMILY_ORIGIN||origin
const familySite=new URL(familyOrigin)
if(familySite.origin!==familyOrigin||familyOrigin!==origin&&familySite.protocol!=='https:')throw Error('SHWE_FAMILY_ORIGIN must be an exact HTTPS origin')
if(site.origin!==origin||origin!=='http://localhost:43127'&&site.protocol!=='https:')throw Error('SHWE_ORIGIN requires an exact HTTPS origin')
const user=row=>({id:row.id,name:row.name,phone:row.phone,google:!!row.sub})
db.exec('CREATE TABLE IF NOT EXISTS devices (digest TEXT PRIMARY KEY,uid TEXT NOT NULL,expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS recovery (uid TEXT PRIMARY KEY,digest TEXT NOT NULL)')
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS shwe_password_phone ON users(phone) WHERE hash IS NOT NULL')
if(!db.prepare('PRAGMA table_info(devices)').all().some(c=>c.name==='passwordLogin'))db.exec('ALTER TABLE devices ADD COLUMN passwordLogin INTEGER NOT NULL DEFAULT 0')
// A browser session cookie may survive a server restart. Only Remember Me
// gives the browser a persistent cookie. Legacy rows keep their fixed expiry.
const hour=3600000,idle=8*hour,lifetime=30*24*hour
if(!db.prepare('PRAGMA table_info(devices)').all().some(c=>c.name==='hardEnd'))db.exec('ALTER TABLE devices ADD COLUMN hardEnd INTEGER')
const lookup=db.prepare('SELECT d.uid,d.expires,d.passwordLogin,d.hardEnd FROM devices d JOIN users u ON u.id=d.uid WHERE d.digest=? AND d.expires>?')
const renew=db.prepare('UPDATE devices SET expires=? WHERE digest=? AND uid=? AND expires>?')
const extendPush=db.prepare('UPDATE push_clients SET expires=? WHERE session=? AND uid=? AND expires>?')
db.exec('DELETE FROM push_clients WHERE session NOT IN (SELECT digest FROM devices WHERE devices.uid=push_clients.uid)')
const digest=value=>createHash('sha256').update(value).digest('hex')
function newCode(id){
 db.prepare('DELETE FROM admin_resets WHERE uid=?').run(id)
 const code=randomBytes(12).toString('hex')
 db.prepare('INSERT OR REPLACE INTO recovery VALUES(?,?)').run(id,digest(code))
 return code.toUpperCase().match(/.{4}/g).join('-')
}
function revoke(sid){
 const uid=sessions.get(sid)?.id
 if(uid)dispatch.safety.remove(uid)
 if(sid)push.revoke(digest(sid))
 sessions.delete(sid)
 if(sid)db.prepare('DELETE FROM devices WHERE digest=?').run(digest(sid))
}
const sms=createSMS(db)
let attempts=[]
const server=http.createServer(async(req,res)=>{
 const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer-when-downgrade')
 res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups')
 res.setHeader('X-Frame-Options','DENY')
 const adminPath=req.url==='/admin'||req.url==='/admin/api'
 const familyPath=['/family','/family/read','/family/traffic'].includes(req.url)
 const remoteFamily=familyPath&&req.headers.host===familySite.host
 if(!remoteFamily&&req.headers.host!==(adminPath?'localhost:43127':site.host))return send(403,{})
 if(req.url==='/family/traffic'&&req.method==='GET'&&trafficKey){
  res.setHeader('Referrer-Policy','origin')
  res.setHeader('X-Frame-Options','SAMEORIGIN')
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
  return res.end(readFileSync(new URL('./traffic.html',import.meta.url),'utf8').replace('BROWSER_KEY',trafficKey))
 }
 if(req.url==='/family'&&req.method==='GET'){
  res.setHeader('X-Frame-Options','SAMEORIGIN')
  res.setHeader('Referrer-Policy','origin')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https://tile.openstreetmap.org; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'")
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
  return res.end(readFileSync(new URL('./family.html',import.meta.url),'utf8').replace('TRAFFIC_ENABLED',trafficKey?'true':'false'))
 }
 if(req.url==='/admin'||req.url==='/admin/api'){
  if(req.headers['x-forwarded-for']||req.headers.forwarded||!['127.0.0.1','::1'].includes(req.socket.remoteAddress))return send(403,{})
  res.setHeader('Referrer-Policy','no-referrer')
  if(req.method==='GET'&&req.url==='/admin'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
   return res.end(readFileSync(new URL('./admin.html',import.meta.url)))
  }
 }
 if(req.method==='GET'&&req.url==='/support.js'){
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'})
  return res.end(readFileSync(new URL('./support.js',import.meta.url)))
 }
 if(req.method==='GET'&&req.url==='/shwe-push.js'){
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Service-Worker-Allowed':'/'})
  return res.end(readFileSync(new URL('./push/worker.js',import.meta.url)))
 }
 if(req.method==='GET'&&req.url==='/'){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
  const page=readFileSync(new URL('../SHWE.html',import.meta.url),'utf8')
  return res.end(page.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="shwe-service" content="1"><meta name="shwe-maps" content="'+(trafficKey?'enabled':'off')+'"><meta name="shwe-family" content="'+familyOrigin+'">'))
 }
 if(req.method==='GET'&&req.url==='/health')return send(200,{app:'SHWE-43127'})
 if(req.method==='GET'&&req.url==='/routing-health')return send(200,{ready:await online()})
 if(req.method!=='POST'||req.headers.origin!==(adminPath?'http://localhost:43127':remoteFamily?familyOrigin:origin)||req.headers['content-type']!=='application/json')return send(403,{})
 try{
  let raw=''
  req.setEncoding('utf8')
  for await(const part of req){raw+=part;if(raw.length>(req.url==='/auth/profile'?560000:12000))return send(413,{error:'invalid'})}
  const body=JSON.parse(raw)
  if(req.url==='/family/read'){
   const view=dispatch.safety.read(body.token)
   return view?send(200,view):send(410,{error:'ended'})
  }
  const sid=req.headers.cookie?.match(/(?:^|; )shwe=([0-9a-f]{48})(?:;|$)/)?.[1]
  let state=sessions.get(sid)
  const now=Date.now()
  if(state?.until<=now)state=null
  if(!state&&sid){
   const device=lookup.get(digest(sid),now)
   if(device){state={id:device.uid,passwordLogin:!!device.passwordLogin,until:device.expires,hardEnd:device.hardEnd,nonce:rand()};sessions.set(sid,state)}
  }
  if(state?.id&&state.hardEnd>state.until&&state.until-now<=idle-60000&&
     (req.url==='/auth/start'||(body.uid===state.id&&['/auth/profile','/auth/ride','/auth/support','/auth/push'].includes(req.url))||
      (req.url==='/admin/api'&&['view','alerts'].includes(body.action)))){
   const key=digest(sid),until=Math.min(now+idle,state.hardEnd)
   if(renew.run(until,key,state.id,now).changes){
    state.until=until
    extendPush.run(until,key,state.id,now)
   }else{sessions.delete(sid);state=null}
  }
  if(req.url==='/admin/api'){
   const member=state?.id?{id:state.id,sid,until:state.until,hardEnd:state.hardEnd,subject:state.passwordLogin?null:db.prepare('SELECT sub FROM users WHERE id=?').get(state.id)?.sub}:null
   return admin(req,res,send,body,member)
  }
  const rotate=(obj,remember=false)=>{
   revoke(sid)
   const token=rand()
   const issued=Date.now()
   state={...obj,until:issued+(remember?lifetime:idle),hardEnd:obj.id&&!remember?issued+lifetime:null,nonce:rand()}
   if(obj.id)db.prepare('INSERT INTO devices(digest,uid,expires,passwordLogin,hardEnd) VALUES(?,?,?,?,?)').run(digest(token),obj.id,state.until,Number(!!obj.passwordLogin),state.hardEnd)
   sessions.set(token,state)
  res.setHeader('Set-Cookie','shwe='+token+'; HttpOnly; SameSite=Strict; Path=/'+(site.protocol==='https:'?'; Secure':'')+(remember?'; Max-Age=2592000':''))
  }
  const finish=row=>{
   const code=!row.sub&&!db.prepare('SELECT 1 FROM recovery WHERE uid=?').get(row.id)?newCode(row.id):undefined
   rotate({id:row.id,passwordLogin:!['/auth/google','/auth/complete'].includes(req.url)},body.remember===true||state?.remember===true)
   send(200,{user:user(row),code})
  }
  if(req.url==='/auth/logout'){revoke(sid);res.setHeader('Set-Cookie','shwe=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(200,{})}
  if(req.url==='/auth/start'){
   if(!state)rotate({})
   return send(200,{client,nonce:state.nonce,user:state.id?user(db.prepare('SELECT * FROM users WHERE id=?').get(state.id)):null})
  }
  if(req.url==='/auth/route')return send(200,await preview(body))
  if(!state)return send(401,{error:'expired'})
  if(req.url==='/auth/profile')return handleProfile(send,state,body)
  if(req.url==='/auth/support'){
   if(!state.id||body.uid!==state.id)return send(403,{error:'denied'})
   return support(send,state.id,body)
  }
  if(req.url==='/auth/push'&&state.id)return await push.handle(send,state,digest(sid),body)
  if(req.url==='/auth/ride')return await dispatch(send,state,body)
  attempts=attempts.filter(t=>Date.now()-t<60000)
  if(attempts.length>=20)return send(429,{error:'slow'})
  attempts.push(Date.now())
  if(req.url==='/auth/google'){
   let p
   try{p=(await jwtVerify(body.credential,keys,{issuer:['accounts.google.com','https://accounts.google.com'],audience:client,algorithms:['RS256'],requiredClaims:['exp','iat','sub','nonce']})).payload}
   catch(e){return send(401,{error:'google'})}
   if(!p.sub||p.nonce!==state.nonce||sessions.get(sid)!==state)return send(401,{error:'google'})
   const row=db.prepare('SELECT * FROM users WHERE sub=?').get(p.sub)
   if(row)return finish(row)
   rotate({sub:p.sub,remember:body.remember===true})
   return send(200,{pending:true,name:p.name||''})
  }
  if(req.url==='/auth/newcode'){
   const row=state.id&&db.prepare('SELECT * FROM users WHERE id=? AND sub IS NULL').get(state.id)
   if(!row||typeof body.password!=='string'||body.password.length>128)return send(401,{error:'login'})
   const key=await derive(body.password,row.salt,64)
   if(!timingSafeEqual(row.hash,key)||sessions.get(sid)!==state)return send(401,{error:'login'})
   return send(200,{code:newCode(row.id)})
  }
  if(req.url==='/auth/sms'){
   const result=await sms.start(state,body)
   return send(result.status||200,result)
  }
  const view=req.url.slice(6)
  if(!['signup','complete','login','reset'].includes(view))return send(404,{})
  const {name,phone,password:pass,recovery,issues}=shweRules(body,view)
  const problem=Object.values(issues)[0]
  if(problem)return send(400,{error:problem})
  let verified
  if(view==='complete'&&!state.sub)return send(401,{error:'expired'})
  if(view!=='login'&&!(view==='reset'&&body.method==='recovery')){
   verified=await sms.check(state,{...body,purpose:view})
   if(!verified.verified)return send(verified.status||400,verified)
   if(sessions.get(sid)!==state||state.until<=Date.now())return send(401,{error:'expired'})
  }
  if(view==='reset'){
   const row=verified?db.prepare('SELECT id,salt FROM users WHERE phone=? AND sub IS NULL').get(phone):
    db.prepare(`SELECT id,salt FROM users WHERE phone=? AND (id IN (SELECT uid FROM recovery WHERE digest=?) OR id IN (SELECT uid FROM admin_resets WHERE digest=? AND expires>?))`).get(phone,digest(recovery),digest(recovery),Date.now())
   const salt=rand(),key=await derive(pass,salt,64)
   if(!row||sessions.get(sid)!==state)return send(400,{error:verified?'otpExpired':'recovery'})
   if(verified){
    if(row.salt!==verified.originalSalt)return send(400,{error:'otpExpired'})
   }
   let code
   db.exec('BEGIN IMMEDIATE')
   try{
    if(!verified&&!db.prepare('DELETE FROM recovery WHERE uid=? AND digest=?').run(row.id,digest(recovery)).changes&&
       !db.prepare('DELETE FROM admin_resets WHERE uid=? AND digest=? AND expires>?').run(row.id,digest(recovery),Date.now()).changes){
     db.exec('ROLLBACK');return send(400,{error:'recovery'})
    }
    if(!db.prepare('UPDATE users SET salt=?,hash=? WHERE id=? AND salt IS ?').run(salt,key,row.id,row.salt).changes){db.exec('ROLLBACK');return send(400,{error:'otpExpired'})}
    db.prepare('DELETE FROM devices WHERE uid=?').run(row.id)
    push.reset(row.id)
    code=newCode(row.id)
    db.exec('COMMIT')
   }catch(e){db.exec('ROLLBACK');throw e}
   for(const [k,v] of sessions)if(v.id===row.id){dispatch.safety.remove(row.id);sessions.delete(k)}
   rotate({})
   return send(200,{code})
  }
  if(req.url==='/auth/login'){
   const row=db.prepare('SELECT * FROM users WHERE phone=? AND hash IS NOT NULL').get(phone)
   const key=await derive(pass,row?.salt||rand(),64)
   if(!row||!timingSafeEqual(row.hash,key)||!db.prepare('SELECT 1 FROM users WHERE id=? AND salt=?').get(row.id,row.salt))return send(401,{error:'login'})
   return finish(row)
  }
  const google=req.url==='/auth/complete'
  if(google&&!state.sub)return send(401,{error:'expired'})
  if(!google&&req.url!=='/auth/signup')return send(404,{})
  const row={id:rand(),name,phone,sub:google?state.sub:null},salt=google?null:rand()
  const key=google?null:await derive(pass,salt,64)
  if(sessions.get(sid)!==state)return send(401,{error:'expired'})
  try{db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(row.id,row.sub,phone,name,salt,key)}
  catch(e){if(e.errcode===2067)return send(409,{error:'exists'});throw e}
  finish(row)
 }catch(e){if(e instanceof RoutingError)return send(e.code==='routingOffline'?503:422,{error:e.code});send(400,{error:'invalid'})}
})
setInterval(()=>{push.clean();db.prepare("DELETE FROM devices WHERE expires<=?").run(Date.now());for(const [id,s] of sessions)if(s.until<Date.now()){sessions.delete(id);if(s.id)dispatch.safety.remove(s.id)}},60000).unref()
server.listen(43127,'127.0.0.1')
startRouting().catch(()=>console.warn('Routing setup unavailable'))

