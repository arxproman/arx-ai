'use client';

import dynamic from 'next/dynamic';
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Box, Download, FlipHorizontal2, MapPin, PanelLeft, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { BACK_OUTLINE, BACK_PARTS, FRONT_OUTLINE, FRONT_PARTS } from './anatomy-data';
import { ANATOMY_MODE_KEY, hasWebGL, painColor, regionLabel, type RegionPaint } from './anatomy-meta';
import { mirrorId } from './anatomy-labels';
import { REGIONS, type AnatomyCommand } from './commands';
import RegionSelector from './RegionSelector';
import { EMPTY, addNote, loadRecords, paintsFor, removeNote, saveRecords, setPain, type BodyRecords } from './records';
import './anatomy.css';

const AnatomyExplorer = dynamic(() => import('./AnatomyExplorer'), { ssr: false, loading: () => <div className="anx anx--dark" /> });
const fa = new Intl.NumberFormat('fa-IR');

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function FlatMap({ paints, onPick }: { paints: Record<string, RegionPaint>; onPick: (id: string) => void }) {
  const half = (view: 'front' | 'back', parts: Record<string, string[]>, outline: string) => (
    <figure>
      <svg viewBox={view === 'front' ? '0 0 724 1448' : '724 0 724 1448'} aria-label={view === 'front' ? 'نمای جلو' : 'نمای پشت'}>
        <path d={outline} fill="#8d4a37" fillRule="evenodd" stroke="#4a2419" strokeWidth={2.5} pointerEvents="none" />
        {Object.entries(parts).map(([part, paths]) => {
          const id = `${view}:${part}`;
          return paths.map((d, i) => (
            <path key={id + i} d={d} role="button" tabIndex={i ? -1 : 0} aria-label={regionLabel(id)}
              fill={paints[id]?.color ?? '#d17c60'} stroke="#6b3527" strokeWidth={1.1}
              onClick={() => onPick(id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(id); } }} />
          ));
        })}
      </svg>
      <figcaption className="anw-muted">{view === 'front' ? 'جلو' : 'پشت'}</figcaption>
    </figure>
  );
  return <div className="anw-flat" dir="ltr">{half('front', FRONT_PARTS, FRONT_OUTLINE)}{half('back', BACK_PARTS, BACK_OUTLINE)}</div>;
}

interface Props {
  active: boolean;
  /** Shown alone inside a host app, without the ARX rails around it. */
  embed?: boolean;
  command?: AnatomyCommand | null;
  onAsk?: (question: string) => void;
}

