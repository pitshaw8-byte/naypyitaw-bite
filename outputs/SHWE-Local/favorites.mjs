import {randomUUID} from 'node:crypto'
import geo from './myanmar.cjs'

export function favorites(db){
 db.exec(`CREATE TABLE IF NOT EXISTS favorite_places(
  uid TEXT NOT NULL,id TEXT NOT NULL,n TEXT NOT NULL,x INTEGER NOT NULL,y INTEGER NOT NULL,
  PRIMARY KEY(uid,id),UNIQUE(uid,x,y),UNIQUE(uid,n COLLATE NOCASE))`)
 const list=db.prepare('SELECT id,n,x,y FROM favorite_places WHERE uid=? ORDER BY rowid DESC')
 const insert=db.prepare('INSERT INTO favorite_places VALUES(?,?,?,?,?)')
 const rename=db.prepare('UPDATE favorite_places SET n=? WHERE uid=? AND id=?')
 const remove=db.prepare('DELETE FROM favorite_places WHERE uid=? AND id=?')
 return (send,uid,b)=>{
  const rows=list.all(uid),fail=error=>send(409,{error})
  if(b.op==='list')return send(200,{places:rows})
  if(!['add','rename','remove'].includes(b.op))return fail('invalid')
  const old=rows.find(p=>p.id===b.placeId)
  if(b.op!=='add'&&(!old||old.n!==b.previous))return fail('placeChanged')
  if(b.op==='remove')remove.run(uid,old.id)
  else{
   const n=typeof b.label==='string'?b.label.trim():''
   if(!n||n.length>48||/[<>\x00-\x1f]/.test(n))return fail('placeName')
   if(rows.some(p=>p.id!==(b.op==='rename'?old.id:null)&&p.n.toLowerCase()===n.toLowerCase()))return fail('placeName')
   if(b.op==='rename')rename.run(n,uid,old.id)
   else{
    if(!geo.inMyanmar(b.point))return fail('invalid')
    const x=Math.round(b.point.x),y=Math.round(b.point.y)
    if(!geo.inMyanmar({x,y}))return fail('invalid')
    if(rows.length>=50)return fail('placeLimit')
    if(rows.some(p=>p.x===x&&p.y===y))return fail('placeDuplicate')
    insert.run(uid,randomUUID(),n,x,y)
   }
  }
  return send(200,{places:list.all(uid)})
 }
}
