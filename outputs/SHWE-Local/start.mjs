import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
const url='http://localhost:43127/'
async function available(){
 try{return (await(await fetch(url+'health',{signal:AbortSignal.timeout(1500)})).json()).app==='SHWE-43127'}catch{return false}
}
if(!await available()){
 // Keep the loopback server independent of the shortcut's console.
 const cwd=fileURLToPath(new URL('.',import.meta.url))
 const server=spawn(process.execPath,['server.mjs'],{cwd,detached:true,windowsHide:true,stdio:'ignore'})
 let failure
 server.once('error',error=>{failure=error})
 server.unref()
 const deadline=Date.now()+20000
 while(!await available()){
  if(failure)throw failure
  if(Date.now()>=deadline)throw Error('SHWE localhost unavailable')
  await delay(250)
 }
}
const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].map(d=>join(d,'Microsoft','Edge','Application','msedge.exe')).find(existsSync)
const win=spawn(edge,['--no-first-run','--no-default-browser-check','--autoplay-policy=no-user-gesture-required','--user-data-dir='+join(process.env.LOCALAPPDATA,'SHWE','LocalApp'),'--app='+url,'--window-size=480,910'],{detached:true,stdio:'ignore'})
win.unref()
