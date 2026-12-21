'use client';
import {useState,useRef} from 'react';
import {metrics,parseReadings,summarize,type Reading,type Metric} from '@/lib/vitals';
import s from './lab.module.css';

export default function MindLab({active}:{active:boolean}){
 const [rows,setRows]=useState<Reading[]>([]);
 const [metric,choose]=useState<Metric>('pulse');
 const [value,setValue]=useState('');
 const [source,setSource]=useState('ثبت دستی');
 const [time,setTime]=useState('');
 const [consent,allow]=useState(false);
 const [error,warn]=useState('');
 const generation=useRef(0);
 if(!active)return null;
 const report=summarize(rows,metric);
 function append(items:unknown){
  const valid=parseReadings(items);
  if(valid.length+rows.length>1000)throw Error('ظرفیت این نشست ۱۰۰۰ اندازه‌گیری است.');
  generation.current++;setRows(old=>[...old,...valid]);choose(valid[0].metric);warn('');setValue('');
 }
 function clear(){
  generation.current++;setRows([]);setTime('');setSource('ثبت دستی');warn('');setValue('');allow(false);
 }
 return <section className={s.lab} dir="rtl">
 <h2>MindLab · دفتر علائم حیاتی</h2>
 <p>ثبت و مقایسهٔ اندازه‌گیری‌های دستگاه یا ورود دستی. دوربین علائم حیاتی را اندازه نمی‌گیرد. این نمودار تشخیص پزشکی نیست.</p>
 <div className={s.panel}>
 <label style={{flexDirection:'row'}}><input type="checkbox" checked={consent} onChange={e=>e.target.checked?allow(true):clear()}/>
 با پردازش محلی در این نشست موافقم. با لغو رضایت یا بارگذاری مجدد، داده‌ها پاک می‌شوند.</label>
 </div>
 {consent&&<>
 <form className={s.panel} onSubmit={e=>{e.preventDefault();try{
  append([{metric,value:Number(value),time:time?new Date(time).toISOString():new Date().toISOString(),source}]);
 }catch(e){warn((e as Error).message)}}}>
 <div className={s.grid}>
 <label>شاخص<select value={metric} onChange={e=>{choose(e.target.value as Metric);setValue('')}}>
 {Object.entries(metrics).map(([id,[label,unit]])=><option key={id} value={id}>{label} · {unit}</option>)}</select></label>
 <label>مقدار ({metrics[metric][1]})<input required type="number" step="any" min="0" value={value} onChange={e=>setValue(e.target.value)}/></label>
 <label>زمان محلی · پیش‌فرض اکنون<input type="datetime-local" value={time} onChange={e=>setTime(e.target.value)}/></label>
 <label>منبع اندازه‌گیری<input required maxLength={80} value={source} onChange={e=>setSource(e.target.value)}/></label>
 </div>
 <div className={s.row}><button type="submit">ثبت اندازه‌گیری</button>
 <button type="button" onClick={clear}>پاک‌کردن همه و لغو رضایت</button></div>
 <details className="mt-4"><summary>ورود فایل JSON از دستگاه</summary>
 <p dir="ltr">[{"{"}"time":"2026-01-01T10:00:00Z","source":"device","metric":"pulse","value":70{"}"}]</p>
 <p dir="ltr">{Object.entries(metrics).map(([k,v])=>k+' ('+v[1]+')').join(' · ')}</p>
 <input type="file" accept=".json" onChange={async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 const id=++generation.current;
 try{if(file.size>500000)throw Error('فایل بیش از ۵۰۰ کیلوبایت است.');
 const raw=await file.text();if(id===generation.current)append(JSON.parse(raw))}
 catch(e){if(id===generation.current)warn(e instanceof SyntaxError?'ساختار JSON نامعتبر است':(e as Error).message)}
 }}/></details>
 {error&&<p role="alert">{error}</p>}</form>
 {report&&<div className={s.panel}><h3>{metrics[metric][0]} · {report.sorted.length} اندازه‌گیری</h3>
 <div className={s.grid}>{[['آخرین',report.last],['تغییر نسبت به قبلی',report.delta],['میانگین',report.mean],['کمینه',report.min],['بیشینه',report.max]].map(([k,v])=><div key={k}>{k}<output dir="ltr">{typeof v==='number'?Number(v.toFixed(2))+' '+metrics[metric][1]:'—'}</output></div>)}</div>
 {report.sorted.length>1&&<svg viewBox="0 0 600 120" className="w-full max-h-48" aria-label="روند به ترتیب ثبت زمانی">
 <polyline stroke="#79eddb" strokeWidth="2" fill="none" points={report.sorted.map((r,i)=>[8+584*i/(report.sorted.length-1),report.max===report.min?60:110-100*(r.value-report.min)/(report.max-report.min)].join(',')).join(' ')}/></svg>}
 {report.sorted.slice().reverse().map((r,i)=><div className={s.row} key={i}>
 <time>{new Date(r.time).toLocaleString('fa-IR')}</time><b>{r.value} {metrics[metric][1]}</b><span>{r.source}</span>
 <button onClick={()=>setRows(rows.filter(x=>x!==r))}>حذف</button></div>)}</div>}
 </>}
 </section>
}
