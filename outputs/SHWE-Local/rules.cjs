function shweRules(body,view){
 const str=x=>typeof x==='string'?x:''
 const name=str(body.name).trim().replace(/ +/g,' ')
 const phone=str(body.phone).replace(/[၀-၉]/g,c=>c.charCodeAt(0)-4160).replace(/[ \t-]/g,'').replace(/^\+?959/,'09')
 const password=str(body.password),issues={}
 if(['signup','complete'].includes(view)&&(!/\p{L}/u.test(name)||/[<>\p{Cc}]/u.test(name)||name.length>55))issues.shName='name'
 if(!/^09\d{7,9}$/.test(phone))issues.shPhone='phone'
 if(view!=='complete'&&(!password.trim()||[...password].length<5||password.length>128))issues.shPass='password'
 const recovery=str(body.recovery).replace(/[\s-]/g,'').toLowerCase()
 if(view==='reset'&&body.method==='recovery'&&!/^[a-f0-9]{24}$/.test(recovery))issues.shCode='recovery'
 if(['signup','reset'].includes(view)&&(!body.confirm||body.confirm!==password))issues.shConfirm='confirm'
 return {name,phone,password,recovery,issues}
}
if(typeof module!=='undefined'&&module.exports)module.exports=shweRules
