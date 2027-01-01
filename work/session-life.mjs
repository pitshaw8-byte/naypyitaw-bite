import {request} from 'node:http'
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {createHash,scryptSync} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const src=new URL('../outputs/SHWE-Local/server.mjs',import.meta.url)
const temp=new URL('./test-life-'+process.pid+'.mjs',src)
const code=readFileSync(src,'utf8').split('server.listen(')[0].replace("join(dir,'profiles.sqlite')","':memory:'")
assert.ok(code.includes("new DatabaseSync(':memory:')"))
writeFileSync(temp,code+'export {db,server,dispatch,sessions}',{flag:'wx'})
try{
const {db,server,dispatch,sessions}=await import(temp)
server.listen(0,'127.0.0.1')
await once(server,'listening')
try{
 const phone='09000000321'
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('test',null,phone,'Test','salt',scryptSync('start123','salt',64))
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run('operator',null,'09000000111','Admin','salt',scryptSync('fixture-admin','salt',64))
 db.exec("INSERT INTO admin_team VALUES('operator','Admin')")
 let last
 function client(){
  const cookies={}
  return async(path,body,status=200)=>{
   const res=await new Promise((resolve,reject)=>request({hostname:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{host:'localhost:43127',origin:'http://localhost:43127','content-type':'application/json',cookie:Object.values(cookies).join('; ')}},resolve).on('error',reject).end(JSON.stringify(body)))
   const c=last=res.headers['set-cookie']?.[0]
   if(c)cookies[c.split('=')[0]]=c.split(';')[0]
   let raw=''
   for await(const chunk of res)raw+=chunk
   const r=JSON.parse(raw)
   assert.equal(res.statusCode,status,body.action+' '+path+' '+r.error)
   return r
  }
 }

 const clock=Date.now,H=3600000,post=client()
 let now=clock()
 Date.now=()=>now
 const start=()=>post('/auth/start',{})
 const login=async remember=>{await start();await post('/auth/login',{phone:'09000000111',password:'fixture-admin',remember})}
 try{
  await login(false)
  assert.match(last,/HttpOnly/)
  assert.doesNotMatch(last,/Max-Age/)
  const {tag}=await post('/admin/api',{action:'view'})
  for(const step of [7,4]){
   now+=step*H
   sessions.clear()
   assert.equal((await start()).user.id,'operator')
   await post('/admin/api',{action:'alerts',tag})
  }
  now+=8*H
  assert.equal((await start()).user,null)
  await post('/admin/api',{action:'alerts',tag},401)
  await login(true)
  assert.match(last,/Max-Age=2592000/)
  now+=29*24*H
  sessions.clear()
  assert.equal((await start()).user.id,'operator')
  now+=24*H
  assert.equal((await start()).user,null)
  await login(false)
  const token=last.split(';')[0].split('=')[1]
  const key=createHash('sha256').update(token).digest('hex')
  assert.ok(db.prepare('SELECT 1 FROM devices WHERE digest=?').get(key))
  await post('/auth/logout',{})
  assert.ok(!db.prepare('SELECT 1 FROM devices WHERE digest=?').get(key))
  sessions.clear()
  assert.equal((await start()).user,null)
  await login(false)
  for(let i=0;i<119;i++){now+=6*H;assert.equal((await start()).user.id,'operator')}
  now+=6*H
  assert.equal((await start()).user,null)
  console.log('PASS session-cookie restore, app and Admin renewal, idle and absolute expiry, Remember Me, logout')
 }finally{Date.now=clock}
}finally{server.close();dispatch.stop();db.close()}
}finally{unlinkSync(temp)}
