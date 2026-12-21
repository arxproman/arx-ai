// Explicit hardware smoke. No fake camera, frames saved or outbound requests.
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 try{
 const p=await browser.newPage({permissions:['camera']});
 p.on('pageerror',e=>console.error(e.message));
 await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await p.goto('http://127.0.0.1:3384',{waitUntil:'domcontentloaded'});
 const click=name=>p.getByRole('button',{name,exact:true}).first().click();
 await click('X-Ray شیشه‌ای');
 for(const target of ['سر شیشه‌ای','دو دست','تمام‌بدن']){
  await click(target);
  await p.waitForTimeout(3500);
  const state=await p.evaluate(()=>({videos:[...document.querySelectorAll('video')].map(v=>[v.videoWidth,v.videoHeight,v.currentTime,v.srcObject?.active]),status:document.body.innerText.split('\n').filter(t=>/کادر|ردیابی|دوربین|دیده می‌شود/.test(t)).slice(-6)}));
  console.log(target,state);
  if(!state.videos.some(v=>v[0]&&v[2]&&v[3]))throw Error('No live frames');
 }
 }finally{await browser.close()}
})();
