import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {profiles} from '../outputs/SHWE-Local/profile.mjs'
import {createDispatch} from '../outputs/SHWE-Local/dispatch.mjs'
import geo from '../outputs/SHWE-Local/myanmar.cjs'
import check from '../outputs/SHWE-Local/profile.cjs'
const pos=(lat,lon)=>({x:Math.round((lon-96.053)*104800),y:Math.round((19.843-lat)*111200)})
const cities=[[25.38,97.4],[19.67,97.21],[16.89,97.63],[22.65,93.61],[21.88,95.98],[14.08,98.19],[17.34,96.48],[20.15,94.93],[21.97,96.08],[16.49,97.62],[20.15,92.9],[20.79,97.04],[16.8,96.16],[16.78,94.73],[19.75,96.11],[10,98.55]]
for(const c of cities){
 const point=pos(...c)
 assert.ok(geo.inMyanmar(point),c.toString())
 assert.equal(check({name:'Test',v:0,home:point},'user').home,undefined)
 assert.equal(check({name:'Test',v:0,loc:point},'owner').loc,undefined)
}
for(const c of [[13.75,100.5],[24.85,93.93],[25.04,102.7],[0,0],[20.1,99.9]])assert.equal(geo.inMyanmar(pos(...c)),false,c.toString())
const db=new DatabaseSync(':memory:')
profiles(db)
let dispatch=createDispatch(db,uid=>uid.startsWith('d')?'09000022222':'09000011111')
function setup(uid,role,v=0){
 db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(uid,role,JSON.stringify({name:uid,v,plate:uid,brand:'Test',color:'blue'}))
 if(role==='owner')db.prepare('INSERT INTO approved VALUES(?,?,?)').run(uid,uid,v)
}
async function api(uid,b={},expected=200){
 let out
 await dispatch((code,value)=>{assert.equal(code,expected,uid+' '+JSON.stringify(value).slice(0,150));out=value},{id:uid},{role:uid.startsWith('d')?'owner':'user',uid,...b})
 return out
}
try{
for(const v of [0,1,2]){
 const u='r'+v,d='d'+v,other='x'+v,wrong='dx'+v
 setup(u,'user');setup(d,'owner',v);setup(other,'user');setup(wrong,'owner',v)
 const book=async()=>{
  const a=pos(16.7746,96.1588)
  await api(d,{online:true,loc:a,time:Date.now()})
  const q=await api(u,{action:'quote',a,b:pos(16.798,96.149),v})
  return (await api(u,{action:'book',confirmed:true,quoteId:q.quoteId})).trips[0]
 }
 const t=await book(),id=t.id,read={id,action:'chat',op:'read'}
 await api(u,read,403);await api(d,read,403)
 await api(d,{id,action:'accept',phase:1})
 await api(other,read,403);await api(wrong,read,403)
 const {epoch}=await api(u,read)
 const send={...read,op:'send',key:'test_message_001',text:'လာကြိုပါ <b>Test</b>',epoch}
 await api(other,send,403)
 for(const text of ['   ','a'.repeat(501),123])await api(u,{...send,text},400)
 await api(u,send);await api(u,send)
 await api(u,{...send,text:'changed'},409)
 let inbox=await api(d,read)
 assert.equal(inbox.messages.length,1)
 assert.equal(inbox.messages[0].mine,false)
 assert.equal(inbox.unread,1)
 assert.equal((await api(d)).trips[0].chatUnread,1)
 assert.ok(!JSON.stringify(await api(d)).includes('လာကြိုပါ'))
 assert.ok(!db.prepare('SELECT details FROM rides WHERE id=?').get(id).details.includes('လာကြိုပါ'))
 await api(d,{...send,after:1,seen:1,text:'ရောက်ပါပြီ'})
 const reply=await api(u,{...read,epoch,after:1})
 assert.equal(reply.seen,1);assert.equal(reply.messages[0].text,'ရောက်ပါပြီ')
 db.prepare('DELETE FROM approved WHERE uid=?').run(d)
 await api(u,read,403);await api(d,send,403)
 db.prepare('INSERT INTO approved VALUES(?,?,?)').run(d,d,v)
 await api(d,{action:'arrive',id,phase:2})
 await api(u,read)
 await api(d,{action:'begin',id,phase:4,pin:t.pin})
 for(let i=0;i<9;i++)await api(d,{...send,key:'test_extra_msg_'+i})
 await api(d,{...send,key:'test_excess_msg'},429)
 await api(d,{action:'finish',id,phase:5})
 await api(u,read,403);await api(d,send,403)
 const second=await book()
 await api(d,{action:'accept',phase:1,id:second.id})
 const room=await api(u,{...read,id:second.id})
 assert.notEqual(room.epoch,epoch);assert.deepEqual(room.messages,[])
 await api(u,{...send,id:second.id},409)
 await api(u,{action:'cancel',phase:2,id:second.id})
 await api(d,{...read,id:second.id},403)
 await api(d,{online:false})
 console.log('PASS Live Chat',v,'offer denial, both directions, unread, read receipt, dedup, limits, privacy, approval, finish and cancel')
}
}finally{dispatch.stop();db.close()}
