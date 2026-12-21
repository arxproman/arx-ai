'use client';
import { Wrench, DraftingCompass, Globe2, ScanFace, Layers3, Shapes, ShieldCheck, History } from 'lucide-react';
import type { Tray } from './tool-tray';
import {FlaskConical,HeartPulse} from 'lucide-react';
type Props={
 active:string; env:'virtual'|'mirror'; tray:Tray|null; pending:boolean;
 onStudio:()=>void; onDraft:()=>void; onMap:()=>void;
 onLab:(mode:'science'|'health')=>void;
 onBoard:(env:'virtual'|'mirror')=>void; onTray:(tray:Tray)=>void;
};
export default function RightBar({active,env,tray,pending,onStudio,onDraft,onMap,onBoard,onTray,onLab}:Props){
 const items=[
  [FlaskConical,'برد شیمی، فیزیک و ریاضی',()=>onLab('science'),active==='science'],
  [HeartPulse,'MindLab · علائم حیاتی',()=>onLab('health'),active==='health'],
  [Globe2,'نقشه زنده جهان',onMap,active==='map'],
  [ScanFace,'آینه و ترسیم روی تصویر',()=>onBoard('mirror'),active==='draw'&&env==='mirror'],
  [Layers3,'فضای سه‌بعدی تخته',()=>onBoard('virtual'),active==='draw'&&env==='virtual'],
  [Shapes,'ساخت اشکال',()=>onTray('shapes'),tray==='shapes'],
  [DraftingCompass,'بلوپرینت و مهندسی',onDraft,active==='engineering'],
  [Wrench,'کارگاه Blender و Craft',onStudio,false],
  [ShieldCheck,'تأیید اقدامات',()=>onTray('approval'),tray==='approval'],
  [History,'رویدادهای نشست',()=>onTray('events'),tray==='events'],
 ] as const;
 return <aside><nav aria-label="کارگاه و نقشه">
 {items.map(([Icon,label,run,selected])=><button key={label} title={label} aria-label={label} aria-pressed={selected} onClick={run}>
   <Icon size={18}/>{Icon===ShieldCheck&&pending&&<i className="pending-dot"/>}
 </button>)}
 </nav></aside>
}
