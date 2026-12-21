'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ClipboardPaste,Copy,Eye,Hand,MousePointer2,Scan,SquareDashedMousePointer,X} from 'lucide-react';
import {AirActions} from '@/lib/air-actions';
import {startAir,type Settings} from '@/lib/air-engine';
import {targets,type Mode} from '@/lib/air-tracking';
type Props={open:boolean;setOpen:(v:boolean)=>void;stream:MediaStream|null;mode:Mode;setMode:(m:Mode)=>void;retry:()=>void};
export default function AirControl({open,setOpen,mode,setMode,stream,retry}:Props){
 const video=useRef<HTMLVideoElement>(null),cursor=useRef<HTMLDivElement>(null);
 const [target,setTarget]=useState(-1),[status,setStatus]=useState(''),[note,setNote]=useState('');
 const [config,change]=useState<Settings>({range:.74,dwell:1050,steady:4,drag:false});
 const configRef=useRef(config);configRef.current=config;
 const [actions]=useState(()=>new AirActions(setNote));
 const [revision,bump]=useState(0);
 const on=mode!=='off';
 useEffect(()=>{if(!note)return;const t=setTimeout(()=>setNote(''),4500);return()=>clearTimeout(t)},[note]);
 useEffect(()=>{
   setTarget(-1);
   if(!stream||mode==='off')return;
   return startAir(video.current!,stream,mode,cursor.current!,actions,()=>configRef.current,{
     status:setStatus,message:setNote,target:setTarget,drop:()=>change(c=>({...c,drag:false})),
     fail:()=>{setMode('off');setOpen(true)}
   });
 },[mode,stream,actions,revision,setMode,setOpen]);
 useEffect(()=>{
   function stop(e:KeyboardEvent){if(e.key==='Escape'&&(on||open)){e.stopImmediatePropagation();setOpen(false);setMode('off')}}
   window.addEventListener('keydown',stop,true);return()=>window.removeEventListener('keydown',stop,true);
 },[on,open,setMode,setOpen]);
 useEffect(()=>{if(!stream&&on){setMode('off');setOpen(true)}},[stream,on,setMode,setOpen]);
 const choose=(m:Mode)=>{setMode(m);setOpen(false);change(c=>({...c,drag:false}));bump(n=>n+1)};
 const settings=[['range','محدودهٔ حرکت دست',.45,1,.05],['steady','حذف لرزش (پیکسل)',1,10,1],['dwell','مکث نگاه (میلی‌ثانیه)',600,2200,100]] as const;
 const modes=[['hand','اشاره با دست',Hand],['hybrid','نگاه و پینچ',MousePointer2],['gaze','فقط نگاه',Eye]] as const;
 return <>
 <video ref={video} autoPlay playsInline muted className="air-video"/>
 <div hidden ref={cursor} className="air-pointer"/>
 {open&&<aside className="tool-tray status air-options" role="dialog" aria-label="کنترل بدون لمس">
 <header><strong>کنترل بدون لمس</strong><button aria-label="بستن راهنمای کنترل" onClick={()=>setOpen(false)}><X size={16}/></button></header>
 {!stream&&<button onClick={retry}>اتصال دوربین</button>}
 {modes.map(([value,label,Icon])=><button key={value} disabled={!stream} aria-pressed={mode===value} onClick={()=>choose(value)}><Icon size={17}/>{label}</button>)}
 <small>برای کلیک شست و اشاره را به هم برسان و باز کن. برای کشیدن، پینچ را تا مقصد نگه دار. در حالت نگاه، نقطه‌ها را با سر ثابت دنبال کن. با Esc کنترل را متوقف کن.</small>
 {settings.map(([key,label,min,max,step])=><label key={key}>{label} · {config[key]}<input type="range" min={min} max={max} step={step} value={config[key]} onChange={e=>change({...config,[key]:Number(e.target.value)})}/></label>)}
 <small>کپی و پیست در همین صفحه انجام می‌شود. با انتخاب پیام، کل آن کپی‌پذیر است. برای ژست‌های اصلی دو دست، کنترل را خاموش کن.</small>
 {on&&<button onClick={()=>choose('off')}>توقف کنترل</button>}
 </aside>}
 {on&&target>=0&&<div className="air-calibration">
 <div><b>تنظیم نگاه · {target+1} / {targets.length}</b><p>{status}</p><button onClick={()=>choose('off')}>لغو · Esc</button></div>
 <i key={target} style={{left:targets[target].x*100+'%',top:targets[target].y*100+'%'}}/>
 </div>}
 {on&&target<0&&<div className="air-dock" data-air-dock onMouseDown={e=>e.preventDefault()}>
 <span>{status}</span>
 {([['select','انتخاب همه',Scan],['copy','کپی',Copy],['paste','پیست',ClipboardPaste],['up','پیمایش بالا',ArrowUp],['down','پیمایش پایین',ArrowDown]] as const).map(([id,name,Icon])=><button key={id} title={name} aria-label={name} onClick={()=>actions.edit(id)}><Icon size={17}/></button>)}
 {mode==='gaze'&&<button title="گرفتن و رها کردن" aria-pressed={config.drag} onClick={()=>change({...config,drag:!config.drag})}><SquareDashedMousePointer size={18}/></button>}
 <button title="توقف کنترل بدون لمس" onClick={()=>choose('off')}><X size={17}/></button>
 </div>}
 {note&&<output className="air-note">{note}</output>}
 </>
}
