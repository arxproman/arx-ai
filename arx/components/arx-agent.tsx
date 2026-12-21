'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

const commands = [
  {tool:'bitcoin', title:'آزمون BTC', aliases:['آزمون بیت کوین','btc','آزمون btc']},
  {tool:'ethereum', title:'آزمون ETH', aliases:['آزمون اتریوم','eth','آزمون eth']},
  { tool:'time_now', title:'زمان', aliases:['زمان','ساعت','تاریخ','زمان الان','ساعت چنده','time','time_now'] },
  { tool:'ram_status', title:'حافظه', aliases:['حافظه','رم','وضعیت رم','وضعیت حافظه','ram','ram_status'] },
  { tool:'disk_status', title:'دیسک', aliases:['دیسک','فضای دیسک','وضعیت دیسک','فضای ذخیره سازی','disk','disk_status'] },
  { tool:'cpu_status', title:'پردازنده', aliases:['پردازنده','سی پی یو','وضعیت پردازنده','cpu','cpu_status'] },
] as const;

type Command = typeof commands[number] | {tool:'omega'};
type Entry = {
  id:number;
  command:string;
  tool:Command['tool'];
  at:number;
  state:'running'|'done'|'cancelled'|'error';
  observation?:string;
};

function normalize(value:string) {
  return value.trim().toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u200c\u200d]/g,' ').replace(/[؟?!،,.]+$/g,'').replace(/\s+/g,' ').trim();
}

function resolveCommand(value:string):Command|undefined {
  const key=normalize(value);
  return commands.find(command=>command.aliases.some(alias=>normalize(alias)===key));
}

