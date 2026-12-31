const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
const p=await browser.newPage({viewport:{width:378,height:840},timezoneId:'America/New_York'})
p.setDefaultTimeout(3500)
p.on('pageerror',e=>console.error(e.message))
await p.goto('http://localhost:43127/',{waitUntil:'domcontentloaded'})
await p.waitForTimeout(2600)
await p.evaluate(()=>{enter('owner','o0');handle('earnings');handle('earnSample')})
const act=a=>p.locator('[data-do="'+a+'"]').first().click()

async function test(owner){
 const click=a=>p.locator('[data-'+(owner?'do':'act')+'="'+a+'"]').first().click()
 await click('finOpen')
 if((await p.locator('.fy').innerText()).includes('2026'))await click('finYear:1')
 await click('finPick:24324')
 assert.match(await p.locator('.financeBar button').innerText(),/Jan 2027/)
 await p.selectOption('#finWeek','0')
 assert.deepEqual(await p.evaluate(owner=>owner?earnRange(ledger,[]).map(dayISO):bounds(period).map(dayLabel),owner),['2027-01-01',owner?'2027-01-08':'2027-01-07'])
 assert.equal(await p.locator('#finWeek option').count(),5)
 await p.selectOption('#finWeek','3')
 assert.deepEqual(await p.evaluate(owner=>owner?earnRange(ledger,[]).map(dayISO):bounds(period).map(dayLabel),owner),['2027-01-22',owner?'2027-01-29':'2027-01-28'])
 await p.selectOption('#finWeek','-1')
 assert.deepEqual(await p.evaluate(owner=>owner?earnRange(ledger,[]).map(dayISO):bounds(period).map(dayLabel),owner),['2027-01-01',owner?'2027-02-01':'2027-01-31'])
 await p.waitForTimeout(400)
 await p.screenshot({path:'work/month-'+owner+'.png'})
 await click('finOpen')
 await click('finPick:24325')
 assert.equal(await p.inputValue('#finWeek'),'-1')
 assert.deepEqual(await p.evaluate(owner=>owner?earnRange(ledger,[]).map(dayISO):bounds(period).map(dayLabel),owner),['2027-02-01',owner?'2027-03-01':'2027-02-28'])
 assert.equal(await p.evaluate(()=>finWeeks(2024*12+1).at(-1)[1].getDate()),28)
 await p.evaluate(()=>{
  for(let k=2024*12;k<2030*12;k++){
   const days=finWeeks(k).flatMap(([a,b])=>Array.from({length:b.getDate()-a.getDate()+1},(_,i)=>a.getDate()+i))
   if(days.length!==28||finWeeks(k).length!==4||days.some((d,i)=>d!==i+1))throw Error('month coverage')
  }
 })
}
await test(true)
await p.goto('http://localhost:43127/admin')
await p.locator('[data-act="demo"]').click()
await test(false)
console.log('PASS Owner + Admin Jan/Feb, four 7-day weeks, 72 months without overlap')
}finally{await browser.close()}
})()
