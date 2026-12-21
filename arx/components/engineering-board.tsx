'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowUpRight, Battery, Box, Cable, Check, ChevronDown, Circle, CircuitBoard, Download, FilePlus2, FolderOpen,
  Grid3X3, Hand, Lightbulb, Maximize, Minus, MousePointer2, Plus, Redo2, Ruler, Save, Square, Type, Undo2, Workflow } from 'lucide-react';
import { Drawing } from './engineering-drawing';
import { Calculator, Inspector } from './engineering-tools';
import { W,H, bounded, createPiece, draft, fit, isConnector, isSegment, makeProjects, modes, names, nearestPin, resolved, round, snap,
  templates, toolset, validSheet, type BoardMode, type Piece, type XY, type Sheet, type Tool } from './engineering-geometry';
import ui from './engineering-board.module.css';

const storageKey = 'arx.engineering.sheets.v1';
type BoardProps = { active:boolean; initialTool:BoardMode };
type Gesture = { id:number; action:'draw'|'move'|'pan'; start:XY; original?:Piece; offset:XY };
type Camera = XY & { zoom:number };
const fullPage = { x:W/2, y:H/2, zoom:1 };
const tools: Tool[] = ['select','pan'];
const tabIcons = { mechanical:Ruler, electronics:CircuitBoard, systems:Workflow };
const icons = { select:MousePointer2, pan:Hand, line:Minus, rect:Square, circle:Circle, measure:Ruler, label:Type,
  cell:Battery, led:Lightbulb, wire:Cable, pad:Circle, block:Box, link:ArrowUpRight };
