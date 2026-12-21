'use client';
import {useState,useMemo,useEffect} from 'react';
import {arxEmit} from '@/lib/bus';
import EarthGlobe from './earth-globe';
import GoogleEarth,{googleConfigured} from './google-earth';
import {regions,providers,estimatedPosition,flightNarration,observationAge,isStale,feedPeriods,type Region,type MapType,type Marker} from '@/lib/map-data';
import {useMapFeed} from '@/lib/use-map-feed';
export default function WorldMap({stream,initialMode='google'}:{stream:MediaStream|null;initialMode?:MapType}){
 const [mode,M]=useState<MapType>(initialMode),[region,R]=useState<Region>('tehran'),[source,S]=useState<'opensky'|'adsb'|'fr24'>('opensky');
 const [quake,Q]=useState(false),[events,E]=useState(false),[hands,H]=useState(false),[voice,V]=useState(true),[traffic,T]=useState(false),[open,O]=useState(true);
 const [id,I]=useState(''),[query,F]=useState(''),[refresh,U]=useState(0),[fr,A]=useState(false);
 useEffect(()=>{M(initialMode)},[initialMode]);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer)},[]);
 const eye=mode==='godseye', globe=mode==='earth'||eye;
 const [kind,setKind]=useState<'all'|'flight'|'quake'|'event'>('all');
 const [trail,setTrail]=useState<Marker[]>([]);
 const a=useMapFeed(source,true,region,refresh),b=useMapFeed('usgs',eye||quake,region,refresh),c=useMapFeed('eonet',eye||events,region,refresh);
 const points=useMemo(()=>[...(a.layer?.points||[]),...(b.layer?.points||[]),...(c.layer?.points||[])],[a.layer,b.layer,c.layer]);
 useEffect(()=>{if((kind==='quake'&&!eye&&!quake)||(kind==='event'&&!eye&&!events))setKind('all')},[kind,eye,quake,events]);
 const visible=useMemo(()=>{
   const term=query.trim().toLowerCase();
   return points.filter(p=>(kind==='all'||p.kind===kind)&&(!term||[p.title,p.hex,p.from,p.to,p.type,p.detail].join(' ').toLowerCase().includes(term)));
 },[points,query,kind]);
 const [estimate,setEstimate]=useState(true);
 const projected=useMemo(()=>globe&&estimate?visible.map(p=>estimatedPosition(p,now)):visible,[globe,estimate,visible,now]);
 const [limit,setLimit]=useState(80);
 useEffect(()=>{setLimit(80)},[query,kind,region,source]);
 const m=points.find(p=>p.id===id)||null,f=m||regions[region];
 useEffect(()=>{
   if(!m||m.kind!=='flight'){setTrail(old=>old.length?[]:old);return;}
   setTrail(prev=>{
     const last=prev.at(-1);
     if(last?.id!==m.id)return [m];
     if(last.lat===m.lat&&last.lon===m.lon)return prev;
     return [...prev.slice(-39),m];
   });
 },[m]);
 const frLink=m?.source==='fr24'&&/^fr-[a-f0-9]+$/i.test(m.id)
 ?'https://www.flightradar24.com/'+encodeURIComponent(m.title)+'/'+m.id.slice(3)
 :'https://www.flightradar24.com/'+f.lat.toFixed(2)+','+f.lon.toFixed(2)+'/'+(m?10:7);
 useEffect(()=>{fetch('/api/map?source=config').then(r=>r.json()).then(d=>A(d.fr24)).catch(()=>{});},[]);
 useEffect(()=>{if(!voice||!m||m.kind!=='flight'||!window.speechSynthesis)return;
 const u=new SpeechSynthesisUtterance(flightNarration(m));u.lang='fa-IR';speechSynthesis.speak(u);return ()=>speechSynthesis.cancel();},[m?.id,voice]);
 const pick=useMemo(()=>(p:Marker)=>{I(p.id);O(false);arxEmit({type:'log',text:providers[p.source]+' · '+p.title})},[]);
 const coords=f.lat+','+f.lon;
 return <section className="world-map-shell">
 {globe?<EarthGlobe trail={trail} points={projected} selected={m} focus={f} stream={hands?stream:null} onPick={pick}/>:googleConfigured?<GoogleEarth key={mode} points={visible} selected={m} focus={f} threeD={mode==='google3d'} traffic={traffic} onPick={pick}/>:<iframe title="Google Maps" src={'https://www.google.com/maps?q='+coords+'&z='+(m?10:7)+'&t=h&output=embed'}/>}
 <div className="atlas-bar">{globe&&<button aria-pressed={estimate} onClick={()=>setEstimate(v=>!v)}>{estimate?"تخمین ثانیه‌ای · حداکثر ۱۲۰ ثانیه":"آخرین موقعیت گزارش‌شده"}</button>}<button onClick={()=>{O(!open)}}>لایه‌ها</button>{(['google','earth','godseye'] as const).map((v,i)=><button key={v} aria-pressed={mode===v} onClick={()=>{M(v);O(!m);if(v==='godseye'&&!m){setKind('all');F('')}}}>{['Google Maps','کرهٔ ARX','کرهٔ زنده'][i]}</button>)}
 {googleConfigured&&<button onClick={()=>M('google3d')}>Google 3D</button>}
 <a href={frLink} target="_blank" rel="noreferrer">Flightradar24 ↗</a></div>
 {open&&<aside className="atlas-panel">
 <select aria-label="مرکز نقشه" value={region} onChange={e=>{R(e.target.value as Region);I('')}}>{Object.entries(regions).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select>
 <select aria-label="منبع پرواز" value={source} onChange={e=>{I('');S(e.target.value as typeof source)}}><option value="opensky">OpenSky · جهان</option><option value="adsb">ADS-B.lol · منطقه</option><option disabled={!fr} value="fr24">FR24 · {fr?'مصرف اعتبار':'نیاز به کلید'}</option></select>
 {globe&&<label><input type="checkbox" checked={hands} disabled={!stream} onChange={()=>H(!hands)}/> کنترل با دو دست</label>}
 {mode==='google'&&googleConfigured&&<label><input type="checkbox" checked={traffic} onChange={()=>T(!traffic)}/> ترافیک</label>}
 {eye?<div className="eye-summary"><strong>کرهٔ زنده · ARX</strong>{(['all','flight','quake','event'] as const).map((k,i)=><button key={k} aria-pressed={kind===k} onClick={()=>{setKind(k);I('');F('')}}>{['همه','✈ پرواز','◉ زلزله','◆ رویداد طبیعی'][i]}</button>)}</div>:<><label><input type="checkbox" checked={quake} onChange={()=>Q(!quake)}/> زلزله‌های USGS</label>
 <label><input type="checkbox" checked={events} onChange={()=>E(!events)}/> رویدادهای NASA</label></>}
 <label><input type="checkbox" checked={voice} onChange={()=>V(!voice)}/> روایت پرواز</label>
 {mode==='google'&&!googleConfigured&&<small>انتخاب از فهرست، موقعیت را در گوگل باز می‌کند. نمایش هم‌زمان همهٔ نشانگرها روی کرهٔ ARX است.</small>}
  {!fr&&<small>برای نمایش دادهٔ FR24 داخل نقشه، توکن سرور لازم است. لینک بالا نقشهٔ همان محدوده را باز می‌کند.</small>}
 {a.layer&&!a.layer.points.length&&<small>گزارش پروازی در این محدوده نیست. منبع یا منطقه را تغییر بده.</small>}
 <button onClick={()=>U(refresh+1)}>↻ تازه‌سازی · {points.length} گزارش</button>
 <small>نمایش زمان هر ثانیه به‌روز می‌شود. دریافت {providers[source]} هر {(feedPeriods[source]/60).toLocaleString('fa-IR')} دقیقه انجام می‌شود.</small>
 {[a,b,c].map((v,i)=><small key={i}>{v.loading?'در حال دریافت…':v.error|| (v.layer&&providers[v.layer.source]+' · '+observationAge(v.layer.updatedAt,now)+(isStale(v.layer.updatedAt,now,feedPeriods[v.layer.source])?' · داده قدیمی':'') )}</small>)}
 <select aria-label="نوع گزارش" value={kind} onChange={e=>{I('');setKind(e.target.value as typeof kind)}}>
 <option value="all">همهٔ گزارش‌ها</option><option value="flight">پروازها</option>
 {(eye||quake)&&<option value="quake">زلزله‌ها</option>}{(eye||events)&&<option value="event">رویدادهای طبیعی</option>}</select>
 <input value={query} onChange={e=>{I('');F(e.target.value)}} placeholder="جست‌وجوی پرواز یا رویداد"/>
 <small>{visible.length.toLocaleString('fa-IR')} نتیجه روی لایه‌های انتخابی</small>
 <div className="atlas-results">{visible.slice(0,limit).map(p=><button key={p.id} onClick={()=>pick(p)}>{p.kind==='flight'?'✈ ':p.kind==='quake'?'◎ ':'◆ '}{p.title}</button>)}
 {visible.length>limit&&<button onClick={()=>setLimit(n=>n+80)}>نمایش بیشتر</button>}</div>
 </aside>}
 {m&&<aside className="atlas-panel detail"><button onClick={()=>I('')}>× بستن</button><strong dir="auto">{m.title}</strong>{m.kind==='flight'?flightNarration(m):m.detail}{m.kind==='flight'&&<small>{providers[m.source]} · {trail.length} نقطهٔ ثبت‌شده از زمان انتخاب</small>}<span dir="ltr">{m.lat.toFixed(3)}, {m.lon.toFixed(3)}</span><small>{observationAge(m.observedAt,now)} {m.observedAt&&new Date(m.observedAt).toLocaleString('fa-IR')}</small><a href={'https://www.google.com/maps/search/?api=1&query='+coords} target="_blank" rel="noreferrer">Google Maps ↗</a></aside>}
 </section>
}
