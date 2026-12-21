'use client';
import { useEffect, useRef, useState } from 'react';
import { Eye, Camera, ScanFace, Hand, ScanSearch, ImagePlus, CircleOff, Video, RotateCcw, Blend, FlipHorizontal2 } from 'lucide-react';
import { loadFaceLandmarker, loadHandLandmarker, loadObjectDetector, loadSelfieSegmenter, type Landmark } from '@/lib/mediapipe';
import { HandSlots, drawHand, drawFace } from '@/lib/vision-geometry';
import { Portrait, type Background } from '@/lib/portrait';

type Props = {active:boolean; stream:MediaStream|null; onRetry:()=>void};
type Detection = {boundingBox:{originX:number;originY:number;width:number;height:number};categories:{categoryName:string;score:number}[]};
type Tool = 'hands'|'face'|'objects'|'portrait';
const labels = {hands:'دست‌ها',face:'چهره',objects:'اشیا',portrait:'پس‌زمینه'};
function drawObjects(ctx: CanvasRenderingContext2D, detected: Detection[], mirrored:boolean) {
  const size=Math.max(15,ctx.canvas.width/68);
  ctx.save();
  ctx.lineWidth=Math.max(1.5,size/11);ctx.font='600 '+size+'px system-ui';ctx.direction='ltr';
  for(const {boundingBox:b,categories} of detected){
    if (!b || !categories[0]) continue;
    const label=categories[0].categoryName+' · '+Math.round(categories[0].score*100)+'%';
    ctx.strokeStyle='#9bbdff';ctx.strokeRect(b.originX,b.originY,b.width,b.height);
    ctx.save();
    ctx.translate(b.originX+(mirrored?b.width:0),b.originY);
    if(mirrored) ctx.scale(-1,1);
    ctx.fillStyle='rgba(4,17,34,.86)';ctx.fillRect(0,0,ctx.measureText(label).width+14,size*1.6);
    ctx.fillStyle='#cee3ff';ctx.fillText(label,7,size*1.14);ctx.restore();
  }
  ctx.restore();
}

