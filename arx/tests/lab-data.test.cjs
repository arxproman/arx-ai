const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript');
function load(name){
 const exports={};
 const source=fs.readFileSync(require.resolve('../lib/'+name+'.ts'),'utf8');
 new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports);
 return exports;
}
test('vitals require source, finite values and timezone, sort by instant, isolate metrics',()=>{
 const {parseReadings,summarize}=load('vitals');
 const a={metric:'pulse',source:'watch',time:'2026-01-01T10:00:00Z',value:80};
 for(const change of [{source:''},{metric:'spo2',value:120},{time:'2026-01-01'},{value:NaN},{metric:'constructor'}]){
   assert.throws(()=>parseReadings([a,{...a,...change}]));
 }
 const rows=parseReadings([a,{...a,time:'2026-01-01T11:00:00+03:30',value:60},{...a,metric:'spo2',value:98}]);
 const summary=summarize(rows,'pulse');
 assert.equal(summary.mean,70);
 assert.equal(summary.delta,20);
 assert.equal(summary.last,80);
 assert.equal(summarize(rows,'temperature'),null);
});
test('M3U handles CRLF and metadata and skips non-web sources',()=>{
 const {parsePlaylist}=load('public-iptv');
 const text='#EXTM3U\r\n#EXTINF:-1 group-title="News",Live\r\n#EXTVLCOPT:foo\r\nhttps://example.org/live.m3u8\r\n#EXTINF:-1,Other\nfile:///etc/hosts';
 assert.deepEqual(parsePlaylist(text),[{name:'Live',group:'News',url:'https://example.org/live.m3u8'}]);
});
