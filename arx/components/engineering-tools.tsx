import { useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { bounded, fit, isCircle, isSegment, names, round, type BoardMode, type Piece } from './engineering-geometry';
import ui from './engineering-board.module.css';

function Numeric({ label, value, update, min, max }: { label:string; value:number; update:(n:number)=>void; min:number; max:number }) {
  return <label>{label}<input key={value} type="number" step="any" min={min} max={max} defaultValue={value} dir="ltr"
    onKeyDown={event=>{if(event.key==='Enter') event.currentTarget.blur();}}
    onBlur={event=>{
      const input = event.currentTarget;
      const next = input.valueAsNumber;
      input.value = String(value);
      if (Number.isFinite(next)) update(round(bounded(next,min,max)));
    }}/></label>;
}

export function Inspector({ piece, update, duplicate, remove }: { piece:Piece; update:(value: Piece)=>void; duplicate:()=>void; remove:()=>void }) {
  const segment = isSegment(piece.kind), roundPart = isCircle(piece.kind);
  const fixed = !!(piece.a || piece.b);
  const patch = (change: Partial<Piece>) => update(fit({ ...piece,...change }));
  return <div className={ui.inspector}>
    <div className={ui.row}><strong>{names[piece.kind]}</strong>
      <span className={ui.inline}><button title="تکثیر" aria-label="تکثیر" disabled={fixed} onClick={duplicate}><Copy/></button>
      <button title="حذف" aria-label="حذف" onClick={remove}><Trash2/></button></span>
    </div>
    <div className={ui.fields}>
      {!fixed && <>
        <Numeric label={segment?'X₁':'X'} min={0} max={240} value={piece.x} update={x=>patch({x})}/>
        <Numeric label={segment?'Y₁':'Y'} min={0} max={160} value={piece.y} update={y=>patch({y})}/>
      </>}
      {segment && !fixed && <>
        <Numeric label="X₂" min={0} max={240} value={round(piece.x+piece.w)} update={x=>patch({w:round(x-piece.x)})}/>
        <Numeric label="Y₂" min={0} max={160} value={round(piece.y+piece.h)} update={y=>patch({h:round(y-piece.y)})}/>
      </>}
      {(piece.kind==='rect' || piece.kind==='block') && <>
        <Numeric label="عرض" min={.1} max={240} value={piece.w} update={w=>patch({w})}/>
        <Numeric label="ارتفاع" min={.1} max={160} value={piece.h} update={h=>patch({h})}/>
      </>}
      {roundPart && <Numeric label="قطر" min={.1} max={160} value={piece.w} update={w=>patch({w,h:w})}/>}
    </div>
    {fixed && <small>اتصال به پایه متصل است. برای جابه‌جایی، قطعه را بکشید.</small>}
    {segment && <output dir="ltr">{piece.kind==='wire'||piece.kind==='link'?'L = '+round(Math.abs(piece.w)+Math.abs(piece.h)) : 'L = '+round(Math.hypot(piece.w,piece.h))} mm</output>}
    {(piece.kind==='rect'||piece.kind==='block'||piece.kind==='line'||roundPart) && <label className={ui.check}>
      <input type="checkbox" checked={!!piece.dim} onChange={()=>patch({dim:!piece.dim})}/> نمایش اندازه
    </label>}
    <label>عنوان یا مقدار<input key={piece.id+piece.label} defaultValue={piece.label} dir="auto" maxLength={54}
      onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}}
      onBlur={e=>{ const label=e.currentTarget.value.trim(); if(label!==piece.label) update({...piece,label}); }}/></label>
  </div>;
}

type Calculation = {
  title:string;
  fields:[string,string][];
  valid?:(values:number[])=>boolean;
  run:(values:number[])=>string[];
};