export default function CameraView({active,stream,onRetry}:Props) {
  const video=useRef<HTMLVideoElement>(null),overlay=useRef<HTMLCanvasElement>(null),processed=useRef<HTMLCanvasElement>(null);
  const [iris,setIris]=useState(true);
  const [tools,setTools]=useState({hands:true,face:true,objects:false});
  const [mirrored,setMirrored]=useState(true);
  const [background,setBackground]=useState<Background>('off');
  const [image,setImage]=useState<HTMLImageElement|null>(null);
  const [imageError,setImageError]=useState(false);
  const [status,setStatus]=useState<Partial<Record<Tool,'loading'|'ready'|'error'>>>({});
  const [counts,setCounts]=useState({hands:0,face:0,objects:0,fps:0});
  const [retry,setRetry]=useState(0);
  const upload = useRef(0);

  useEffect(()=>{
    const v=video.current;
    if(!v || !stream || !active) return;
    v.srcObject=stream;
    void v.play().catch(()=>{});
    return ()=>{v.pause();v.srcObject=null;};
  },[stream,active]);

  useEffect(()=>{
    const v=video.current, canvas=overlay.current, out=processed.current;
    const ctx=canvas?.getContext('2d');
    if(!active || !stream || !v || !canvas || !ctx || !out) return;
    let cancelled=false, raf=0, lastTime=-1, lastUI=performance.now(),frames=0;
    let faceAt=-Infinity,objectAt=-Infinity;
    let faces:Landmark[][]=[], objects:Detection[]=[];
    const tracker=new HandSlots(), portrait=new Portrait(out);
    const models:Partial<Record<Tool,any>>={};
    const states:Partial<Record<Tool,'loading'|'ready'|'error'>>={};
    const mark=(key:Tool, state:'loading'|'ready'|'error')=>{
      if(cancelled || states[key]===state) return;
      states[key]=state;setStatus({...states});
    };
    setStatus({});setCounts({hands:0,face:0,objects:0,fps:0});
    out.style.visibility='hidden';
    function load(key:Tool, loader:()=>Promise<any>) {
      mark(key,'loading');
      loader().then(model=>{if(!cancelled) models[key]=model;}).catch(()=>mark(key,'error'));
    }
    if(tools.hands) load('hands',loadHandLandmarker);
    if(tools.face) load('face',loadFaceLandmarker);
    if(tools.objects) load('objects',loadObjectDetector);
    if(background!=='off') load('portrait',loadSelfieSegmenter);
    const render=(now:number)=>{
      raf=requestAnimationFrame(render);
      if(v.readyState<2 || !v.videoWidth || lastTime===v.currentTime) return;
      lastTime=v.currentTime;frames++;
      const w=v.videoWidth,h=v.videoHeight;
      if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
      ctx.clearRect(0,0,w,h);
      let hands: (Landmark[]|null)[]=[];
      if(models.hands) {
        try {
          hands=tracker.update(models.hands.detectForVideo(v,performance.now()).landmarks || [],now);
          mark('hands','ready');
        } catch {mark('hands','error');}
      }
      if(models.face && now-faceAt>=42){
        faceAt=now;
        try {faces=models.face.detectForVideo(v,performance.now()).faceLandmarks || [];mark('face','ready');}
        catch {faces=[];mark('face','error');}
      }
      if(models.objects && now-objectAt>=260){
        objectAt=now;
        try {objects=models.objects.detectForVideo(v,performance.now()).detections || []; mark('objects','ready');}
        catch {objects=[];mark('objects','error');}
      }
      if(models.portrait){
        try {
          portrait.draw(v,models.portrait,performance.now(),background==='image'?image:null);
          out.style.visibility='visible';mark('portrait','ready');
        } catch {out.style.visibility='hidden';mark('portrait','error');}
      }
      drawObjects(ctx,objects,mirrored);
      faces.forEach(f=>drawFace(ctx,f,w,h,true,iris));
      hands.forEach((hand,i)=>{if(hand)drawHand(ctx,hand,w,h,i);});
      if(now-lastUI>=950){
        setCounts({hands:hands.filter(Boolean).length,face:faces.length,objects:objects.length,fps:Math.round(frames*1000/(now-lastUI))});
        frames=0;lastUI=now;
      }
    };
    raf=requestAnimationFrame(render);
    return ()=>{cancelled=true;cancelAnimationFrame(raf);ctx.clearRect(0,0,canvas.width,canvas.height);out.style.visibility='hidden';};
  },[active,stream,tools,background,image,mirrored,retry,iris]);

  function choose(mode:Background) {upload.current++;setImageError(false);setBackground(mode);}
  function chooseFile(file?:File) {
    if(!file) return;
    if(file.size>20*1024*1024 || !/^image\/(png|jpeg|webp)$/.test(file.type)){setImageError(true);return;}
    const url=URL.createObjectURL(file),img=new Image(),id=++upload.current;
    img.onload=()=>{ URL.revokeObjectURL(url);if(id===upload.current){setImage(img);choose('image');} };
    img.onerror=()=>{URL.revokeObjectURL(url);if(id===upload.current)setImageError(true);};
    img.src=url;
  }
  const keys=Object.keys(status) as Tool[];
  const failed=keys.filter(k=>status[k]==='error').map(k=>labels[k]).join('، ');
  const loading=keys.filter(k=>status[k]==='loading').map(k=>labels[k]).join('، ');
  return <section hidden={!active} className="arx-vision absolute inset-0 z-10" aria-label="بینایی ARX">
    {stream ? <div className="absolute inset-0" style={{transform:mirrored?'scaleX(-1)':'none'}}>
      <video ref={video} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" style={{visibility:background==='off'?'visible':'hidden'}}/>
      <canvas ref={processed} className="absolute inset-0 h-full w-full object-cover"/>
      <canvas ref={overlay} className="absolute inset-0 h-full w-full object-cover"/>
    </div>:<div className="absolute inset-0 grid place-items-center"><div className="text-center text-sm text-arx-muted">
      <Camera className="mx-auto mb-4 h-10 w-10 text-arx-accent"/>برای نمایش تصویر، دسترسی دوربین را فعال کن
      <button onClick={onRetry} className="btn-arx-primary mx-auto mt-4 flex gap-2"><RotateCcw size={15}/>اتصال دوربین</button>
    </div></div>}
    <div className="vision-tools">
      {([['hands',Hand],['face',ScanFace],['objects',ScanSearch]] as const).map(([k,Icon])=>
        <button key={k} title={'تشخیص '+labels[k]} aria-label={'تشخیص '+labels[k]} aria-pressed={tools[k]} onClick={()=>setTools(s=>({...s,[k]:!s[k]}))}>
          <Icon size={17}/><span>{labels[k]}</span>{stream && tools[k] && <b>{status[k]==='ready'?counts[k]:status[k]==='error'?'!':'…'}</b>}
        </button>)}
      <i/>
      <button title="ردیابی عنبیه" aria-label="ردیابی عنبیه" aria-pressed={tools.face&&iris} onClick={()=>{setIris(!tools.face||!iris);if(!tools.face)setTools(s=>({...s,face:true}))}}><Eye size={17}/><span>عنبیه</span></button>
      <button title="بازتاب آینه" aria-label="بازتاب آینه" aria-pressed={mirrored} onClick={()=>setMirrored(v=>!v)}><FlipHorizontal2 size={17}/></button>
      <button title="پس‌زمینه اصلی" aria-label="پس‌زمینه اصلی" aria-pressed={background==='off'} onClick={()=>choose('off')}><CircleOff size={17}/></button>
      <button title="محو کردن پس‌زمینه" aria-label="محو کردن پس‌زمینه" aria-pressed={background==='blur'} onClick={()=>choose('blur')}><Blend size={17}/></button>
      <label title="انتخاب تصویر پس‌زمینه" data-on={background==='image'}><ImagePlus size={17}/><input aria-label="انتخاب تصویر پس‌زمینه" type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={e=>{chooseFile(e.target.files?.[0]);e.target.value='';}}/></label>
      <a href="https://meet.google.com/new" title="ایجاد جلسه در Google Meet" target="_blank" rel="noreferrer"><Video size={17}/></a>
    </div>
    {stream && <div className="vision-status" role="status">
      <span dir="ltr">{counts.fps || '—'} FPS</span>
      {tools.hands && <span>{counts.hands} از ۲ دست</span>}
      {imageError && <span>تصویر PNG، JPEG یا WebP تا ۲۰ مگابایت انتخاب کن</span>}
      {loading && <span>بارگذاری {loading}…</span>}
      {failed && <button className="text-amber-300" onClick={()=>setRetry(x=>x+1)}>خطای {failed} · تلاش دوباره</button>}
    </div>}
  </section>;
}
