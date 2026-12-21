'use client';
import {Settings2,Mic,MicOff,RefreshCw} from 'lucide-react';
type Props={mode:string;onSettings:()=>void;onVoice:()=>void;voiceOn:boolean;board:boolean};
export default function NavBar({mode,onSettings,onVoice,voiceOn,board}:Props){
 return <header className="arx-topbar z-50 flex items-center gap-2">
 <strong dir="ltr">ARX</strong><span className="arx-mode">{mode}</span>
 {!board&&<button onClick={onVoice} aria-pressed={voiceOn} title={voiceOn?'توقف شنوندگی صوتی':'شنوندگی صوتی'}>{voiceOn?<MicOff size={18}/>:<Mic size={18}/>}</button>}
 <button onClick={onSettings} title="تنظیمات"><Settings2 size={18}/></button>
 <button data-air-manual="" onClick={()=>window.location.reload()} title="بازخوانی"><RefreshCw size={17}/></button>
 </header>
}
