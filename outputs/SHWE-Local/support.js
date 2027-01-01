const topics={booking:'ယာဉ်ခေါ်ယူမှု',fare:'ခရီးစရိတ်',payment:'ငွေပေးချေမှု',lost:'ပစ္စည်းကျန်ခဲ့မှု',account:'အကောင့်',other:'အခြား'}
const status={open:'စောင့်ဆိုင်းဆဲ',answered:'စာပြန်ပြီး',resolved:'ဖြေရှင်းပြီး'}
const stamp=n=>new Date(n).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
const button=(cmd,label,style='')=>`<button type="button" class="${style}" data-help="${cmd}">${label}</button>`
const style=document.createElement('style')
style.textContent=`
#helpDesk{display:grid;gap:12px;margin-top:8px;font-size:14px;line-height:1.7;overflow-wrap:anywhere;min-width:0;color:#123453}
#helpDesk>*{min-width:0}
#helpDesk button,#helpDesk textarea,#helpDesk select{font:inherit;width:100%;border-radius:13px;border:1px solid #d6e6f4;padding:10px 12px;background:white;color:#154267;min-height:44px;height:auto;white-space:normal;text-align:center}
#helpDesk textarea,#helpDesk select{text-align:left;resize:vertical}
#helpDesk textarea{min-height:105px}
#helpDesk .blue{background:#006ec9;color:white;font-weight:700;border-color:transparent}
#helpDesk .twin{display:flex;gap:6px}
#helpDesk small{display:block;font-size:12px;color:#506c84;line-height:1.7}
#helpDesk .item{text-align:left;display:block}
#helpDesk .pill{display:inline-block;background:#e3f4ff;color:#005eac;padding:3px 8px;border-radius:12px;font-size:12px}
#helpDesk .resolved{background:#dcf8ef;color:#07674f}
#helpDesk .open{background:#fff1d6;color:#845000}
#helpDesk .thread{display:grid;gap:8px;max-height:32dvh;overflow:auto;overscroll-behavior:contain}
#helpDesk article{background:#f2f6fb;border-radius:14px 14px 14px 3px;padding:10px;max-width:93%;white-space:pre-wrap;justify-self:start}
#helpDesk article.mine{background:#e1f3ff;justify-self:end;border-radius:14px 14px 3px}
#helpDesk [role=alert]{color:#ae2020}
#helpDesk [role=alert]:empty{display:none}
#helpDesk button:disabled{opacity:.55}
`
document.head.append(style)

