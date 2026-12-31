import {mkdirSync,existsSync,createWriteStream,createReadStream,renameSync,rmSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {join} from 'node:path'
const dir=join(process.env.LOCALAPPDATA,'SHWE','Routing')
mkdirSync(dir,{recursive:true})
async function install(file,url,algorithm,expected){
 const dest=join(dir,file)
 if(existsSync(dest)){console.log('Keeping',dest);return}
 if(!expected){
  const check=await fetch(url+'.md5',{signal:AbortSignal.timeout(30000)})
  if(!check.ok)throw Error('Unable to retrieve checksum')
  expected=(await check.text()).trim().split(/\s+/)[0]
 }
 const temp=dest+'.'+randomUUID()+'.part'
 console.log('Downloading',file)
 const response=await fetch(url,{signal:AbortSignal.timeout(1800000)})
 if(!response.ok||!response.url.startsWith('https://'))throw Error('Download failed '+file)
 try{
  await pipeline(response.body,createWriteStream(temp,{flags:'wx'}))
  const hash=createHash(algorithm)
  for await(const chunk of createReadStream(temp))hash.update(chunk)
  if(hash.digest('hex')!==expected.toLowerCase())throw Error('Checksum mismatch '+file)
  renameSync(temp,dest)
 }finally{rmSync(temp,{force:true})}
}
await install('graphhopper.jar','https://repo.maven.apache.org/maven2/com/graphhopper/graphhopper-web/10.2/graphhopper-web-10.2.jar','sha256','ead763749c395ea0cc45b3fd10092d6de84d62fb5cbaf7d416ba6cc142c5716c')
await install('myanmar.osm.pbf','https://download.geofabrik.de/asia/myanmar-latest.osm.pbf','md5')
console.log('Start SHWE to load the road network.')
