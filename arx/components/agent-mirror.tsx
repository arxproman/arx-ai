'use client';
import {useEffect,useRef,useState} from 'react';
import {loadFaceLandmarker,type Landmark} from '@/lib/mediapipe';
import {useAudioMeter} from '@/lib/use-audio-meter';
import {portraitAvatar} from '@/lib/portrait-avatar';

export default function AgentMirror({stream,close}:{stream:MediaStream|null;close:()=>void}){
 const video=useRef<HTMLVideoElement>(null), canvas=useRef<HTMLCanvasElement>(null);
 const [phase,setPhase]=useState<'consent'|'scan'|'ready'|'error'>('consent');
 const [mic,setMic]=useState<MediaStream|null>(null), levels=useAudioMeter(mic);
 const meter=useRef(levels);meter.current=levels;
 const [hz,setHz]=useState(0),[seconds,setSeconds]=useState(0);
 const [status,show]=useState(''),[question,ask]=useState(''),[busy,wait]=useState(false);
 const talking=useRef(false),request=useRef<AbortController|null>(null);
 const recognition=useRef<{abort:()=>void}|null>(null);
 const [consented,agree]=useState(false);
 useEffect(()=>{const v=video.current!;v.srcObject=stream;return ()=>{v.srcObject=null}},[stream]);
 useEffect(()=>()=>{request.current?.abort();recognition.current?.abort();window.speechSynthesis?.cancel()},[]);
 useEffect(()=>{
  if(!consented||!stream)return;
  let disposed=false,timer=0,audio:MediaStream|undefined,dispose:(()=>void)|undefined;
  const frame=document.createElement('canvas'),pitches:number[]=[];
  let best=-Infinity,points:Landmark[]=[],elapsed=0,last=0,previous=-1;
  function stop(){audio?.getTracks().forEach(t=>t.stop());if(!disposed)setMic(null)}
  function fail(){stop();if(!disposed){setPhase('error');show('اسکن یا نمایش سه‌بعدی در دسترس نیست. دوربین، اتصال و WebGL را بررسی کنید.')}}
  async function begin(){
   setPhase('scan');show('در حال آماده‌سازی دوربین و مدل چهره…');
   try{audio=await navigator.mediaDevices.getUserMedia({audio:true})}catch{}
   if(disposed){stop();return}
   setMic(audio??null);
   const detector=await loadFaceLandmarker();
   function tick(){
    if(disposed)return;
    try{
     const v=video.current!,now=performance.now();
     if(v.readyState>=2&&v.currentTime!==previous){
      previous=v.currentTime;
      const faces:Landmark[][]=detector.detectForVideo(v,now).faceLandmarks;
      const f=faces[0],span=f?.length>=468?Math.abs(f[263].x-f[33].x):0;
      if(faces.length!==1||span<.07||f.slice(0,468).some(p=>p.x<0||p.x>1||p.y<0||p.y>1)){
       last=0;show('فقط یک چهره را کامل و نزدیک، روبه‌روی دوربین نگه دارید.');
      }else{
       show(audio?'روبه‌روی دوربین بمانید و چند جمله بگویید.':'میکروفن در دسترس نیست. اسکن چهره ادامه دارد.');
       if(last)elapsed+=Math.min(250,now-last);
       last=now;setSeconds(Math.floor(elapsed/1000));
       const {pitch,level}=meter.current;
       if(level>.025&&pitch>=70&&pitch<=400)pitches.push(pitch);
       const score=span-(Math.abs(f[1].x-(f[33].x+f[263].x)/2)+Math.abs(f[33].y-f[263].y)+Math.abs(f[13].y-f[14].y))*2;
       if(score>best){
        best=score;frame.width=v.videoWidth;frame.height=v.videoHeight;
        frame.getContext('2d')!.drawImage(v,0,0);
        points=f.map(({x,y,z})=>({x,y,z}));
       }
       if(elapsed>=30000){
        stop();setHz(Math.round(pitches.sort((a,b)=>a-b)[Math.floor(pitches.length/2)]||0));
        dispose=portraitAvatar(canvas.current!,frame,points,()=>talking.current);
        setPhase('ready');show('آواتار آماده است. از ARX بپرسید.');return;
       }
      }
     }
     timer=window.setTimeout(tick,85);
    }catch{fail()}
   }
   tick();
  }
  begin().catch(fail);
  return ()=>{disposed=true;clearTimeout(timer);stop();dispose?.();frame.width=0};
 },[consented,stream]);
 async function send(){
  if(!question.trim()||busy)return;
  const controller=new AbortController();request.current=controller;
  wait(true);show('در حال دریافت پاسخ…');
  try{
   const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:question.trim()}),signal:controller.signal});
   const data=await res.json();
   if(controller.signal.aborted)return;
   if(!res.ok||!data.text||data.type==='confirm')throw Error();
   show(data.text);ask('');
   if(window.speechSynthesis){
    speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(data.text);
    u.lang='fa-IR';u.pitch=hz?Math.min(1.5,Math.max(.65,hz/165)):1;
    u.onstart=()=>{talking.current=true};u.onend=u.onerror=()=>{talking.current=false};
    speechSynthesis.speak(u);
   }
  }catch{if(!controller.signal.aborted)show('پاسخ دریافت نشد. برای فرمان‌های نیازمند تأیید از پنل گفتگو استفاده کنید.')}
  finally{if(!controller.signal.aborted)wait(false)}
 }
 function dictate(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){show('تبدیل گفتار در این مرورگر فعال نیست. متن را تایپ کنید.');return}
  window.speechSynthesis?.cancel();recognition.current?.abort();
  const r=new SR();recognition.current=r;r.lang='fa-IR';
  r.onresult=(e:any)=>ask(e.results[0][0].transcript);
  r.onerror=()=>show('گفتار دریافت نشد. دوباره تلاش کنید.');
  r.start();show('گوش می‌دهم… متن را پیش از ارسال بررسی کنید.');
 }
 const ready=phase==='ready';
 return <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={close} dir="rtl" aria-label="آواتار زنده" className="m-auto w-[94vw] max-w-3xl rounded-3xl border border-teal-300/30 bg-slate-950 p-5 text-white backdrop:bg-black/80">
 <header className="flex items-center justify-between"><strong className="text-teal-300">آواتار زنده · ARX</strong><button onClick={close}>بستن و پاک کردن</button></header>
 <div className="relative my-4 h-[42dvh] overflow-hidden rounded-2xl bg-gradient-to-t from-cyan-950 to-slate-950">
 <canvas ref={canvas} className="h-full w-full"/>
 <video ref={video} muted autoPlay playsInline className={'absolute bottom-0 left-0 -scale-x-100 object-contain '+(ready?'w-1/4 rounded-xl':'h-full w-full')}/>
 </div>
 {phase==='consent'?<><p>فقط برای چهره و صدای خودتان. در ۳۰ ثانیه تصویر مناسب و زیر و بمی صدا در حافظهٔ همین نشست پردازش می‌شوند. خروجی، مدل سطح صورت و صدای مصنوعی است.</p>
 <button className="mt-4 rounded-xl bg-teal-300 px-5 py-2 text-black" disabled={!stream} onClick={e=>{if(e.isTrusted)agree(true)}}>{stream?'رضایت دارم، شروع اسکن':'منتظر دسترسی دوربین'}</button></>:null}
 {phase==='scan'&&<div><progress className="w-full accent-teal-300" max={30} value={seconds}/>{seconds} / ۳۰ ثانیه</div>}
 <p role="status" className="max-h-24 overflow-auto">{status}</p>
 {ready&&<><small>صدای مصنوعی · {hz?hz+' Hz':'تنظیم پیش‌فرض'} · دیکته ممکن است صدا را به سرویس مرورگر بفرستد. متن ارسال‌شده به مدل ARX می‌رود.</small>
 <form className="mt-3 flex gap-3" onSubmit={e=>{e.preventDefault();void send()}}>
 <input className="min-w-0 flex-1 rounded-xl bg-white/10 p-3" placeholder="پیام به ARX" value={question} disabled={busy} onChange={e=>ask(e.target.value)}/>
 <button type="button" disabled={busy} onClick={dictate}>دیکته</button><button disabled={busy||!question.trim()} className="text-teal-300">ارسال</button></form></>}
 </dialog>
}
