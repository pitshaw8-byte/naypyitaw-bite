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
await d.evaluate(()=>transition('accept'));await poll(p)
const open=page=>page.locator('.chatOpen').click()
await open(p)
await p.fill('#chatText','လာကြိုပါ <b>test</b>')
await p.click('#chatSend')
await d.waitForFunction(()=>document.querySelector('#chatBadge')?.textContent==='1')
await open(d)
await d.waitForSelector('#chatLog article')
assert.equal(await d.locator('#chatLog article b').count(),0)
await d.locator('.chatReplies button').first().click()
await d.press('#chatText','Enter')
await p.waitForFunction(()=>document.querySelectorAll('#chatLog article').length===2)
await p.waitForFunction(()=>document.querySelector('.mine small').textContent.includes('ဖတ်ပြီး'))
await p.locator('#modal').screenshot({path:'work/p12-edge.png'})
await api('dn',{id:t.id,action:'arrive',phase:2})
await poll(p);await poll(d)
assert.equal(await p.locator('#chatLog article').count(),2)
await api('pn',{id:t.id,action:'cancel',phase:4})
await poll(p);await poll(d)
for(const page of [p,d])assert.equal(await page.locator('#chatLog,.chatOpen').count(),0)
assert.deepEqual(errors,[])
dispatch.stop();db.close()
console.log('PASS Edge two isolated clients, unread badge, text safety, instant reply, read receipt, phase change and cancellation')
}finally{await browser.close()}
})()
