const test=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const cache={};
function load(file){
 if(cache[file])return cache[file];
 const {outputText}=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
 const exports=cache[file]={};
 new Function('exports','require',outputText)(exports,k=>k.startsWith('.')?load(path.join(path.dirname(file),k)+'.ts'):k.startsWith('@/')?load(k.slice(2)+'.ts'):require(k));
 return exports;
}
const {REGIONS,parseAnatomyCommand,checkAnatomyCommand}=load('modules/anatomy/commands.ts');
const records=load('modules/anatomy/records.ts');
const meta=JSON.parse(fs.readFileSync(path.join(root,'public/media/anatomy/kimia-anatomy.json'),'utf8'));

test('3D model, 2D map and MCP tool share the same regions',()=>{
 assert.deepEqual([...REGIONS].sort(),[...meta.regions].sort());
 const server=fs.readFileSync(path.join(root,'plugins/arx-os/server.mjs'),'utf8');
 for(const id of REGIONS)assert.ok(server.includes(`'${id}'`),id);
 assert.ok(meta.anchors['front:knees-left'].p[0]>0);
});
test('spoken requests reach the right part of the body',()=>{
 const cases={'زانو چپ را نشان بده':'front:knees-left','گردن':'front:neck','پشت بازو راست':'back:triceps-right','left knee':'front:knees-left','کمر':'back:lower-back'};
 for(const [text,region] of Object.entries(cases)){
  const got=parseAnatomyCommand(text)?.region;
  assert.ok(got===region||got?.replace(/-(left|right)$/,'')===region,`${text}: ${got}`);
 }
 assert.equal(parseAnatomyCommand('زانوی چپ')?.region,'front:knees-left');
 assert.equal(parseAnatomyCommand('قلب را نشان بده').organ,'heart');
 assert.equal(parseAnatomyCommand('گردش خون').variant,'vascular');
 assert.equal(parseAnatomyCommand('فقط اسکلت').layers.skeleton,true);
 assert.equal(parseAnatomyCommand('سرعت باد چقدر است'),null);
});
test('agent input keeps only known values',()=>{
 assert.equal(checkAnatomyCommand({region:'front:nowhere',organ:'x'}),null);
 assert.deepEqual(checkAnatomyCommand({region:'back:neck',layers:{skin:false,evil:true}}),{region:'back:neck',layers:{skin:false}});
 const {checkAgentCommand}=load('lib/agent-commands.ts');
 assert.equal(checkAgentCommand({type:'open',module:'constructor'}),null);
 assert.deepEqual(checkAgentCommand({type:'open',module:'globe'}),{type:'open',module:'globe'});
});
test('pain and notes mirror, clear and survive damaged storage',()=>{
 let r=records.setPain(records.EMPTY,'front:knees-left',{intensity:8,note:''},true);
 assert.deepEqual(Object.keys(r.pain).sort(),['front:knees-left','front:knees-right']);
 r=records.addNote(r,'front:knees-left',{id:'a',date:'',text:'x'},true);
 assert.equal(records.paintsFor(r,'front:knees-left')['front:knees-left'].color,'#ef4444');
 assert.deepEqual(records.removeNote(r,'a').notes,{});
 assert.deepEqual(records.setPain(r,'front:knees-left',null,true).pain,{});
 assert.deepEqual(records.parseRecords(JSON.stringify(r)),r);
 assert.deepEqual(records.parseRecords('{bad'),records.EMPTY);
 assert.deepEqual(records.parseRecords('{"pain":{"front:neck":{"intensity":99}}}').pain,{});
});
