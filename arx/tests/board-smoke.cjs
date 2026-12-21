const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:820}});
 page.setDefaultTimeout(20000);
 const errors=[];
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
 const button=name=>page.getByRole('button',{name,exact:true});
 const click=name=>button(name).click();
 const expectText=text=>page.getByText(text,{exact:false}).first().waitFor({state:'visible'});
 await page.goto(process.env.ARX_URL||'http://127.0.0.1:38773/',{waitUntil:'domcontentloaded'});
 await page.waitForSelector('video[src],.vision-status,.vision-tools b',{timeout:15000});
 console.log('camera tools',await page.locator('.vision-tools').innerText());
 await click('وضعیت سیستم');await expectText('ollama |');console.log('status OK');await click('قطع دوربین');
 await click('فضای سه‌بعدی تخته');await click('ساخت اشکال');await click('مکعب');
 await expectText('1 شکل');console.log('cube OK');
 await click('پاک کردن تخته');await click('رد درخواست');await expectText('1 شکل');
 await click('رویدادهای نشست');await expectText('پاک کردن تخته لغو شد');console.log('reject OK');
 await click('آینه و ترسیم روی تصویر');await expectText('تختهٔ آینه‌ای');
 await click('پاک کردن تخته');await click('تأیید و اجرا');await expectText('0 شکل');console.log('mirror and clear OK');
 await click('نقشه زنده جهان');await click('God’s Eye');
 const flight=page.getByRole('button',{name:/✈/}).first();
 await flight.waitFor({timeout:33000});await flight.click();await expectText('نقطهٔ ثبت‌شده');
 const flightName=await page.locator('.detail strong').textContent();
 await click('کرهٔ ARX');assert.equal(await page.locator('.detail strong').textContent(),flightName);
 console.log('flight',flightName);
 await click('لایه‌ها');await click('God’s Eye');await click('لایه‌ها');
 await page.getByLabel('نوع گزارش').selectOption('quake');await page.getByRole('button',{name:/◎/}).first().waitFor({timeout:30000});
 console.log('quakes OK',await page.locator('.eye-summary').innerText());
 assert.equal(await page.getByRole('button',{name:/✈/}).count(),0);
 await page.setViewportSize({width:390,height:760});
 for(const rail of await page.locator('.arx-rail').all()){const box=await rail.boundingBox();assert(box.x>=0&&box.x+box.width<=390&&box.y>0&&box.y+box.height<=760)}
 console.log('mobile rails OK');assert.deepEqual(errors,[]);
 }catch(e){console.error(e);process.exitCode=1}finally{await browser.close()}
})();
