import http from 'node:http'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
const local='http://localhost:43127', demos=new Map(),secret=()=>randomBytes(32).toString('hex')
let origin='',ssh
function reply(res,status,body){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))}
async function input(req,max){
 let raw=''
 req.setEncoding('utf8')
 for await(const c of req){raw+=c;if(raw.length>max)throw Error()}
 return JSON.parse(raw)
}
function attach(){
 const opts=['ConnectTimeout=15','BatchMode=yes','UserKnownHostsFile=family-hosts.txt','StrictHostKeyChecking=yes','IdentityFile=none','IdentityAgent=none','ExitOnForwardFailure=yes','ServerAliveInterval=25','ServerAliveCountMax=3']
 ssh=spawn('ssh.exe',['-T','-F','none',...opts.flatMap(x=>['-o',x]),'-R','80:127.0.0.1:43135','nokey@localhost.run'],{cwd:fileURLToPath(new URL('.',import.meta.url)),windowsHide:true})
 const watch=b=>{
  const url=String(b).match(/(?:https:\/\/)?([a-z0-9-]+(?:\.app)?\.lhr\.life|[a-z0-9-]+\.localhost\.run)\b/i)?.[1]
  if(url&&!url.startsWith('admin.')&&origin!=='https://'+url){origin='https://'+url;console.log('Family HTTPS',origin)}
  if(/timed out|Host key verification failed/i.test(String(b)))console.log('Family tunnel connection failed')
 }
 ssh.stdout.on('data',watch);ssh.stderr.on('data',watch)
 ssh.on('exit',()=>{origin='';setTimeout(attach,12000)})
}
const server=http.createServer(async(req,res)=>{
 const fail=code=>reply(res,code,{error:'unavailable'})
 try{
  if(!origin||req.headers['x-forwarded-proto']==='http')return fail(403)
  if(req.headers.host!==origin.slice(8)&&req.headers['x-forwarded-host']!==origin.slice(8))return fail(403)
  const post=req.method==='POST'&&req.url==='/family/read'
  if(!post&&!(req.method==='GET'&&['/family','/family/traffic'].includes(req.url)))return fail(404)
  const opts={redirect:'error',signal:AbortSignal.timeout(7000)}
  if(post){
   if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return fail(403)
   const {token}=await input(req,150)
   if(/^test-[a-f0-9]{64}$/.test(token)){
    const s=demos.get(token)
    if(!s||Date.now()>s.until||Date.now()-s.at>15000)return fail(410)
    const vehicle=s.vehicle?{...s.vehicle,age:Date.now()-s.at}:null
    return reply(res,200,{...s.route,phase:s.phase,vehicle,fix:vehicle})
   }
   if(!/^[a-f0-9]{64}$/.test(token))return fail(410)
   Object.assign(opts,{method:'POST',headers:{origin:local,'Content-Type':'application/json'},body:JSON.stringify({token})})
  }
  const upstream=await fetch(local+req.url,opts)
  for(const k of ['content-type','referrer-policy','content-security-policy','x-frame-options','x-content-type-options'])if(upstream.headers.has(k))res.setHeader(k,upstream.headers.get(k))
  res.setHeader('Cache-Control','no-store');res.setHeader('Strict-Transport-Security','max-age=86400');res.setHeader('X-Robots-Tag','noindex, nofollow')
  res.statusCode=upstream.status;res.end(Buffer.from(await upstream.arrayBuffer()))
 }catch{fail(502)}
})
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<1000000&&Math.abs(p.y)<1500000?{x:p.x,y:p.y}:null
const control=http.createServer(async(req,res)=>{
 const send=(status,x)=>reply(res,status,x)
 if(req.headers.origin!==local||req.headers.host!=='127.0.0.1:43136')return send(403,{})
 res.setHeader('Access-Control-Allow-Origin',local)
 res.setHeader('Access-Control-Allow-Headers','content-type')
 res.setHeader('Access-Control-Allow-Methods','GET, POST')
 if(req.method==='OPTIONS')return send(200,{})
 if(req.url==='/status'&&req.method==='GET')return send(200,{origin})
 if(req.url!=='/simulation'||req.method!=='POST'||req.headers['content-type']!=='application/json')return send(403,{})
 try{
  const b=await input(req,1500000)
  if(b.op==='start'&&origin&&point(b.a)&&point(b.b)&&typeof b.geometry==='string'&&demos.size<32){
   const token='test-'+secret(),writer=secret(),v=[0,1,2].includes(b.v)?b.v:0
   demos.set(token,{writer,until:Date.now()+14400000,at:Date.now(),phase:b.phase===5?5:2,vehicle:point(b.vehicle),route:{role:'user',a:point(b.a),b:point(b.b),geometry:b.geometry,v,driver:{name:'ကိုမိုး',plate:['DEMO-02','DEMO-03','DEMO-EV'][v],brand:['Honda Click','Bajaj RE','EV Auto'][v],color:['အပြာ','အဝါ','အစိမ်း'][v]}}})
   return send(200,{token,writer,origin})
  }
  const s=demos.get(b.token)
  if(!s||s.writer!==b.writer)return send(403,{})
  if(b.op==='stop')demos.delete(b.token)
  else {s.at=Date.now();s.vehicle=point(b.vehicle);s.phase=[2,4,5].includes(b.phase)?b.phase:2}
  send(200,{})
 }catch{send(400,{})}
})
setInterval(()=>{for(const [k,s] of demos)if(Date.now()>s.until||Date.now()-s.at>15000)demos.delete(k)},3000)
process.on('exit',()=>ssh?.kill())
control.listen(43136,'127.0.0.1',()=>server.listen(43135,'127.0.0.1',attach))


