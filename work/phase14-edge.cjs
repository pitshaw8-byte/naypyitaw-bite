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
const dispatch=require('../outputs/SHWE-Local/dispatch.mjs').createDispatch(db,id=>id==='pn'?'09000012345':'09000054321')
const user={v:0,name:'Test',plate:'TEST01',brand:'Honda',color:'blue',loc:{x:11500,y:338800}}
const errors=[]
const d=await browser.newPage({viewport:{width:378,height:840}})
const api=async(uid,b={})=>{
 let res;await dispatch((status,value)=>{res={status,value}},{id:uid},{uid,role:uid==='pn'?'user':'owner',...b})
 return res
}
async function init(page,uid,role){
 page.setDefaultTimeout(6500);page.on('pageerror',e=>errors.push(e.message))
 if(page===d){await page.goto('http://localhost:43127/',{waitUntil:'domcontentloaded'});await page.waitForTimeout(2600)}
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify(user))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,user.plate,0)
 await page.exposeFunction('testRide',async b=>b.action==='profile'?{status:200,value:{profile:user}}:api(uid,b))
 await page.context().grantPermissions(['geolocation'])
 await page.evaluate(async({uid,role})=>{
  api=async(path,b)=>{const {status,value}=await testRide(path==='profile'?{action:'profile'}:b);if(status!==200)throw Object.assign(Error(),{code:value.error});return value}
  loginPhone='09000012345';authMember={id:uid}
  await prLogin(role,'member'+uid,'Test',loginPhone)
 },{uid,role})
 // Send a fresh fix after sign-in starts the zero-cache location watch.
 await page.waitForFunction(()=>gpsId!==null)
 await page.context().setGeolocation({latitude:16.7746,longitude:96.1588,accuracy:8})
 await page.waitForFunction(()=>gpsPoint()!=null)
}
await Promise.all([init(p,'pn','user'),init(d,'dn','owner')])
await d.evaluate(()=>handle('online:memberdn'))
await d.waitForFunction(()=>myOwner().online&&!dispatchWriting)
const a=await p.evaluate(()=>gpsPoint())
const q=(await api('pn',{action:'quote',a,b:user.loc,v:0})).value
const t=(await api('pn',{action:'book',quoteId:q.quoteId,confirmed:true})).value.trips[0]
const poll=page=>page.evaluate(()=>dispatchRequest())
await poll(d);await poll(p)
assert.equal(await p.locator('.chatOpen').count(),0)
const openBox=page=>page.locator('[data-do="inboxOpen"]').first().click()
const closeBox=page=>page.locator('#modal [data-do="close"]').first().click()
await openBox(d)
await d.waitForSelector('.ncRow')
assert.equal(await d.locator('.ncRow.fresh').count(),1)
await d.click('[data-do="inboxAll"]')
await d.waitForFunction(()=>document.querySelector('.ncRow:not(.fresh)'))
await closeBox(d);await d.evaluate(()=>transition('accept'));await poll(p)
const {id}=t
const {epoch}=(await api('dn',{action:'chat',id,op:'read'})).value
await api('dn',{action:'chat',id,op:'send',epoch,text:'private text',key:'one_message_key'})
await poll(p)
await openBox(p)
await p.waitForSelector('.ncRow')
assert.equal(await p.locator('.ncRow.fresh').count(),2)
await p.locator('.ncMain').first().click()
await p.waitForSelector('.ncDetail')
await p.click('.ncDetail .soft')
await p.waitForSelector('.ncRow')
assert.equal(await p.locator('.ncRow.fresh').count(),2)
await p.locator('.ncMark').last().click()
await p.waitForFunction(()=>document.querySelectorAll('.ncRow.fresh').length===1)
await p.click('[data-do="inboxFilter:read"]')
assert.equal(await p.locator('.ncRow').count(),1)
await p.click('[data-do="inboxFilter:unread"]')
assert.equal(await p.locator('.ncRow').count(),1)
await p.click('[data-do="inboxFilter:all"]')
await closeBox(p)
await api('dn',{action:'arrive',id,phase:2})
await api('dn',{action:'begin',id,phase:4,pin:t.pin})
await api('dn',{action:'finish',id,phase:5})
await poll(p)
await p.evaluate(()=>navigate('rideChoice'))
await openBox(p)
await p.waitForSelector('.ncRow')
await p.locator('#modal').screenshot({path:'work/phase14-preview.png'})
await p.click('[data-do="inboxAll"]')
await p.waitForFunction(()=>document.querySelectorAll('.ncRow.fresh').length===0)
await p.locator('.ncMain').first().click()
await p.click('[data-do^="inboxGo:"]')
assert.equal(await p.evaluate(()=>screenName),'receipt')
assert.deepEqual(errors,[])
console.log('PASS Edge two accounts, filter, toggle, details, receipt and bulk actions')
dispatch.stop();db.close()
}finally{await browser.close()}
})()
