import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {profiles} from '../outputs/SHWE-Local/profile.mjs'
import {createDispatch} from '../outputs/SHWE-Local/dispatch.mjs'
import {adminService} from '../outputs/SHWE-Local/admin.mjs'
import {createHash} from 'node:crypto'
const db=new DatabaseSync(':memory:')
profiles(db)
db.exec('CREATE TABLE users(id TEXT,phone TEXT);CREATE TABLE rides(id TEXT PRIMARY KEY,rider TEXT,driver TEXT,phase INTEGER,details TEXT)')
const a={x:11500,y:338800},b={x:12000,y:338950}
for(const [uid,role] of [['p','user'],['d','owner'],['other','user']]){
 db.prepare('INSERT INTO users VALUES(?,?)').run(uid,'09000012345')
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({v:0,plate:'TEST',name:'Test'+uid}))
}
const trip={id:'test',user:'p',owner:'d',phase:3,v:0,a,b,pin:'secret',cost:3000,rate:10,geometry:'??',driver:{plate:'TEST',name:'Driver',brand:'Honda',color:'Blue',phone:'secret'}}
db.prepare('INSERT INTO rides VALUES(?,?,?,?,?)').run('test','p','d',3,JSON.stringify(trip))
const dispatch=createDispatch(db),center=dispatch.safety
db.prepare('INSERT INTO approved VALUES(?,?,?)').run('d','TEST',0)
async function call(uid,body,status=200){
 let response
 await dispatch((c,r)=>{assert.equal(c,status,JSON.stringify(r).slice(0,80));response=r},{id:uid},{uid,role:uid==='d'?'owner':'user',id:'test',action:'safety',...body})
 return response
}
db.exec("ALTER TABLE users ADD COLUMN sub TEXT; ALTER TABLE users ADD COLUMN name TEXT; UPDATE users SET name=id")
const admin=adminService(db,dispatch)
db.exec("INSERT INTO admin_team VALUES('operator','Admin')")
let tag,cookie=''
function request(action,body={},status=200){
 let response
 admin({headers:{cookie}},{setHeader(_,s){cookie=s.split(';')[0]}},(c,r)=>{assert.equal(c,status);response=r},{tag,action,reason:'verified',...body},{id:'operator',sid:'session',until:Date.now()+60000})
 tag=response.tag||tag
 return response
}
request('alerts',{},401)
request('view')
await call('other',{op:'start'},409)
await call('other',{op:'start',uid:'p'},403)
await call('p',{action:'poll',passenger:a,shareRide:'test',time:Date.now(),accuracy:9})
await call('d',{action:'poll',online:true,loc:b,time:Date.now()})
const rider=(await call('p',{op:'start'})).link.token
const driver=(await call('d',{op:'start'})).link.token
assert.equal(center.read(rider).fix.x,a.x)
assert.equal(center.read(driver).fix.x,b.x)
assert.doesNotMatch(JSON.stringify(center.read(rider)),/secret|09000012345|phone|pin|cost|license|identity|emergency|contact/)
assert.equal(center.read('missing'),null)
assert.deepEqual(center.read(rider).driver,{name:'Driver',plate:'TEST',brand:'Honda',color:'Blue'})
assert.equal(center.read(rider).vehicle.x,b.x)
assert.equal(center.read(driver).vehicle.x,b.x)
await call('d',{action:'poll',online:true,loc:{x:b.x+20,y:b.y+2},time:Date.now()})
assert.equal(center.read(rider).vehicle.x,b.x+20)
assert.equal(center.read(rider).fix.x,a.x)
const now=Date.now
Date.now=()=>now()+61000
assert.equal(center.read(driver).fix,null);assert.equal(center.read(rider).vehicle,null)
Date.now=now
await call('p',{action:'pauseGPS'})
assert.equal(center.read(rider).fix,null)
await call('p',{op:'stop'})
assert.equal(center.read(rider),null)
assert.ok(center.read(driver))
const first=(await call('p',{op:'help',point:a,time:Date.now()})).alert
assert.equal((await call('p',{op:'help'})).alert.id,first.id)
const second=(await call('d',{op:'help'})).alert
assert.equal(request('alerts').alerts.length,2)
assert.equal(request('alerts').alerts.find(x=>x.id===first.id).point.x,a.x)
await call('other',{op:'safe',alertId:first.id},409)
request('ack',{id:first.id})
assert.equal((await call('p',{op:'status'})).alert.status,'ack')
request('resolve',{id:first.id})
assert.equal((await call('p',{op:'status'})).alert.status,'closed')
await call('d',{op:'safe',alertId:second.id})
assert.equal(request('alerts').alerts.length,0)
const code=(await call('p',{op:'start'})).link.token
Date.now=()=>now()+14400001
assert.equal(center.read(code),null)
Date.now=now
const newCode=(await call('d',{op:'start'})).link.token
assert.equal(center.read(driver),null)
assert.ok(dispatch.cancelOffer('test',3,'test'))
assert.equal(center.read(newCode),null)
assert.ok(!db.prepare('SELECT details FROM rides').get().details.includes(newCode))
console.log('PASS SOS for both roles, deduplication, admin acknowledgement, closure, limited payload, stale GPS, pause, revocation, expiry and cancellation')

