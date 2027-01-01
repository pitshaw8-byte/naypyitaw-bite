const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
const p=await browser.newPage({viewport:{width:378,height:840},timezoneId:'America/New_York'})
p.setDefaultTimeout(3500)
p.on('pageerror',e=>console.error(e.message))
await p.goto('http://localhost:43127/',{waitUntil:'domcontentloaded'})
await p.waitForTimeout(2600)
const db=new (require('node:sqlite').DatabaseSync)(':memory:')
require('../outputs/SHWE-Local/profile.mjs').profiles(db)
const dispatch=require('../outputs/SHWE-Local/dispatch.mjs').createDispatch(db)
const user={v:0,name:'Test'}
db.prepare('INSERT INTO profiles VALUES(?,?,?)').run('pn','user',JSON.stringify(user))
await p.exposeFunction('testRide',async b=>{
 if(b.action==='profile')return {profile:user}
 let res;await dispatch((status,value)=>{assert.equal(status,200,JSON.stringify(value).slice(0,80));res=value},{id:'pn'},b)
 return res
})
await p.context().grantPermissions(['geolocation'])
await p.context().setGeolocation({latitude:16.7746,longitude:96.1588,accuracy:8})
await p.evaluate(async()=>{
 api=(path,b)=>testRide(path==='profile'?{action:'profile'}:b)
 loginPhone='09000012345';authMember={id:'pn'}
 await prLogin('user','memberpn','Test',loginPhone)
})
const act=a=>p.locator('[data-do="'+a+'"]').first().click()
for(const v of [0,1]){
 await act('planList');await act('planNew');await act('planVehicle:'+v)
 await p.waitForFunction(()=>aPin&&!dispatchWriting)
 await p.evaluate(()=>pickMap({x:12000,y:338950}))
 await act('planForm')
 assert.ok(await p.locator('#planDate').inputValue())
 assert.ok(await p.locator('#planTime').inputValue())
 assert.ok(await p.locator('.planTime').evaluate(e=>e.scrollWidth<=e.clientWidth))
 await p.locator('#modal').screenshot({path:'work/p9-ui.png'});await act('planConfirm')
 await p.waitForSelector('[data-do="planEdit:0"]')
 const first=db.prepare('SELECT * FROM schedules').get()
 assert.equal(JSON.parse(first.details).v,v)
 assert.equal(db.prepare('SELECT count(*) AS n FROM rides').get().n,0)
 await act('planEdit:0')
 const stamp=await p.evaluate(at=>planStamp(at+3600000),first.at)
 await p.fill('#planDate',stamp.slice(0,10));await p.fill('#planTime',stamp.slice(11))
 await act('planUpdate:0')
 await act('planCancel:0')
 assert.equal(db.prepare('SELECT at FROM schedules').get().at,first.at+3600000)
 await act('planDelete:0')
 await p.waitForSelector('[data-do="planNew"]')
 assert.equal(db.prepare('SELECT count(*) AS n FROM schedules').get().n,0)
 await act('close')
 console.log('PASS Edge scheduling, date/time edit, cancellation, vehicle',v)
}
dispatch.stop();db.close()
}finally{await browser.close()}
})()
