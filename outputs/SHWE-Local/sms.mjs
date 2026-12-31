import {createHash,randomUUID} from 'node:crypto'
import rules from './rules.cjs'
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'

const fail=(error,status=400)=>({error,status})
const digest=x=>createHash('sha256').update(x).digest('hex')
function config(){
 if(process.env.TWILIO_ACCOUNT_SID)return process.env
 if(!existsSync(join(process.env.LOCALAPPDATA,'SHWE','Accounts','sms-config.json')))return {}
 try{
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const script="$ErrorActionPreference='Stop'; $x=Get-Content -Raw -LiteralPath (Join-Path $env:LOCALAPPDATA 'SHWE/Accounts/sms-config.json') | ConvertFrom-Json; $token=[System.Net.NetworkCredential]::new('',(ConvertTo-SecureString $x.protectedToken)).Password; @{TWILIO_ACCOUNT_SID=$x.TWILIO_ACCOUNT_SID;TWILIO_VERIFY_SERVICE_SID=$x.TWILIO_VERIFY_SERVICE_SID;TWILIO_AUTH_TOKEN=$token} | ConvertTo-Json -Compress"
  return JSON.parse(execFileSync(exe,['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:6000,encoding:'utf8',stdio:['ignore','pipe','ignore']}))
 }catch{return {}}
}
export function getProvider(){
 const {TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:token,TWILIO_VERIFY_SERVICE_SID:service}=config()
 if(!/^AC[a-f0-9]{32}$/i.test(account||'')||!token||!/^VA[a-f0-9]{32}$/i.test(service||''))return null
 const request=async(path,data)=>{
  const res=await fetch('https://verify.twilio.com/v2/Services/'+service+'/'+path,{
   method:'POST',headers:{Authorization:'Basic '+Buffer.from(account+':'+token).toString('base64')},
   body:new URLSearchParams(data),redirect:'error',signal:AbortSignal.timeout(12000)})
  if(path==='VerificationCheck'&&[400,404].includes(res.status))return {}
  if(!res.ok)throw Error('provider')
  return res.json()
 }
 return {
  async send(to){
   const x=await request('Verifications',{To:to,Channel:'sms'})
   if(x.status!=='pending'||x.to!==to||!/^VE[a-f0-9]{32}$/i.test(x.sid))throw Error('provider')
   return x.sid
  },
  async verify(sid,to,code){
   const x=await request('VerificationCheck',{VerificationSid:sid,Code:code})
   return x.status==='approved'&&x.to===to&&x.sid===sid&&x.service_sid===service
  }
 }
}

export function createSMS(db,provider=null){
 db.exec('CREATE TABLE IF NOT EXISTS sms_limits (number_hash TEXT,created INTEGER);CREATE INDEX IF NOT EXISTS sms_time ON sms_limits(created)')
 const latest=new Map()
 const active=(state,phone,purpose,id)=>{
  const c=state.sms
  return c&&c.id===id&&c.phone===phone&&c.purpose===purpose&&latest.get(phone)===c&&c.expires>Date.now()&&c.left>0&&!c.used
 }
 async function start(state,body){
  const purpose=body.purpose
  if(!['signup','reset','complete'].includes(purpose)||purpose==='complete'&&!state.sub)return fail('invalid')
  const {phone,issues}=rules(body,purpose)
  if(issues.shPhone)return fail('phone')
  if(!provider)provider=getProvider()
  if(!provider)return fail('smsSetup',503)
  if(state.sms?.busy)return fail('busy',429)
  const now=Date.now(),hash=digest(phone)
  db.prepare('DELETE FROM sms_limits WHERE created<=?').run(now-3600000)
  const stats=db.prepare('SELECT MAX(created) AS last,COUNT(*) AS n FROM sms_limits WHERE number_hash=?').get(hash)
  const wait=Math.ceil((stats.last+60000-now)/1000)
  if(wait>0)return {...fail('cooldown',429),wait}
  if(stats.n>=5||db.prepare('SELECT COUNT(*) AS n FROM sms_limits').get().n>=20)return fail('smsLimit',429)
  const row=db.prepare('SELECT id,salt FROM users WHERE phone=? AND sub IS NULL').get(phone)
  if(purpose==='signup'&&row)return fail('exists',409)
  db.prepare('INSERT INTO sms_limits VALUES(?,?)').run(hash,now)
  for(const [p,c] of latest)if(c.expires<=now)latest.delete(p)
  const c={id:randomUUID(),phone,purpose,to:'+95'+phone.slice(1),expires:now+300000,left:5,busy:true}
  if(purpose==='reset')c.originalSalt=row?.salt
  state.sms=c;latest.set(phone,c)
  try{
   if(purpose!=='reset'||row)c.sid=await provider.send(c.to,purpose)
   if(latest.get(phone)!==c)return fail('otpExpired')
   return {challenge:c.id,wait:60,expires:300}
  }catch{c.used=true;return fail('smsFail',502)}
  finally{c.busy=false}
 }
 async function check(state,body){
  const {phone}=rules(body,body.purpose)
  if(!active(state,phone,body.purpose,body.challenge))return fail('otpExpired')
  const c=state.sms
  if(c.busy)return fail('busy',429)
  const otp=String(body.otp||'').trim().replace(/[၀-၉]/g,x=>x.charCodeAt(0)-4160)
  if(!/^\d{6}$/.test(otp))return fail('otpInvalid')
  c.busy=true
  try{
   const ok=c.sid&&await provider.verify(c.sid,c.to,otp)
   if(!active(state,phone,body.purpose,body.challenge))return fail('otpExpired')
   if(!ok){c.left--;return fail(c.left?'otpInvalid':'otpExpired')}
   c.used=true
   return {verified:true,originalSalt:c.originalSalt}
  }catch{return fail('smsFail',502)}
  finally{c.busy=false}
 }
 return {start,check,ready:!!provider}
}
