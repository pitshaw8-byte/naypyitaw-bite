const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
const ctx=await browser.newContext({viewport:{width:378,height:840},timezoneId:'America/New_York'})
const p=await ctx.newPage();p.setDefaultTimeout(5000)
p.on('pageerror',e=>console.error(e.message))
await p.goto('http://localhost:43127/',{waitUntil:'domcontentloaded'})
await p.waitForTimeout(2600)
const db=new (require('node:sqlite').DatabaseSync)(':memory:')
require('../outputs/SHWE-Local/profile.mjs').profiles(db)
const dispatch=require('../outputs/SHWE-Local/dispatch.mjs').createDispatch(db,id=>id==='pn'?'09000012345':'09000054321')
const user={v:0,name:'Test',plate:'TEST01',brand:'Honda',color:'blue',loc:{x:11500,y:338800}}
db.prepare('INSERT INTO profiles VALUES(?,?,?)').run('pn','user',JSON.stringify(user))
await p.exposeFunction('testRide',async b=>{
 if(b.action==='profile')return {profile:user}
 let res;await dispatch((status,value)=>{assert.equal(status,200,JSON.stringify(value).slice(0,80));res=value},{id:'pn'},b)
 return res
})
await p.context().grantPermissions(['geolocation'])
await p.context().setGeolocation({latitude:16.7746,longitude:96.1588,accuracy:8})
await p.evaluate(async()=>{
 api=(path,b)=>path==='push'?Promise.resolve({key:'test'}):testRide(path==='profile'?{action:'profile'}:b)
 loginPhone='09000012345';authMember={id:'pn'}
 await prLogin('user','memberpn','Test',loginPhone)
})
const act=a=>p.locator('[data-do="'+a+'"]').first().click()
const origin='http://localhost:43127'
await p.context().grantPermissions(['notifications','geolocation'],{origin})
const ctrl=await p.context().newPage()
await ctrl.goto(origin+'/health')
const cdp=await ctrl.context().newCDPSession(ctrl)
let id
cdp.on('ServiceWorker.workerRegistrationUpdated',e=>{for(const r of e.registrations)if(r.scopeURL===origin+'/')id=r.registrationId})
await cdp.send('ServiceWorker.enable')
await act('inboxOpen');await act('pushSettings')
await p.waitForSelector('#pnchat')
assert.equal(await p.isChecked('#pnsupport'),false)
assert.equal(await p.isChecked('#pnbooking'),true)
assert.equal(await p.locator('#pnnearby').count(),0)
await p.locator('#modal').screenshot({path:'work/p13-ui.png'})
await act('close')
await p.close()
await ctrl.waitForTimeout(400)
assert.ok(id)
await cdp.send('ServiceWorker.deliverPushMessage',{origin,registrationId:id,data:JSON.stringify({type:'chat',role:'user',until:Date.now()+60000})})
await ctrl.waitForTimeout(700)
const result=await ctrl.evaluate(async()=>{
 const reg=await navigator.serviceWorker.ready
 const notes=await reg.getNotifications()
 const summary=notes.map(n=>({title:n.title,tag:n.tag,body:n.body}))
 for(const n of notes)n.close()
 return summary
})
console.log(result)
assert.equal(result[0]?.tag,'shwe-user-chat')
await cdp.send('ServiceWorker.deliverPushMessage',{origin,registrationId:id,data:JSON.stringify({type:'supportReply',role:'owner',until:Date.now()+60000})})
await ctrl.waitForTimeout(700)
const support=await ctrl.evaluate(async()=>{
 const notes=await (await navigator.serviceWorker.ready).getNotifications()
 const n=notes.find(x=>x.tag==='shwe-owner-support')
 const item=n&&{body:n.body,data:n.data}
 for(const note of notes)note.close()
 return item
})
assert.ok(support.body.includes('Support Center'))
assert.deepEqual(support.data,{role:'owner',type:'supportReply'})
console.log('PASS Edge actual worker background display with simulated push event and app tab closed')
dispatch.stop();db.close()
}finally{await browser.close()}
})()