export default function AnatomyModule({ active, embed = false, command = null, onAsk }: Props) {
  const [mode, setMode] = useState<'3d' | '2d'>('3d');
  const [records, setRecords] = useState<BodyRecords>(EMPTY);
  const [latest, setLatest] = useState<AnatomyCommand | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mirror, setMirror] = useState(false);
  const [intensity, setIntensity] = useState(5);
  const [painNote, setPainNote] = useState('');
  const [draft, setDraft] = useState('');
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    setRecords(loadRecords());
    let saved: string | null = null;
    try { saved = localStorage.getItem(ANATOMY_MODE_KEY); } catch { /* private window */ }
    setMode(saved === '2d' || !hasWebGL() ? '2d' : '3d');
  }, []);

  const pick = (id: string) => {
    setSelected(id);
    setIntensity(records.pain[id]?.intensity ?? 5);
    setPainNote(records.pain[id]?.note ?? '');
    setDraft('');
  };
  const show = (next: AnatomyCommand) => {
    setLatest(next);
    if (next.region) pick(next.region);
    else if (next.reset) setSelected(null);
  };
  useEffect(() => { if (command) show(command); }, [command]);

  const paints = useMemo(() => paintsFor(records, selected), [records, selected]);
  const marked = useMemo(() => [...new Set([...Object.keys(records.pain), ...Object.keys(records.notes)])], [records]);
  const markers = useMemo(() => Object.entries(records.pain).slice(0, 8).map(([id, p]) => ({
    id, color: painColor(p.intensity), text: `${regionLabel(id)} · ${fa.format(p.intensity)}`,
  })), [records.pain]);

  if (!active) return null;

  const update = (next: BodyRecords) => { setRecords(next); setUnsaved(!saveRecords(next)); };
  const changeMode = (next: '3d' | '2d') => {
    setMode(next);
    try { localStorage.setItem(ANATOMY_MODE_KEY, next); } catch { /* private window */ }
  };
  const exportRecords = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'arx-anatomy.json' });
    link.click();
    URL.revokeObjectURL(url);
  };
  const flat = <FlatMap paints={paints} onPick={pick} />;

  return (
    <section className={embed ? 'anw anw--embed' : 'anw'} dir="rtl" aria-label="آناتومی سه‌بعدی">
      {mode === '2d' ? flat : (
        <Boundary fallback={flat}>
          <AnatomyExplorer
            title="آناتومی سه‌بعدی" subtitle="بچرخانید، بزرگ کنید و روی هر ناحیه بزنید"
            paints={paints} markers={markers} onRegionClick={pick} command={latest}
            variant="glass" variantSwitch showOrganChips forceDark fallback={flat} />
        </Boundary>
      )}

      <aside className="anw-side" aria-label="یادداشت و درد">
        <div className="anw-row" role="group" aria-label="نوع نقشه">
          <button type="button" className="anw-btn" aria-pressed={mode === '3d'} onClick={() => changeMode('3d')}><Box size={14} />سه‌بعدی</button>
          <button type="button" className="anw-btn" aria-pressed={mode === '2d'} onClick={() => changeMode('2d')}><PanelLeft size={14} />دوبعدی</button>
        </div>

        <RegionSelector regions={REGIONS} selected={selected} onSelect={id => show({ region: id })} />
        {!selected && <p className="anw-muted">یک ناحیه را روی بدن یا از این فهرست انتخاب کنید تا درد یا یادداشت آن را ثبت کنید.</p>}
        {selected && <>
          <div className="anw-row" style={{ justifyContent: 'space-between' }}>
            <h3>{regionLabel(selected)} <small className="anw-muted">{selected.startsWith('back:') ? 'پشت' : 'جلو'}</small></h3>
            <button type="button" className="anw-btn" aria-label="بستن ناحیه" onClick={() => setSelected(null)}><X size={14} /></button>
          </div>
          {onAsk && <button type="button" className="anw-btn" onClick={() => onAsk(`ناحیهٔ «${regionLabel(selected)}» بدن را از نظر آناتومی کوتاه توضیح بده: عضلات، استخوان‌ها و اعصاب اصلی.`)}><Sparkles size={14} />توضیح با مدل</button>}
          {mirrorId(selected) && <button type="button" className="anw-btn" aria-pressed={mirror} onClick={() => setMirror(v => !v)}><FlipHorizontal2 size={14} />ثبت برای هر دو سمت</button>}

          <label className="anw-row" style={{ justifyContent: 'space-between' }}>
            <span>شدت درد</span><b style={{ color: painColor(intensity) }}>{fa.format(intensity)} از {fa.format(10)}</b>
            <input type="range" dir="ltr" min={1} max={10} value={intensity} onChange={e => setIntensity(Number(e.target.value))} style={{ width: '100%', accentColor: painColor(intensity) }} />
          </label>
          <input type="text" aria-label="توضیح درد" placeholder="توضیح درد" value={painNote} onChange={e => setPainNote(e.target.value)} />
          <div className="anw-row">
            <button type="button" className="anw-btn anw-btn--main" onClick={() => update(setPain(records, selected, { intensity, note: painNote.trim() }, mirror))}><MapPin size={14} />ثبت درد</button>
            {records.pain[selected] && <button type="button" className="anw-btn" onClick={() => update(setPain(records, selected, null, mirror))}><Trash2 size={14} />حذف درد</button>}
          </div>

          <textarea rows={2} aria-label="یادداشت ناحیه" placeholder="یادداشت این ناحیه" value={draft} onChange={e => setDraft(e.target.value)} />
          <button type="button" className="anw-btn" disabled={!draft.trim()} onClick={() => {
            update(addNote(records, selected, { id: crypto.randomUUID(), date: new Date().toLocaleDateString('fa-IR'), text: draft.trim() }, mirror));
            setDraft('');
          }}><Plus size={14} />افزودن یادداشت</button>
          {(records.notes[selected] ?? []).map(note => (
            <div key={note.id} className="anw-note">
              <div className="anw-row" style={{ justifyContent: 'space-between' }}><small className="anw-muted">{note.date}</small>
                <button type="button" aria-label="حذف یادداشت" onClick={() => update(removeNote(records, note.id))}><Trash2 size={13} /></button></div>
              {note.text}
            </div>
          ))}
        </>}

        {marked.length > 0 && <>
          <h3>نواحی ثبت‌شده</h3>
          <div className="anw-regions">{marked.map(id => (
            <button key={id} type="button" className="anw-chip" aria-pressed={selected === id} onClick={() => show({ region: id })}
              style={{ ['--c' as string]: records.pain[id] ? painColor(records.pain[id].intensity) : '#f97316' }}><i />{regionLabel(id)}</button>
          ))}</div>
          <div className="anw-row">
            <button type="button" className="anw-btn" onClick={exportRecords}><Download size={14} />خروجی</button>
            <button type="button" className="anw-btn" onClick={() => { if (confirm('همهٔ دردها و یادداشت‌ها پاک شود؟')) update(EMPTY); }}><Trash2 size={14} />پاک‌کردن همه</button>
          </div>
        </>}
        {unsaved && <p role="alert">ذخیره در این مرورگر ممکن نشد.</p>}
        <p className="anw-muted">مدل آموزشی است و جای معاینهٔ پزشک را نمی‌گیرد. یادداشت‌ها فقط در همین مرورگر می‌مانند.</p>
      </aside>
    </section>
  );
}
