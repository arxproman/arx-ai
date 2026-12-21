'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, XCircle, Sparkles } from 'lucide-react';
import AirControl from '@/components/air-control';
import type {Mode as ControlMode} from '@/lib/air-tracking';
import EngineeringBoard from '@/components/engineering-board';
import ScienceBoard from '@/components/science-board';
import MindLab from '@/components/mind-lab';
import CreativeTools from '@/components/creative-tools';
import WorldMap from '@/components/world-map';

import Blackboard from '@/components/blackboard';
import CameraView from '@/components/camera-view';
import AgentMirror from '@/components/agent-mirror';
import AnatomyModule from '@/modules/anatomy';
import {parseAnatomyCommand,type AnatomyCommand} from '@/modules/anatomy/commands';
import {useAgentCommands} from '@/lib/use-agent-commands';
import {isModuleId,type ModuleId} from '@/lib/modules';
import VoiceCommandPanel from '@/components/voice-command-panel';
import ChatPanel from '@/components/chat-panel';
import SettingsPanel from '@/components/settings-panel';
import ProviderSettings from '@/components/provider-settings';
import {localIntent} from '@/lib/voice-intent';
import ToolTray,{type Tray,type Entry,type Pending} from '@/components/tool-tray';
import NavBar from '@/components/nav-bar';
import ArxAgent from '@/components/arx-agent';
import Desk from '@/components/desk';
import NavBarLeft from '@/components/nav-bar-left';
import RightBar from '@/components/right-bar';

import ParticleBackground from '@/components/particle-background';
import { useCamera } from '@/lib/use-camera';
import { useAudioMeter } from '@/lib/use-audio-meter';
import { arxEmit, arxOn, type ShapeKind } from '@/lib/bus';

type Mode = 'draw' | 'camera' | 'xray' | 'map' | 'engineering' | 'science' | 'health';

const SHAPE_WORDS: [RegExp, ShapeKind][] = [
  [/کره|سphon|sphere|گوی/, 'sphere'],
  [/مکعب|cube/, 'cube'],
  [/خط|line|۱د/, 'line'],
  [/دایره|circle|۲د/, 'circle'],
  [/مربع|square/, 'square'],
];

