import { useEffect, useState } from 'react';
import { type Provider, type Layer, type Region, regions, feedPeriods } from './map-data';

type Feed = {layer?:Layer;loading:boolean;error?:string;key:string};
export function useMapFeed(source:Provider,enabled:boolean,region:Region,refresh:number){
  const area=(source==='fr24'||source==='adsb')?region:'tehran';
  const key=source+'/'+area;
  const [state,set]=useState<Feed>({loading:false,key});
  useEffect(()=>{
    if(!enabled){set({key,loading:false});return;}
    const abort=new AbortController();
    const loc=regions[area];
    let running=false,lastAttempt=0;
    const run=async()=>{
      if(running||document.hidden||Date.now()-lastAttempt<feedPeriods[source]*1000)return;
      lastAttempt=Date.now();
      running=true;set(s=>({...s.key===key?s:{},key,loading:true}));
      try {
        const response=await fetch('/api/map?source='+source+'&lat='+loc.lat+'&lon='+loc.lon,
          {signal:abort.signal,cache:'no-store'});
        const data=await response.json();
        if(!response.ok||!Array.isArray(data.points))throw new Error(data.error||'خطای منبع');
        if(!abort.signal.aborted)set({key,layer:data,loading:false});
      } catch(e) {
        if(!abort.signal.aborted)set(old=>({key,layer:old.key===key?old.layer:undefined,error:(e as Error).message+(old.layer?' · آخرین دادهٔ ذخیره‌شده':''),loading:false}));
      } finally { running=false; }
    };
    void run();
    const timer=setInterval(run,1000);
    document.addEventListener('visibilitychange',run);
    return ()=>{clearInterval(timer);abort.abort();document.removeEventListener('visibilitychange',run);};
  },[source,enabled,area,key,refresh]);
  if(!enabled||key!==state.key)return {key,loading:enabled} as Feed;
  return state;
}
