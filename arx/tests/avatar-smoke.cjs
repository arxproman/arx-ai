const {chromium}=require('playwright'),assert=require('node:assert/strict');
const model=`
export const FilesetResolver={forVisionTasks:async()=>({})};
export const FaceLandmarker={createFromOptions:async()=>({detectForVideo(){
 const f=Array.from({length:478},(_,i)=>({x:.5+Math.sin(i)*.14,y:.5+Math.cos(i)*.18,z:0}));
 f[33].x=.4;f[263].x=.6;return {faceLandmarks:window.block?[f,f]:[f]};
}})};`;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const page=await browser.newPage({viewport:{width:1100,height:780}});
 try{
 page.setDefaultTimeout(12000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/vision/vision_bundle.mjs',route=>route.fulfill({contentType:'application/javascript',body:model}));
 await page.goto(process.env.ARX_URL||'http://127.0.0.1:3137/',{waitUntil:'domcontentloaded'});
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('آواتار زنده').click();
 await page.evaluate(()=>window.block=true);
 await button('رضایت دارم، شروع اسکن').click();
 await page.getByText(/فقط یک چهره/).waitFor();
 assert.equal(await page.locator('dialog progress').getAttribute('value'),'0');
 await page.evaluate(()=>window.block=false);
 const input=page.getByPlaceholder('پیام به ARX');
 await input.waitFor({timeout:50000});
 let payload;
 await page.route('**/api/chat',route=>{
   payload=route.request().postDataJSON();return route.fulfill({json:{text:'سلام آزمایشی'}});
 });
 await input.fill('سلام');await button('ارسال').click();
 await page.getByText('سلام آزمایشی').waitFor();
 assert.deepEqual(payload,{message:'سلام'});
 await button('بستن و پاک کردن').click();
 assert.equal(await page.locator('dialog').count(),0);
 assert.deepEqual(errors,[]);console.log('Avatar scan, multi-face pause, text-only request and dismissal passed');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
