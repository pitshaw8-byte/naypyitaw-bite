const {inMyanmar}=require('./myanmar.cjs')
function profileCheck(p,role){
 const owner=role==='owner',bad={},today=new Date().toISOString().slice(0,10)
 const date=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x)
 const required=['name',...(owner?['town','dob','addr','contact','emergency','plate','brand','color','year','seats','registration','license','expiry','loc']:[])]
 for(const k of required)if(!String(p[k]??'').trim())bad[k]='ဖြည့်ရန်'
 if(!/\p{L}/u.test(p.name||'')||p.name.length>55)bad.name='အမည် စစ်ပါ'
 if(p.dob&&(!date(p.dob)||p.dob>=today||p.dob<'1900-01-01'))bad.dob='မွေးနေ့ စစ်ပါ'
 if(p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email))bad.email='Email စစ်ပါ'
 if(p.contact||p.emergency){
  if(!p.contact)bad.contact='အမည် ဖြည့်ပါ'
  if(!/^09\d{7,9}$/.test(p.emergency||''))bad.emergency='ဖုန်းနံပါတ် စစ်ပါ'
 }
 if(![0,1,2].includes(p.v))bad.v='ယာဉ်ရွေးပါ'
 if(owner){
  if(!Number.isInteger(+p.year)||+p.year<1950||+p.year>new Date().getFullYear()+1)bad.year='ခုနှစ် စစ်ပါ'
  if(!Number.isInteger(+p.seats)||+p.seats<1||+p.seats>(p.v?9:1))bad.seats='လူဦးရေ စစ်ပါ'
  if(!date(p.expiry)||p.expiry<today)bad.expiry='သက်တမ်း စစ်ပါ'
  if(!p.photo)bad.photo='ဓာတ်ပုံ ရွေးပါ'
  if(!p.vehiclePhoto)bad.vehiclePhoto='ယာဉ်ပုံ ရွေးပါ'
 }
 for(const k of ['home','work','loc'])if(p[k]&&!inMyanmar(p[k]))bad[k]='နေရာ စစ်ပါ'
 return bad
}
if(typeof module!=='undefined')module.exports=profileCheck
