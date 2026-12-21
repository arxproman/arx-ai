const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  const page=await browser.newPage({permissions:[]});
  page.setDefaultTimeout(5000);
  const origin='http://127.0.0.1:3384';
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin||url.pathname.startsWith('/api/'))return route.abort();
   return route.continue();
  });
  await page.addInitScript(()=>{
   window.stopCount=0;
   window.speechSynthesis.cancel=()=>window.stopCount++;
   window.speechSynthesis.speak=u=>window.spoken=u.text;
  });
  const click=name=>page.getByRole('button',{name,exact:true}).first().click();
  const open=async()=>{
   await page.getByTitle('تنظیمات',{exact:true}).first().click();
   await click('یادداشت‌ها');
  };
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('arx.notes.v1')));
  const input=page.getByLabel('متن یادداشت');
  await page.goto(origin);
  await open();
  for(const text of ['كتاب اول','دوم']){
   await click('یادداشت تازه');
   await input.fill(text);
   await click('تأیید و ذخیره');
  }
  await page.reload();
  await open();
  await page.getByLabel('جستجوی یادداشت').fill('کتاب');
  await click('ویرایش');
  assert.equal(await input.inputValue(),'كتاب اول');
  await input.fill('نسخه تازه');
  await click('بازخوانی');
  assert.equal(await page.evaluate(()=>window.spoken),'نسخه تازه');
  const before=await page.evaluate(()=>window.stopCount);
  await click('توقف صدا');
  assert.ok(await page.evaluate(()=>window.stopCount)>before);
  await click('ذخیرهٔ تغییرات');
  assert.deepEqual(await saved(),['دوم','نسخه تازه']);
  await page.getByLabel('جستجوی یادداشت').fill('تازه');
  page.once('dialog',dialog=>dialog.accept());
  await click('حذف');
  assert.deepEqual(await saved(),['دوم']);
  await click('ویرایش');
  await input.fill('ویرایش همزمان');
  await page.evaluate(()=>localStorage.setItem('arx.notes.v1','["تغییر دیگر"]'));
  await click('ذخیرهٔ تغییرات');
  await page.locator('dialog [role=alert]').waitFor();
  assert.deepEqual(await saved(),['تغییر دیگر']);
  console.log('PASS notes persistence, filtered edit/delete, speech controls, conflict');
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
