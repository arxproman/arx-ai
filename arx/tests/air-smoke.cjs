const {chromium}=require('playwright'),assert=require('node:assert/strict');
const model=`
export const FilesetResolver={forVisionTasks:async()=>({})};
export const HandLandmarker={createFromOptions:async()=>({detectForVideo(){
 const {x=.5,y=.5,pinch=false}=window.hand||{};
 const h=Array.from({length:21},()=>({x:.5-(x-.5)*.74,y:.5+(y-.5)*.74,z:0}));
 h[0].y+=.19;h[4].x+=pinch?.012:.105;
 return {landmarks:[h]};
}})};
export const FaceLandmarker={createFromOptions:async()=>({detectForVideo(){
 const r=document.querySelector('.air-calibration i')?.getBoundingClientRect();
 const {x,y}=r?{x:(r.x+r.width/2)/innerWidth,y:(r.y+r.height/2)/innerHeight}:window.eyes||{x:.5,y:.5};
 const f=Array.from({length:478},()=>({x:.5,y:.5,z:0}));
 for(const [l,b,c,t,d,u] of [[33,133,468,159,145,.41],[362,263,473,386,374,.59]]){
   f[l].x=u-.04;f[b].x=u+.04;f[t].y=.47;f[d].y=.53;
   f[c].x=u+(x-.5)*.015;f[c].y=.5+(y-.5)*.018;
 }
 f[1].y=.57;return {faceLandmarks:[f]};
}})};
`;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const page=await browser.newPage({viewport:{width:1100,height:780}});
 try{
 page.setDefaultTimeout(12000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/vision/vision_bundle.mjs',route=>route.fulfill({contentType:'application/javascript',body:model}));
 await page.goto(process.env.ARX_URL||'http://127.0.0.1:3137/',{waitUntil:'domcontentloaded'});
 const button=name=>page.getByRole('button',{name,exact:true});
 const point=async locator=>{const b=await locator.boundingBox();return {x:(b.x+b.width/2)/1100,y:(b.y+b.height/2)/780}};
 async function pinch(locator){
   await page.waitForTimeout(550);console.log(await locator.getAttribute("aria-label")||"message");
   const pos=await point(locator);
   await page.evaluate(p=>window.hand=p,pos);
   await page.waitForTimeout(450);
   await page.waitForFunction(e=>e.hasAttribute('data-air-focus'),await locator.elementHandle());
   await page.evaluate(()=>{window.hand.x+=.025;window.hand.pinch=true});
   await page.waitForSelector('.air-pointer[data-held=true]');
   await page.evaluate(()=>window.hand.pinch=false);
   await page.waitForSelector('.air-pointer[data-held=false]');
 }
 await button('کنترل دست و نگاه').click();await button('اشاره با دست').click();
 await page.waitForSelector('.air-pointer:not([hidden])');
 await pinch(button('گفتگو با مدل'));
 const msg=page.locator('[data-air-text]').first();await msg.waitFor();
 const input=page.getByPlaceholder('پیام را بنویسید…');
 await pinch(msg);await pinch(button('کپی'));await pinch(input);await pinch(button('پیست'));
 assert.equal(await input.inputValue(),await msg.innerText());
 console.log('Hand pinch, chat selection and internal clipboard passed');
 await page.keyboard.press('Escape');await page.waitForSelector('.air-dock',{state:'hidden'});
 await button('کنترل دست و نگاه').click();await button('فقط نگاه').click();
 await page.waitForSelector('.air-calibration');
 await page.waitForSelector('.air-calibration',{state:'hidden',timeout:60000});
 const pos=await point(button('وضعیت سیستم'));await page.evaluate(p=>window.eyes=p,pos);
 await page.getByRole('dialog',{name:'وضعیت سیستم'}).waitFor();
 console.log('11 gaze targets and dwell passed');
 await page.keyboard.press('Escape');await page.waitForSelector('.air-dock',{state:'hidden'});
 assert.deepEqual(errors,[]);console.log('Emergency stop passed');
 }catch(e){console.error(e.message.slice(0,420));console.log((await page.locator('body').innerText()).slice(-580));process.exitCode=1}finally{await browser.close()}
})();
