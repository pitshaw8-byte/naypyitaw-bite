import {readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {scryptSync} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright')
const src=new URL('../outputs/SHWE-Local/server.mjs',import.meta.url)
const temp=new URL('./test-help-'+process.pid+'.mjs',src)
const code=readFileSync(src,'utf8').split('server.listen(')[0].replace("join(dir,'profiles.sqlite')","':memory:'").replaceAll('43127','43217').replace('return res.end(page.replace(', "return res.end(page.replaceAll('43127','43217').replace(")
assert.ok(code.includes("new DatabaseSync(':memory:')"))
writeFileSync(temp,code+'export {db,server,dispatch}',{flag:'wx'})
try{
const {db,server,dispatch}=await import(temp)
const browser=await chromium.launch({channel:'msedge'})
try{
server.listen(43217,'127.0.0.1')
await once(server,'listening')
const base='http://localhost:43217'
const errors=[]
async function page(id,phone){
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id,null,phone,'Test','salt',scryptSync('sample1','salt',64))
 const p=await browser.newPage({viewport:{width:378,height:840}})
 p.setDefaultTimeout(4800)
 p.on('pageerror',e=>errors.push(e.message))
 const post=async(path,params,status=200)=>{
  const r=await p.request.post(base+path,{headers:{origin:base},data:params})
  assert.equal(r.status(),status,path+' '+params.op+' '+r.status())
  return r.json()
 }
 await post('/auth/start',{})
 await post('/auth/login',{phone,password:'sample1'})
 return {p,post}
}
const {p,post}=await page('test','09000000321')
const {p:a,post:admin}=await page('operator','09000000111')
db.exec("INSERT INTO admin_team VALUES('operator','Admin')")
const profile={v:0,name:'Test',plate:'TEST01',brand:'Honda',color:'blue',loc:{x:11500,y:338800}}
for(const role of ['user','owner'])db.prepare('INSERT INTO profiles VALUES(?,?,?)').run('test',role,JSON.stringify(profile))
const help=(b,s)=>post('/auth/support',{uid:'test',role:'user',...b},s)
const body={op:'create',topic:'fare',nonce:crypto.randomUUID(),body:'Test case'}
await help({...body,ride:'unknown'},404)
await help({...body,uid:'operator'},403)
const {ticket:t}=await help(body)
assert.equal((await help(body)).ticket.ref,t.ref)
await help({op:'view',ref:t.ref,role:'owner'},404)
await admin('/auth/support',{uid:'operator',role:'user',op:'view',ref:t.ref},403)
await help({op:'resolve',ref:t.ref,version:1})
await help({op:'reply',ref:t.ref,version:2,body:'x',nonce:crypto.randomUUID()},409)
await p.goto(base,{waitUntil:'domcontentloaded'})
await p.waitForTimeout(2700)
const click=(pg,cmd)=>pg.locator('[data-help="'+cmd+'"]').click()
async function profileView(role){
 await p.evaluate(async role=>{authMember={id:'test'};loginPhone='09000000321';await prLogin(role,'membertest','Test',loginPhone);handle('settings')},role)
 await p.locator('[data-do=helpOpen]').click()
}
await profileView('user')
await click(p,'new')
await p.locator('#helpDesk textarea').fill('<img src=x onerror=alert(1)> မေးခွန်း')
await click(p,'send')
await p.locator('#helpDesk article').waitFor()
assert.equal(await p.locator('#helpDesk img').count(),0)
const ref=(await help({op:'list'})).items[0].ref
await a.goto(base+'/admin')
await a.locator('[data-act=support]').click()
await click(a,ref)
await a.locator('#helpDesk textarea').fill('စာပြန်ပါပြီ')
await click(a,'send')
await a.locator('#helpDesk article').nth(1).waitFor()
assert.equal((await help({op:'count'})).count,1)
await click(p,'refresh')
await p.locator('#helpDesk article').nth(1).waitFor()
assert.equal((await help({op:'count'})).count,0)
await p.evaluate(()=>{document.querySelector('dialog[open]').close();inboxAction('inboxOpen')})
await p.locator('[data-do="inboxFilter:support"]').click()
await p.locator('[data-do^="inboxItem:"]').click()
await p.waitForFunction(()=>!inboxView.busy)
await p.locator('[data-do^="inboxHelp:"]').click()
await p.locator('#helpDesk article').nth(1).waitFor()
assert.ok((await p.locator('#helpDesk').innerText()).includes('စာပြန်ပါပြီ'))
await click(p,'resolve')
await click(p,'reopen')
await p.locator('#helpDesk textarea').waitFor()
assert.ok(await p.locator('#helpDesk').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
await p.evaluate(()=>document.querySelector('dialog[open]').close())
await profileView('owner')
await click(p,'new')
await p.locator('#helpDesk textarea').fill('Owner test')
await click(p,'send')
await p.locator('#helpDesk article').waitFor()
assert.equal((await help({op:'list',role:'owner'})).items.length,1)
assert.equal((await help({op:'list'})).items.length,1)
const tag=await a.evaluate(()=>data.tag)
db.exec("UPDATE admin_team SET role='Editor' WHERE uid='operator'")
await admin('/admin/api',{action:'support',op:'list',tag},401)
const editor=await admin('/admin/api',{action:'view'})
await admin('/admin/api',{action:'support',op:'list',tag:editor.tag},403)
const ride={id:'R15',user:'test',owner:'operator',phase:6,date:Date.now(),v:0,cost:1500,fee:150,m:1200}
db.prepare('INSERT INTO rides VALUES(?,?,?,?,?)').run(ride.id,ride.user,ride.owner,ride.phase,JSON.stringify(ride))
await help({...body,role:'owner',ride:ride.id,nonce:crypto.randomUUID()},404)
const linked=await help({...body,ride:ride.id,nonce:crypto.randomUUID()})
assert.equal(linked.ticket.ride,ride.id)
assert.equal(linked.ticket.uid,undefined)
assert.equal((await help({op:'list'})).items[0].body,undefined)
await help({...body,body:'  ',nonce:crypto.randomUUID()},400)
await help({...body,body:'x'.repeat(1001),nonce:crypto.randomUUID()},400)
await help({op:'resolve',ref:linked.ticket.ref,version:0},409)
assert.deepEqual(errors,[])
console.log('PASS Support Center User, Owner, Admin, isolation, replies, deduplication, resolve/reopen, role revocation')
}finally{await browser.close();server.close();dispatch.stop();db.close()}
}finally{unlinkSync(temp)}
