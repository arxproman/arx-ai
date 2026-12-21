// Browser check of every anatomy tool. Needs a running ARX:
//   ARX_URL=http://127.0.0.1:38773 ARX_SHOTS=/some/dir node tests/anatomy-smoke.cjs
const {chromium}=require(process.env.PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=process.env.ARX_URL||'http://127.0.0.1:38773';
const shots=process.env.ARX_SHOTS;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--use-angle=metal']});
 const errors=[];
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'&&/THREE|shader|WebGL|anatomy/i.test(m.text()))errors.push(m.text())});
  const shot=async name=>{if(shots)await p.screenshot({path:path.join(shots,`anatomy-${name}.png`),timeout:60000})};
  const pass=name=>console.log('PASS',name);
  const anatomy=p.locator('.anx');
  const button=name=>anatomy.getByRole('button',{name,exact:true}).first();
  const pressed=async(l,want)=>assert.equal(await l.getAttribute('aria-pressed'),String(want));

  await p.goto(url+'/?module=anatomy',{waitUntil:'domcontentloaded'});
  await p.locator('.anx canvas').waitFor();
  await p.locator('.anx-loading').waitFor({state:'detached',timeout:45000});
  await p.waitForTimeout(2500);
  await shot('glass');pass('model loads');

  for(const [id,name] of [['clinical','بالینی'],['vascular','گردش خون'],['neural','اعصاب'],['glass','شیشه‌ای']]){
   const tab=anatomy.getByRole('tab',{name,exact:true});
   await tab.click();
   assert.equal(await tab.getAttribute('aria-selected'),'true');
   await p.waitForTimeout(1800);if(id!=='glass')await shot(id);
  }
  pass('four views');

  const rail=p.locator('.anx-rail--layers');
  for(const name of ['اندام‌ها','اسکلت','عضلات','اعصاب','عروق','پوست']){
   const b=rail.getByRole('button',{name,exact:true});
   await pressed(b,true);await b.click();await pressed(b,false);
   if(name!=='پوست')await b.click();
  }
  for(const name of ['عضلات'])await rail.getByRole('button',{name,exact:true}).click();
  await p.waitForTimeout(800);await shot('inside');
  for(const name of ['عضلات','پوست'])await rail.getByRole('button',{name,exact:true}).click();
  pass('six layers');

  const chips=p.locator('.anx-organs button');
  assert.equal(await chips.count(),6);
  for(let i=0;i<6;i++){await chips.nth(i).click();await pressed(chips.nth(i),true)}
  await chips.nth(1).click();await p.waitForTimeout(700);await shot('heart');await chips.nth(1).click();
  await pressed(chips.nth(1),false);
  pass('six organs');

  const slider=p.getByLabel('زاویه دید');
  const angle=async()=>Number(await slider.inputValue());
  const settles=async want=>p.waitForFunction(w=>{const v=Number(document.querySelector('.anx-track input').value);return Math.min(Math.abs(v-w),360-Math.abs(v-w))<6},want);
  await anatomy.getByRole('tab',{name:'پشت',exact:true}).click();await settles(180);await shot('back');
  await p.locator('.anx-ticks button').nth(2).click();await settles(90);
  await anatomy.getByRole('tab',{name:'جلو',exact:true}).click();await settles(0);
  const before=await angle();
  await p.locator('.anx-play').click();await p.waitForTimeout(2500);
  assert.notEqual(await angle(),before);
  await p.locator('.anx-play').click();
  await button('بزرگ‌نمایی').click();await button('بزرگ‌نمایی').click();await p.waitForTimeout(900);await shot('zoom');
  await button('کوچک‌نمایی').click();await button('بازنشانی').click();await settles(0);
  pass('rotate, spin, zoom, reset');

  const box=await p.locator('.anx canvas').boundingBox();
  const side=p.locator('.anw-side');
  await p.waitForTimeout(800);
  await p.mouse.move(box.x+box.width/2,box.y+box.height*.36);await p.waitForTimeout(500);
  await p.mouse.click(box.x+box.width/2,box.y+box.height*.36);
  await side.locator('h3').first().waitFor();
  pass('click on the body picks: '+await side.locator('h3').first().innerText());

  await p.getByLabel('جستجوی ناحیه بدن').fill('زانو');
  const list=p.getByLabel('نواحی بدن').getByRole('button');
  assert.ok(await list.count()>=2);
  await list.filter({hasText:'چپ'}).first().click();
  await side.getByText('زانو چپ').first().waitFor();
  await side.locator('input[type=range]').fill('8');
  await side.getByRole('button',{name:'ثبت برای هر دو سمت'}).click();
  await side.getByRole('button',{name:'ثبت درد'}).click();
  assert.equal(await p.locator('.anw-regions .anw-chip').count(),2);
  await side.getByLabel('یادداشت ناحیه').fill('تست یادداشت');
  await side.getByRole('button',{name:'افزودن یادداشت'}).click();
  await side.locator('.anw-note').getByText('تست یادداشت').waitFor();
  await p.waitForTimeout(900);await shot('pain');
  pass('search, pain on both sides, note');

  await p.reload({waitUntil:'domcontentloaded'});
  await p.locator('.anw-regions .anw-chip').nth(1).waitFor();
  const [download]=await Promise.all([p.waitForEvent('download'),side.getByRole('button',{name:'خروجی'}).click()]);
  assert.equal(download.suggestedFilename(),'arx-anatomy.json');
  pass('records survive reload and export');

  await side.getByRole('button',{name:'دوبعدی'}).click();
  await p.locator('.anw-flat path[aria-label="گردن"]').first().click();
  await side.locator('h3').filter({hasText:'گردن'}).waitFor();await shot('flat');
  await side.getByRole('button',{name:'سه‌بعدی'}).click();
  p.once('dialog',d=>d.accept());
  await side.getByRole('button',{name:'پاک‌کردن همه'}).click();
  assert.equal(await p.locator('.anw-regions .anw-chip').count(),0);
  pass('2D map and clear all');

  await p.goto(url+'/?module=anatomy&embed=1',{waitUntil:'domcontentloaded'});
  await p.locator('.anx canvas').waitFor();
  assert.equal(await p.locator('nav[aria-label="ابزارهای اصلی"]').isVisible(),false);
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(3500);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot('phone');
  pass('embedded and phone size');
  assert.deepEqual(errors,[]);pass('no page or WebGL errors');
 }finally{await browser.close();if(errors.length)console.log(errors.slice(0,5))}
})().catch(e=>{console.error(e);process.exitCode=1});
