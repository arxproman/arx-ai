'use client';
import { Terminal, Globe, LineChart, UserRound, Hand, PenTool, PersonStanding, Bot, Camera, Gauge } from 'lucide-react';
type Props={onAgent:()=>void;onEye:()=>void;onDesk:()=>void;onMirror:()=>void;air:boolean;onAir:()=>void;active:string;onDraw:()=>void;onXray:()=>void;onCamera:()=>void;onChat:()=>void;onStatus:()=>void;chat:boolean;status:boolean};
export default function NavBarLeft({onAgent,onEye,onDesk,onMirror,air,onAir,active,onDraw,onXray,onCamera,onChat,onStatus,chat,status}:Props){
 const items=[
  [Camera,'بینایی زنده',onCamera,active==='camera'],
  [Hand,'کنترل دست و نگاه',onAir,air],
  [PenTool,'ترسیم دستی',onDraw,active==='draw'],
  [PersonStanding,'آناتومی سه‌بعدی',onXray,active==='xray'],
  [Bot,'گفتگو با مدل',onChat,chat],
  [UserRound,'آواتار زنده',onMirror,false],
  [LineChart,'ترمینال بازار و ابزارها',onDesk,false],
  [Terminal,'ARX Agent',onAgent,false],
  [Globe,'کرهٔ زنده',onEye,false],
  [Gauge,'وضعیت سیستم',onStatus,status],
 ] as const;
 return <aside><nav aria-label="ابزارهای اصلی">
 {items.map(([Icon,label,run,selected])=><button key={label} title={label} aria-label={label} aria-pressed={selected} onClick={run}><Icon size={18}/></button>)}
 </nav></aside>
}
