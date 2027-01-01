import {randomUUID} from 'node:crypto'

// Message contents never enter the ride record or regular trip polling.
export function rideChat(live,allowed,notify=()=>{}){
 const rooms=new Map()
 function unread(t,role){
  const room=rooms.get(t.id)
  if(!room||room.owner!==t.owner||room.user!==t.user)return 0
  return room.rows.filter(m=>m.role!==role&&m.seq>room.read[role]).length
 }
 function handle(send,uid,role,b){
  const t=live.get(b.id)
  if(!allowed(t)||(role==='user'?t.user:t.owner)!==uid)return send(403,{error:'chatClosed'})
  const now=Date.now(),peer=role==='user'?'owner':'user'
  if(b.op!=='read'&&b.op!=='send')return send(400,{error:'invalid'})
  let room=rooms.get(t.id)
  if(!room||room.owner!==t.owner||room.user!==t.user){
   room={user:t.user,owner:t.owner,epoch:randomUUID(),last:0,rows:[],read:{user:0,owner:0},recent:{user:[],owner:[]}}
   rooms.set(t.id,room)
  }
  if(b.op==='send'){
   if(b.epoch!==room.epoch)return send(409,{error:'chatReset'})
   const text=typeof b.text==='string'?b.text.trim():''
   if(!text||[...text].length>500||/[\x00-\x08\x0b-\x1f\x7f]/.test(text)||typeof b.key!=='string'||!/^[A-Za-z0-9_-]{12,64}$/.test(b.key))return send(400,{error:'chatText'})
   const prior=room.rows.find(m=>m.role===role&&m.key===b.key)
   if(prior&&prior.text!==text)return send(409,{error:'chatText'})
   if(!prior){
    const recent=room.recent[role].filter(at=>now-at<10000)
    if(recent.length>=10)return send(429,{error:'slow'})
    room.recent[role]=[...recent,now]
    room.rows.push({role,text,at:now,seq:++room.last,key:b.key})
    if(room.rows.length>100)room.rows.shift()
    notify(role==='owner'?t.user:t.owner,peer,'chat',60,t.id)
   }
  }
  const after=b.epoch===room.epoch&&Number.isSafeInteger(b.after)&&b.after>=0&&b.after<=room.last?b.after:0
  if(Number.isSafeInteger(b.seen)&&b.seen>0&&b.seen<=after)room.read[role]=Math.max(room.read[role],b.seen)
  const messages=room.rows.filter(m=>m.seq>after).map(m=>({seq:m.seq,mine:m.role===role,text:m.text,at:m.at}))
  send(200,{epoch:room.epoch,messages,seen:room.read[peer],unread:unread(t,role)})
 }
 return {handle,unread,drop:id=>rooms.delete(id),clear:()=>rooms.clear()}
}
