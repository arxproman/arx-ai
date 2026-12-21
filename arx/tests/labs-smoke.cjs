const {chromium}=require(process.env.PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 try{
 const p=await browser.newPage({permissions:[]});
 p.setDefaultTimeout(7500);
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='127.0.0.1'||url.protocol==='blob:'||url.hostname.endsWith('.rtve.es')||url.hostname==='iptv-org.github.io')return route.continue();
   return route.abort();
 });
 await p.goto(process.env.ARX_URL||'http://127.0.0.1:3384',{waitUntil:'domcontentloaded'});
 const click=name=>p.getByRole('button',{name,exact:true}).first().click();
 await click('برد شیمی، فیزیک و ریاضی');
 await p.locator('main button').filter({hasText:/26Fe$/}).click();
 await p.getByText('Iron',{exact:true}).waitFor();
 await click('فیزیک');await click('محاسبه');
 await p.getByText('برد (m)').first().waitFor();
 await click('ریاضی');await click('محاسبه');
 await p.getByText('[3,2]',{exact:true}).waitFor();
 console.log('PASS science Fe/projectile/quadratic');
 await click('MindLab · علائم حیاتی');
 await p.locator('main input[type=checkbox]').last().check();
 for(const n of [70,80]){
  await p.getByLabel('مقدار (bpm)').fill(String(n));await click('ثبت اندازه‌گیری');
 }
 await p.getByText('75 bpm',{exact:true}).waitFor();
 await click('پاک‌کردن همه و لغو رضایت');
 assert.equal(await p.getByText('75 bpm',{exact:true}).count(),0);
 console.log('PASS MindLab mean and revocation');
 await click('بلوپرینت و مهندسی');
 await p.getByText('محاسبات مهندسی',{exact:true}).click();
 await p.getByLabel('نوع محاسبه').selectOption({index:1});
 await p.getByText('σ = 10 MPa',{exact:true}).waitFor();
 console.log('PASS engineering stress');
 await click('ترمینال بازار و ابزارها');
 await click('IPTV');
 const started=Date.now();
 await click('RTVE 24h');
 await p.waitForFunction(()=>{const v=document.querySelector('dialog video');return v&&v.videoWidth>0&&!v.paused&&v.readyState>=2&&v.getVideoPlaybackQuality().totalVideoFrames>5},null,{timeout:25000});
 console.log('PASS live TV',Date.now()-started,'ms',await p.locator('dialog video').evaluate(v=>[v.videoWidth,v.currentTime]));
 await click('توقف پخش');
 assert.equal(await p.locator('dialog video').count(),0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
