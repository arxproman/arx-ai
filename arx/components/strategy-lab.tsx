'use client';
import {useState} from 'react';

const labels:Record<string,string>={adaptive:'رأی وزنی با نتایج ۱۲۰ روز گذشته',confirmed:'تأیید روند در سه بازه',online:'رگرسیون لجستیک آنلاین',regime:'روند یا بازگشت بر اساس کارایی قیمت',up:'مرجع همیشه صعودی',ema:'روند EMA ۱۲ و ۲۶',reversal:'بازگشت به میانگین',breakout:'شکست کانال ۲۰ روزه',knn:'۳۱ همسایهٔ نزدیک',agreement:'توافق روند و همسایه‌ها',vol:'تأیید حجم معاملات',squeeze:'فشار نوسان (اتممان)',mfi:'شاخص جریان پول',vwap:'روند VWAP'};
type Row={signal:number;accuracy:number|null;interval:number[]|null;hits:number;n:number;coverage:number;net_bps:number|null;drawdown:number|null;above_target:boolean};
type Report={forward:{day:string;saved:Record<string,number>|null;settled:number;stats:Record<string,{hits:number;n:number}>}|null;signal_day:string;pair:string;start:string;end:string;candles:number;test_days:number;results:Record<string,Row>};

export default function StrategyLab({coin,call}:{coin:string;call:(payload:object)=>Promise<Report>}){
 const [report,setReport]=useState<Report>();
 const [state,setState]=useState<'ready'|'busy'|'failed'>('ready');
 async function run(){
   setState('busy');setReport(undefined);
   try {
     const next=await call({action:'strategies',coin});
     if(!next?.results)throw Error();
     setReport(next);setState('ready');
   } catch {setState('failed')}
 }
 return <section aria-live="polite" dir="rtl">
   <button disabled={state==='busy'} onClick={run}>{state==='busy'?'در حال دریافت کندل‌ها…':'مقایسهٔ ۱۳ استراتژی روزانه · Gate'}</button>
   {state==='failed'&&<p role="alert">دادهٔ معتبر Gate در دسترس نیست. دوباره تلاش کنید.</p>}
   {report&&<>
     <h3>{report.pair} · {report.test_days} روز آزمون از {report.candles} کندل بسته</h3>
     <p dir="ltr">{report.start} → {report.end} UTC</p>
     <p>جهت باز تا بسته شدن دومین روز پس از آخرین کندل، روی ۳۰٪ پایانی داده‌ها. شبیه‌سازی دوطرفه با ۰٫۳٪ هزینهٔ رفت‌وبرگشت، بدون هزینهٔ استقراض.</p>
     <p>سیگنال محاسبه‌شده برای {report.signal_day} به وقت UTC · خارج از امتیاز آزمون</p>
     {report.forward?.saved?<p>ثبت محلی برای روز کامل بعدی {report.forward.day} UTC · {report.forward.settled} روز ارزیابی‌شده. در هر اجرا روزهای بسته‌شده بررسی می‌شوند.</p>:<p>ثبت پیش‌بینی آینده انجام نشد. داده یا حافظهٔ محلی را بررسی کنید.</p>}
     {Object.entries(report.results).map(([key,row])=><details key={key} style={{paddingBlock:7,borderBottom:'1px solid #ffffff26'}}>
       <summary style={{cursor:'pointer'}}>{labels[key]} · {row.signal===1?"صعود":row.signal===-1?"نزول":"بدون سیگنال"} · {row.accuracy??'—'}٪ · {row.hits} درست از {row.n}</summary>
       {report.forward?.saved&&<p>ثبت فردا · {!(key in report.forward.saved)?"هنوز ثبت نشده":report.forward.saved[key]===1?"صعود":report.forward.saved[key]===-1?"نزول":"بدون سیگنال"} · نتیجهٔ ثبت‌های قبلی {report.forward.stats[key].hits} درست از {report.forward.stats[key].n}</p>}
       <p>پوشش {row.coverage}٪ · بازهٔ تقریبی ۹۵٪ {row.interval?.join(' تا ')??'—'}٪</p>
       <p>میانگین خالص هر معامله {row.net_bps??'—'} صدم درصد · بیشترین افت سرمایه {row.drawdown??'—'}٪</p>
     </details>)}
     <p>{Object.entries(report.results).some(([key,r])=>key!=='up'&&r.above_target)?'حداقل یک روش از معیار نمونه گذشت.':'هدف بالای ۸۵٪ تأیید نشد.'} معیار، بیش از ۸۵٪ برای کران پایین بازه با حداقل ۱۰۰ سیگنال است. عملکرد آینده تضمین نمی‌شود.</p>
   </>}
 </section>
}