export function openDesk({root,call,valid,esc,staff=false,ride=null,notice=null}){
 let closed=false,offset=0,busy=false,ticket,nonce
 const active=()=>root.isConnected&&valid()
 const top=()=>root.closest('dialog,#panel')?.scrollTo(0,0)
 const paint=html=>{
  root.innerHTML=html+'<div role="alert"></div>'
  top()
 }
 const badge=t=>`<span class="pill ${t.status}">${status[t.status]}</span>`
 const label=t=>(staff?(t.role==='user'?'User':'Owner')+' · ':'')+topics[t.topic]
 const composer=()=>'<textarea aria-label="စာရေးရန်" maxlength="1000" placeholder="စာရေးရန်"></textarea><small>PIN၊ OTP နှင့် စကားဝှက် မထည့်ပါနှင့်။</small>'+button('send','ပို့မည်','blue')
 function create(){
  ticket=null;nonce=crypto.randomUUID()
  paint(button('back','‹ တောင်းဆိုမှုများ')+(ride?'<b>ခရီးစဉ် · '+esc(ride)+'</b>':'')+'<select aria-label="အကြောင်းအရာ">'+Object.entries(topics).map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('')+'</select>'+composer())
 }
 function list({items,more}){
  ticket=null
  paint((staff?'':button('new','＋ အကူအညီတောင်းမည်','blue'))+'<div class="twin">'+button('active','ဆောင်ရွက်ဆဲ',closed?'':'blue')+button('closed','ဖြေရှင်းပြီး',closed?'blue':'')+'</div>'+
   (items.map(t=>button(t.ref,'<b>'+((staff?t.status==='open':t.unread)?'🔵 ':'')+label(t)+'</b> '+badge(t)+'<small>#'+t.ref.slice(0,8)+' · '+stamp(t.updated)+'</small>','item')).join('')||'<small>တောင်းဆိုမှု မရှိသေးပါ။</small>')+
   '<div class="twin">'+(offset?button('prev','‹ ရှေ့သို့'):'')+button('back','အသစ်ပြန်ယူမည်')+(more?button('next','နောက်သို့ ›'):'')+'</div>')
 }
 function thread(x){
  ticket=x.ticket;nonce=crypto.randomUUID()
  closed=ticket.status==='resolved'
  paint('<div class="twin">'+button('back','‹ စာရင်း')+button('refresh','အသစ်ပြန်ယူမည်')+'</div><div><b>'+label(ticket)+'</b> '+badge(ticket)+'<small>#'+ticket.ref.slice(0,8)+(ticket.ride?' · ခရီးစဉ် '+esc(ticket.ride):'')+'</small></div>'+
   '<div class="thread">'+x.posts.map(p=>'<article class="'+(!!p.staff===staff?'mine':'')+'"><small>'+(p.staff?'SHWE Support':ticket.role==='owner'?'Owner':'User')+' · '+stamp(p.at)+'</small>'+esc(p.body)+'</article>').join('')+'</div>'+
   (closed?button('reopen','ပြန်ဖွင့်မည်'):composer()+button('resolve','ဖြေရှင်းပြီးအဖြစ် ပိတ်မည်')))
  const chat=root.querySelector('.thread');chat.scrollTop=chat.scrollHeight
 }
 async function run(cmd){
  if(busy||!active())return
  if(cmd==='new'){ride=null;offset=0;return create()}
  let req={op:'list'}
  if(cmd==='active'||cmd==='closed'){closed=cmd==='closed';offset=0}
  else if(cmd==='prev')offset=Math.max(0,offset-20)
  else if(cmd==='next')offset+=20
  else if(cmd==='back'&&ticket)offset=0
  else if(cmd==='send'){
   const body=root.querySelector('textarea').value.trim()
   if(!body){root.querySelector('textarea').focus();return}
   req=ticket?{op:'reply',ref:ticket.ref,version:ticket.version,body,nonce}:{op:'create',topic:root.querySelector('select').value,body,nonce,ride}
  }else if(cmd==='resolve'||cmd==='reopen')req={op:cmd,ref:ticket.ref,version:ticket.version}
  else if(cmd==='notice')req={op:'view',notice}
  else if(cmd!=='back')req={op:'view',ref:cmd==='refresh'?ticket.ref:cmd}
  if(req.op==='list')Object.assign(req,{closed,offset})
  busy=true
  const inputs=root.querySelectorAll('button,textarea,select')
  inputs.forEach(el=>el.disabled=true)
  try{
   const x=await call(req)
   if(!active())return
   if(x.items)list(x)
   else thread(x)
  }catch(e){
   if(!active())return
   if(['denied','expired','missing'].includes(e.code))return paint('ဝင်ရောက်ခွင့် မရှိပါ။')
   root.querySelector('[role=alert]').textContent=e.code==='limit'?'တောင်းဆိုမှု ကန့်သတ်ချက် ပြည့်နေပါသည်။':e.code==='changed'?'စာရင်းပြောင်းသွားပါပြီ။ အသစ်ပြန်ယူပါ။':'မအောင်မြင်ပါ။ ထပ်စမ်းပါ။'
  }finally{inputs.forEach(el=>el.disabled=false);busy=false}
 }
 root.onclick=e=>{const el=e.target.closest('[data-help]');if(el)run(el.dataset.help)}
 if(ride)create()
 else{paint(button('back','အသစ်ပြန်ယူမည်'));run(notice?'notice':'back')}
}
