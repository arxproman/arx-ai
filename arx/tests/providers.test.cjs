const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
const cache={};
function load(file){
 if(cache[file])return cache[file];
 const {outputText}=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}});
 const exports=cache[file]={};
 new Function('exports','require',outputText)(exports,k=>k.startsWith('@/')?load(k.slice(2)+'.ts'):require(k));
 return exports;
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'arx-providers-'));
process.env.ARX_DATA_DIR=dir;
for(const k of Object.keys(process.env))if(/^(NINEROUTER|OMNIROUTE|ARX_OLLAMA)_/.test(k))delete process.env[k];
const p=load('lib/providers.ts');
const seen=[];
const server=http.createServer((req,res)=>{
 let body='';req.on('data',c=>body+=c).on('end',()=>{
  seen.push({url:req.url,headers:req.headers,body:body&&JSON.parse(body)});
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
  if(req.url.startsWith('/limited'))return send(429,{error:'key sk-secret is over its limit'});
  if(req.url==='/moved/v1/chat/completions'){res.writeHead(302,{Location:'/ok/v1/chat/completions'});return res.end()}
  if(req.url==='/claude/v1/messages')return send(200,{content:[{type:'text',text:'from claude'}]});
  if(req.url==='/ok/v1/models')return send(200,{data:[{id:'m1'},{id:'m2'}]});
  if(JSON.parse(body).stream){res.writeHead(200,{'Content-Type':'text/event-stream'});return res.end('data: {"x":1}\n\n')}
  send(200,{choices:[{message:{content:'hello'}}]});
 });
});
let base;
test.before(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port});
test.after(()=>{server.close();fs.rmSync(dir,{recursive:true})});

test('keys stay in a private file and never reach the page',()=>{
 p.changeProvider({id:'ollama',baseUrl:base+'/limited/v1',model:'a',key:'sk-secret',enabled:true});
 assert.equal(fs.statSync(path.join(dir,'providers.json')).mode&0o777,0o600);
 const shown=p.readConfig().providers.map(p.toPublic);
 assert.ok(!JSON.stringify(shown).includes('sk-secret'));
 assert.equal(shown.find(x=>x.id==='ollama').hasKey,true);
});
test('a failing provider hands over to the next and hides its key',async()=>{
 p.changeProvider({id:'lmstudio',baseUrl:base+'/ok/v1',model:'m1',enabled:true});
 const {answer,attempts}=await p.chat([{role:'user',content:'hi'}]);
 assert.equal(answer.text,'hello');
 assert.equal(answer.provider.id,'lmstudio');
 assert.match(attempts[0].error,/429/);
 assert.ok(!attempts[0].error.includes('sk-secret'));
});
test('Claude uses its own message format',async()=>{
 p.changeProvider({id:'anthropic',baseUrl:base+'/claude/v1',model:'claude-opus-5-5',key:'k',enabled:true});
 const {answer}=await p.chat([{role:'system',content:'s'},{role:'user',content:'hi'}],'anthropic/claude-opus-5-5');
 assert.equal(answer.text,'from claude');
 const last=seen.at(-1);
 assert.equal(last.headers['x-api-key'],'k');
 assert.equal(last.body.system,'s');
 assert.equal(last.body.messages.length,1);
});
test('the gateway keeps tools and streaming',async()=>{
 const {response}=await p.forward({model:'arx-auto',stream:true,tools:[{type:'function'}],messages:[]},new AbortController().signal);
 assert.equal(await response.text(),'data: {"x":1}\n\n');
 assert.equal(seen.at(-1).body.tools.length,1);
 assert.equal(seen.at(-1).body.model,'m1');
});
test('changing the server drops the old key, and redirects are refused',async()=>{
 p.changeProvider({id:'ollama',baseUrl:'http://localhost:1/v1'});
 assert.equal(p.readConfig().providers.find(x=>x.id==='ollama').key,'');
 p.changeProvider({id:'ollama',baseUrl:base+'/moved/v1',key:'k2'});
 const {answer}=await p.chat([{role:'user',content:'hi'}],'ollama/a');
 assert.equal(answer,null);
});
test('unsafe or incomplete settings are refused',()=>{
 for(const change of [{id:'custom',baseUrl:'http://example.com/v1'},{id:'custom',baseUrl:'file:///etc'},{id:'openai',enabled:true},{id:'nope'}])assert.throws(()=>p.changeProvider(change));
});
test('local-only skips online providers and order is respected',()=>{
 p.changeProvider({id:'openai',model:'x',enabled:true,key:'k'});
 p.setLocalOnly(true);
 assert.ok(p.route(p.readConfig()).every(x=>x.local));
 p.setLocalOnly(false);
 p.changeProvider({id:'lmstudio',move:-1});
 const ids=p.route(p.readConfig()).map(x=>x.id);
 assert.ok(ids.indexOf('lmstudio')<ids.indexOf('ollama'));
});
test('only the ARX page and token holders get in',()=>{
 const g=load('lib/guard.ts');
 const req=headers=>new Request('http://x/',{headers});
 assert.equal(g.fromArxPage(req({host:'127.0.0.1:3000',origin:'http://127.0.0.1:3000'})),true);
 assert.equal(g.fromArxPage(req({host:'127.0.0.1:3000',origin:'https://evil.example'})),false);
 assert.equal(g.fromArxPage(req({host:'evil.example',origin:'http://evil.example'})),false);
 assert.equal(g.fromArxPage(req({host:'127.0.0.1:3000'})),false);
 assert.equal(g.hasToken(req({host:'127.0.0.1:3000',authorization:'Bearer '+p.readConfig().token})),true);
 assert.equal(g.hasToken(req({host:'127.0.0.1:3000',authorization:'Bearer x'})),false);
});
test('a damaged settings file is reported, not replaced',()=>{
 const file=path.join(dir,'providers.json');const good=fs.readFileSync(file);
 fs.writeFileSync(file,'{bad');
 assert.throws(()=>p.readConfig(),/Cannot read/);
 assert.equal(fs.readFileSync(file,'utf8'),'{bad');
 fs.writeFileSync(file,good);
});
