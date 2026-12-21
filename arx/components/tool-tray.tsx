'use client';
import {useState} from 'react';
import {X,Box,Circle,Square,Minus,Orbit} from 'lucide-react';
import {arxEmit} from '@/lib/bus';
export type Tray='status'|'events'|'approval'|'shapes';
export type Entry={at:number;text:string};
export type Pending={id:string;question:string;local?:boolean};
const titles={status:'وضعیت سیستم',events:'رویدادهای نشست',approval:'تأیید اقدامات',shapes:'ساخت اشکال'};
const shapes=[['line','خط',Minus],['circle','دایره',Circle],['square','مربع',Square],['cube','مکعب',Box],['sphere','کره',Orbit]] as const;
const cameras:Record<string,string>={active:'روشن',idle:'خاموش',requesting:'در حال اتصال',denied:'دسترسی مسدود',error:'در دسترس نیست'};
type Props={tray:Tray;close:()=>void;events:Entry[];pending?:Pending;respond:(yes:boolean)=>void;busy:boolean;
 camera:string;voice:boolean;backend:string;services:Record<string,boolean>;toggleCamera:()=>void};
export default function ToolTray({tray,close,events,pending,respond,busy,camera,voice,backend,services,toggleCamera}:Props){
 const [color,setColor]=useState("#65f6d1");
 return <aside role="dialog" aria-label={titles[tray]} className={'tool-tray '+tray}>
 <header><strong>{titles[tray]}</strong><button aria-label="بستن پنل" onClick={close}><X size={16}/></button></header>
 {tray==='shapes'&&<><label className="flex items-center justify-between">رنگ شکل<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label><div className="shape-menu">{shapes.map(([shape,label,Icon])=><button key={shape} onClick={()=>{arxEmit({type:'shape',shape,color});close()}}><Icon color={color} size={21}/>{label}</button>)}</div></>}
 {tray==='status'&&<>
 <p>دوربین <b>{cameras[camera]}</b></p>
 <button onClick={toggleCamera}>{camera==='active'||camera==='requesting'?'قطع دوربین':'اتصال دوبارهٔ دوربین'}</button>
 <p>دستور صوتی <b>{voice?'روشن':'خاموش'}</b></p>
 <p>موتور در دسترس</p><b dir="ltr">{backend}</b>
 <hr/><small>سرویس‌های محلی</small>
 {Object.entries(services).map(([name,ok])=><p key={name}><span dir="ltr">{name}</span><span style={{color:ok?'#74f6d5':'#adbfcb'}}>{ok?'متصل':'قطع'}</span></p>)}
 </>}
 {tray==='events'&&<ol>{events.map((e,i)=><li key={e.at+'-'+i}><time>{new Date(e.at).toLocaleTimeString('fa-IR')}</time> {e.text}</li>)}</ol>}
 {tray==='approval'&&(pending?<><div>{pending.question}</div>
 <footer data-air-manual=""><button disabled={busy} onClick={()=>respond(false)}>رد درخواست</button>
 <button disabled={busy} onClick={()=>respond(true)}>تأیید و اجرا</button></footer></>:<div>درخواستی در انتظار تأیید نیست.</div>)}
 </aside>
}
