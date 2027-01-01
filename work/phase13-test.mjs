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
let dispatch
function setup(uid,role,v=0){
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({name:uid,v,plate:uid,brand:'Test',color:'blue'}))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,uid,v)
}
async function api(uid,b={},expected=200){
 let out
 await dispatch((code,value)=>{assert.equal(code,expected,uid+' '+JSON.stringify(value).slice(0,150));out=value},{id:uid},{role:uid.startsWith('d')?'owner':'user',uid,...b})
 return out
}
import {pushService} from '../outputs/SHWE-Local/push/service.mjs'
import {generateRequestDetails,generateVAPIDKeys} from 'web-push'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'shwe-push-'))
let delivered=[],failure=false
const fake=async(sub,payload,options)=>{
 const req=generateRequestDetails(sub,payload,options)
 assert.ok(req.headers.Authorization&&req.body.length)
 if(failure)throw Object.assign(Error(),{statusCode:410})
 delivered.push([sub.endpoint.split('/').pop(),JSON.parse(payload)])
}
const svc=pushService(db,dir,'http://localhost:43127',fake)
dispatch=createDispatch(db,()=>null,svc)
const pn=async(uid,b,expected=200)=>{
 let result
 await svc.handle((status,obj)=>{assert.equal(status,expected);result=obj},{id:uid,until:Date.now()+600000},'session-'+uid,{uid,role:uid.startsWith('d')?'owner':'user',...b})
 return result
}
const sub=uid=>({endpoint:'https://fcm.googleapis.com/fcm/send/'+uid,keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}})
const events=()=>delivered.map(([uid,p])=>uid+':'+p.type)
const real=Date.now
let now=real();Date.now=()=>now
try{
for(const v of [0,1,2]){
 const r='r'+v,d='d'+v,a=pos(16.7746,96.1588),b=pos(16.798,96.149)
 setup(r,'user');setup(d,'owner',v)
 db.prepare("UPDATE profiles SET details=json_set(details,'$.loc',json(?)) WHERE uid=?").run(JSON.stringify(a),d)
 const {key}=await pn(r,{op:'status'})
 const prefs={op:'on',key,booking:true,chat:true,trip:true,nearby:true}
 await pn(d,{...prefs,subscription:{...sub(d),endpoint:'https://example.org/bad'}},400)
 await pn(d,{...prefs,subscription:sub(d)});await pn(r,{...prefs,subscription:sub(r)})
 await pn(r,{uid:d,op:'status'},403)
 await pn(r,{op:'test'})
 assert.ok(events().includes(r+':test'))
 const book=async()=>{
  const q=await api(r,{action:'quote',a,b,v})
  return (await api(r,{action:'book',confirmed:true,quoteId:q.quoteId})).trips[0]
 }
 const t=await book(),id=t.id
 assert.equal(t.phase,0);assert.ok(events().includes(d+':nearby'))
 await api(d,{online:true,loc:a,time:now})
 now+=6000
 for(let i=0;i<100;i++){
  if((await api(r)).trips[0].phase===1)break
  await new Promise(res=>setTimeout(res,20))
 }
 assert.ok(events().includes(d+':offer'))
 await api(d,{action:'accept',phase:1,id})
 const {epoch}=await api(r,{action:'chat',op:'read',id})
 for(const user of [r,d,d])await api(user,{id,epoch,action:'chat',op:'send',key:'message_key_01',text:'Private content'})
 for(const [phase,action] of [[2,'arrive'],[4,'begin'],[5,'finish']])await api(d,{id,phase,action,pin:t.pin})
 for(const event of [r+':chat',d+':chat',r+':accepted',r+':arrived',r+':started',r+':finished',d+':started',d+':finished'])assert.equal(events().filter(x=>x===event).length,1,event)
 assert.ok(delivered.every(([,p])=>Object.keys(p).sort().join()==='role,type,until'))
 const second=await book()
 await api(d,{action:'accept',phase:1,id:second.id})
 await api(r,{id:second.id,action:'cancel',phase:2})
 assert.ok(events().includes(d+':cancelled'))
 await pn(r,{...prefs,chat:false,subscription:sub(r)})
 delivered=[]
 svc.send(r,'user','chat');assert.equal(delivered.length,0)
 failure=true;svc.send(d,'owner','offer');await new Promise(res=>setImmediate(res));failure=false
 assert.equal((await pn(d,{op:'status'})).prefs,undefined)
 svc.revoke('session-'+r);svc.send(r,'user','accepted');assert.equal(delivered.length,0)
 console.log('PASS',v,'real Web Push encryption, mock delivery, foreground GPS requirement, booking, chat, status, cancellation, privacy, logout and stale endpoint')
}
}finally{Date.now=real;dispatch.stop();db.close();unlinkSync(join(dir,'push-vapid.json'));rmdirSync(dir)}
