import { NextRequest, NextResponse } from 'next/server';
import { type Marker, type Layer, type Provider, regions } from '@/lib/map-data';

export const dynamic = 'force-dynamic';
const cache = new Map<string,{expires:number,promise:Promise<Layer>}>();
const num = (x:unknown):number|undefined => typeof x==='number' && Number.isFinite(x)?x:undefined;
const scaled = (x:unknown,k:number) => num(x)===undefined ? undefined : Math.round(Number(x)*k);
const valid=(p:Marker)=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;
function epoch(x:unknown) {
  if(typeof x==='string')return Date.parse(x)||undefined;
  return typeof x==='number' && x>0 ? (x<1e12?x*1000:x):undefined;
}
async function feed(url:string,headers:Record<string,string>={}) {
  const r=await fetch(url,{headers,signal:AbortSignal.timeout(24000),cache:'no-store'});
  if(!r.ok)throw new Error(String(r.status));
  return r.json();
}
async function load(source:Provider,lat:number,lon:number,dist:number):Promise<Layer>{
  let points:Marker[]=[],updatedAt=Date.now();
  if(source==='opensky'){
    const data=await feed('https://opensky-network.org/api/states/all');
    updatedAt=epoch(data.time)||updatedAt;
    points=(data.states??[]).filter((a:any[])=>!a[8]&&a[3] && updatedAt-a[3]*1000<180000).map((a:any[])=>({
      source,kind:'flight',id:'icao-'+a[0],hex:a[0],title:a[1]?.trim()||a[0],lat:a[6],lon:a[5],observedAt:epoch(a[3]),
      alt:scaled(a[7],3.28084),speed:scaled(a[9],1.943844),track:num(a[10])
    }));
  } else if(source==='fr24'){
    const bounds=[lat+1.5,lat-1.5,lon-2,lon+2].map(n=>n.toFixed(3)).join(',');
    const data=await feed('https://fr24api.flightradar24.com/api/live/flight-positions/full?bounds='+bounds+'&limit=100',{
      Authorization:'Bearer '+process.env.FR24_API_TOKEN,'Accept-Version':'v1',Accept:'application/json'
    });
    points=(data.data||[]).map((a:any)=>({
      source,kind:'flight',id:'fr-'+a.fr24_id,hex:a.hex,title:a.flight||a.callsign||a.reg||a.fr24_id,
      lat:a.lat,lon:a.lon,observedAt:epoch(a.timestamp),alt:num(a.alt),speed:num(a.gspeed),track:num(a.track),
      from:a.orig_iata||a.orig_icao,to:a.dest_iata||a.dest_icao,type:a.type
    }));
  } else if(source==='usgs'){
    const data=await feed('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
    updatedAt=epoch(data.metadata?.generated)||updatedAt;
    points=data.features.map(({id,geometry,properties:p}:any)=>({
      source,id:'usgs-'+id,kind:'quake',title:p.title,lat:geometry.coordinates[1],lon:geometry.coordinates[0],
      observedAt:epoch(p.time),detail:'بزرگی '+p.mag+' • عمق '+geometry.coordinates[2]+' کیلومتر'
    }));
  } else if(source==='eonet'){
    const data=await feed('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100');
    for(const ev of data.events){
      const g=ev.geometry.filter((o:any)=>o.type==='Point').at(-1);
      if(g)points.push({source,kind:'event',id:'nasa-'+ev.id,title:ev.title,lat:g.coordinates[1],lon:g.coordinates[0],
        observedAt:epoch(g.date),detail:ev.categories[0]?.title});
    }
  } else {
    const headers:Record<string,string>={};
    if(process.env.ADSB_LOL_API_KEY) headers['x-api-key']=process.env.ADSB_LOL_API_KEY;
    const data=await feed(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${dist}`,headers);
    updatedAt=epoch(data.now)||updatedAt;
    points=(data.ac||[]).filter((a:any)=>a.alt_baro!=='ground' && (a.seen_pos??0)<180).map((a:any)=>({
      source,kind:'flight',id:'adsb-'+a.hex,title:a.flight?.trim()||a.hex,hex:a.hex,lat:a.lat,lon:a.lon,type:a.t,
      alt:num(a.alt_baro),speed:num(a.gs),track:num(a.track),observedAt:updatedAt-1000*(num(a.seen_pos)??num(a.seen)??0)
    }));
  }
  return {source,updatedAt,points:points.filter(valid)};
}

export async function GET(req:NextRequest){
  const q=req.nextUrl.searchParams;
  const source=(q.get('source')||'adsb') as Provider;
  if(q.get('source')==='config')return NextResponse.json({fr24:!!process.env.FR24_API_TOKEN});
  if(!['adsb','opensky','usgs','eonet','fr24'].includes(source))
    return NextResponse.json({error:'منبع نامعتبر است'},{status:400});
  const lat=Number(q.get('lat')||35.7),lon=Number(q.get('lon')||51.4),dist=Number(q.get('dist')||250);
  if(![lat,lon,dist].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||dist<10||dist>250)
    return NextResponse.json({error:'مختصات نامعتبر است'},{status:400});
  if(source==='fr24'){
    if(!process.env.FR24_API_TOKEN)return NextResponse.json({error:'کلید Flightradar24 روی سرور تنظیم نشده است'},{status:503});
    if(!Object.values(regions).some(r=>r.lat===lat&&r.lon===lon) || req.headers.get('sec-fetch-site')==='cross-site')
      return NextResponse.json({error:'ناحیهٔ مجاز را انتخاب کنید'},{status:400});
  }
  const key=source==='adsb'?[source,lat,lon,dist].join('/'):source==='fr24'?[source,lat,lon].join('/'):source;
  const now=Date.now();
  for(const [k,v] of Array.from(cache.entries()))if(v.expires<=now)cache.delete(k);
  let entry=cache.get(key);
  if(!entry) {
    if(cache.size>=80)return NextResponse.json({error:'مدتی بعد دوباره تلاش کن'},{status:429});
    entry={expires:now+({fr24:120000,opensky:180000,adsb:180000,usgs:300000,eonet:900000})[source],promise:load(source,lat,lon,dist)};
    cache.set(key,entry);
  }
  try{
    const layer=await entry.promise;
    if(!q.has('source'))return NextResponse.json({source:'adsb.lol',license:'ODbL-1.0',updatedAt:new Date(layer.updatedAt).toISOString(),
      region:{lat,lon,radiusNauticalMiles:dist},aircraft:layer.points.map(p=>({...p,flight:p.title,alt_baro:p.alt,gs:p.speed}))});
    return NextResponse.json(layer,{headers:{'Cache-Control':'private, no-store'}});
  }catch(e){
    const code=(e as Error).message;
    if(cache.get(key)===entry)entry.expires=Date.now()+(code==='429'?120000:10000);
    return NextResponse.json({error:code==='429'?'سهمیهٔ منبع به پایان رسیده':code==='403'||code==='401'?'دسترسی به منبع رد شد':'داده در دسترس نیست'},{status:503});
  }
}
