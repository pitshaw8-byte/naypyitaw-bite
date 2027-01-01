import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,unlinkSync,rmdirSync,readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {profiles} from '../outputs/SHWE-Local/profile.mjs'
import {createDispatch} from '../outputs/SHWE-Local/dispatch.mjs'
import {supportCenter} from '../outputs/SHWE-Local/support.mjs'
import {pushService} from '../outputs/SHWE-Local/push/service.mjs'
import {generateVAPIDKeys,generateRequestDetails} from 'web-push'
const db=new DatabaseSync(':memory:')
profiles(db)
const dir=mkdtempSync(join(tmpdir(),'shwe-alerts-'))
const sent=[]
const push=pushService(db,dir,'http://localhost:43127',async(sub,payload,opts)=>{
 assert.ok(generateRequestDetails(sub,payload,opts).body.length)
 const p=JSON.parse(payload)
 assert.deepEqual(Object.keys(p).sort(),['role','type','until'])
 sent.push(p.role+':'+p.type)
})
const dispatch=createDispatch(db,()=>null,push), inbox=dispatch.inbox
const help=supportCenter(db,inbox,push)
function call(uid,b,staff=false,status=200){
 let result
 help((code,x)=>{assert.equal(code,status);result=x},uid,b,staff)
 return result
}
const tick=()=>new Promise(r=>setImmediate(r))
try{
 const events={}
 let opened,pending
 const self={addEventListener:(k,fn)=>events[k]=fn,clients:{matchAll:async()=>[],openWindow:u=>{opened=u}}}
 runInNewContext(readFileSync(new URL('../outputs/SHWE-Local/push/worker.js',import.meta.url),'utf8'),{self,URL})
 for(const role of ['user','owner']){
  events.notificationclick({notification:{close(){},data:{type:'supportResolved',role}},waitUntil:p=>pending=p})
  await pending
  assert.equal(opened,'/#push-'+role+'-support')
  for(const uid of ['me','other'])db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,'{}')
  async function prefs(enable){
   const sub={endpoint:'https://fcm.googleapis.com/fcm/send/'+role,keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}}
   const set=async b=>{
    let out
    await push.handle((s,x)=>{assert.equal(s,200);out=x},{id:'me',until:Date.now()+60000},'session',{role,uid:'me',...b})
    return out
   }
   const {key}=await set({op:'status'})
   await set({op:'on',key,subscription:sub,booking:!enable,support:enable})
  }
  await prefs(false)
  const {ticket:{ref}}=call('me',{role,op:'create',nonce:randomUUID(),topic:'fare',body:'private'})
  assert.equal(inbox.summary('me',role).unread,0)
  const staff=b=>call('staff',{ref,...b},true)
  const reply={op:'reply',version:1,body:'secret',nonce:randomUUID()}
  staff(reply);staff(reply);await tick()
  assert.deepEqual(sent,[])
  assert.equal(inbox.summary('me',role).unread,1)
  await prefs(true)
  staff({op:'resolve',version:2})
  staff({op:'reopen',version:3})
  const msg={...reply,version:4,nonce:randomUUID()}
  staff(msg);staff(msg);await tick()
  assert.deepEqual(sent.splice(0),['supportResolved','supportReopened','supportReply'].map(k=>role+':'+k))
  let items
  inbox.handle((s,x)=>items=x.items,'me',role,{op:'list'})
  assert.equal(items.length,4)
  assert.ok(!JSON.stringify(items).includes('secret')&&!JSON.stringify(items).includes(ref))
  const view={op:'view',role,notice:items[0].ref}
  call('other',view,false,404)
  if(role==='owner')call('me',{...view,role:'user'},false,404)
  assert.equal(call('me',view).ticket.ref,ref)
  assert.equal(inbox.summary('me',role).unread,4)
  call('me',{role,op:'resolve',ref,version:5})
  await tick();assert.equal(sent.length,0)
  const offline=supportCenter(db,inbox,{send(){throw Error('transport failed')}})
  offline((s,x)=>{assert.equal(s,200);assert.equal(x.ticket.status,'open')},'staff',{op:'reopen',ref,version:6},true)
  await tick()
  assert.equal(inbox.summary('me',role).unread,5)
  for(let i=0;i<200;i++)inbox.add('me',role,'chat')
  call('me',view,false,404)
  assert.equal(db.prepare('SELECT count(*) n FROM help_links').get().n,0)
 }
 console.log('PASS both roles, encrypted mock pushes, scoped links, opt-out, independent reads, duplicate retries, expiry')
}finally{dispatch.stop();db.close();unlinkSync(join(dir,'push-vapid.json'));rmdirSync(dir)}
