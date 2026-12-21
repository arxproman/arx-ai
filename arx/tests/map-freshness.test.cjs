const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript');
const exportsObject={};
new Function('exports',ts.transpileModule(fs.readFileSync(require.resolve('../lib/map-data.ts'),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText)(exportsObject);
const {observationAge,isStale,feedPeriods}=exportsObject;
test('ages reflect source observation without inventing movement',()=>{
 const now=1000000;
 assert.equal(observationAge(now-3000,now),'۳ ثانیه پیش');
 assert.equal(observationAge(now-65000,now),'۱ دقیقه پیش');
 assert.equal(observationAge(now+60000,now),'زمان مشاهده نامشخص');
 assert.equal(isStale(now-361000,now,feedPeriods.adsb),true);
 assert.equal(isStale(now-1000,now,feedPeriods.adsb),false);
 assert.equal(isStale(undefined,now,feedPeriods.adsb),true);
 assert.ok(feedPeriods.adsb>=180);
});
test('knots project east across antimeridian and freeze at two minutes',()=>{
 const m={kind:'flight',lat:0,lon:179.99,speed:360,track:90,observedAt:1000};
 const project=exportsObject.estimatedPosition;
 assert.ok(Math.abs(project(m,61000).lon+179.91)<.001);
 assert.deepEqual(project(m,121000),project(m,450000));
 assert.equal(project({...m,track:undefined},2000).lon,m.lon);
 assert.equal(project(m,0),m);
});
