import {adminService} from '../outputs/SHWE-Local/admin.mjs'
import {profiles} from '../outputs/SHWE-Local/profile.mjs'
import {createDispatch} from '../outputs/SHWE-Local/dispatch.mjs'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const db=new DatabaseSync(':memory:')
profiles(db)
db.exec("CREATE TABLE users(id TEXT,phone TEXT);INSERT INTO users VALUES('a','09876543210'),('b','09876543211');CREATE TABLE rides(id TEXT PRIMARY KEY,rider TEXT,driver TEXT,phase INTEGER,details TEXT)")
for(const [id,role] of [['a','owner'],['b','user']])db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(id,role,JSON.stringify({name:id,plate:'AAA',v:0,identity:'secret'}))
for(const phase of [2,5,6])db.prepare('INSERT INTO rides VALUES(?,?,?,?,?)').run('r'+phase,'b','a',phase,JSON.stringify({id:'r'+phase,phase,user:'b',owner:'a',cost:3500,rate:10,pin:'secret',phone:'secret',date:Date.now()}))
db.exec("ALTER TABLE users ADD COLUMN sub TEXT; ALTER TABLE users ADD COLUMN name TEXT; UPDATE users SET name=id")
const d=createDispatch(db),admin=adminService(db,d)
let cookie='',tag,member={id:'b',sid:'first'}
function api(action,body={},status=200){
 let result
 admin({headers:{cookie}},{setHeader(_,v){cookie=v.split(';')[0]}},(code,data)=>{assert.equal(code,status,action+JSON.stringify(data.error));result=data},{action,tag,reason:'test',...body},member)
 if(result.tag)tag=result.tag
 return result
}
api('view',{},401)
api('login',{code:'bad'},403)
const access=(uid='b')=>api('profileAccess',{uid}).admin
assert.equal(access(),false)
const demo=api('demo')
assert.equal(access(),false)
assert.equal(demo.rides.length,24)
api('approve',{id:'demo2',v:0,plate:'DEMO-2'},409)
api('approve',{id:'demo2',v:2,plate:'DEMO-2'})
api('revoke',{id:'demo2',v:2,plate:'DEMO-2'})
assert.deepEqual(api('rate',{id:2,rate:12,old:10}).rates,[10,10,12])
api('rate',{id:0,rate:15,old:10})
assert.equal(db.prepare('SELECT rate FROM commission WHERE vehicle=0').get().rate,10)
api('logout')
db.exec("INSERT INTO admin_team VALUES('b','Admin')")
member.until=Date.now()+60000
tag=undefined
const data=api('view')
assert.equal(data.demo,false)
assert.equal(access(),true)
assert.equal(access('a'),false)
assert.ok(!/secret|09876543210/.test(JSON.stringify(data)))
api('login',{code:'test'},403)
api('pause',{id:'b',tag:'wrong'},401)
api('pause',{id:'b'})
await d((c,b)=>assert.equal(b.error,'paused'),{id:'b'},{role:'user',uid:'b',action:'book'})
api('resume',{id:'b'})
api('cancel',{phase:2,id:'r2'})
api('cancel',{phase:5,id:'r5'},409)
api('approve',{id:'a',v:0,plate:'AAA'},409)
api('rate',{id:0,old:10,rate:101},409)
api('rate',{id:0,old:10,rate:14})
api('rate',{id:0,old:10,rate:19},409)
await d((c,b)=>assert.equal(c,200),{id:'a'},{role:'owner',uid:'a',action:'finish',id:'r5',phase:5})
const final=api('approve',{id:'a',v:0,plate:'AAA'})
assert.ok(final.people.find(p=>p.id==='a').ready)
assert.equal(final.rides.find(t=>t.id==='r5').fee,350)
assert.equal(final.rides.find(t=>t.id==='r2').phase,7)
assert.deepEqual(final.rates,[14,10,10])
assert.equal(final.log.length,5)
member={id:'a',sid:'second'}
assert.equal(access('a'),false)
api('view',{},401)
api('logout');api('view',{},401)
db.exec('DELETE FROM admin_team')
tag=undefined
member={id:'b',sid:'google-session',subject:'verified',until:Date.now()+60000}
db.prepare('INSERT INTO google_admins VALUES(?,?)').run('b','verified')
assert.equal(access(),true)
assert.equal(api('view').demo,false)
db.exec('DELETE FROM google_admins')
api('view',{},401)
assert.equal(access(),false)
db.prepare('INSERT INTO google_admins VALUES(?,?)').run('b','verified')
member.subject='other'
assert.equal(access(),false)
api('view',{subject:'verified',admin:true},401)
member.id='a';member.subject='verified'
assert.equal(access('a'),false)
api('view',{},401)
console.log('PASS Google admin profile, view, revocation, subject and account isolation')
console.log('PASS isolated admin, retired code rejected, redaction, driver approval, passenger pause, safe cancel, locked trip rate, audit')
