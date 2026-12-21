export type Location = {lat:number;lon:number};
export type Provider = 'opensky' | 'adsb' | 'fr24' | 'usgs' | 'eonet';
export type Marker = Location & {
  id:string; kind:'flight'|'quake'|'event'; source:Provider; title:string;
  observedAt?:number; track?:number; alt?:number; speed?:number; hex?:string;
  type?:string; from?:string; to?:string; detail?:string;
};
export type Layer = {source:Provider; updatedAt:number; points:Marker[]};
export const feedPeriods:Record<Provider,number>={opensky:180,adsb:180,fr24:120,usgs:300,eonet:900};
export function observationAge(at:number|undefined,now:number) {
  if(!at||!Number.isFinite(at)||at>now+30000)return 'زمان مشاهده نامشخص';
  const seconds=Math.max(0,Math.floor((now-at)/1000));
  return seconds<60?seconds.toLocaleString('fa-IR')+' ثانیه پیش':
    Math.floor(seconds/60).toLocaleString('fa-IR')+' دقیقه پیش';
}
export function isStale(at:number|undefined,now:number,period:number) {
  return !at||!Number.isFinite(at)||at>now+30000||now-at>period*2000;
}
export type MapType = 'earth' | 'google' | 'google3d' | 'godseye';
export const providers:Record<Provider,string>={opensky:'OpenSky',adsb:'ADS-B.lol',fr24:'Flightradar24',usgs:'USGS',eonet:'NASA EONET'};
export const regions = {
  tehran: { label:'تهران',lat:35.7,lon:51.4 }, europe:{ label:'اروپای مرکزی',lat:48,lon:10 },
  london:{label:'لندن',lat:51.5,lon:-.14},gulf:{label:'دبی',lat:25.2,lon:55.3},america:{label:'نیویورک',lat:40.7,lon:-74},
  asia:{label:'توکیو',lat:35.68,lon:139.7},india:{label:'دهلی',lat:28.6,lon:77.2},
  africa:{label:'نایروبی',lat:-1.3,lon:36.8}, southAmerica:{label:'سائو پائولو',lat:-23.55,lon:-46.63},
  oceania:{label:'سیدنی',lat:-33.86,lon:151.2},
};
export type Region = keyof typeof regions;
export const colors={flight:'#65f6d1',quake:'#ffae53',event:'#da94ff'};
export function flightNarration(m:Marker) {
  return ['پرواز '+m.title,m.type && 'نوع هواپیما '+m.type,m.from && 'مبدأ '+m.from,m.to && 'مقصد '+m.to,
    m.alt!=null && 'ارتفاع '+Math.round(m.alt)+' پا',m.speed!=null && 'سرعت '+Math.round(m.speed)+' گره',
    m.track!=null && 'سمت '+Math.round(m.track)+' درجه','طبق آخرین گزارش '+providers[m.source]].filter(Boolean).join('. ');
}

// Constant ground speed (knots) and heading. Never feed projected points into tracks.
export function estimatedPosition(m:Marker,now:number):Marker {
  if(m.kind!=='flight'||!m.observedAt||!m.speed||m.speed<=0||m.speed>900||
     m.track==null||!Number.isFinite(m.track)||m.track<0||m.track>360)return m;
  const seconds=Math.min(120,(now-m.observedAt)/1000);
  if(!(seconds>0))return m;
  const rad=Math.PI/180, a=m.lat*rad, bearing=m.track*rad;
  const d=m.speed*seconds/3600/3440.065;
  const lat=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(bearing));
  const delta=Math.atan2(Math.sin(bearing)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(lat));
  return {...m,lat:lat/rad,lon:(m.lon+delta/rad+540)%360-180};
}
