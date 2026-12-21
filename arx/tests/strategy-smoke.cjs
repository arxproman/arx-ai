const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 try{
   const page=await browser.newPage({permissions:[]});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(25000);
   await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
   const home=()=>page.goto('http://127.0.0.1:3384',{waitUntil:'domcontentloaded'});
   const click=name=>page.getByRole('button',{name,exact:true}).first().click();
   await home();
   await click('ARX Agent');
   await page.getByLabel('فرمان ایجنت').fill('وضعیت رم');
   await click('اجرا');
   await page.locator('dialog pre').first().waitFor();
   assert.match(await page.locator('dialog li').first().innerText(),/پایان یافت/);
   await click('آزمون ETH');
   await page.locator('dialog pre').filter({hasText:'ETH_USDT'}).waitFor();
   console.log('PASS command history, RAM and ETH');
   await page.getByLabel('گفتگو با Omega محلی').check();
   await page.getByLabel('فرمان ایجنت').fill('What is 23 + 12? Only output the number.');
   await click('ارسال');
   await page.locator('dialog li').first().locator('pre').filter({hasText:'35'}).waitFor({timeout:65000});
   console.log('PASS Omega via local Ollama');
   await page.keyboard.press('Escape');
   await click('ترمینال بازار و ابزارها');
   await click('مقایسهٔ ۹ استراتژی روزانه · Gate');
   await page.getByText(/BTC_USDT.*روز آزمون/).waitFor();
   await page.getByText(/سیگنال محاسبه‌شده برای/).waitFor();
   await page.getByText(/ثبت محلی برای روز کامل بعدی/).waitFor();
   await page.locator('summary').filter({hasText:'شکست کانال'}).click();
   await page.getByText(/بیشترین افت سرمایه/).filter({visible:true}).first().waitFor();
   console.log('PASS strategy comparison');
   await home();
   await click('God’s Eye');
   await page.getByText('God’s Eye · ARX',{exact:true}).waitFor();
   await click('تخمین ثانیه‌ای · حداکثر ۱۲۰ ثانیه');
   await page.getByRole('button',{name:'آخرین موقعیت گزارش‌شده'}).waitFor();
   assert.deepEqual(errors,[]);
   console.log('PASS globe mode and observation toggle');
 }finally{await browser.close()}
})();
