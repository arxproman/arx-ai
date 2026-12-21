const test=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path');
const {renderToStaticMarkup}=require('react-dom/server');
const React=require('react');
test('engine approval question reaches UI without another provider call',async t=>{
 const {POST}=load('app/api/chat/route.ts');
 const env={...process.env};
 process.env.ARX_DATA_DIR=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'arx-'));
 t.after(()=>{process.env=env});
 for(const key of ['NINEROUTER_URL','OMNIROUTE_URL','ARX_CHAT_SERVICE_URL'])delete process.env[key];
 const urls=[];
 t.mock.method(global,'fetch',async url=>{
   urls.push(url);
   return Response.json({type:'confirm',id:'confirm_0',question:'اجرا شود؟'});
 });
 const request=origin=>new Request('http://localhost:3000/api/chat',{method:'POST',
   headers:{origin,host:'localhost:3000','content-type':'application/json'},body:JSON.stringify({message:'test'})});
 assert.equal((await POST(request('https://other.example'))).status,403);
 const reply=await (await POST(request('http://localhost:3000'))).json();
 assert.equal(reply.id,'confirm_0');
 assert.equal(reply.text,'اجرا شود؟');
 assert.deepEqual(urls,['http://127.0.0.1:17771/api/chat']);
});
function load(name,mocks={}){
 const source=fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
 const exports={};
 new Function('exports','require',outputText)(exports,k=>mocks[k]??(k.startsWith('@/')?load(k.slice(2)+'.ts',mocks):require(k)));
 return exports;
}
test('camera and board each have a single voice control and distinct shortcuts',()=>{
 const rails=['nav-bar','nav-bar-left','right-bar','voice-command-panel'].map(name=>load('components/'+name+'.tsx').default);
 for(const board of [true,false]){
  const html=rails.slice(0,board?4:3).map(C=>renderToStaticMarkup(React.createElement(C,{board,mode:'ARX',level:0,active:false}))).join('');
  const titles=Array.from(html.matchAll(/title="([^"]+)"/g),m=>m[1]);
  assert.equal(titles.length,new Set(titles).size);
  assert.equal(titles.filter(t=>t.includes('صوتی')).length,1);
  for(const label of ['آینه و ترسیم روی تصویر','فضای سه‌بعدی تخته','تأیید اقدامات','ساخت اشکال','رویدادهای نشست','وضعیت سیستم','نقشه زنده جهان','آناتومی سه‌بعدی'])assert.ok(titles.includes(label),label);
 }
});
test('approval rejects cross-site and malformed requests and forwards original id',async()=>{
 const {POST}=load('app/api/confirm/route.ts');
 const req=(id,origin='http://127.0.0.1:3000')=>new Request('http://127.0.0.1:3000/api/confirm',{method:'POST',headers:{origin,host:'127.0.0.1:3000','content-type':'application/json'},body:JSON.stringify({yes:false,id})});
 assert.equal((await POST(req('123','https://example.com'))).status,403);
 assert.equal((await POST(req(''))).status,400);
 const original=global.fetch;
 let payload;
 try{
  global.fetch=async(url,options)=>{payload=JSON.parse(options.body);return Response.json({text:'ok'})};
  assert.equal((await POST(req('abc'))).status,200);
  assert.deepEqual(payload,{id:'abc',yes:false});
 }finally{global.fetch=original}
});
test('switching to two-hand zoom cancels a marker grip',async()=>{
 const frames=[],ends=[];
 let hands=[];
 const hand=x=>Array.from({length:21},(_,i)=>({x,y:i===0?.8:.4}));
 const mock={'./mediapipe':{loadHandLandmarker:async()=>({detectForVideo:()=>({landmarks:hands})})},'./vision-geometry':{HandSlots:class{update(h){return [h[0],h[1]]}}}};
 const {mapHands}=load('lib/map-hands.ts',mock);
 const video={readyState:4,videoWidth:1000,videoHeight:600,currentTime:0};
 global.document={createElement:()=>({style:{},dataset:{},remove(){}})};
 global.requestAnimationFrame=fn=>frames.push(fn);global.cancelAnimationFrame=()=>{};
 try{
  const stop=mapHands(video,{clientWidth:1000,clientHeight:600,appendChild(){}},{status(){},start(){},move(){},zoom(){},end:(p,click,cancel)=>ends.push({click,cancel})});
  await Promise.resolve();
  for(const frame of [[hand(.2)],[hand(.2),hand(.8)]]){hands=frame;frames.shift()(++video.currentTime*50)}
  assert.deepEqual(ends,[{click:false,cancel:true}]);stop();
 }finally{delete global.document;delete global.requestAnimationFrame;delete global.cancelAnimationFrame}
});
