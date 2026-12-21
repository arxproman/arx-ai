'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpLeft, Box, Camera, CircleOff, Download, FileText, Layers3, Loader2, Palette, RefreshCw, Search, X } from 'lucide-react';
import { makeProjects, modes, validSheet, type BoardMode, type Projects } from './engineering-geometry';
import { MAX_ITEMS, makePlan, validPlan, type Plan } from '@/lib/creative-geometry';
import ui from './creative-tools.module.css';

const groups = {
  all: 'همه', model:'مدل و مهندسی', media:'فیلم و صدا',
  design:'طراحی', docs:'اسناد', suite:'مجموعهٔ Craft',
};
type Group = keyof typeof groups;
type Tool = { id:string; name:string; category:Exclude<Group,'all'>; purpose:string; installed:boolean; desktop:boolean; snap:boolean; cli:boolean };
type Format = 'glb' | 'blend' | 'zip';
const icons = { model:Box, media:Camera, design:Palette, docs:FileText, suite:Layers3 };
const headers = { 'X-ARX-Tools':'1', 'Content-Type':'application/json' };
const errors: Record<string,string> = {
  local:'برای اجرای نرم‌افزار، ARX را روی همین رایانه با آدرس localhost باز کنید.',
  desktop:'نشست دسکتاپ در دسترس نیست.', missing:'فایل اجرایی پیدا نشد.', busy:'یک کار دیگر در حال اجراست. کمی بعد دوباره تلاش کنید.',
  snap:'برنامه از طریق Snap باز نشد. راه‌انداز Snap را در دسکتاپ بررسی کنید.',
  launch:'برنامه اجرا نشد. وضعیت نصب و دسترسی به دسکتاپ را بررسی کنید.',
  size:'حجم مدل بزرگ است. تعداد اجزا را کاهش دهید.', sheet:'نقشهٔ معتبر و دارای شکل لازم است.',
  overlap:'برش‌های داخلی هم‌پوشانی دارند. گزینهٔ برش را خاموش کنید یا طرح را اصلاح کنید.',
  blender:'بلندر خروجی نداد. برای دریافت مدل، GLB را انتخاب کنید.',
  bridge:'دسترسی به ابزارهای رایانه برقرار نشد. خروجی GLB در مرورگر در دسترس است.',
  fallback:'مرورگر نتوانست فایل GLB را بسازد.',
};
const describe = (error: unknown) => errors[error instanceof Error ? error.message : ''] || errors.bridge;

