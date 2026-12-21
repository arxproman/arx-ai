const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript');
function load(file,resolve=require){
 const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(require.resolve('../lib/'+file+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,resolve);
 return exports;
}
const {calibrate,targets,handSignal,Pinch,eyeVector}=load('air-tracking');
const {HandSlots}=load('vision-geometry',()=>({}));
test('voice notes preserve text including commands and do not match ordinary speech',()=>{
 const {localIntent}=load('voice-intent');
 assert.deepEqual(localIntent('رایان، یادداشت: دوربین را خاموش کن ABC'),{kind:'draft',text:'دوربین را خاموش کن ABC'});
 assert.equal(localIntent('یادداشت‌ها').kind,'list');
 assert.equal(localIntent('رایان توقف!').kind,'stop');
 assert.equal(localIntent('توقف کنترل'),null);
 assert.equal(localIntent('درباره یادداشت بگو'),null);
});
const palm=x=>Array.from({length:21},()=>({x,y:.5}));
test('palm identity survives reordered detections, crossing and occlusion',()=>{
 const slots=new HandSlots();
 slots.update([palm(.3),palm(.7)],0);
 slots.update([palm(.57),palm(.43)],50);
 const crossed=slots.update([palm(.44),palm(.56)],100);
 assert.equal(crossed[0][9].x,.56);
 assert.equal(slots.update([palm(.31)],150)[0],null);
 assert.equal(slots.update([palm(.18),palm(.82)],200)[0][9].x,.82);
});
test('distant replacement cannot inherit an active slot',()=>{
 const slots=new HandSlots();
 slots.update([palm(.1)],0);
 assert.equal(slots.update([palm(.9)],20)[0],null);
 assert.deepEqual(slots.update([palm(NaN)],40),[null,null]);
 assert.ok(slots.update([palm(.5)],260)[0]);
});
test('pinch needs open hand, stable press and confirmed release',()=>{
 const p=new Pinch();const events=[.1,.1,.64,.29,.48,.27,.26,.41,.56,.43,.63,.65].map((v,i)=>p.update(v,i*60)).filter(Boolean);
 assert.deepEqual(events,['press','release']);
 p.reset();assert.equal(p.update(.2,1000),undefined);assert.equal(p.armed,false);
});
test('hand pose uses palm scale and mirrored workspace',()=>{
 const hand=Array.from({length:21},()=>({x:.7,y:.5}));hand[0].y=.75;hand[4].x=.74;
 const result=handSignal(hand,1,.8);assert.ok(Math.abs(result.point.x-.25)<1e-6);assert.ok(Math.abs(result.ratio-.16)<1e-6);
 hand[0].y=.5;assert.equal(handSignal(hand,1,.8),null);
});
test('gaze calibration validates unseen checks and rejects flat or inconsistent signals',()=>{
 const rows=targets.map(({x,y})=>[.15*x-.06,.08*y-.04,.12,.24,.51,.52]);
 const fit=calibrate(rows);assert.ok(fit&&fit.error<.03);
 assert.equal(calibrate(rows.map(()=>rows[0])),null);
 rows[10]=rows[0];assert.equal(calibrate(rows),null);
 assert.equal(eyeVector([],1.3),null);
 assert.equal(eyeVector(Array(478).fill({x:.4,y:.5}),1.3),null);
});
test('3D grab follows drag then restores on tracking loss',()=>{
 const T=require('three'),{boardGrab}=load('board-grab');
 const camera=new T.PerspectiveCamera(50,1,.04,50);camera.position.z=4;camera.updateMatrixWorld();
 const object=new T.Group();object.add(new T.Mesh(new T.BoxGeometry(.5,.5,.5),new T.MeshBasicMaterial()));
 const grab=boardGrab({getBoundingClientRect:()=>({left:0,top:0,width:800,height:800})},camera,[{object,baseY:0}]);
 grab.start({clientX:400,clientY:400});
 assert.equal(grab.move({clientX:600,clientY:480}),true);assert.ok(object.position.x>.8);
 grab.end(true);assert.equal(object.position.x,0);
 grab.start({clientX:400,clientY:400});grab.move({clientX:600,clientY:480});grab.end();assert.ok(object.position.x>.8);
});
