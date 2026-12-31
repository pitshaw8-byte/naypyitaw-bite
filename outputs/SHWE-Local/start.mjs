import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
const url='http://localhost:43127/'
async function available(){
 try{return (await(await fetch(url+'health',{signal:AbortSignal.timeout(1500)})).json()).app==='SHWE-43127'}catch{return false}
}
if(!await available()){
 await import('./server.mjs')
 if(!await available())throw Error('SHWE localhost unavailable')
}
const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].map(d=>join(d,'Microsoft','Edge','Application','msedge.exe')).find(existsSync)
const win=spawn(edge,['--no-first-run','--no-default-browser-check','--autoplay-policy=no-user-gesture-required','--user-data-dir='+join(process.env.LOCALAPPDATA,'SHWE','LocalApp'),'--app='+url,'--window-size=480,910'],{detached:true,stdio:'ignore'})
win.unref()