export default function ArxAgent({close}:{close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const request=useRef<AbortController|null>(null);
  const sequence=useRef(0);
  const [omega,setOmega]=useState(false);
  const [input,setInput]=useState('');
  const [history,setHistory]=useState<Entry[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    const element=dialog.current;
    if(element&&!element.open)element.showModal();
    return ()=>{request.current?.abort();request.current=null;};
  },[]);

  function stop() {
    const controller=request.current;
    if(!controller)return;
    request.current=null;
    controller.abort();
    setBusy(false);
    setHistory(old=>old.map(item=>item.state==='running'?{...item,state:'cancelled'}:item));
  }

  function dismiss() {
    stop();
    close();
  }

  async function run(command:Command, text:string) {
    if(request.current)return;
    const controller=new AbortController();
    request.current=controller;
    const id=++sequence.current;
    setError('');
    setBusy(true);
    setHistory(old=>[{id,command:text,tool:command.tool,at:Date.now(),state:'running' as const},...old].slice(0,30));
    const timeout=setTimeout(()=>controller.abort(),command.tool==='omega'?70000:25000);
    try {
      const response=await fetch('/api/desk',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-ARX-Tools':'1'},
        body:JSON.stringify(command.tool==='omega'?{action:'omega',message:text}:command.tool==='bitcoin'||command.tool==='ethereum'?{action:'strategies',coin:command.tool}:{action:'run',approved:true,name:command.tool,args:{}}),
        signal:controller.signal,
      });
      if(!response.ok)throw Error('سرویس ARX پاسخ معتبر نداد.');
      const data=await response.json();
      if(data.results&&data.pair) data.text=data.pair+' · '+data.start+' → '+data.end+' UTC\n'+Object.entries(data.results).map(([name,value])=>{
        const row=value as {accuracy:number|null,n:number,coverage:number,net_bps:number|null};
        return name+' · '+(row.accuracy??'—')+'% · n='+row.n+' · coverage '+row.coverage+'% · net '+(row.net_bps??'—')+' bp';
      }).join('\n');
      if(data.error||data.type==='confirm'||typeof data.text!=='string')
        throw Error('مشاهدهٔ معتبری از ابزار دریافت نشد.');
      if(request.current===controller)
        setHistory(old=>old.map(item=>item.id===id?{...item,state:'done',observation:data.text.slice(0,24000)}:item));
    } catch (cause) {
      if(request.current===controller) {
        const cancelled=controller.signal.aborted;
        setHistory(old=>old.map(item=>item.id===id?{
          ...item,state:'error',
          observation:cancelled?'زمان انتظار پاسخ پایان یافت.':cause instanceof Error?cause.message:'خطای دریافت پاسخ.',
        }:item));
      }
    } finally {
      clearTimeout(timeout);
      if(request.current===controller){request.current=null;setBusy(false);}
    }
  }

  function submit(event:FormEvent) {
    event.preventDefault();
    const command:Command|undefined=omega?{tool:'omega'}:resolveCommand(input);
    if(!command){setError('دستور شناخته نشد. یکی از دستورهای زیر را انتخاب کنید.');return;}
    void run(command,input.trim().slice(0,omega?2000:120));
    setInput('');
  }

  return <dialog ref={dialog} dir="rtl" onCancel={event=>{event.preventDefault();dismiss();}}
    className="m-auto max-h-[86dvh] w-[min(92vw,42rem)] overflow-auto rounded-2xl border border-slate-600 bg-slate-950 p-5 text-slate-100 shadow-2xl backdrop:bg-black/70">
    <header className="flex items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold">ایجنت ARX</h2><p className="text-xs text-slate-400">فرمان‌های محلی فقط خواندنی</p></div>
      <button type="button" className="rounded-lg border border-slate-600 px-3 py-2" onClick={dismiss}>بستن</button>
    </header>
    <label className="my-4 flex gap-2"><input type="checkbox" checked={omega} disabled={busy}
      onChange={e=>{setOmega(e.target.checked);setInput('');setError('')}}/>گفتگو با Omega محلی</label>
    {omega?<p className="mb-4 text-sm">Ollama · Qwen 0.5B · هر پیام مستقل است. مدل به ابزارها و فایل‌ها دسترسی ندارد.</p>:<><p className="my-4 text-sm text-slate-300">یک فرمان انتخاب کنید یا نام آن را بنویسید. هر اجرا فقط یک ابزار مجاز را فراخوانی می‌کند.</p>
    <div className="mb-4 flex flex-wrap gap-2">
      {commands.map(command=><button key={command.tool} type="button" disabled={busy}
        className="rounded-lg border border-cyan-800 px-3 py-2 text-cyan-200 disabled:opacity-40"
        onClick={()=>void run(command,command.title)}>{command.title}</button>)}
    </div>
    </>}
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <input aria-label="فرمان ایجنت" placeholder={omega?"سؤال از مدل محلی":"مثلاً وضعیت رم"} value={input} maxLength={omega?2000:120}
        onChange={event=>{setInput(event.target.value);setError('');}}
        className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2"/>
      <button disabled={busy||!input.trim()} className="rounded-lg bg-cyan-300 px-4 py-2 text-slate-950 disabled:opacity-40">{omega?'ارسال':'اجرا'}</button>
      <button type="button" disabled={!busy} onClick={stop} className="rounded-lg border border-slate-600 px-3 py-2 disabled:opacity-40">توقف</button>
    </form>
    {error&&<p role="alert" className="mt-2 text-amber-300">{error}</p>}
    <section className="mt-5" aria-label="سابقهٔ فعالیت" aria-live="polite">
      <h3 className="mb-2 font-semibold">سابقه و مشاهدات</h3>
      {!history.length&&<p className="text-sm text-slate-400">هنوز فرمانی اجرا نشده است.</p>}
      <ol className="space-y-3">{history.map(item=><li key={item.id} className="rounded-xl border border-slate-700 p-3">
        <div className="flex flex-wrap justify-between gap-2">
          <strong>{item.command}</strong>
          <span className="text-xs text-slate-400">{new Date(item.at).toLocaleTimeString('fa-IR')} · {
            {running:'در حال اجرا',done:'پایان یافت',cancelled:'متوقف شد',error:'خطا'}[item.state]}</span>
        </div>
        <code dir="ltr" className="text-xs text-cyan-300">{item.tool}</code>
        {item.observation&&<pre dir="auto" className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-sm">{item.observation}</pre>}
      </li>)}</ol>
    </section>
  </dialog>;
}
