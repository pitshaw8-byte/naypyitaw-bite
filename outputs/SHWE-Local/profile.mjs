import profileCheck from './profile.cjs'
export function profiles(db){
 db.exec("CREATE TABLE IF NOT EXISTS profiles(uid TEXT NOT NULL,role TEXT NOT NULL,details TEXT NOT NULL,PRIMARY KEY(uid,role))")
 const read=db.prepare('SELECT details FROM profiles WHERE uid=? AND role=?')
 const save=db.prepare('INSERT OR REPLACE INTO profiles VALUES(?,?,?)')
 return (send,state,b)=>{
  if(!state?.id||b.uid!==state.id)return send(401,{error:'expired'})
  const {role,profile}=b
  if(!['owner','user'].includes(role))return send(400,{error:'invalid'})
  if(profile===undefined){
   const saved=JSON.parse(read.get(state.id,role)?.details||'null')
   if(role==='user'&&saved){delete saved.town;delete saved.addr}
   return send(200,{profile:saved})
  }
  if(!profile||typeof profile!=='object')return send(400,{error:'invalid'})
  const p={v:profile.v}
  const base='name dob gender email contact emergency relation'
  const extra=role==='owner'?'town addr brand color year seats registration plate license expiry permit insurance identity fromTime toTime area':''
  for(const key of (base+' '+extra).trim().split(' ')){
   const value=profile[key]??''
   if(typeof value!=='string'||value.length>180||/[<>\x00-\x1f]/.test(value))return send(400,{error:'invalid'})
   p[key]=value.trim()
  }
  for(const k of role==='owner'?['loc']:['home','work']){
   const v=profile[k]
   if(v)p[k]={x:v.x,y:v.y,n:typeof v.n==='string'?v.n.slice(0,90):''}
  }
  for(const key of role==='owner'?['photo','vehiclePhoto']:['photo']){
   const v=profile[key]
   if(!v)continue
   if(typeof v!=='string'||v.length>260000||!/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(v))return send(400,{error:'invalid'})
   p[key]=v
  }
  const issues=profileCheck(p,role)
  if(Object.keys(issues).length)return send(400,{error:'invalid',issues})
  save.run(state.id,role,JSON.stringify(p))
  return send(200,{profile:p})
 }
}
