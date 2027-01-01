import {randomUUID} from 'node:crypto'

// This is an account inbox, not a record of push delivery. Never store payloads.
const kinds=new Set(['offer','nearby','accepted','missing','scheduled','chat','arrived','started','finished','cancelled','schedule','reschedule','unschedule','supportReply','supportResolved','supportReopened'])
export function notificationCenter(db){
 db.exec(`CREATE TABLE IF NOT EXISTS shwe_notices(
   seq INTEGER PRIMARY KEY AUTOINCREMENT,ref TEXT UNIQUE NOT NULL,uid TEXT NOT NULL,
   role TEXT NOT NULL CHECK(role IN ('user','owner')),kind TEXT NOT NULL,
   at INTEGER NOT NULL,ride TEXT,seen INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS notices_by_member ON shwe_notices(uid,role,seq);
 CREATE TABLE IF NOT EXISTS notice_version(uid TEXT,role TEXT,rev INTEGER NOT NULL,PRIMARY KEY(uid,role));
 CREATE TRIGGER IF NOT EXISTS notice_added AFTER INSERT ON shwe_notices BEGIN
   DELETE FROM shwe_notices WHERE uid=NEW.uid AND role=NEW.role AND seq<=(
    SELECT seq FROM shwe_notices WHERE uid=NEW.uid AND role=NEW.role ORDER BY seq DESC LIMIT 1 OFFSET 200);
   INSERT INTO notice_version VALUES(NEW.uid,NEW.role,1) ON CONFLICT(uid,role) DO UPDATE SET rev=rev+1;
 END;
 CREATE TRIGGER IF NOT EXISTS notice_changed AFTER UPDATE OF seen ON shwe_notices WHEN NEW.seen<>OLD.seen BEGIN
    UPDATE notice_version SET rev=rev+1 WHERE uid=NEW.uid AND role=NEW.role;
 END;`)
 const insert=db.prepare('INSERT INTO shwe_notices(ref,uid,role,kind,at,ride) VALUES(?,?,?,?,?,?)')
 const scope=db.prepare('SELECT seq FROM shwe_notices WHERE uid=? AND role=? AND ref=?')
 const version=db.prepare('SELECT rev FROM notice_version WHERE uid=? AND role=?')
 const count=db.prepare('SELECT count(*) AS n FROM shwe_notices WHERE uid=? AND role=? AND seen=0')
 const list=db.prepare(`SELECT n.ref,n.kind,n.at,n.seen,r.id AS ride
  FROM shwe_notices n LEFT JOIN rides r ON r.id=n.ride
  AND ((n.role='user' AND r.rider=n.uid) OR (n.role='owner' AND r.driver=n.uid))
  WHERE n.uid=? AND n.role=? ORDER BY n.seq DESC LIMIT 200`)
 const mark=db.prepare('UPDATE shwe_notices SET seen=? WHERE uid=? AND role=? AND seq=?')
 const all=db.prepare('UPDATE shwe_notices SET seen=1 WHERE uid=? AND role=? AND seq<=? AND seen=0')
 function add(uid,role,kind,ride=null){
  if(!uid||!kinds.has(kind))return
  const ref=randomUUID()
  insert.run(ref,uid,role,kind,Date.now(),ride)
  return ref
 }
 function summary(uid,role){
  return {rev:version.get(uid,role)?.rev||0,unread:count.get(uid,role).n}
 }
 function handle(send,uid,role,b){
  if(b.op!=='list'){
   if(!['read','unread','all'].includes(b.op)||typeof b.ref!=='string')return send(400,{error:'invalid'})
   const row=scope.get(uid,role,b.ref)
   if(!row)return send(409,{error:'changed'})
   if(b.op==='all')all.run(uid,role,row.seq)
   else mark.run(Number(b.op==='read'),uid,role,row.seq)
  }
  return send(200,{...summary(uid,role),items:list.all(uid,role)})
 }
 return {add,summary,handle}
}
