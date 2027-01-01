import {randomUUID} from 'node:crypto'

export function supportCenter(db,inbox,push){
 db.exec(`CREATE TABLE IF NOT EXISTS help_cases(
  ref TEXT PRIMARY KEY,uid TEXT NOT NULL,role TEXT NOT NULL,topic TEXT NOT NULL,ride TEXT,
  status TEXT NOT NULL,updated INTEGER NOT NULL,version INTEGER NOT NULL,unread INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS help_scope ON help_cases(uid,role,updated);
 CREATE INDEX IF NOT EXISTS help_queue ON help_cases(status,updated);
 CREATE TABLE IF NOT EXISTS help_posts(
  ref TEXT NOT NULL,actor TEXT NOT NULL,staff INTEGER NOT NULL,nonce TEXT NOT NULL,
  body TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(actor,nonce));
 CREATE INDEX IF NOT EXISTS help_thread ON help_posts(ref,at);
 CREATE TABLE IF NOT EXISTS help_links(notice TEXT PRIMARY KEY,ticket TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS help_expire AFTER DELETE ON shwe_notices BEGIN
  DELETE FROM help_links WHERE notice=OLD.ref;
 END;`)
 // Commit the staff action, inbox row and scoped link together before contacting Push.
 function commit(change,kind,ref){
  let recipient
  db.exec('BEGIN IMMEDIATE')
  try{
   change()
   if(kind){
    recipient=db.prepare('SELECT uid,role FROM help_cases WHERE ref=?').get(ref)
    const notice=inbox.add(recipient.uid,recipient.role,kind)
    db.prepare('INSERT INTO help_links VALUES(?,?)').run(notice,ref)
   }
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  if(recipient&&push)queueMicrotask(async()=>{
   try{await push.send(recipient.uid,recipient.role,kind,3600)}catch{console.warn('Support push unavailable')}
  })
 }
 const capacity=db.prepare("SELECT count(*) n FROM help_cases WHERE uid=? AND role=? AND status!='resolved'")
 const full=ref=>{
  const owner=db.prepare('SELECT uid,role FROM help_cases WHERE ref=?').get(ref)
  return capacity.get(owner.uid,owner.role).n>=10
 }
 const fields='ref,role,topic,ride,status,updated,version,unread'
 return function support(send,uid,b,staff=false){
  const {role,op,nonce,topic,ride}=b
  let ref=b.ref
  const fail=(error='invalid',status=400)=>send(status,{error})
  const ok=value=>send(200,value)
  if(!uid||(!staff&&(!['user','owner'].includes(role)||!db.prepare('SELECT 1 FROM profiles WHERE uid=? AND role=?').get(uid,role))))return fail('denied',403)
  const where=staff?'1':'uid=? AND role=?',args=staff?[]:[uid,role]
  const one=id=>db.prepare('SELECT '+fields+' FROM help_cases WHERE '+where+' AND ref=?').get(...args,id)
  if(op==='count')return ok({count:db.prepare('SELECT count(*) n FROM help_cases WHERE '+where+(staff?" AND status='open'":' AND unread=1')).get(...args).n})
  if(op==='list'){
   const offset=Number.isSafeInteger(b.offset)&&b.offset>=0?b.offset:0
   const filter=b.closed?" AND status='resolved'":" AND status!='resolved'"
   const items=db.prepare('SELECT '+fields+' FROM help_cases WHERE '+where+filter+' ORDER BY updated DESC,rowid DESC LIMIT 21 OFFSET ?').all(...args,offset)
   return ok({items:items.slice(0,20),more:items.length>20})
  }
  const detail=t=>{
   const posts=db.prepare('SELECT staff,body,at FROM help_posts WHERE ref=? ORDER BY rowid').all(t.ref)
   return ok({ticket:t,posts})
  }
  if(op==='view'&&b.notice!==undefined){
   if(staff||typeof b.notice!=='string')return fail('denied',403)
   ref=db.prepare('SELECT l.ticket FROM help_links l JOIN shwe_notices n ON n.ref=l.notice WHERE l.notice=? AND n.uid=? AND n.role=?').get(b.notice,uid,role)?.ticket
  }
  const create=op==='create'
  if(create&&staff)return fail('denied',403)
  const t=!create&&typeof ref==='string'&&one(ref)
  if(!create&&!t)return fail('missing',404)
  if(op==='view'){
   if(!staff&&t.unread){db.prepare('UPDATE help_cases SET unread=0 WHERE ref=?').run(ref);t.unread=0}
   return detail(t)
  }
  const now=Date.now()
  if(op==='resolve'||op==='reopen'){
   if(t.version!==b.version||(op==='resolve')===(t.status==='resolved'))return fail('changed',409)
   if(op==='reopen'&&full(ref))return fail('limit',429)
   commit(()=>db.prepare('UPDATE help_cases SET status=?,updated=?,version=version+1,unread=? WHERE ref=?').run(op==='resolve'?'resolved':'open',now,+staff,ref),
    staff&&(op==='resolve'?'supportResolved':'supportReopened'),ref)
   return detail(one(ref))
  }
  const body=typeof b.body==='string'?b.body.trim():''
  if((!create&&op!=='reply')||!body||body.length>1000||typeof nonce!=='string'||!/^[-a-zA-Z0-9]{16,64}$/.test(nonce))return fail()
  const prior=db.prepare('SELECT ref,body,staff FROM help_posts WHERE actor=? AND nonce=?').get(uid,nonce)
  if(prior){
   const old=one(prior.ref)
   if(!old||prior.body!==body||prior.staff!==+staff||(!create&&ref!==old.ref))return fail('changed',409)
   return detail(old)
  }
  if(!create&&(t.version!==b.version||t.status==='resolved'))return fail('changed',409)
  if(create){
   if(!['booking','fare','payment','lost','account','other'].includes(topic))return fail()
   if(ride!=null&&(typeof ride!=='string'||!db.prepare('SELECT 1 FROM rides WHERE id=? AND phase>=6 AND '+(role==='owner'?'driver':'rider')+'=?').get(ride,uid)))return fail('missing',404)
   if(capacity.get(uid,role).n>=10)return fail('limit',429)
  }
  if(db.prepare('SELECT count(*) n FROM help_posts WHERE actor=? AND at>?').get(uid,now-60000).n>=20)return fail('limit',429)
  const id=create?randomUUID():ref
  commit(()=>{
   if(create)db.prepare("INSERT INTO help_cases VALUES(?,?,?,?,?,'open',?,1,0)").run(id,uid,role,topic,ride??null,now)
   else db.prepare('UPDATE help_cases SET status=?,updated=?,version=version+1,unread=? WHERE ref=?').run(staff?'answered':'open',now,+staff,id)
   db.prepare('INSERT INTO help_posts VALUES(?,?,?,?,?,?)').run(id,uid,+staff,nonce,body,now)
  },staff&&'supportReply',id)
  return detail(one(id))
 }
}
