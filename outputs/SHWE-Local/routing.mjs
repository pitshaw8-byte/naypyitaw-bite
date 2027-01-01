import {spawn} from 'node:child_process'
import {existsSync,copyFileSync,mkdirSync,openSync,closeSync} from 'node:fs'
import {join} from 'node:path'
import geo from './myanmar.cjs'
const base='http://127.0.0.1:43128'
const dir=join(process.env.LOCALAPPDATA,'SHWE','Routing')
export const fares=[[1000,400,1500],[1500,600,2500],[1500,600,2500]]
export function fare(m,v){
 const [fixed,unit,min]=fares[v]
 return Math.max(min,Math.ceil((fixed*1000000+Math.round(m*1000)*unit)/100000000)*100)
}
let starting=null,child=null
export async function online(){
 try{
  const r=await fetch(base+'/info',{signal:AbortSignal.timeout(1300)})
  const data=await r.json()
  return ['moto','threewheel'].every(name=>data.profiles?.some(p=>p.name===name))
 }catch{return false}
}
export async function startRouting(){
 if(starting)return starting
 starting=(async()=>{
  if(await online())return true
  if(child||!existsSync(join(dir,'graphhopper.jar'))||!existsSync(join(dir,'myanmar.osm.pbf')))return false
  mkdirSync(dir,{recursive:true})
  for(const f of ['config.yml','local_access.json','threewheel.json'])copyFileSync(new URL('routing/'+f,import.meta.url),join(dir,f))
  const runtime=join(dir,'runtime','bin','java.exe')
  const java=existsSync(runtime)?runtime:process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin','java.exe'):'java'
  const log=openSync(join(dir,'service.log'),'a')
  try{
   child=spawn(java,['-Xmx3900m','-jar','graphhopper.jar','server','config.yml'],{cwd:dir,windowsHide:true,stdio:['ignore',log,log]})
   child.on('error',()=>{child=null})
   child.on('exit',()=>{child=null})
   child.unref()
  }finally{closeSync(log)}
  return false
 })()
 try{return await starting}finally{starting=null}
}
export class RoutingError extends Error {
 constructor(code){super(code);this.code=code}
}
const ll=p=>[(19.843-p.y/111200),(96.053+p.x/104800)]
const position=([lon,lat])=>({x:(lon-96.053)*104800,y:(19.843-lat)*111200})
function encode(coords){
 let result='',a=0,b=0
 function write(n){
  let d=n<0?-2*n-1:2*n
  while(d>=32){result+=String.fromCharCode((d%32)+95);d=Math.floor(d/32)}
  result+=String.fromCharCode(d+63)
 }
 for(const coord of coords){
  const p=position(coord),x=Math.round(p.x),y=Math.round(p.y)
  write(x-a);write(y-b);a=x;b=y
 }
 return result
}
export async function road(a,b,v,{pickup=false}={}){
 if(!geo.inMyanmar(a)||!geo.inMyanmar(b)||![0,1,2].includes(v))throw new RoutingError('noRoute')
 const q=new URLSearchParams({profile:v?'threewheel':'moto',instructions:'false',points_encoded:'false',way_point_max_distance:'1',locale:'en'})
 for(const p of [a,b])q.append('point',ll(p).map(c=>c.toFixed(7)).join(','))
 let data
 try{
  const response=await fetch(base+'/route?'+q,{signal:AbortSignal.timeout(12000)})
  if(response.status===400)throw new RoutingError('noRoute')
  if(!response.ok)throw new Error('backend')
  data=(await response.json()).paths?.[0]
 }catch(e){
  if(e instanceof RoutingError)throw e
  startRouting().catch(()=>{})
  throw new RoutingError('routingOffline')
 }
 const coords=data?.points?.coordinates,ends=data?.snapped_waypoints?.coordinates
 if(!coords?.length||ends?.length!==2||!Number.isFinite(data.distance)||data.distance<0)throw new RoutingError('noRoute')
 if(!pickup&&data.distance<1)throw new RoutingError('sameRoad')
 const gaps=ends.map((p,i)=>geo.mmDistance(position(p),i?b:a))
 if(pickup&&gaps[0]>250)throw new RoutingError('snapA')
 const m=data.distance
 return {m,geometry:encode(coords),gaps,seconds:Math.round(data.time/1000),cost:fare(m,v)}
}
export async function nearby(candidates,a,v){
 const options=[]
 const todo=candidates.slice()
 async function worker(){
  while(todo.length){
   const d=todo.shift()
   if(geo.mmDistance(d.loc,a)>10000)continue
   try{
    const r=await road(d.loc,a,v,{pickup:true})
    if(r.m<=10000)options.push({id:d.id,m:r.m,geometry:r.geometry})
   }catch(e){if(e.code==='routingOffline')throw e}
  }
 }
 await Promise.all(Array.from({length:Math.min(4,todo.length)},worker))
 return options.sort((x,y)=>x.m-y.m)
}
export async function preview(b){
 if(b.pickup===true){
  const {m,seconds,geometry,gaps}=await road(b.a,b.b,b.v,{pickup:true})
  return {m,seconds,geometry,gaps}
 }
 const r=await road(b.a,b.b,b.v)
 const candidates=Array.isArray(b.candidates)?b.candidates.slice(0,24).filter(d=>typeof d?.id==='string'&&d.id.length<90&&geo.inMyanmar(d.loc)):[]
 return {...r,options:await nearby(candidates,b.a,b.v)}
}
