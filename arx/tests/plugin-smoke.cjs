// End-to-end check: settings page -> provider -> gateway, and MCP server -> open ARX window.
// Needs a running ARX with a throwaway ARX_DATA_DIR, the same one passed here.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const http=require('node:http'),path=require('node:path'),readline=require('node:readline');
const url=process.env.ARX_URL||'http://127.0.0.1:38773';
if(!process.env.ARX_DATA_DIR)throw Error('Set ARX_DATA_DIR so your own settings are not changed');
const pass=name=>console.log('PASS',name);

const model=http.createServer((req,res)=>{
 let body='';req.on('data',c=>body+=c).on('end',()=>{
  res.writeHead(200,{'Content-Type':'application/json'});
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
  const last=JSON.parse(body).messages.at(-1).content;
  res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'echo: '+last}}]}));
 });
});
const mcp=spawn(process.execPath,[path.join(__dirname,'../plugins/arx-os/server.mjs')],{env:{...process.env,ARX_URL:url},stdio:['pipe','pipe','inherit']});
const waiting=new Map();let id=0;
readline.createInterface({input:mcp.stdout}).on('line',l=>{const m=JSON.parse(l);waiting.get(m.id)?.(m);waiting.delete(m.id)});
const rpc=(method,params)=>new Promise(r=>{waiting.set(++id,r);mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')});
const tool=async(name,args={})=>{const {result}=await rpc('tools/call',{name,arguments:args});return result};

(async()=>{
 await new Promise(r=>model.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'chrome',args:['--use-angle=metal']});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(15000);
  await p.goto(url+'/?module=board',{waitUntil:'load'});
  await p.locator('.arx-topbar').getByTitle('تنظیمات').click();
  const settings=p.getByLabel('مدل‌ها و مسیریاب');
  await settings.getByRole('button',{name:/^LM Studio/}).click();
  await settings.getByLabel('نشانی').fill(`http://127.0.0.1:${model.address().port}/v1`);
  await settings.getByRole('button',{name:'بررسی اتصال'}).click();
  await settings.getByText('وصل است، 1 مدل').waitFor();
  assert.equal(await settings.getByLabel('مدل',{exact:true}).inputValue(),'test-model');
  if(process.env.ARX_SHOTS)await p.screenshot({path:path.join(process.env.ARX_SHOTS,'settings.png'),timeout:60000});
  await settings.getByRole('button',{name:'ذخیره و روشن کردن'}).click();
  await p.waitForFunction(()=>document.querySelector('input[aria-label="روشن بودن LM Studio"]').checked);
  await p.keyboard.press('Escape');
  pass('provider connected from settings');

  const {result}=await rpc('initialize',{protocolVersion:'2025-06-18'});
  assert.equal(result.serverInfo.name,'arx');
  assert.equal((await rpc('tools/list')).result.tools.length,5);
  assert.equal((await tool('arx_ask',{prompt:'سلام'})).content[0].text,'echo: سلام');
  pass('MCP question goes through the gateway');

  assert.match((await tool('arx_anatomy',{region:'back:neck'})).content[0].text,/Done in 1/);
  await p.locator('.anw-side h3').filter({hasText:'گردن'}).waitFor();
  await p.locator('.anx canvas').waitFor();
  await p.waitForFunction(()=>{const v=Number(document.querySelector('.anx-track input')?.value);return Math.abs(v-180)<8});
  await tool('arx_anatomy',{organ:'heart'});
  await p.waitForFunction(()=>document.querySelectorAll('.anx-organs button')[1]?.getAttribute('aria-pressed')==='true');
  pass('agent moves the anatomy');

  await p.getByRole('button',{name:'توضیح با مدل'}).click();
  await p.getByText(/^echo: ناحیهٔ/).waitFor();
  pass('anatomy question answered in chat');

  await tool('arx_open',{module:'science'});
  await p.getByRole('button',{name:'برد شیمی، فیزیک و ریاضی'}).and(p.locator('[aria-pressed=true]')).waitFor();
  assert.equal((await tool('arx_open',{module:'nope'})).isError,true);
  assert.equal((await tool('arx_anatomy',{region:'front:nowhere'})).isError,true);
  pass('module switch, bad input refused');

  const plain=(route,init)=>fetch(url+route,init).then(r=>r.status);
  assert.equal(await plain('/api/providers'),403);
  assert.equal(await plain('/api/providers',{method:'PATCH',headers:{origin:'https://evil.example'},body:'{}'}),403);
  assert.equal(await plain('/api/agent',{method:'POST',body:'{}'}),401);
  assert.equal(await plain('/api/v1/chat/completions',{method:'POST',body:'{}'}),401);
  pass('outside callers are refused');
 }finally{await browser.close();mcp.kill();model.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
