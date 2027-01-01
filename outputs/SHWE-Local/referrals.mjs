import {randomInt,randomUUID} from 'node:crypto'

// A member can share separate User and Owner codes, but can be referred once.
export function referrals(db,phoneFor,eligible){
 const amounts={user:50,owner:500}
 db.exec(`CREATE TABLE IF NOT EXISTS invite_codes(
  code TEXT PRIMARY KEY,uid TEXT NOT NULL,role TEXT NOT NULL, UNIQUE(uid,role));
 CREATE TABLE IF NOT EXISTS invitations(
  guest TEXT PRIMARY KEY,sponsor TEXT NOT NULL,role TEXT NOT NULL,joined INTEGER NOT NULL,
  event TEXT UNIQUE NOT NULL,paid INTEGER,amount INTEGER NOT NULL DEFAULT 0, CHECK(guest<>sponsor));
 CREATE INDEX IF NOT EXISTS sponsor_bonus ON invitations(sponsor,role,paid);
 CREATE TABLE IF NOT EXISTS owner_credits(
  ride TEXT PRIMARY KEY,uid TEXT NOT NULL,at INTEGER NOT NULL,amount INTEGER NOT NULL CHECK(amount>0));
 CREATE INDEX IF NOT EXISTS credit_used ON owner_credits(uid);`)
 const codeOf=db.prepare('SELECT code FROM invite_codes WHERE uid=? AND role=?')
 const lookup=db.prepare('SELECT uid,role FROM invite_codes WHERE code=?')
 const invite=db.prepare('SELECT sponsor,role,paid FROM invitations WHERE guest=?')
 const complete=db.prepare('SELECT 1 FROM rides WHERE phase=6 AND (rider=? OR driver=?) LIMIT 1')
 const peers=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get()?
  db.prepare('SELECT id FROM users WHERE phone=?'):null
 const summary=db.prepare('SELECT count(*) AS total,count(paid) AS paid,coalesce(sum(amount),0) AS earned FROM invitations WHERE sponsor=? AND role=?')
 const used=db.prepare('SELECT coalesce(sum(amount),0) AS spent FROM owner_credits WHERE uid=?')
 const award=db.prepare('UPDATE invitations SET paid=?,amount=? WHERE guest=? AND paid IS NULL')
 const recent=db.prepare(`SELECT coalesce(paid,joined) AS at,amount FROM invitations WHERE sponsor=? AND role=?
 UNION ALL SELECT at,-amount FROM owner_credits WHERE uid=? AND ?='owner' ORDER BY at DESC LIMIT 30`)
 const attempts=new Map()
 function code(uid,role){
  const existing=codeOf.get(uid,role)
  if(existing)return existing.code
  const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let value
  do{value='SH'+Array.from({length:8},()=>chars[randomInt(chars.length)]).join('')}while(lookup.get(value))
  db.prepare('INSERT INTO invite_codes VALUES(?,?,?)').run(value,uid,role)
  return value
 }
 function handle(send,uid,role,b){
  const phone=phoneFor(uid)
  const ids=new Set([uid,...(phone&&peers?peers.all(phone).map(x=>x.id):[])])
  const existing=invite.get(uid)
  const canJoin=!!phone&&![...ids].some(x=>invite.get(x)||complete.get(x,x))
  if(b.op==='join'){
   if(!canJoin||b.confirmed!==true)return send(409,{error:'inviteClosed'})
   const now=Date.now()
   for(const [id,times] of attempts)if(now-times.at(-1)>=60000)attempts.delete(id)
   const recentTries=(attempts.get(uid)||[]).filter(t=>now-t<60000)
   if(recentTries.length>=8)return send(429,{error:'slow'})
   attempts.set(uid,[...recentTries,now])
   const value=String(b.code||'').trim().toUpperCase()
   const src=/^SH[A-Z2-9]{8}$/.test(value)&&lookup.get(value)
   const bad=()=>send(400,{error:'inviteInvalid'})
   if(!src||!eligible(src.uid,src.role)||!phoneFor(src.uid)||phoneFor(src.uid)===phone)return bad()
   // Reject both self-referrals and longer circular chains.
   for(let parent=src.uid;parent;parent=invite.get(parent)?.sponsor){
    if(ids.has(parent))return bad()
    ids.add(parent)
   }
   db.prepare('INSERT INTO invitations(guest,sponsor,role,joined,event) VALUES(?,?,?,?,?)').run(uid,src.uid,src.role,now,'REF-'+randomUUID())
  }else if(b.op!=='list')return send(400,{error:'invalid'})
  const stats=summary.get(uid,role)
  const spent=role==='owner'?used.get(uid).spent:0
  const own=b.op==='join'?invite.get(uid):existing
  return send(200,{code:phone&&eligible(uid,role)?code(uid,role):null,unit:amounts[role],...stats,spent,
   canJoin:canJoin&&!own,joined:own?(own.paid?'paid':'pending'):null,events:recent.all(uid,role,uid,role)})
 }
 // Called inside the same synchronous transaction as the completed ride.
 function settle(t){
  if(![0,1,2].includes(t.v)||!t.startedAt||!(t.cost>0)||t.user===t.owner)return
  const available=summary.get(t.owner,'owner').earned-used.get(t.owner).spent
  const credit=Math.min(available,t.fee)
  if(credit>0){
   db.prepare('INSERT INTO owner_credits VALUES(?,?,?,?)').run(t.id,t.owner,t.finishedAt,credit)
   t.referralCredit=credit;t.fee-=credit
  }
  for(const guest of [t.user,t.owner]){
   const ref=invite.get(guest)
   if(ref&&!ref.paid&&eligible(ref.sponsor,ref.role)&&phoneFor(guest)&&phoneFor(ref.sponsor)&&phoneFor(guest)!==phoneFor(ref.sponsor)){
    award.run(t.finishedAt,amounts[ref.role],guest)
   }
  }
 }
 return {handle,settle}
}