export default function Home() {
  const [viewMode, setViewMode] = useState<Mode>('camera');
  const [anatomy, setAnatomy] = useState<AnatomyCommand | null>(null);
  const [embed, setEmbed] = useState(false);
  const [question, setQuestion] = useState<string | null>(null);
  const [creative,setCreative]=useState(false);
  const [tool,setTool]=useState<'mechanical'|'electronics'|'systems'>('mechanical');
  const [chatOn, setChatOn] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [engineLoopOn, setEngineLoopOn] = useState(false);
  const [engineLoopBusy, setEngineLoopBusy] = useState(false);
  const [agent,setAgent]=useState(false);
  const [desk,setDesk]=useState(false);
  const [portrait,setPortrait]=useState(false);
  const [settingsOn, setSettingsOn] = useState(false);
  const [profile,setProfile] = useState({rate:1.05,pitch:1,particles:true});
  const [remember,setRemember] = useState(false);
  const [storageError,setStorageError] = useState(false);
  const profileKey = 'arx.twin.preferences.v1';
  useEffect(()=>{
    try {
      const p=JSON.parse(localStorage.getItem(profileKey) || 'null');
      if(p && Number.isFinite(p.rate) && p.rate>=.7 && p.rate<=1.4 &&
          Number.isFinite(p.pitch) && p.pitch>=.7 && p.pitch<=1.3 && typeof p.particles==='boolean'){
        setProfile({rate:p.rate,pitch:p.pitch,particles:p.particles});
        setRemember(true);
      }
    } catch {setStorageError(true)}
  },[]);
  function updateProfile(next:typeof profile, persist=remember){
    setProfile(next);
    try {
      if(persist)localStorage.setItem(profileKey,JSON.stringify(next));
      else localStorage.removeItem(profileKey);
      setRemember(persist);
      setStorageError(false);
    } catch {setStorageError(true)}
  }
  const [airOpen,setAirOpen]=useState(false);
  const [control,setControl]=useState<ControlMode>('off');
  const [tray,setTray]=useState<Tray|null>(null);
  const [requests,setRequests]=useState<Pending[]>([]);
  const pending=requests[0];
  const enqueue=(action:Pending)=>setRequests(old=>old.some(item=>item.id===action.id&&item.local===action.local)?old:[...old,action]);
  const [mapMode,setMapMode]=useState<'earth'|'google'|'godseye'>('google');
  const [busy,setBusy]=useState(false);
  const [services,setServices]=useState<Record<string,boolean>>({});
  const [env,setEnv]=useState<'mirror'|'virtual'>('virtual');
  const [events,setEvents]=useState<Entry[]>([]);
  const record=useCallback((text:string)=>setEvents(old=>[{text:text.slice(0,240),at:Date.now()},...old.slice(0,59)]),[]);
  const [modelBackend, setModelBackend] = useState('در حال بررسی…');
  const toggleTray=(t:Tray)=>{setAirOpen(false);setChatOn(false);setTray(old=>old===t?null:t)};
  const navigate=(mode:Mode)=>{setAirOpen(false);setTray(null);setChatOn(false);setViewMode(mode)};
  const board=(target:'virtual'|'mirror')=>{
    navigate('draw');arxEmit({type:'board-env',env:target});
    if(target==='mirror'&&!stream)void startCamera();
  };
  const [interim, setInterim] = useState('');
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);


  const { stream, status: cameraStatus, start: startCamera,stop:stopCamera } = useCamera(true);
  const { level } = useAudioMeter(stream);

  const recRef = useRef<any>(null);
  const [draft,setDraft]=useState<string|null>(null);
  const [notes,setNotes]=useState<string[]>([]);
  const [editing,setEditing]=useState<number|null>(null);
  const [noteQuery,setNoteQuery]=useState('');
  const normalizeNote=(s:string)=>s.normalize('NFKC').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ').trim().toLowerCase();
  const matchesNote=(s:string)=>normalizeNote(s).includes(normalizeNote(noteQuery));
  const [noteError,setNoteError]=useState(false);
  const noteDialog=useRef<HTMLDialogElement>(null);
  const voiceRequest=useRef<AbortController|null>(null);
  const stopVoice=useCallback(()=>{
    voiceOnRef.current=false;
    setVoiceOn(false);
    voiceRequest.current?.abort();
    window.speechSynthesis?.cancel();
    speakingRef.current=false;
    try { recRef.current?.abort(); } catch {}
    setInterim('');
  },[]);
  const openNotes=useCallback((text:string|null)=>{
    stopVoice();
    setDraft(text);
    setEditing(null);
    setNoteQuery('');
    try {
      const saved=JSON.parse(localStorage.getItem('arx.notes.v1')||'[]');
      if(!Array.isArray(saved)||!saved.every(n=>typeof n==='string'))throw Error();
      setNotes(saved);setNoteError(false);
    } catch {setNotes([]);setNoteError(true)}
    noteDialog.current?.showModal();
  },[stopVoice]);
  function writeNotes(next:string[]){
    try {
      const current=JSON.parse(localStorage.getItem('arx.notes.v1')||'[]');
      if(JSON.stringify(current)!==JSON.stringify(notes))throw Error();
      if(next.length)localStorage.setItem('arx.notes.v1',JSON.stringify(next));
      else localStorage.removeItem('arx.notes.v1');
      stopVoice();
      setNotes(next);setDraft(null);setEditing(null);setNoteQuery('');
    } catch {setNoteError(true)}
  }
  const voiceOnRef = useRef(false);
  const speakingRef = useRef(false);
  const autoMirrorRef = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  voiceOnRef.current = voiceOn;

  // Status polling (backend model + connectivity).
  useEffect(() => {
    const poll = async () => {
      try {
        const res = await fetch('/api/status');
        const data = await res.json();
        if(!res.ok)throw Error();
        const {name,model}=data.backend.active;
        setModelBackend(name==='offline'?'مدل محلی در دسترس نیست':[name,model].filter(Boolean).join(' | '));
        setServices(Object.fromEntries(Object.entries(data.services).map(([name,item])=>[name,(item as {connected:boolean}).connected])));
      } catch {
        setModelBackend('ارتباط با سرور قطع است');setServices({});
      }
    };
    void poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, []);

  // Events from the bus (toasts, confirm requests, logs).
  useEffect(() => {
    return arxOn((e) => {
      if(e.type==='shape')navigate('draw');
      if(e.type==='board-env'){autoMirrorRef.current=true;setEnv(e.env)}
      if(e.type==='request-clear'){
        enqueue({id:'local-clear',local:true,question:'همهٔ خطوط و شکل‌های تخته پاک شوند؟'});
        setTray('approval');
      }
      if(e.type==='studio'){setChatOn(false);if(e.tool==='creative')setCreative(true);else{setTool(e.tool);setViewMode('engineering');}}
      if (e.type === 'toast') {
        record(e.text);
        setToast({ text: e.text, ok: e.ok ?? true });
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 2600);
      }
      if (e.type === 'confirm') {
        if(typeof e.id!=='string'||!e.id||typeof e.question!=='string')return;
        enqueue({id:e.id,question:e.question});setTray('approval');
      }
      if(e.type==='log')record(e.text);
    });
  }, [record]);

  const [discipline,setDiscipline]=useState(0);
  const modeLabel=({draw:env==='mirror'?'تختهٔ آینه‌ای':'تختهٔ سه‌بعدی',camera:'بینایی زنده',map:'نقشهٔ جهان',engineering:'مهندسی',xray:'آناتومی سه‌بعدی',science:'برد علوم',health:'MindLab'})[viewMode];
  useEffect(()=>{record(modeLabel)},[modeLabel,record]);
  useEffect(()=>{record(voiceOn?'شنوندگی روشن شد':'شنوندگی خاموش است')},[voiceOn,record]);

  // Engine full-duplex voice loop (whisper + orchestrator + Persian TTS)
  const toggleEngineLoop = async () => {
    setEngineLoopBusy(true);
    try {
      const status = await fetch('http://127.0.0.1:17771/api/voice/loop/status').then(r=>r.json()).catch((e)=>{console.warn('ARX voice loop status:',e);return null});
      const running = !!status?.running;
      if (!running && !window.confirm('میکروفون به موتور ARX داده شود؟ (حلقهٔ صوتی محلی)')) { setEngineLoopBusy(false); return; }
      const res = await fetch('http://127.0.0.1:17771/api/voice/loop', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: running ? 'stop' : 'start', approved: true}),
      }).then(r=>r.json()).catch((e)=>{console.warn('ARX voice loop control:',e);return null});
      if (res?.ok) setEngineLoopOn(!running);
    } finally { setEngineLoopBusy(false); }
  };
  useEffect(() => {
    fetch('http://127.0.0.1:17771/api/voice/loop/status').then(r=>r.json())
      .then(s=>setEngineLoopOn(!!s?.running)).catch((e)=>console.warn('ARX voice loop initial status:',e));
  }, []);

  useEffect(()=>{if(pending){record('درخواست تازه برای تأیید');setTray('approval')}},[pending,record]);

  // When the camera first comes online, flip the shared 3D board into mirror mode.
  useEffect(() => {
    if (cameraStatus === 'active' && !autoMirrorRef.current) {
      autoMirrorRef.current = true;
      arxEmit({ type: 'board-env', env: 'mirror' });
    }
  }, [cameraStatus]);

  const speak = useCallback((text: string) => {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    speakingRef.current = true;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fa-IR';
    u.rate = profile.rate;
    u.pitch = profile.pitch;
    u.onend = u.onerror = () => {
      if(window.speechSynthesis.speaking || window.speechSynthesis.pending)return;
      speakingRef.current = false;
      if (voiceOnRef.current && recRef.current) {
        try { recRef.current.start(); } catch { /* already started */ }
      }
    };
    window.speechSynthesis.speak(u);
  }, [profile.rate,profile.pitch]);

  const handleVoiceCommand = useCallback((raw: string) => {
    const intent=localIntent(raw);
    if(intent?.kind==='stop')return stopVoice();
    if(intent)return openNotes(intent.kind==='draft'?intent.text:null);
    const cmd = raw.replace(/^(ARX|آرکس|arx)[ ,،:؟!\.\-]*/i, '').trim().toLowerCase();
    const c = cmd || raw.toLowerCase();
    if(/مایند لب|مایندلب|علائم حیاتی|mindlab/.test(c)){stopVoice();navigate('health');return}
    if(/شیمی|جدول تناوبی|فیزیک|ریاضی/.test(c)){setDiscipline(c.includes('ریاضی')?2:c.includes('فیزیک')?1:0);navigate('science');return}

    if(/توقف کنترل|خاموش کردن کنترل/.test(c)){setControl('off');setAirOpen(false);return}
    if(/کنترل دست|کنترل با دست|کنترل نگاه|کنترل چشم|بدون لمس/.test(c)){setTray(null);setAirOpen(true);return}
    if(/بلندر|blender|craft|کارگاه/.test(c))return setCreative(true);
    if(/blueprint|بلوپرینت|مهندسی|مدار|pcb|معماری سیستم/.test(c)){setTool(/مدار|pcb/.test(c)?'electronics':/سیستم/.test(c)?'systems':'mechanical');setViewMode('engineering');return;}
    if(/کره زنده|کرهٔ زنده|live globe|گاد آی|چشم خدا|پرواز|flight|earth|نقشه جهان|گوگل مپ|map|کره زمین/.test(c)){
      setMapMode(/کره زنده|کرهٔ زنده|live globe|گاد آی|چشم خدا/.test(c)?'godseye':/پرواز|flight|earth|کره زمین/.test(c)?'earth':'google');
      navigate('map');return;
    }
    if(viewModeRef.current==='xray'||/آناتومی|anatomy|ایکس|xray|اشعه|اکس.?ری|بدن|اسکلت/.test(c)){
      const command=parseAnatomyCommand(c);
      if(command||viewModeRef.current!=='xray'){if(command)setAnatomy(command);setViewMode('xray');return}
    }
    for (const [re, shape] of SHAPE_WORDS) {
      if (re.test(c)) {
        arxEmit({ type: 'shape', shape });
        return;
      }
    }
    if (/تخته|blackboard|ترسیم|draw|نقاشی/.test(c)) {
      setViewMode('draw');
      arxEmit({ type: 'board-env', env: 'virtual' });
      arxEmit({ type: 'toast', text: 'تخته سه بعدی فعال', ok: true });
    } else if (/آینه|mirror|چهره/.test(c)) {
      setViewMode('draw');
      arxEmit({ type: 'board-env', env: 'mirror' });
    } else if (/دوربین|camera|بینایی/.test(c)) {
      setViewMode('camera');
      void startCamera();
      arxEmit({ type: 'toast', text: 'دوربین فعال', ok: true });
    } else if (/پاک|clear|reset|حذف/.test(c)) {
      arxEmit({ type: 'request-clear' });
    } else if (/چت|chat|گفتگو/.test(c)) {
      setChatOn(true);
    } else if (/تنظیمات|settings/.test(c)) {
      setSettingsOn(true);
    } else if (/صدا|voice|میکروفن/.test(c)) {
      setVoiceOn((v) => !v);
    } else if (/بستن|close|خروج/.test(c)) {
      setChatOn(false);
      setSettingsOn(false);
      setViewMode('draw');
    } else if (c.length >= 2) {
      setChatOn(true);
      voiceRequest.current?.abort();
      const controller=new AbortController();
      voiceRequest.current=controller;
      fetch('/api/chat', {
        signal:controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: c }),
      })
        .then((r) => r.json())
        .then((data) => {
          if(controller.signal.aborted)return;
          if (data.type === 'confirm') arxEmit({ type: 'confirm', id: data.id, question: data.question, args: data.args });
          if (data.text) speak(data.text);
        })
        .catch(() => {if(!controller.signal.aborted)arxEmit({ type: 'toast', text: 'خطا در ارتباط با سرویس', ok: false })});
    }
  }, [speak, startCamera,stopVoice,openNotes]);

  // Single Web Speech router (no duplicate listeners).
  useEffect(() => {
    if (!voiceOn) {
      setInterim('');
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setVoiceOn(false);
      arxEmit({ type: 'toast', text: 'مرورگر از Web Speech پشتیبانی نمیکند', ok: false });
      return;
    }
    const rec = new SR();
    rec.lang = 'fa-IR';
    rec.continuous = true;
    rec.interimResults = true;
    recRef.current = rec;

    rec.onresult = (e: any) => {
      if(recRef.current!==rec||!voiceOnRef.current)return;
      let final = '';
      let partial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript as string;
        if (e.results[i].isFinal) final += text;
        else partial += text;
      }
      if (partial) setInterim(partial);
      if (final.trim()) {
        setInterim('');
        if (speakingRef.current && localIntent(final)?.kind!=='stop') return;
        try { rec.stop(); } catch { /* noop */ }
        handleVoiceCommand(final.trim());
      }
    };
    rec.onerror = (e: any) => {
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        setVoiceOn(false);
        arxEmit({ type: 'toast', text: 'دسترسی میکروفن رد شد', ok: false });
      }
    };
    rec.onend = () => {
      if (voiceOnRef.current && !speakingRef.current) {
        setTimeout(() => { if(recRef.current!==rec||!voiceOnRef.current)return;try { rec.start(); } catch { /* noop */ } }, 700);
      }
    };
    try { rec.start(); } catch { /* noop */ }

    return () => {
      recRef.current = null;
      rec.onend=rec.onresult=rec.onerror=null;
      try { rec.abort(); } catch { /* noop */ }
    };
  }, [voiceOn, handleVoiceCommand]);

  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const openModule = useCallback((id: ModuleId) => {
    if(id==='globe')setMapMode('godseye');
    navigate(({anatomy:'xray',globe:'map',board:'draw',camera:'camera',engineering:'engineering',science:'science',mindlab:'health'} as const)[id]);
  }, []);
  // ?module=anatomy&embed=1 shows one module on its own, for a host app's panel.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id = query.get('module');
    if (isModuleId(id)) openModule(id);
    setEmbed(query.get('embed') === '1');
  }, [openModule]);
  useAgentCommands(command => {
    if (command.type === 'open') openModule(command.module);
    else if (command.type === 'anatomy') { setAnatomy(command.command); setViewMode('xray'); }
    else { setViewMode('draw'); arxEmit({ type: 'shape', shape: command.shape }); }
    record('دستور از Agent');
  });

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if(portrait||desk||agent)return;
      if (e.key === 'Escape') { setChatOn(false); setSettingsOn(false); setTray(null); setCreative(false);return; }
      if (creative || viewMode==='engineering'|| (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]'))return;
      if (e.key === '1') setViewMode('draw');
      if (e.key === '2') setViewMode('camera');
      if (e.key === '3') setViewMode('xray');
      if (viewMode==='draw' && e.key.toLowerCase() === 'c') arxEmit({ type: 'request-clear' });
      if (e.key === '4') navigate('map');
      if (e.key.toLowerCase() === 'v') setVoiceOn((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode,creative,portrait,desk,agent]);

  const handleConfirm=async(yes:boolean)=>{
    if(!pending||busy)return;
    if(pending.local){
      if(yes)arxEmit({type:'clear'});else record('پاک کردن تخته لغو شد');
      setRequests(old=>old.slice(1));setTray(null);return;
    }
    setBusy(true);
    try{
      const result=await fetch('/api/confirm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:pending.id,yes})});
      const data=await result.json();
      arxEmit({type:'toast',text:data.text,ok:result.ok});
    }catch{arxEmit({type:'toast',text:'وضعیت اجرای درخواست نامشخص است',ok:false})}
    finally{setBusy(false);setRequests(old=>old.slice(1));setTray(null)}
  };

  return (
    <div className="app relative flex h-full w-full flex-col overflow-hidden bg-arx-dark">
      {profile.particles && <ParticleBackground />}
      <dialog ref={noteDialog} dir="rtl" onClose={()=>{stopVoice();setDraft(null);setNotes([])}}
        className="m-auto w-[min(92vw,32rem)] max-h-[82vh] overflow-auto rounded-2xl bg-slate-950 p-5 text-white backdrop:bg-black/70">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">یادداشت‌های این مرورگر</h2>
          <button onClick={()=>noteDialog.current?.close()}>بستن</button>
        </div>
        <p className="my-3 text-xs leading-6 text-slate-300">متن فقط با تأیید شما در همین مرورگر ذخیره می‌شود. تشخیص و پخش گفتار ممکن است از سرویس آنلاین مرورگر استفاده کند.</p>
        {noteError && <p role="alert">یادداشت‌ها تغییر کرده‌اند یا ذخیره‌سازی در دسترس نیست. متن را کپی کنید و پنجره را دوباره باز کنید.</p>}
        {draft!==null ? <>
          <textarea aria-label="متن یادداشت" value={draft} onChange={e=>setDraft(e.target.value)}
            className="my-3 w-full rounded-lg bg-white/10 p-3" rows={5}/>
          <div className="flex flex-wrap gap-4">
            <button disabled={noteError||!draft.trim()} className="rounded-lg bg-cyan-300 px-3 py-2 text-black disabled:opacity-40"
              onClick={()=>writeNotes(editing===null?[draft.trim(),...notes]:notes.map((n,i)=>i===editing?draft.trim():n))}>
              {editing===null?'تأیید و ذخیره':'ذخیرهٔ تغییرات'}</button>
            <button onClick={()=>speak(draft)}>بازخوانی</button>
            <button onClick={stopVoice}>توقف صدا</button>
            <button onClick={()=>{stopVoice();setDraft(null);setEditing(null)}}>انصراف</button>
          </div>
        </> : <button onClick={()=>setDraft('')} className="text-cyan-300">یادداشت تازه</button>}
        {draft===null && notes.length>0 && <>
          <input type="search" aria-label="جستجوی یادداشت" placeholder="جستجو در یادداشت‌ها" value={noteQuery}
            className="mt-4 w-full rounded-lg bg-white/10 p-3" onChange={e=>setNoteQuery(e.target.value)}/>
          {!notes.some(matchesNote) && <p role="status" className="mt-3">یادداشتی پیدا نشد.</p>}
        </>}
        {draft===null && notes.map((note,i)=>matchesNote(note)&&<article key={i} className="mt-4 border-t border-white/15 pt-3">
          <p dir="auto" className="whitespace-pre-wrap break-words">{note}</p>
          <button className="mt-2 me-4 text-sm text-cyan-200" onClick={()=>{setEditing(i);setDraft(note)}}>ویرایش</button>
          <button className="mt-2 text-sm text-rose-300" disabled={noteError}
            onClick={()=>{if(window.confirm('این یادداشت حذف شود؟'))writeNotes(notes.filter((_,index)=>index!==i))}}>حذف</button>
        </article>)}
      </dialog>
      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(4,6,10,.78)_100%)]" />

      <div className="relative z-20 flex min-h-0 flex-1 flex-col">
        {!embed&&<NavBar
          mode={modeLabel} board={viewMode==='draw'}
          onSettings={() => setSettingsOn(true)}
          onVoice={() => voiceOn ? stopVoice() : setVoiceOn(true)}
          voiceOn={voiceOn}
        />}

        <div className="relative flex min-h-0 flex-1">
          <div className="arx-rail arx-rail-left" hidden={embed}>
          {portrait&&<AgentMirror stream={stream} close={()=>setPortrait(false)}/>}
          {desk&&<Desk close={()=>setDesk(false)}/>}
          {agent&&<ArxAgent close={()=>setAgent(false)}/>}
          <NavBarLeft onEye={()=>{setMapMode('godseye');navigate('map')}} onAgent={()=>{setControl('off');setVoiceOn(false);setAgent(true)}} onDesk={()=>{setVoiceOn(false);setControl("off");setDesk(true)}} onMirror={()=>{setControl('off');setVoiceOn(false);navigate('camera');setPortrait(true);if(!stream)void startCamera()}} air={airOpen||control!=='off'} onAir={()=>{setTray(null);setAirOpen(v=>!v)}} active={viewMode} status={tray==='status'} chat={chatOn}
            onDraw={()=>{navigate('draw');arxEmit({type:'pen'})}}
            onXray={()=>navigate('xray')}
            onCamera={()=>{navigate('camera');void startCamera()}}
            onChat={()=>{setTray(null);setChatOn(v=>!v)}}
            onStatus={()=>toggleTray('status')}/>
          </div>

          <main className="relative min-w-0 flex-1 overflow-hidden">
            <Blackboard pointing={control!=='off'} env={env} stream={stream} active={viewMode === 'draw'} />
            <CameraView
              active={!portrait&&viewMode === 'camera'}
              stream={stream}
              onRetry={() => void startCamera()}
            />
            <AnatomyModule active={viewMode==='xray'} embed={embed} command={anatomy} onAsk={text=>{setTray(null);setQuestion(text);setChatOn(true)}}/>
            {viewMode==='map' && <WorldMap initialMode={mapMode} stream={control==='off'?stream:null}/>}
            <EngineeringBoard active={viewMode==='engineering'} initialTool={tool}/>
            {viewMode==='science'&&<ScienceBoard subject={discipline} select={setDiscipline}/>}
            <MindLab active={viewMode==='health'}/>
            {viewMode==='draw'?<VoiceCommandPanel active={voiceOn} onToggle={()=>setVoiceOn(v=>!v)} level={level} listenText={interim||'در حال شنیدن…'} engineLoop={{running:engineLoopOn,busy:engineLoopBusy,onToggle:()=>{void toggleEngineLoop()}}}/>:
              voiceOn&&<output className="voice-caption" aria-live="polite">{interim||'در حال شنیدن…'}</output>}
          </main>
          {tray&&<ToolTray tray={tray} close={()=>setTray(null)} events={events} pending={pending} respond={handleConfirm} busy={busy}
           camera={cameraStatus} voice={voiceOn} backend={modelBackend} services={services}
           toggleCamera={()=>{if(cameraStatus==='active'||cameraStatus==='requesting')stopCamera();else void startCamera()}}/>}
          <div className="arx-rail arx-rail-right" hidden={embed}>
          <RightBar active={viewMode} env={env} tray={tray} pending={!!pending} onTray={toggleTray} onBoard={board}
           onLab={mode=>{if(mode==='health')stopVoice();navigate(mode)}}
           onMap={()=>navigate('map')} onStudio={()=>{setTray(null);setCreative(true)}} onDraft={()=>navigate('engineering')}/>
          </div>
        </div>
      </div>

      <AirControl mode={control} setMode={setControl} open={airOpen} setOpen={setAirOpen} stream={stream} retry={()=>void startCamera()}/>
      {creative&&<CreativeTools onClose={()=>setCreative(false)}/>}
      <AnimatePresence>
        {chatOn && (
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.94 }}
            className="fixed bottom-9 right-4 z-[70] flex h-[440px] w-[340px] flex-col md:right-[272px]"
          >
            <ChatPanel onClose={() => setChatOn(false)} onSpeak={speak} question={question} onAsked={()=>setQuestion(null)} />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {settingsOn && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
            <div className="h-[80vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-arx-line/60 shadow-2xl">
              <SettingsPanel onClose={() => setSettingsOn(false)}>
                <ProviderSettings/>
                <fieldset dir="rtl" className="space-y-3 rounded-xl border border-white/15 bg-white/5 p-4 text-sm text-white">
                  <legend className="px-2 font-bold">همزاد من · رایان</legend>
                  <button type="button" className="text-cyan-200" onClick={()=>openNotes(null)}>یادداشت‌ها</button>
                  <p className="text-xs text-slate-300">برای پیش‌نویس بگویید «رایان، یادداشت خرید نان». تشخیص گفتار مرورگر ممکن است آنلاین باشد.</p>
                  {(['rate','pitch'] as const).map(key=><label key={key} className="flex items-center gap-3">
                    {key==='rate'?'سرعت گفتار':'زیر و بمی صدا'}
                    <input className="min-w-0 flex-1 accent-cyan-300" dir="ltr" type="range" min={0.7}
                      max={key==='rate'?1.4:1.3} step={0.05} value={profile[key]}
                      onChange={e=>updateProfile({...profile,[key]:Number(e.target.value)})}/>
                    <output>{profile[key].toFixed(2)}</output>
                  </label>)}
                  <button type="button" className="rounded-lg bg-cyan-300/15 px-3 py-2 text-cyan-100"
                    onClick={()=>speak('سلام، من رایان هستم. صدای من را چطور می‌شنوی؟')}>پخش نمونهٔ فارسی</button>
                  <label className="block"><input type="checkbox" checked={profile.particles}
                    onChange={e=>updateProfile({...profile,particles:e.target.checked})}/> پس‌زمینهٔ متحرک</label>
                  <label className="block"><input type="checkbox" checked={remember}
                    onChange={e=>updateProfile(profile,e.target.checked)}/> فقط همین سه تنظیم را در این مرورگر نگه دار</label>
                  {storageError && <p role="alert">دسترسی به تنظیمات ذخیره‌شده ممکن نشد.</p>}
                </fieldset>
              </SettingsPanel>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.94 }}
            className="fixed left-1/2 top-20 z-[95] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/10 bg-black/70 px-4 py-2 text-xs text-arx-text shadow-xl backdrop-blur-md"
          >
            {toast.ok ? <CheckCircle2 className="h-4 w-4 text-arx-ok" /> : <XCircle className="h-4 w-4 text-arx-warn" />}
            {toast.text}
            <Sparkles className="h-3 w-3 text-arx-accent" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
