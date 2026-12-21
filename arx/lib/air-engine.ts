import {loadFaceLandmarker,loadHandLandmarker,type Landmark} from './mediapipe';
import {OneEuroFilter} from './one-euro';
import {HandSlots} from './vision-geometry';
import {AirActions,hit} from './air-actions';
import {calibrate,clamp,distance,eyeVector,handSignal,medianSample,Pinch,TwoFingerClick,targets,type Point,type Mode} from './air-tracking';
export type Settings={range:number;dwell:number;drag:boolean;steady:number};
export type Feedback={message:(text:string)=>void;status:(text:string)=>void;target:(n:number)=>void;drop:()=>void;fail:()=>void};
export function startAir(video:HTMLVideoElement,stream:MediaStream,mode:Exclude<Mode,'off'>,cursor:HTMLElement,
 actions:AirActions,settings:()=>Settings,ui:Feedback){
 let stopped=false,raf=0,lastVideo=-1,lastTick=0,ready=false,failed=0;
 let handModel:Awaited<ReturnType<typeof loadHandLandmarker>>,faceModel:Awaited<ReturnType<typeof loadFaceLandmarker>>;
 let calibration:ReturnType<typeof calibrate>=null,index=0,start=0,samples:number[][]=[],rows:number[][]=[];
 const pinch=new Pinch(),twoFinger=new TwoFingerClick(),slots=new HandSlots();
 let aimed:Point|null=null,offset:Point|null=null,aimedAt=0;
 let owner=-1,lastGood=0,anchor:Point|null=null,pressPoint:Point|null=null,dragging=false;
 let hover:Element|null=null,dwellStart=0,dwellAt:Point|null=null,fired=false,lastStatus='';
 const fx=new OneEuroFilter(mode==='hand'?2.5:1.4,.006),fy=new OneEuroFilter(mode==='hand'?2.5:1.4,.006);
 const status=(text:string)=>{if(lastStatus!==text){lastStatus=text;ui.status(text)}};
 const reset=()=>{
   aimed=offset=null;actions.cancel();pinch.reset();twoFinger.reset();fx.reset();fy.reset();anchor=pressPoint=dwellAt=null;owner=-1;
   hover=null;dragging=fired=false;cursor.hidden=true;lastGood=0;
 };
 const cancel=()=>{reset();samples=[];start=0};
 const resize=()=>{cancel();if(mode!=='hand'){calibration=null;index=0;rows=[];ui.target(0)}};
 const lose=(time:number,text:string)=>{
   status(text);cursor.hidden=true;dwellAt=null;dwellStart=time;
   if(actions.held||pinch.down||time-lastGood>150)reset();
 };
 function sample(time:number,vector:number[]){
   if(!start)start=time;
   status(index<9?'به نقطه نگاه کن و سر را ثابت نگه دار':'بررسی دقت نگاه');
   if(time-start<650)return;
   samples.push(vector);
   if(samples.length<10||time-start<1100)return;
   const median=medianSample(samples);
   const stable=samples.filter(r=>Math.hypot(r[0]-median[0],r[1]-median[1])<.035);
   if(stable.length<8){samples=samples.slice(-8);status('نگاه را روی نقطه ثابت کن');return}
   rows.push(medianSample(stable));index++;samples=[];start=0;
   if(index<targets.length){ui.target(index);return}
   calibration=calibrate(rows);ui.target(-1);
   if(!calibration){ui.message('دقت کافی نبود. روبه‌روی نور بنشین و دوباره تنظیم کن.');ui.fail();return}
   ui.message('خطای بررسی نگاه حدود '+Math.round(calibration.error*100)+'٪ از مقیاس صفحه');
   reset();
 }
 function dwell(p:Point,el:Element|null,time:number){
   const grabbing=actions.held;
   const target=grabbing?null:el;
   const isSurface=!!el&&!el.matches('button,input,select,textarea,[data-air-text]');
   const limit=settings().dwell;
   if(grabbing)actions.move(p);
   if(!grabbing&&!el){hover=null;dwellAt=null;fired=false;return 0}
   if(!dwellAt||target!==hover||distance(dwellAt,p)>(isSurface||grabbing?26:45)){
     hover=target;dwellAt=p;dwellStart=time;fired=false;
   }
   if(fired)return 0;
   const progress=Math.min(1,(time-dwellStart)/limit);
   if(progress>=1){
     fired=true;
     if(grabbing){actions.release(p);ui.drop();hover=el}
     else if(el){
       actions.press(el,p);
       if(settings().drag&&(isSurface||el.matches('[data-air-text]'))){hover=null;status('برای رها کردن در مقصد مکث کن')}
       else actions.release(p);
     }
   }
   return progress;
 }
 function process(time:number){
   const aspect=video.videoWidth/video.videoHeight;
   let direction:Point|undefined,ratio=1,two=1;
   if(mode!=='hand'){
     const faces:Landmark[][]=faceModel.detectForVideo(video,performance.now()).faceLandmarks;
     const features=faces.length===1?eyeVector(faces[0],aspect):null;
     if(!features){
       if(!calibration){samples=[];start=0}
       lose(time,faces.length>1?'فقط یک نفر در قاب باشد':'هر دو چشم باید دیده شوند');return;
     }
     if(!calibration){sample(time,features);return}
     direction=calibration.predict(features);
     if(direction.x<-.18||direction.y<-.18||direction.x>1.18||direction.y>1.18){lose(time,'نگاه خارج از محدوده');return}
   }
   if(mode!=='gaze'){
     const detected=slots.update(handModel.detectForVideo(video,performance.now()).landmarks,time);
     if(owner<0)owner=detected.findIndex(Boolean);
     const hand=detected[owner],signal=hand&&handSignal(hand,aspect,settings().range);
     if(!signal){lose(time,'دست را مقابل دوربین بگیر');return}
     if(mode==='hand')direction=signal.point;
     ratio=signal.ratio;two=signal.twoFinger;
   }
   if(!direction)return;
   if(!Number.isFinite(direction.x+direction.y)){lose(time,'در انتظار ردیابی');return}
   lastGood=time;
   const t=time/1000;
   const filtered={x:fx.filter(clamp(direction.x)*(innerWidth-1),t),y:fy.filter(clamp(direction.y)*(innerHeight-1),t)};
   if(!anchor||distance(anchor,filtered)>settings().steady*(mode==='hand'?1:2.5))anchor=filtered;
   let p=anchor,progress=0;
   if(mode!=='gaze'){
     // Two-finger (index+middle knuckles) = LEFT click / drag, with epsilon
     // deadzone and hold hysteresis for tremor-free, precise control.
     const tf=two;
     const tfEdge=twoFinger.update(tf,time);
     // Thumb+index pinch = RIGHT click (context menu), one shot.
     if(!pinch.down&&ratio>.50){aimed=p;aimedAt=time}
     const edge=pinch.update(ratio,time);
     if(edge==='press'){
       // A pinch while drag is active is still a right click at the cursor.
       if(!actions.held){
         const el=hit(p,mode==='hand'?12:22);
         actions.click(el,p,'right');
       }
     }
     if(tfEdge==='press'){
       pressPoint=mode==='hand'&&aimed&&time-aimedAt<240&&distance(aimed,p)<64?aimed:p;
       offset={x:pressPoint.x-p.x,y:pressPoint.y-p.y};
       dragging=false;actions.press(hit(pressPoint,mode==='hand'?12:22),pressPoint);
     }
     if(pressPoint&&offset){
       p={x:Math.max(0,Math.min(innerWidth-1,p.x+offset.x)),y:Math.max(0,Math.min(innerHeight-1,p.y+offset.y))};
       if(distance(p,pressPoint)>(mode==='hand'?12:30)&&tf>.42)dragging=true;
       if(!dragging)p=pressPoint;
       if(tfEdge==='release'){actions.release(p);pressPoint=null;aimed=offset=null;dragging=false}
       else if(dragging&&tf<.44)actions.move(p);
     }
     status(!twoFinger.down&&tf>.42?'دو انگشت را نزدیک کن (کلیک چپ)':
       pinch.armed&&!pinch.down?'شست و اشاره را بزن (کلیک راست)':
       'دو انگشت = چپ · شست+اشاره = راست');
   }
   const target=hit(p,mode==='hand'?12:22);
   actions.hover(target,p);
   if(mode==='gaze'){
     status(actions.held?'در مقصد مکث کن':settings().drag?'روی نقطهٔ شروع مکث کن':'مکث برای کلیک');
     progress=dwell(p,target,time);
   }
   cursor.hidden=false;cursor.style.transform='translate3d('+p.x+'px,'+p.y+'px,0)';
   cursor.dataset.held=String(actions.held);cursor.style.setProperty('--progress',progress*360+'deg');
 }
 function frame(time:number){
   if(stopped)return;
   raf=requestAnimationFrame(frame);
   if(!ready||document.hidden||!document.hasFocus())return;
   if(video.readyState<2||!video.videoWidth||video.currentTime===lastVideo){
     if(time-lastTick>=230){reset();status('در انتظار تصویر')};return;
   }
   // Expired palm slots can be reused even if the video resumes without
   // an intervening empty frame. Drop the previous gesture first.
   if(time-lastTick>=230)cancel();
   lastVideo=video.currentTime;lastTick=time;
   try{process(time);failed=0}catch{
     cancel();if(++failed>8){ui.message('ردیابی متوقف شد. دوربین را دوباره وصل کن.');ui.fail()}
   }
 }
 status('راه‌اندازی ردیاب…');video.srcObject=stream;
 Promise.all([video.play(),mode==='gaze'?null:loadHandLandmarker(),mode==='hand'?null:loadFaceLandmarker()]).then(([,hand,face])=>{
   if(stopped)return;
   handModel=hand;faceModel=face;ready=true;
   if(mode!=='hand')ui.target(0);
 }).catch(()=>{if(!stopped){ui.message('بارگذاری دوربین یا مدل ناموفق بود');ui.fail()}});
 window.addEventListener('blur',cancel);window.addEventListener('resize',resize);
 document.addEventListener('visibilitychange',cancel);
 raf=requestAnimationFrame(frame);
 return ()=>{stopped=true;cancelAnimationFrame(raf);cancel();video.srcObject=null;
   window.removeEventListener('blur',cancel);window.removeEventListener('resize',resize);
   document.removeEventListener('visibilitychange',cancel)};
}