// Limit displayed precision without rounding small, nonzero results to zero.
const quantity = (n:number) => Number(n.toPrecision(6)).toString();
const calculations: Record<BoardMode,Calculation[]> = {
  mechanical: [
    { title:'جرم ورق مستطیلی', fields:[['طول (mm)','150'],['عرض (mm)','90'],['ضخامت (mm)','4'],['چگالی (g/cm³)','2.7']],
      run: ([l,w,t,rho])=>['m = '+quantity(l*w*t*rho/1000)+' g','V = '+quantity(l*w*t/1000)+' cm³'] },
    { title:'تنش و تغییر طول میله', fields:[['نیروی محوری (N)','1000'],['سطح مقطع (mm²)','100'],['طول (mm)','200'],['مدول الاستیسیته (GPa)','200']],
      run: ([f,a,l,e])=>['σ = '+quantity(f/a)+' MPa','ε = '+quantity(f/a/(e*1000)),'ΔL = '+quantity(f*l/(a*e*1000))+' mm'] },
  ],
  electronics: [
    { title:'قانون اهم', fields:[['ولتاژ (V)','5'],['مقاومت (Ω)','330']],
      run: ([v,r])=>['I = '+quantity(v*1000/r)+' mA','P = '+quantity(v*v*1000/r)+' mW'] },
    { title:'مقاومت سری LED', fields:[['ولتاژ منبع (V)','5'],['افت ولتاژ LED (V)','2'],['جریان هدف (mA)','10']],
      valid: ([s,d])=>s>d,
      run: ([s,d,i])=>['R = '+quantity((s-d)*1000/i)+' Ω','P_R = '+quantity((s-d)*i)+' mW'] },
  ],
  systems: [
    { title:'پهنای باند تصویر خام', fields:[['عرض (px)','1920'],['ارتفاع (px)','1080'],['نرخ فریم (fps)','30'],['بیت در پیکسل','24']],
      run: ([w,h,f,b])=>[quantity(w*h*f*b/1_000_000)+' Mbps',quantity(w*h*f*b/8_000_000)+' MB/s'] },
    { title:'فضای ضبط ویدئوی خام', fields:[['عرض (px)','1920'],['ارتفاع (px)','1080'],['نرخ فریم (fps)','30'],['بیت در پیکسل','24'],['زمان (s)','60']],
      run: ([w,h,f,b,t])=>['Storage = '+quantity(w*h*f*b*t/8/1_000_000_000)+' GB', 'Rate = '+quantity(w*h*f*b/1_000_000)+' Mbps'] },
  ],
};
function CalculationFields({spec}:{spec:Calculation}) {
  const [values,setValues] = useState(()=>spec.fields.map(field=>field[1]));
  const nums = values.map(Number);
  const inRange=nums.every(n=>Number.isFinite(n)&&n>0&&n<=1e9);
  const valid=inRange&&(!spec.valid||spec.valid(nums));
  return <>
    <div className={ui.fields}>{spec.fields.map(([label],i)=><label key={label}>{label}<input type="number" min="0" step="any" dir="ltr" value={values[i]}
      onChange={event=>{const next=[...values];next[i]=event.currentTarget.value;setValues(next);}}/></label>)}</div>
    {valid ? spec.run(nums).map((text,index)=><output key={index} dir="ltr">{text}</output>) :
      <small role="status">{inRange?'ولتاژ منبع باید از افت ولتاژ LED بیشتر باشد.':'مقدارها باید بزرگ‌تر از صفر و حداکثر یک میلیارد باشند.'}</small>}
  </>;
}
export function Calculator({ mode }: {mode: BoardMode}) {
  const specs=calculations[mode];
  const [index,setIndex]=useState(0);
  const spec=specs[index]??specs[0];
  return <details className={ui.calc}>
    <summary>محاسبات مهندسی</summary>
    <label>نوع محاسبه
      <select value={index} onChange={event=>setIndex(Number(event.currentTarget.value))}>
        {specs.map((s,i)=><option key={s.title} value={i}>{s.title}</option>)}
      </select>
    </label>
    <CalculationFields key={spec.title} spec={spec}/>
    {mode==='mechanical' && <small>{index===0?'محاسبه برای ورق خام، قبل از برش و سوراخ‌کاری است.':'فرض: میله یکنواخت و رفتار خطی الاستیک.'}</small>}
    {mode==='electronics'&&index===1&&<small>توان نامی مقاومت را با حاشیهٔ مناسب انتخاب کنید.</small>}
    {mode==='systems'&&<small>دادهٔ خام، بدون فشرده‌سازی یا سربار فایل. GB بر پایهٔ ده است.</small>}
  </details>;
}
