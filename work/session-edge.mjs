import {readFileSync,writeFileSync,unlinkSync,mkdtempSync,rmdirSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright')
const src=new URL('../outputs/SHWE-Local/server.mjs',import.meta.url)
const temp=new URL('./test-session-'+process.pid+'.mjs',src)
const dir=mkdtempSync(join(tmpdir(),'shwe-session-'))
const code=readFileSync(src,'utf8').split('server.listen(')[0].replace("join(process.env.LOCALAPPDATA,'SHWE','Accounts')",JSON.stringify(dir)).replaceAll('43127','43218').replace('return res.end(page.replace(', "return res.end(page.replaceAll('43127','43218').replace(")
assert.ok(code.includes('const dir='+JSON.stringify(dir)))
writeFileSync(temp,code+`
db.prepare("INSERT OR IGNORE INTO users VALUES(?,?,?,?,?,?)").run('test',null,'09000000321','Test','salt',await derive('sample1','salt',64))
db.prepare("INSERT OR IGNORE INTO profiles VALUES(?,?,?)").run('test','user',JSON.stringify({name:'Test'}))
db.exec("INSERT OR IGNORE INTO admin_team VALUES('test','Admin')")
server.listen(43218,'127.0.0.1',()=>console.log('ready'))
`,{flag:'wx'})
let child
async function start(){
 child=spawn(process.execPath,[fileURLToPath(temp)],{windowsHide:true,stdio:['ignore','pipe','inherit']})
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('start failed')})])
}
async function stop(){if(child&&child.exitCode===null&&!child.killed){child.kill();await once(child,'exit')}}
const browser=await chromium.launch({channel:'msedge'})
try{
 await start()
 const base='http://localhost:43218'
 const context=await browser.newContext({viewport:{width:378,height:840}})
 const p=await context.newPage()
 const post=async(path,data)=>{const r=await p.request.post(base+path,{headers:{origin:base},data});assert.equal(r.status(),200);return r.json()}
 await post('/auth/start',{})
 await post('/auth/login',{phone:'09000000321',password:'sample1'})
 const check=()=>p.waitForFunction(()=>typeof mode!=='undefined'&&mode==='user'&&authMember?.id==='test',null,{timeout:9000})
 await p.goto(base,{waitUntil:'domcontentloaded'})
 await check()
 const a=await p.context().newPage()
 await a.goto(base+'/admin')
 await a.locator('[data-act=support]').waitFor({timeout:5000})
 await stop()
 await start()
 await a.evaluate(()=>request('view'))
 await a.locator('[data-act=support]').waitFor({timeout:5000})
 let count=0
 await p.route('**/auth/start',r=>++count===1?r.abort():r.continue())
 await p.reload({waitUntil:'domcontentloaded'})
 await check()
 assert.ok(count>=2)
 await post('/auth/logout',{})
 await stop();await start()
 assert.equal((await post('/auth/start',{})).user,null)
 console.log('PASS Edge server process restarts, Admin rebind, interrupted startup, session restoration and logout')
}finally{
 await browser.close();await stop();unlinkSync(temp)
 for(const f of readdirSync(dir))unlinkSync(join(dir,f))
 rmdirSync(dir)
}
