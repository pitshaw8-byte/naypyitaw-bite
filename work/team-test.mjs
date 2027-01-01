import {request} from 'node:http'
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {createHash,scryptSync} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const src=new URL('../outputs/SHWE-Local/server.mjs',import.meta.url)
const temp=new URL('./test-team-'+process.pid+'.mjs',src)
const code=readFileSync(src,'utf8').split('server.listen(')[0].replace("join(dir,'profiles.sqlite')","':memory:'")
assert.ok(code.includes("new DatabaseSync(':memory:')"))
writeFileSync(temp,code+'export {db,server,dispatch}',{flag:'wx'})
try{
const {db,server,dispatch}=await import(temp)
server.listen(0,'127.0.0.1')
await once(server,'listening')
try{
 const phone='09000000321'
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('test',null,phone,'Test','salt',scryptSync('start123','salt',64))
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('operator',null,'09000000111','Admin','salt',scryptSync('fixture-admin','salt',64))
 db.exec("INSERT INTO admin_team VALUES('operator','Admin')")
 function client(){
  const cookies={}
  return async(path,body,status=200)=>{
   const res=await new Promise((resolve,reject)=>request({hostname:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{host:'localhost:43127',origin:'http://localhost:43127','content-type':'application/json',cookie:Object.values(cookies).join('; ')}},resolve).on('error',reject).end(JSON.stringify(body)))
   const c=res.headers['set-cookie']?.[0]
   if(c)cookies[c.split('=')[0]]=c.split(';')[0]
   let raw=''
   for await(const chunk of res)raw+=chunk
   const r=JSON.parse(raw)
   assert.equal(res.statusCode,status,body.action+' '+path+' '+r.error)
   return r
  }
 }
 const admin=client(),user=client(),a='/admin/api'
 await admin(a,{action:'login',code:'LOCALTEST'},403)
 await admin(a,{action:'view'},401)
 await admin('/auth/start',{})
 await admin('/auth/login',{phone:'09000000111',password:'fixture-admin'})
 const {tag}=await admin(a,{action:'view'})
 const base={tag,id:'test',phone,reason:'fixture',old:'Member'}
 assert.deepEqual((await admin(a,{tag,action:'teamFind',phone:'+959000000321'})).matches,['test'])
 assert.deepEqual((await admin(a,{tag,action:'teamFind',phone:'09000000322'})).matches,[])
 await admin(a,{tag,action:'teamFind',phone:'321'},400)
 await admin(a,{...base,action:'teamReset',phone:'09000000322'},409)
 await admin(a,{...base,action:'teamRole',role:'Editor'})
 await user('/auth/start',{})
 await user('/auth/login',{phone,password:'start123',remember:true})
 const ed=await user(a,{action:'view'})
 assert.equal(ed.access,'Editor');assert.equal(ed.accounts.length,0)
 for(const action of ['teamRole','rate','teamReset'])await user(a,{action,tag:ed.tag},403)
 await user(a,{tag:ed.tag,action:'teamFind',phone},403)
 const rights={...base,action:'teamPermissions',old:'Editor'}
 await admin(a,{...rights,permissions:['rates']},409)
 await admin(a,{...rights,permissions:['drivers']})
 assert.deepEqual((await user(a,{action:'view',tag:ed.tag})).permissions,['drivers'])
 for(const action of ['resume','cancel','ack','resolve'])await user(a,{action,tag:ed.tag},403)
 await admin(a,{...rights,permissions:[],previous:['trips']},409)
 await admin(a,{...base,old:'Editor',action:'teamRole',role:'Admin'})
 await user(a,{action:'view',tag:ed.tag},401)
 const elevated=await user(a,{action:'view'})
 assert.equal(elevated.access,'Admin')
 await admin(a,{...rights,old:'Admin',permissions:['team']})
 await user(a,{tag:elevated.tag,action:'rate'},403)
 await user(a,{tag:elevated.tag,action:'teamReset'},403)
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('other',null,'09000000099','Other','salt',scryptSync('otherpass','salt',64))
 await user(a,{...base,tag:elevated.tag,action:'teamRole',id:'other',phone:'09000000099',role:'Admin'},409)
 await user(a,{...base,tag:elevated.tag,action:'teamPermissions',old:'Admin',permissions:['reset']},409)
 console.log('PASS phone lookup, restrictions, immediate permission changes, stale and self updates, Editor ceiling')
 await admin(a,{...base,old:'Admin',action:'teamRole',role:'Member'})
 await user(a,{action:'view'},401)
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('googleUser','google-sub','09000000088','Google User',null,null)
 const linked=client()
 const linkedPhone='09000000088'
 const issued=await admin(a,{...base,id:'googleUser',phone:linkedPhone,action:'teamReset'})
 await linked('/auth/start',{})
 await linked('/auth/reset',{phone:linkedPhone,method:'recovery',password:'local123',confirm:'local123',recovery:issued.resetCode})
 await linked('/auth/login',{phone:linkedPhone,password:'local123'})
 assert.equal(db.prepare("SELECT sub FROM users WHERE id='googleUser'").get().sub,'google-sub')
 db.exec("INSERT INTO google_admins VALUES('googleUser','google-sub')")
 await linked(a,{action:'view'},401)
 console.log('PASS Google-linked SHWE password reset, separate Google Admin sign-in')
 const issue=async()=> (await admin(a,{...base,action:'teamReset'})).resetCode
 const reset=recovery=>({phone,password:'new456',confirm:'new456',method:'recovery',recovery})
 const first=await issue()
 db.exec('UPDATE admin_resets SET expires=0')
 await user('/auth/reset',reset(first),400)
 const second=await issue()
 await user('/auth/reset',reset(second))
 assert.equal(db.prepare("select count(*) n from devices where uid='test'").get().n,0)
 assert.ok(db.prepare("select 1 from devices where uid='operator'").get())
 await user('/auth/reset',reset(second),400)
 await user('/auth/login',{phone,password:'start123'},401)
 await user('/auth/login',{phone,password:'new456'})
 console.log('PASS isolated roles, Editor restrictions, revoke, phone validation, expiry, single-use reset, session invalidation, login')
}finally{server.close();dispatch.stop();db.close()}
}finally{unlinkSync(temp)}
