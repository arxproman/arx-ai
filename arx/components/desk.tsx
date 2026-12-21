'use client'
import {useState,useEffect,useRef} from 'react'
import StrategyLab from './strategy-lab'
import repos from '@/resources/trading.json'
import {publicChannels} from '@/lib/public-iptv'
type Tool={name:string;description:string;parameters:unknown}
type Server={name:string;connected:boolean;tools:number}
async function call(body?:object,route='/api/desk'){
 const r=await fetch(route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-ARX-Tools':'1'},body:JSON.stringify(body)})
 const data=await r.json()
 if(data.error)throw Error(data.error)
 return data
}
export default function Desk({close}:{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [tab,T]=useState(0),[tools,U]=useState<Tool[]>([]),[servers,S]=useState<Server[]>([])
 const [query,Q]=useState(''),[tool,H]=useState<Tool>(),[args,A]=useState('{}'),[msg,M]=useState(''),[result,R]=useState(''),[busy,B]=useState(false),[pending,P]=useState('')
 const [symbol,Y]=useState('BINANCE:BTCUSDT'),[period,D]=useState('60'),[prices,F]=useState<number[]>([]),[file,L]=useState('')
 const [mkt,K]=useState<Record<string,any>|null>(null),[bt,G]=useState(''),[qty,V]=useState('0.01'),[paperMsg,W]=useState('')
 const [tvCountry,X]=useState('ir'),[tvCat,Z]=useState(''),[tvChan,CH]=useState<{name:string;url:string;group:string}[]>([]),[tvUrl,U2]=useState(''),[tvErr,TE]=useState('')
 const tvVideo=useRef<HTMLVideoElement>(null)
 const [tvSearch,searchTv]=useState('')
 const [retry,retryTv]=useState(0)
 const [horizon,setHorizon]=useState(1)
 const [days,setDays]=useState('365')
 const [report,setReport]=useState<{predictions:number;hit_rate_pct:number|null;coverage_pct:number;wilson_95_pct:number[]|null;baselines:{training_majority_pct:number};target_85:{lower_bound_met:boolean}}|null>(null)
 const coin=symbol==='BINANCE:BTCUSDT'?'bitcoin':symbol==='BINANCE:ETHUSDT'?'ethereum':''
 const [tvSource,setTvSource]=useState<'iptvOrg'|'freeTv'|'imerl'>('iptvOrg')
 const [tvName,setTvName]=useState('')
 const [reactTool,setReactTool]=useState('bohr_energy')
 const [reactArgs,setReactArgs]=useState('z=1,n=1')
 const [reactOut,setReactOut]=useState('')
 const tvRequest=useRef<AbortController|null>(null)
 useEffect(()=>()=>tvRequest.current?.abort(),[])
 async function refresh(){try{const d=await call();U(d.tools);S(d.servers)}catch(e){R(String(e))}}
 useEffect(()=>{dialog.current?.showModal();void refresh()},[])
 useEffect(()=>{if(tab===0&&!mkt)void call({action:'market'}).then(K).catch((e)=>console.warn('ARX market strip:',e))},[tab])
 async function run(body:object,route?:string){
 B(true);P('');R('در حال دریافت پاسخ…')
 try{const d=await call(body,route)
 if(d.type==='confirm'){P(d.id);R([d.question,d.tool,JSON.stringify(d.args,null,2)].join('\n'))}
 else R((d.backend?d.backend+' · ':'')+(d.text||JSON.stringify(d)))
 await refresh()
 }catch(e){R(String(e))}finally{B(false)}
 }
 function voice(){
 const w=window as any, Rec=w.SpeechRecognition||w.webkitSpeechRecognition
 if(!Rec)return R('تشخیص گفتار در این مرورگر فعال نیست')
 const rec=new Rec();rec.lang='fa-IR';rec.onresult=(e:any)=>M(e.results[0][0].transcript);rec.onerror=()=>R('دریافت صدا ممکن نشد');rec.start()
 }
 async function qrun(body:object){B(true);setReport(null);try{const d=await call(body);if(d.target_85)setReport(d);G(d.error?String(d.error):JSON.stringify(d,null,1))}catch(e){G(String(e))}finally{B(false)}}
 async function loadTV(){
 tvRequest.current?.abort();const controller=new AbortController();tvRequest.current=controller
 B(true);TE('');CH([]);U2('');setTvName('');searchTv('')
 const timer=setTimeout(()=>controller.abort(),20000)
 try{const channels=await publicChannels(tvSource,tvCountry,tvCat,controller.signal)
 if(!controller.signal.aborted){CH(channels);if(!channels.length)TE('کانالی در این فهرست نیست')}
 else if(!controller.signal.aborted) TE('کانالی در این فهرست نیست')
 }
 catch{TE('دریافت فهرست ممکن نشد. منبع دیگری انتخاب کنید.')}
 finally{clearTimeout(timer);if(tvRequest.current===controller)B(false)}}
 useEffect(()=>{const v=tvVideo.current;if(!v||!tvUrl||tab!==3)return;let hls:any;let dead=false;
 let retried=false
 const timer=setTimeout(()=>{if(!dead&&v.readyState<2)TE('دریافت تصویر طول کشیده است. می‌توانید دوباره تلاش کنید.')},15000)
 const playing=()=>{clearTimeout(timer);TE('')}
 v.addEventListener('playing',playing)
 const play=()=>{if(!dead)void v.play().catch(()=>{if(!dead)TE('برای آغاز پخش، دکمهٔ پخش ویدیو را بزنید.')})}
 ;(async()=>{try{
   const {default:Hls}=await import('hls.js')
   if(dead)return
   if(Hls.isSupported()){
     hls=new Hls({startLevel:0,liveSyncDurationCount:2,backBufferLength:15,enableWorker:false})
     hls.on(Hls.Events.MANIFEST_PARSED,play)
     hls.on(Hls.Events.ERROR,(_e:unknown,d:{fatal:boolean;type:string})=>{
       if(dead||!d.fatal)return
       if(!retried&&d.type===Hls.ErrorTypes.NETWORK_ERROR){retried=true;hls.loadSource(tvUrl);return}
       clearTimeout(timer);TE('پخش قطع شد. دوباره تلاش کنید یا شبکهٔ دیگری انتخاب کنید.')
     })
     hls.attachMedia(v);hls.loadSource(tvUrl)
   }else if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=tvUrl;play()}
   else{clearTimeout(timer);TE('مرورگر از پخش HLS پشتیبانی نمی‌کند.')}
 }catch{if(!dead){clearTimeout(timer);TE('راه‌اندازی پخش ناموفق بود.')}}})()
 return()=>{dead=true;clearTimeout(timer);v.removeEventListener('playing',playing);if(hls)hls.destroy();v.removeAttribute('src');try{v.load()}catch{}}},[tvUrl,tab,retry])
 async function prun(body:object){B(true);try{const d=await call(body);W((d.note||'')+' · '+(d.total_orders!==undefined?('#'+d.total_orders):JSON.stringify(d).slice(0,160)))}catch(e){W(String(e))}finally{B(false)}}
 async function ingest(f:File){
 F([]);L('فایل معتبر با ستون Close و حداقل دو ردیف لازم است')
 if(f.size>5000000)return L('حداکثر حجم ۵ مگابایت')
 const bytes=await f.arrayBuffer()
 const lines=new TextDecoder(new Uint8Array(bytes)[0]===255?'utf-16le':'utf-8').decode(bytes).trim().replace(/["<>]/g,'').split(/\r?\n/)
 const header=lines.shift()!.toLowerCase(),sep=header.includes('\t')?'\t':header.includes(';')?';':','
 const col=header.split(sep).findIndex(x=>x.trim()==='close')
 const values=lines.map(l=>Number(l.split(sep)[col]))
 if(values.length<2||values.some(v=>!Number.isFinite(v)||v<=0))return
 F(values);L(f.name)
 }
 let peak=0,dd=0
 for(const v of prices){peak=Math.max(peak,v);dd=Math.max(dd,1-v/peak)}
 const tail=prices.slice(-20),last=prices.at(-1)!,chart=prices.slice(-500),min=Math.min(...chart),range=Math.max(...chart)-min||1
 const tv=encodeURIComponent(symbol)
 return <dialog dir="rtl" ref={dialog} onCancel={close} className="arxdesk">
 <style>{'.arxdesk{margin:auto;width:min(960px,96vw);height:86dvh;padding:22px;color:#e1f4fa;background:#081621f7;border:1px solid #385263;border-radius:22px;overflow:auto;font-size:14px;line-height:2}.arxdesk::backdrop{background:#020914ad;backdrop-filter:blur(10px)}.arxdesk :is(button,select,input,textarea,a){background:#142c3b;color:#d9f5ff;border:1px solid #274354;border-radius:10px;padding:6px 12px;margin:4px;max-width:98%}.arxdesk button:hover,.arxdesk button[aria-pressed=true]{color:#66ffdd;border-color:#46cfba}.arxdesk pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:24vh;overflow:auto;padding:10px}.arxdesk a{display:inline-block}.arxdesk button:disabled{opacity:.45}.arxdesk textarea{width:98%}'}</style>
 <button style={{float:'left'}} onClick={close}>بستن ×</button>
 {['بازار و کوانت','مهندسی (Reactor)','ابزارها و ایجنت','منابع GitHub','IPTV'].map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>T(i)}>{t}</button>)}
 <hr style={{margin:'16px 0',opacity:.2}}/>
 {tab===0&&<>
 <select disabled={busy} value={symbol} onChange={e=>{Y(e.target.value);setReport(null);G('');F([]);L('');W('')}}>{['BINANCE:BTCUSDT','BINANCE:ETHUSDT','FX:EURUSD','OANDA:XAUUSD','NASDAQ:AAPL'].map(s=><option key={s}>{s}</option>)}</select>
 <select value={period} onChange={e=>D(e.target.value)}>{['5','15','60','240','D','W'].map(s=><option key={s}>{s}</option>)}</select>
 <a href={'https://www.tradingview.com/chart/?symbol='+tv+'&interval='+period} target="_blank" rel="noreferrer">TradingView ↗</a>
 <iframe title="TradingView" style={{width:'100%',height:'41vh',margin:'12px 0'}} src={'https://www.tradingview.com/widgetembed/?theme=dark&symbol='+tv+'&interval='+period}/>
 <label>CSV متاتریدر ۵ یا TradingView · از قدیم به جدید<input type="file" accept=".csv,.tsv,.txt" onChange={e=>{if(e.target.files?.[0])void ingest(e.target.files[0])}}/></label>
 <p>{file}</p>
 {mkt&&<div dir="ltr" style={{display:'flex',gap:'14px',flexWrap:'wrap',fontSize:'12px'}}>
  {Object.entries(mkt.coins||{}).slice(0,6).map(([s,c]:any)=><span key={s} style={{color:(c.change_24h_pct||0)>=0?'#48edc6':'#ff8f8f'}}>{s} ${c.usd?.toLocaleString()} ({(c.change_24h_pct||0).toFixed(2)}%)</span>)}
  {mkt.fear_greed&&<span>F&amp;G {mkt.fear_greed.value} ({mkt.fear_greed.label})</span>}
  {mkt.usd_rates?.IRR&&<span>USD→IRR {mkt.usd_rates.IRR.toLocaleString()}</span>}
 </div>}
 <button disabled={busy||(!coin&&prices.length<=40)} onClick={()=>void qrun(prices.length>40?{action:'backtest',values:prices.slice(-2000),fast:10,slow:30,fee_bps:10,slippage_bps:5}:{action:'backtest',coin,days:'365',fast:10,slow:30,fee_bps:10,slippage_bps:5})}>بک‌تست SMA {prices.length>40?'(روی CSV شما)':coin?'('+coin+' · یک سال)':'(نیاز به CSV)'}</button>
 {coin?<><p>تحلیل بازار {coin} · مستقل از بازهٔ نمودار</p>
 <label>تاریخچه<select disabled={busy} value={days} onChange={e=>{setDays(e.target.value);setReport(null);G('')}}><option value="365">یک سال · قیمت پایانی روزانه با سقف و کف تقریبی</option><option value="30">۳۰ روز · کندل بازار</option></select></label>
 <button disabled={busy} onClick={()=>void qrun({action:'analysis',coin,days})}>تحلیل اندیکاتورها</button>
 <button disabled={busy} onClick={()=>void qrun({action:'prediction',coin,days})}>پیش‌بینی جهت</button>
 <label>افق آزمون (کندل)<select disabled={busy} value={horizon} onChange={e=>{setHorizon(+e.target.value);setReport(null);G('')}}>{[1,3,6,12].map(h=><option key={h}>{h}</option>)}</select></label>
 <button disabled={busy} onClick={()=>void qrun({action:'benchmark',coin,days,horizon})}>آزمون تاریخی · هدف ۸۵٪</button></>:<p>دادهٔ مستقیم این نماد موجود نیست. برای آزمون، فایل CSV وارد کنید.</p>}
 {coin&&<StrategyLab key={coin} coin={coin} call={call}/>}
 {report&&<section aria-live="polite"><strong>دقت جهت {report.hit_rate_pct??'—'}٪ · {report.predictions} پیش‌بینی · پوشش {report.coverage_pct}٪</strong>
 <p>بازهٔ تقریبی ۹۵٪ {report.wilson_95_pct?.join(' تا ')??'—'} · روش مرجع {report.baselines.training_majority_pct??'—'}٪</p>
 <p>{report.target_85.lower_bound_met?'کران پایین نمونه به ۸۵٪ رسید':'هدف ۸۵٪ با این نمونه تأیید نشد'} · دقت جهت با سود معامله متفاوت است.</p></section>}
 {bt&&<pre dir="ltr">{bt}</pre>}
 <span dir="ltr">paper qty <input style={{width:'70px',display:'inline-block'}} value={qty} onChange={e=>V(e.target.value)}/></span>
 <div style={{display:'flex',gap:'6px',flexWrap:'wrap',margin:'6px 0'}}>
  <button disabled={busy} onClick={async()=>{B(true);try{const d=await call({action:'run',approved:true,name:'tradelab_status',args:{}});G(d.text||JSON.stringify(d,null,2))}catch(e){G(String(e))}finally{B(false)}}}>وضعیت TradeLab</button>
  <button disabled={busy} onClick={async()=>{B(true);try{const d=await call({action:'run',approved:true,name:'tradelab_plan',args:{equity:10000,risk_pct:1,entry:last||0,stop:(last||0)*0.99,target:(last||0)*1.02,side:'buy',value_per_unit:100}});G(d.text||JSON.stringify(d,null,2))}catch(e){G(String(e))}finally{B(false)}}}>پلن ریسک (TradeLab)</button>
 </div>
 {[true,false].map(buy=><button key={String(buy)} disabled={busy} onClick={()=>void prun({action:'paper',approved:true,side:buy?'buy':'sell',symbol:symbol.split(':')[1]||'BTCUSDT',qty:Number(qty)||0,price:last||0,note:'desk ui'})}>{buy?'خرید کاغذی':'فروش کاغذی'}</button>)}
 {paperMsg&&<p>{paperMsg}</p>}
 {prices.length>0&&<div dir="ltr">N {prices.length} · Return {((last/prices[0]-1)*100).toFixed(2)}% · Max DD {(dd*100).toFixed(2)}% · SMA({tail.length}) {(tail.reduce((a,b)=>a+b)/tail.length).toFixed(5)}
 <svg viewBox="0 0 800 110" width="100%"><polyline stroke="#48edc6" fill="none" points={chart.map((v,i)=>[800*i/(chart.length-1),105-100*(v-min)/range].join(',')).join(' ')}/></svg></div>}
 </>}
 {tab===2&&<>
 <div dir="rtl">
 <p>Reactor — محاسبات مهندسی/فیزیک/کوانت (محلی، بدون دادهٔ جعلی)</p>
 <select value={reactTool} onChange={e=>setReactTool(e.target.value)}>
  {['bohr_energy','de_broglie','particle_in_box','uncertainty','binding_energy','radioactive_decay','kinematics','projectile','ideal_gas','solve_quadratic','prime_factor','gcd_lcm','logic_truth','element_lookup'].map(t=><option key={t} value={t}>{t}</option>)}
 </select>
 <div style={{display:'flex',gap:'6px',flexWrap:'wrap',margin:'6px 0'}}>
  <button onClick={()=>{setReactTool('bohr_energy');setReactArgs('z=1,n=1')}}>اتم هیدروژن</button>
  <button onClick={()=>{setReactTool('particle_in_box');setReactArgs('n=1,length_nm=1.0')}}>ذره در جعبه</button>
  <button onClick={()=>{setReactTool('projectile');setReactArgs('v0=100,angle_deg=45')}}>پرتابه</button>
  <button onClick={()=>{setReactTool('kinematics');setReactArgs('u=0,a=9.81,t=5')}}>سینماتیک</button>
  <button onClick={()=>{setReactTool('binding_energy');setReactArgs('mass_defect_u=0.03038')}}>انرژی بستگی</button>
  <button onClick={()=>{setReactTool('ideal_gas');setReactArgs('P_Pa=101325,V_m3=0.002,n_mol=0.1')}}>گاز ایده‌آل</button>
 </div>
 <input placeholder="z=1,n=1 (key=value, comma separated)" value={reactArgs} onChange={e=>setReactArgs(e.target.value)} />
 <button disabled={busy} onClick={async()=>{
  B(true);setReactOut('در حال محاسبه…')
  try{
   const args:Record<string,any>={}; reactArgs.split(',').forEach(p=>{const [k,...rest]=p.split('=');const v=rest.join('='); if(!k) return; const n=Number(v); args[k.trim()]=v.trim()===''?undefined:(Number.isFinite(n)&&v.trim()!==''?n:v.trim());});
   const inner:Record<string,any>={}; Object.keys(args).forEach(k=>{if(args[k]!==undefined) inner[k]=args[k]});
   const d=await call({action:'run',approved:true,name:'react',args:{tool:reactTool,args:inner}});
   setReactOut(d.text||JSON.stringify(d,null,2));
  }catch(e){setReactOut(String(e))}finally{B(false)}
 }}>اجرا</button>
 {reactOut&&<pre dir="ltr">{reactOut}</pre>}
 </div>
 </>}
 {tab===3&&<div dir="ltr">{repos.map(s=><a key={s} href={'https://github.com/'+s} target="_blank" rel="noreferrer">{s}</a>)}</div>}
 {tab===4&&<>
 <div dir="rtl">
 <div>پخش زنده · خبر و스نت</div>
 {Object.entries({'RTVE 24h':'https://rtvelivestream.rtve.es/rtvesec/24h/24h_main_dvr.m3u8','24 TV Türkiye':'https://kanal24-live.lg.mncdn.com/kanal24_turkmedya/live.m3u8','24Horas Catalunya':'https://rtvelivestream.rtve.es/rtvesec/cat/24h_cat_main_dvr.m3u8','IRIB 3':'https://livestream.irib.ir/playlist/3/index.m3u8','Varzesh':'https://livestream.irib.ir/playlist/varzesh/index.m3u8'}).map(([label,url])=><button key={url} onClick={()=>{TE('');setTvName(label);U2(url);retryTv(n=>n+1)}}>{label}</button>)}
 <hr/>
 <select disabled={busy} aria-label="منبع تلویزیون" value={tvSource} onChange={e=>{setTvSource(e.target.value as any);CH([]);U2('');TE('');setTvName('')}}>
 <option value="iptvOrg">iptv-org · کشور و دسته</option><option value="freeTv">Free-TV · فهرست جهانی</option><option value="imerl">iMerl Free-IPTV · جهانی</option>
</select>
 {tvSource==='iptvOrg'&&<>
 <select disabled={busy} value={tvCountry} onChange={e=>{X(e.target.value);Z('');CH([])}}>
  <option disabled value="">کشور</option>
  {Object.entries({ir:'ایران',us:'آمریکا',tr:'ترکیه',de:'آلمان',gb:'بریتانیا',fr:'فرانسه',ru:'روسیه',ae:'امارات',in:'هند',jp:'ژاپن'}).map(([c,n])=><option key={c} value={c}>{n}</option>)}
 </select>
 <select disabled={busy} value={tvCat} onChange={e=>{Z(e.target.value);X(e.target.value?'':'ir');CH([])}}>
  <option value="">همهٔ دسته‌ها (کشور)</option>
  {Object.entries({news:'خبر',sports:'ورزش',movies:'فیلم',music:'موسیقی',kids:'کودک',documentary:'مستند',entertainment:'سرگرمی'}).map(([c,n])=><option key={c} value={c}>{n} (جهانی)</option>)}
 </select>
 </>}
 <button disabled={busy} onClick={()=>void loadTV()}>{tvChan.length?'به‌روزرسانی':'دریافت لیست کانالها'}</button>
 {tvChan.length>0&&<span>{tvChan.length.toLocaleString('fa-IR')} کانال · {tvSource}</span>}
 {tvName&&<p>{tvName} · <button onClick={()=>{U2('');setTvName('');TE('')}}>توقف پخش</button><button onClick={()=>{TE('');retryTv(n=>n+1)}}>تلاش دوباره</button></p>}
 {!!tvChan.length&&<input placeholder="جستجوی شبکه یا گروه" value={tvSearch} onChange={e=>searchTv(e.target.value)}/>}
 {tvErr&&<p>{tvErr}</p>}
 </div>
 {tvUrl&&<video ref={tvVideo} controls playsInline style={{width:'100%',maxHeight:'46vh',background:'#000',borderRadius:'12px',marginTop:'10px'}}/>}
 {tvChan.length>0&&<div dir="rtl" style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(150px,1fr))',gap:'6px',maxHeight:'30vh',overflow:'auto',marginTop:'10px'}}>
 {tvChan.filter(c=>(c.name+' '+c.group).toLowerCase().includes(tvSearch.trim().toLowerCase())).map((c,i)=><button key={c.url+i} aria-pressed={tvUrl===c.url} onClick={()=>{TE('');setTvName(c.name);U2(c.url);retryTv(n=>n+1)}} style={{fontSize:'11px',padding:'6px 8px',minHeight:'30px'}}>{c.name}</button>)}
 </div>}
 {!tvChan.length&&!busy&&<p>کشور یا دسته را انتخاب و لیست را دریافت کنید — پخش هر استریم به خود پخشکنندهٔ آن کانال وابسته است.</p>}
 </>}
 {tab===1&&<>
 <button disabled={busy} onClick={()=>run({action:'connect'})}>اتصال مجدد</button>
 <a href="http://127.0.0.1:20128" target="_blank" rel="noreferrer">9Router ↗</a>
 <div dir="ltr">{servers.map(s=><button key={s.name} onClick={()=>Q('mcp__'+s.name+'__')}>{s.name} · {s.connected?s.tools:'offline'}</button>)}</div>
 <textarea placeholder="فرمان یا سؤال…" value={msg} onChange={e=>M(e.target.value)}/>
 <button onClick={voice}>میکروفون</button>
 <button disabled={busy||!!pending||!msg.trim()} onClick={()=>run({action:'chat',message:msg})}>ایجنت ARX</button>
 <button disabled={busy||!!pending||!msg.trim()} onClick={()=>run({message:msg},'/api/chat')}>گفتگو · 9Router و جایگزین‌ها</button>
 <button onClick={()=>window.speechSynthesis?.speak(new SpeechSynthesisUtterance(result))}>خواندن پاسخ</button>
 <pre dir="auto">{result}</pre>
 {pending&&[true,false].map(yes=><button key={String(yes)} onClick={()=>run({action:'confirm',yes,id:pending})}>{yes?'تأیید اجرا':'رد'}</button>)}
 <div dir="ltr"><input placeholder={'Search · '+tools.length} value={query} onChange={e=>Q(e.target.value)}/>
 <select value={tool?.name||''} onChange={e=>{H(tools.find(t=>t.name===e.target.value));A('{}')}}><option value="">Select tool</option>{tools.filter(t=>t===tool||t.name.toLowerCase().includes(query.toLowerCase())).map(t=><option key={t.name}>{t.name}</option>)}</select>
 {tool&&<><p>{tool.description}</p><details><summary>JSON Schema</summary><pre>{JSON.stringify(tool.parameters,null,2)}</pre></details>
 <textarea value={args} onChange={e=>A(e.target.value)}/>
 <button disabled={busy||!!pending} onClick={()=>{try{const input=JSON.parse(args);if(confirm(tool.name+'\n'+args))void run({action:'run',approved:true,name:tool.name,args:input})}catch{R('JSON نامعتبر')}}}>بررسی و اجرای ابزار</button></>}
 </div></>}
 </dialog>
}