async function request(payload?: object, signal?: AbortSignal) {
  const response = await fetch('/api/creative', {
    headers, cache:'no-store', signal, method:payload ? 'POST' : 'GET', body:payload && JSON.stringify(payload),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || 'bridge');
  }
  return response;
}
async function browserGLB(plan: Plan) {
  const [{GLTFExporter}, {Scene}, {buildModel}] = await Promise.all([
    import('three/examples/jsm/exporters/GLTFExporter.js'), import('three'), import('@/lib/creative-geometry'),
  ]);
  const scene = new Scene();
  const model = buildModel(plan);
  try {
    model.forEach(mesh => { mesh.rotation.x = -Math.PI / 2; scene.add(mesh); });
    const data = await new GLTFExporter().parseAsync(scene, {binary:true});
    if (!(data instanceof ArrayBuffer)) throw new Error('fallback');
    return new Blob([data], {type:'model/gltf-binary'});
  } finally { model.forEach(({ geometry, material }) => { geometry.dispose(); material.dispose(); }); }
}
function download(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

export default function CreativeTools({onClose}: {onClose:()=>void}) {
  const [inventory,setInventory] = useState<Tool[]>([]);
  const [blender,setBlender] = useState(false);
  const [group,setGroup] = useState<Group>('all');
  const [query,setQuery] = useState('');
  const [refresh,setRefresh] = useState(0);
  const [loading,setLoading] = useState(true);
  const [pending,setPending] = useState('');
  const [message,setMessage] = useState('');
  const [failure,setFailure] = useState('');
  const [connection,setConnection] = useState('');
  const [sheets,setSheets] = useState<Projects | null>(null);
  const [sample,setSample] = useState(false);
  const [mode,setMode] = useState<BoardMode>('mechanical');
  const [depth,setDepth] = useState('4');
  const [cutouts,setCutouts] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true); setConnection(''); setBlender(false); setInventory([]);
    try {
      const file = localStorage.getItem('arx.engineering.sheets.v1');
      const value = file === null ? makeProjects() : JSON.parse(file);
      if (!value || !Object.keys(modes).every(key => validSheet(value[key]))) throw new Error('sheet');
      setSheets(value);
      setSample(file === null);
    } catch { setSheets(null); setFailure(errors.sheet); }
    void request(undefined, ctrl.signal).then(r => r.json()).then(data => {
      if (!ctrl.signal.aborted) { setInventory(data.tools); setBlender(data.blender); }
    }).catch(error => { if (!ctrl.signal.aborted) setConnection(describe(error)); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [refresh]);

  const plan = useMemo(() => sheets ? makePlan(sheets[mode],mode,Number(depth),cutouts) : null, [sheets,mode,depth,cutouts]);
  const filtered = inventory.filter(t => (group === 'all' || group === t.category) &&
    (t.name + ' ' + t.purpose + ' ' + t.id).toLowerCase().includes(query.trim().toLowerCase()));

  async function launch(tool:Tool) {
    setPending(tool.id); setMessage(''); setFailure('');
    try {
      await request({action:'launch',id:tool.id});
      setMessage('درخواست اجرای ' + tool.name + ' به دسکتاپ رسید.');
    } catch (error) { setFailure(tool.name + ' · ' + describe(error)); }
    finally { setPending(''); }
  }

  async function save(format: Format) {
    if (!plan || !validPlan(plan)) return;
    setPending(format); setMessage(''); setFailure('');
    try {
      let blob: Blob;
      let local = false;
      try {
        if (!blender) throw new Error('blender');
        const res = await request({action:'export', format, plan});
        blob = await res.blob();
      } catch (error) {
        if (format !== 'glb') throw error;
        blob = await browserGLB(plan);
        local = true;
      }
      download(blob, 'ARX-' + mode + '.' + format);
      setMessage(local ? 'فایل GLB در مرورگر ساخته شد.' : 'فایل با بلندر ساخته شد.');
    } catch (error) { setFailure(describe(error)); }
    finally { setPending(''); }
  }

  return <dialog ref={dialog} className={ui.dialog} dir="rtl" aria-label="کارگاه ساخت ARX"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={ui.wrap}>
      <header className={ui.header}>
        <span className={ui.hero}><Layers3 size={21}/></span>
        <div><h2>کارگاه ساخت ARX</h2><p>{loading ? 'در حال بررسی ابزارها…' : inventory.length ? inventory.filter(t=>t.installed).length + ' برنامه روی این رایانه' : 'خروجی سه‌بعدی نقشه'}</p></div>
        <div className={ui.actions}>
          <button title="بازخوانی ابزارها و نقشه‌ها" aria-label="بازخوانی ابزارها و نقشه‌ها" disabled={!!pending||loading} onClick={() => {setMessage('');setFailure('');setRefresh(n=>n+1);}}><RefreshCw size={16}/></button>
          <button title="بستن" aria-label="بستن کارگاه" onClick={onClose}><X size={18}/></button>
        </div>
      </header>
      <div className={ui.content}>
        <section className={ui.export}>
          <div className={ui.title}><Box size={17}/><strong>مدل سه‌بعدی از نقشه</strong><small>{sample ? 'نمونهٔ اولیه' : sheets ? 'آخرین ذخیرهٔ این مرورگر' : 'بدون نقشه'}</small></div>
          <div className={ui.fields}>
            <select aria-label="برگهٔ نقشه" value={mode} onChange={e => {
              const next = e.target.value as BoardMode;
              setMode(next); setDepth(next === 'electronics' ? '1.6' : '4');
              setCutouts(next !== 'systems'); setMessage(''); setFailure('');
            }}>{(Object.keys(modes) as BoardMode[]).map(key=><option key={key} value={key}>{modes[key]}</option>)}</select>
            <label>ضخامت <input type="number" dir="ltr" step=".1" min=".1" max="100" value={depth} onChange={e=>setDepth(e.target.value)}/> mm</label>
            <label><input type="checkbox" checked={cutouts} onChange={e=>setCutouts(e.target.checked)}/> برش شکل‌های داخلی</label>
          </div>
          <div className={ui.exports}>
            {(['zip','blend','glb'] as Format[]).map(f=><button key={f} title={f!=='glb'&&!blender?'به بلندر محلی نیاز دارد':undefined}
              disabled={!!pending || !validPlan(plan) || (f!=='glb'&&!blender)} onClick={()=>void save(f)}>
              {pending===f ? <Loader2 className={ui.spin} size={14}/> : <Download size={14}/>}
              <bdi>{f==='zip'?'Blend + GLB · ZIP':'.'+f}</bdi>
            </button>)}
          </div>
          <p>{!plan || !plan.items.length ? 'ابتدا روی نقشه شکل بکشید.' : plan.items.length > MAX_ITEMS ? 'حداکثر ۲۵۶ جزء برای خروجی مجاز است.' :
            !validPlan(plan) ? 'ضخامت باید بین ۰٫۱ و ۱۰۰ میلی‌متر باشد.' :
            'اندازه‌گذاری و نوشته‌ها به مدل منتقل نمی‌شوند.' + (mode==='mechanical'?'':' قطعات و بلوک‌ها شماتیک‌اند.')}</p>
        </section>
        {connection && <p role="status" className={ui.note}>{connection}</p>}
        {(message || failure || pending) && <p role="status" className={failure?ui.error:ui.note}>{pending ? 'در حال انجام…' : failure || message}</p>}
        {inventory.length > 0 && <>
          <div className={ui.filters}>
            <label><Search size={15}/><input aria-label="جست‌وجوی ابزار" placeholder="نام یا کاربرد ابزار…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
            <nav>{(Object.keys(groups) as Group[]).map(g=><button key={g} aria-pressed={group===g} onClick={()=>setGroup(g)}>{groups[g]}</button>)}</nav>
          </div>
          {!filtered.length && <p className={ui.note}>ابزاری با این نام پیدا نشد.</p>}
          <div className={ui.tools}>{filtered.map(t=>{
            const Icon = icons[t.category];
            const usable = t.installed && t.desktop;
            return <button data-air-manual="" key={t.id} disabled={!usable || !!pending} onClick={()=>void launch(t)} title={usable?'اجرای '+t.name:'در دسترس نیست'}>
              <span className={ui.icon}><Icon size={17}/></span>
              <span><b dir="ltr">{t.name}</b><small>{!t.installed?'نصب نیست':!t.desktop?'دسکتاپ در دسترس نیست':t.purpose}</small></span>
              {pending===t.id ? <Loader2 className={ui.spin} size={16}/> : usable?<ArrowUpLeft size={15}/>:<CircleOff size={15}/>}
            </button>;
          })}</div>
        </>}
      </div>
    </div>
  </dialog>;
}
