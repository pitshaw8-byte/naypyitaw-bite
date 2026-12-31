import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
const db=new DatabaseSync(join(process.env.LOCALAPPDATA,'SHWE','Accounts','profiles.sqlite'))
const [action,plate]=process.argv.slice(2)
const owners=db.prepare("SELECT uid,details FROM profiles WHERE role='owner'").all().map(r=>({uid:r.uid,...JSON.parse(r.details)}))
if(action==='list'){
 for(const p of owners)console.log(p.plate,p.name,p.town,db.prepare('SELECT 1 FROM approved WHERE uid=? AND plate=? AND vehicle=?').get(p.uid,p.plate,p.v)?'approved':'pending')
}else if(action==='approve'||action==='revoke'){
 const matches=owners.filter(p=>p.plate===plate)
 if(matches.length!==1)throw Error('Expected a unique registered plate')
 const p=matches[0]
 if(action==='approve')db.prepare('INSERT INTO approved VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET plate=excluded.plate,vehicle=excluded.vehicle').run(p.uid,p.plate,p.v)
 else db.prepare('DELETE FROM approved WHERE uid=?').run(p.uid)
 console.log(action,plate)
}else console.log('node owners.mjs list | approve "PLATE" | revoke "PLATE"')
db.close()
