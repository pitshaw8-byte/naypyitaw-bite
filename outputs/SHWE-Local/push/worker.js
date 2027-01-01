const alerts={
 supportReply:'Support Center မှ စာပြန်ထားပါသည်။',
 supportResolved:'Support Center တွင် တောင်းဆိုမှုကို ဖြေရှင်းပြီးပါပြီ။',
 supportReopened:'Support Center တွင် တောင်းဆိုမှုကို ပြန်ဖွင့်ထားပါသည်။',
 offer:'ခရီးအသစ် ဝင်လာပါပြီ။ လက်ခံရန် ဖွင့်ပါ။',
 nearby:'သိမ်းထားသည့်နေရာအနီး ခရီးရှိပါသည်။ အားပါက Online ပြန်ဝင်ပါ။',
 accepted:'ယာဉ်ပိုင်ရှင် လက်ခံပြီးပါပြီ။',
 missing:'ယာဉ်မရသေးပါ။ ခရီးစဉ်ကို ပြန်စစ်ပါ။',
 scheduled:'ကြိုတင်ခရီးအတွက် ယာဉ်ရှာနေပါပြီ။',
 chat:'ခရီးစဉ်အတွက် စာအသစ် ဝင်လာပါသည်။',
 arrived:'လာကြိုမည့်နေရာသို့ ယာဉ်ရောက်ပါပြီ။',
 started:'ခရီးစတင်ပါပြီ။',finished:'ခရီးပြီးဆုံးပါပြီ။',
 cancelled:'ခရီးစဉ် ပယ်ဖျက်လိုက်ပါသည်။',test:'Push Notification စမ်းသပ်မှု အောင်မြင်ပါသည်။'
}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('push',e=>{
 let p={}
 try{p=e.data.json()}catch{}
 const role=p?.role==='owner'?'owner':'user'
 const valid=p?.until>Date.now()&&Object.hasOwn(alerts,p.type)
 const type=valid?p.type:'update'
 const group=type.startsWith('support')?'support':type==='chat'||type==='test'?type:'ride'
 e.waitUntil(self.registration.showNotification('SHWE · '+(role==='owner'?'Owner':'User'),{
  body:valid?alerts[type]:'SHWE တွင် အခြေအနေ ပြန်စစ်ပါ။',
  tag:'shwe-'+role+'-'+group,renotify:true,lang:'my',data:{role,type}
 }))
})
self.addEventListener('notificationclick',e=>{
 e.notification.close()
 const {role,type}=e.notification.data||{}
 const route=role==='owner'?'owner':'user'
 e.waitUntil((async()=>{
  for(const w of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
   const u=new URL(w.url)
   if(u.origin===self.location.origin&&u.pathname==='/'&&!u.hash){
    await w.focus()
    w.postMessage({kind:'shwePush',role:route,type})
    return
   }
  }
  await self.clients.openWindow('/#push-'+route+(type==='chat'?'-chat':type?.startsWith('support')?'-support':''))
 })())
})