const paths = {resistor:'M1 12H5l2 -6 4 12 4 -12 3 6H23',capacitor:'M1 12H9M9 4V20M15 4V20M15 12H23',ground:'M12 2V11M3 11H21M6 15H18M9 19H15'};
function ToolIcon({ tool }: {tool:Tool}) {
  if (tool==='resistor'||tool==='capacitor'||tool==='ground') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[tool]}/></svg>;
  const Icon = icons[tool];
  return <Icon/>;
}
function download(file:Blob,name:string) {
  const url=URL.createObjectURL(file), a=document.createElement('a');
  a.download=name; a.href=url; a.click(); setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function exportSvg(source:SVGSVGElement, mode:BoardMode) {
  const copy=source.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll('[data-editor]').forEach(node=>node.remove());
  copy.querySelectorAll('[data-piece]').forEach(node=>node.removeAttribute('data-piece'));
  copy.setAttribute('viewBox',`0 0 ${W} ${H}`);
  copy.setAttribute('width', W+'mm');copy.setAttribute('height', H+'mm');
  copy.removeAttribute('class');copy.removeAttribute('style');
  const xml=new XMLSerializer().serializeToString(copy);
  download(new Blob([xml],{type:'image/svg+xml;charset=utf-8'}),'ARX-'+mode+'.svg');
}
const zoomed = (view:Camera, factor:number, center:XY) => {
  const zoom=bounded(view.zoom*factor,1,16), scale=view.zoom/zoom;
  return { zoom, x:bounded(center.x+(view.x-center.x)*scale,W/(2*zoom),W-W/(2*zoom)),
    y:bounded(center.y+(view.y-center.y)*scale,H/(2*zoom),H-H/(2*zoom)) };
};
const nextId = ()=>'arx-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);

export default function EngineeringBoard({active,initialTool}:BoardProps) {
  const [mode,setMode]=useState<BoardMode>(initialTool);
  const [projects,setProjects]=useState(makeProjects);
  const [tool,setTool]=useState<Tool>('select');
  const [grid,setGrid]=useState(1);
  const [dims,setDims]=useState(true);
  const [selected,select]=useState('');
  const [preview,setPreview]=useState<Piece|null>(null);
  const [cursor,setCursor]=useState<XY|null>(null);
  const [view,setView]=useState<Camera>(fullPage);
  const [notice,setNotice]=useState('');
  const [saveState,setSaveState]=useState<'loading'|'saved'|'error'>('loading');
  const [inspectorOpen,setInspectorOpen]=useState(false);
  const history=useRef<Record<BoardMode,{past:Sheet[];future:Sheet[]}>>({
    mechanical:{past:[],future:[]},electronics:{past:[],future:[]},systems:{past:[],future:[]},
  });
  const drag=useRef<Gesture|null>(null);
  const canvas=useRef<SVGSVGElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const entries=history.current[mode], sheet=projects[mode];
  const visible=preview ? (sheet.some(p=>p.id===preview.id)?sheet.map(p=>p.id===preview.id?preview:p):[...sheet,preview]):sheet;
  const item=visible.find(p=>p.id===selected);
  const piece=item && resolved(item,visible);
  const tolerance=5/view.zoom;
  const cancel=()=>{drag.current=null;setPreview(null);};
  function changeMode(next:BoardMode) {
    cancel();setMode(next);setTool('select');select('');setView(fullPage);setCursor(null);setInspectorOpen(false);
  }
  useEffect(()=>{ if(active)changeMode(initialTool); else cancel(); },[active,initialTool]);
  useEffect(()=>{
    try {
      const file=localStorage.getItem(storageKey);
      if(file) {
        const saved=JSON.parse(file);
        if(!saved || !Object.keys(modes).every(key=>validSheet(saved[key]))) throw new Error();
        setProjects(saved);
      }
      setSaveState('saved');
    }catch{setSaveState('error');}
  },[]);
  useEffect(()=>{
    if(saveState!=='saved')return;
    try{localStorage.setItem(storageKey,JSON.stringify(projects));}catch{setSaveState('error');}
  },[projects,saveState]);
  useEffect(()=>{
    if(!notice)return;
    const token=setTimeout(()=>setNotice(''),4000);
    return ()=>clearTimeout(token);
  },[notice]);

  function commit(next:Sheet) {
    if(next.length>1000){setNotice('ظرفیت ۱۰۰۰ جزء پر شده است. یک نقشهٔ جدید بسازید.');return;}
    entries.past=[...entries.past.slice(-49),sheet];entries.future=[];
    setProjects(current=>({...current,[mode]:next}));
  }
  function restore(redo=false) {
    const next=(redo?entries.future:entries.past).pop();
    if(!next)return;
    cancel();select('');
    (redo?entries.past:entries.future).push(sheet);
    setProjects(current=>({...current,[mode]:next}));
  }
  function replace(next:Sheet) {
    changeMode(mode);commit(next);
  }
  function remove() {
    if(!item)return;
    commit(sheet.filter(p=>p.id!==item.id && p.a?.id!==item.id && p.b?.id!==item.id));
    select('');
  }
  function duplicate() {
    if(!item || item.a || item.b)return;
    const copy=fit({...item,id:nextId(),x:item.x+5,y:item.y+5});
    commit([...sheet,copy]);select(copy.id);
  }

  useEffect(()=>{
    if(!active)return;
    const onKey=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true],[role=dialog]'))return;
      if(e.key==='Escape'){cancel();select('');setTool('select');setInspectorOpen(false);}
      else if(drag.current)return;
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();restore(e.shiftKey);}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();restore(true);}
      else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();}
    };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  });
  function point(clientX:number,clientY:number,step:number) {
    const transform=canvas.current?.getScreenCTM();
    if(!transform)return {x:0,y:0};
    const p=new DOMPoint(clientX,clientY).matrixTransform(transform.inverse());
    return {x:bounded(snap(p.x,step),0,W),y:bounded(snap(p.y,step),0,H)};
  }
  function down(e:PointerEvent<SVGSVGElement>) {
    if(drag.current||e.button!==0)return;
    const start=point(e.clientX,e.clientY,grid);
    const offset={x:e.clientX,y:e.clientY};
    const track=(action:Gesture['action'],original?:Piece)=>{
      if(e.isTrusted)e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={id:e.pointerId,action,original,start,offset};
    };
    if(tool==='pan'){track('pan');return;}
    if(tool==='select') {
      const id=(e.target as Element).closest('[data-piece]')?.getAttribute('data-piece')||'';
      const p=sheet.find(p=>p.id===id);select(id);
      if(p && !p.a && !p.b)track('move',p);
      return;
    }
    const p=createPiece(tool,nextId(),start,1+sheet.filter(s=>s.kind===tool).length);
    select(p.id);
    if(isSegment(tool)||tool==='rect'||tool==='circle'){
      if(isConnector(tool))p.a=nearestPin(sheet,start,tolerance);
      track('draw',p);setPreview(p);
    }else{
      commit([...sheet,fit(p)]);
      if(tool==='label'||tool==='block'){setInspectorOpen(true);setTool('select');}
    }
  }
  function updateGesture(e:PointerEvent<SVGSVGElement>) {
    const g=drag.current;
    if(g&&g.id!==e.pointerId)return;
    const p=point(e.clientX,e.clientY,grid);
    setCursor(p);
    if(!g)return;
    if(g.action==='pan'){
      const scale=canvas.current?.getScreenCTM()?.a||1;
      const dx=(e.clientX-g.offset.x)/scale,dy=(e.clientY-g.offset.y)/scale;
      g.offset={x:e.clientX,y:e.clientY};
      setView(v=>zoomed({...v,x:v.x-dx,y:v.y-dy},1,v));
      return;
    }
    const before=g.original!;
    const after=g.action==='draw'?draft(before,p,sheet,tolerance):fit({...before,x:round(before.x+p.x-g.start.x),y:round(before.y+p.y-g.start.y)});
    setPreview(after);
    return after;
  }
  function up(e:PointerEvent<SVGSVGElement>) {
    const g=drag.current;
    if(!g || g.id!==e.pointerId)return;
    const next=updateGesture(e);cancel();
    if(!next)return;
    if(g.action==='move'){
      if(g.original?.x!==next.x||g.original?.y!==next.y)commit(sheet.map(p=>p.id===next.id?next:p));
    }else{
      const p=resolved(next,sheet);
      if(Math.hypot(p.w,p.h)<.05 || (p.kind==='rect'&&(!p.w||!p.h)) || (p.a && p.a.id===p.b?.id)){select('');return;}
      commit([...sheet,next]);
    }
  }

  async function importProject(source?:File) {
    if(!source)return;
    try{
      if(source.size>1_000_000)throw new Error();
      const data=JSON.parse(await source.text());
      if(data.format!=='arx-sheet-v1'||!Object.hasOwn(modes,data.mode)||!validSheet(data.sheet))throw new Error();
      const key=data.mode as BoardMode;
      changeMode(key);
      const h=history.current[key];h.past=[...h.past.slice(-49),projects[key]];h.future=[];
      setProjects(current=>({...current,[key]:data.sheet}));
      setNotice('نقشه باز شد. اگر لازم بود، از واگردانی استفاده کنید.');
    }catch{setNotice('فایل نقشهٔ ARX معتبر نیست یا حجم آن بیشتر از یک مگابایت است.');}
    finally{if(file.current)file.current.value='';}
  }
  if(!active)return null;
  const hint = tool==='select'?'برای جابه‌جایی، لبهٔ قطعه را بکشید.':tool==='pan'?'صفحه را پس از بزرگ‌نمایی بکشید.':
    isConnector(tool)?'از یک پایه تا پایهٔ دیگر بکشید.':tool==='circle'?'از مرکز دایره تا لبه بکشید.':
    isSegment(tool)||tool==='rect'?'از نقطهٔ شروع تا پایان بکشید.':'جای قطعه را روی نقشه لمس کنید.';
  return <section className={ui.board} aria-label="نقشه‌کشی مهندسی ARX" dir="rtl">
    <header className={ui.header}>
      <nav className={ui.tabs} aria-label="رشتهٔ مهندسی">
        {(Object.keys(modes) as BoardMode[]).map(key=>{
          const Icon=tabIcons[key];
          return <button key={key} aria-pressed={mode===key} onClick={()=>changeMode(key)}><Icon/>{modes[key]}</button>;
        })}
      </nav>
      <div className={ui.actions}>
        <button data-air-manual="" title="صفحهٔ خالی" aria-label="صفحهٔ خالی" onClick={()=>replace([])}><FilePlus2/></button>
        <button title="باز کردن فایل نقشه" aria-label="باز کردن فایل نقشه" onClick={()=>file.current?.click()}><FolderOpen/></button>
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={e=>void importProject(e.target.files?.[0])}/>
        <button title="ذخیرهٔ فایل قابل ویرایش" aria-label="ذخیرهٔ فایل قابل ویرایش" onClick={()=>download(new Blob([JSON.stringify({format:'arx-sheet-v1',mode,sheet})],{type:'application/json'}),'ARX-'+mode+'.json')}><Save/></button>
        <button className={ui.download} onClick={()=>canvas.current&&exportSvg(canvas.current,mode)}><Download/> SVG</button>
      </div>
    </header>
    <div className={ui.shell}>
      <div className={ui.workspace}>
        <div className={ui.tools} dir="ltr">
          <button title="واگردانی" aria-label="واگردانی" onClick={()=>restore()} disabled={!entries.past.length}><Undo2/></button>
          <button title="انجام دوباره" aria-label="انجام دوباره" onClick={()=>restore(true)} disabled={!entries.future.length}><Redo2/></button>
          <i/>
          {[...tools,...toolset[mode]].map(t=><button key={t} title={names[t]} aria-label={names[t]} aria-pressed={t===tool} onClick={()=>{cancel();setTool(t);}}>
            <ToolIcon tool={t}/>
          </button>)}
        </div>
        <div className={ui.stage} dir="ltr">
          <svg data-air-surface="" ref={canvas} className={ui.canvas} role="img" aria-label="صفحهٔ ترسیم ۲۴۰ در ۱۶۰ میلی‌متر"
            fontFamily="ui-monospace, monospace" style={{cursor:tool==='select'?'default':tool==='pan'?'grab':'crosshair'}}
            viewBox={`${view.x-W/2/view.zoom} ${view.y-H/2/view.zoom} ${W/view.zoom} ${H/view.zoom}`}
            onPointerDown={down} onPointerMove={updateGesture} onPointerUp={up} onPointerLeave={()=>setCursor(null)}
            onPointerCancel={cancel} onLostPointerCapture={cancel}
            onWheel={e=>{ if(!drag.current){const at=point(e.clientX,e.clientY,0);setView(v=>zoomed(v,e.deltaY<0?1.18:1/1.18,at));} }}>
            <Drawing sheet={visible} selected={selected} editing={tool} dims={dims} pointer={cursor} grid={grid}/>
          </svg>
        </div>
        <div className={ui.status}>
          <div className={ui.inline} dir="ltr">
            <button title="کوچک‌نمایی" aria-label="کوچک‌نمایی" onClick={()=>setView(v=>zoomed(v,.8,v))}><Minus/></button>
            <button title="نمای کامل" aria-label="نمای کامل" onClick={()=>setView(fullPage)}>{Math.round(view.zoom*100)}% <Maximize/></button>
            <button title="بزرگ‌نمایی" aria-label="بزرگ‌نمایی" onClick={()=>setView(v=>zoomed(v,1.25,v))}><Plus/></button>
          </div>
          <span dir="ltr">{cursor?`X ${cursor.x} · Y ${cursor.y}`:'240 × 160'} mm</span>
          <button className={ui.mobileToggle} onClick={()=>setInspectorOpen(v=>!v)} aria-expanded={inspectorOpen}>ابزارها <ChevronDown/></button>
        </div>
      </div>
      <aside className={`${ui.sidebar} ${inspectorOpen ? ui.open:''}`}>
        <div className={ui.row}><strong>نقشهٔ مهندسی</strong><span dir="ltr">{sheet.length} pcs</span>
          <button className={ui.mobileToggle} aria-label="بستن ابزارها" onClick={()=>setInspectorOpen(false)}><ChevronDown/></button>
        </div>
        <div className={ui.row}>
          <label className={ui.inline}><Grid3X3/>گام شبکه</label>
          <select aria-label="گام شبکه" dir="ltr" value={grid} onChange={e=>setGrid(Number(e.target.value))}>
            <option value="0">آزاد</option>{[1,2.54,5].map(x=><option key={x} value={x}>{x} mm</option>)}
          </select>
        </div>
        <label className={ui.check}><input type="checkbox" checked={dims} onChange={()=>setDims(v=>!v)}/> اندازه‌های قطعات</label>
        <div className={ui.templates}>{templates[mode].map(t=><button key={t.title} onClick={()=>replace(t.create())}>{t.title}</button>)}</div>
        <small><b>{names[tool]}</b> · {hint}</small>
        {piece && <Inspector piece={piece} duplicate={duplicate} remove={remove}
          update={next=>commit(sheet.map(p=>p.id===next.id?next:p))}/>}
        <Calculator key={mode} mode={mode}/>
        {mode==='electronics' && <small>نمای شماتیک و چیدمان اولیهٔ برد، بدون بررسی خودکار اتصالات یا قواعد ساخت.</small>}
        <small className={ui.inline}>{saveState==='saved'?<><Check/> ذخیرهٔ خودکار روی این دستگاه</>:saveState==='error'?'ذخیرهٔ خودکار در دسترس نیست. فایل نقشه را ذخیره کنید.':''}</small>
      </aside>
    </div>
    {notice && <div role="status" className={ui.notice}>{notice}</div>}
  </section>;
}
