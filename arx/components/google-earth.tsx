'use client';
import { useEffect, useRef, useState } from 'react';
import { colors, type Location, type Marker } from '@/lib/map-data';

const key=process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
export const googleConfigured=Boolean(key);
type MapsSDK={importLibrary:(name:string)=>Promise<any>};
type GoogleWindow=Window & {google?:{maps?:MapsSDK}; arxMapsLoaded?:()=>void; gm_authFailure?:()=>void};
let loading:Promise<MapsSDK>|undefined;
function loadMaps() {
  const w=window as GoogleWindow;
  if(w.google?.maps?.importLibrary)return Promise.resolve(w.google.maps);
  if(!loading)loading=new Promise<MapsSDK>((resolve,reject)=>{
    const script=document.createElement('script');
    const fail=()=>{clearTimeout(timer);script.remove();loading=undefined;reject(new Error('Google Maps'));};
    const timer=setTimeout(fail,25000);
    w.arxMapsLoaded=()=>{
      if(!w.google?.maps)return fail();
      clearTimeout(timer);resolve(w.google.maps);
    };
    w.gm_authFailure=()=>{window.dispatchEvent(new Event('arx:map-auth-error'));fail();};
    script.async=true;
    script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key:key||'',v:'weekly',loading:'async',callback:'arxMapsLoaded'});
    script.onerror=fail;document.head.appendChild(script);
  });
  return loading;
}

type Props={points:Marker[];selected:Marker|null;focus:Location;onPick:(p:Marker)=>void;threeD:boolean;traffic:boolean};
export default function GoogleEarth({points,selected,focus,onPick,threeD,traffic}:Props) {
  const root=useRef<HTMLDivElement>(null);
  const [view,setView]=useState<{map:any;lib:any;pin:any;traffic?:any}>();
  const [error,setError]=useState(false);
  const [center,setCenter]=useState(focus);
  useEffect(()=>{
    let ended=false,cleanup=()=>{};
    const host=root.current!;
    const fail=()=>{if(!ended)setError(true);};
    window.addEventListener('arx:map-auth-error',fail);
    loadMaps().then(async sdk=>{
      const [lib,pin]=await Promise.all([sdk.importLibrary(threeD?'maps3d':'maps'),sdk.importLibrary('marker')]);
      if(ended)return;
      const pos={lat:focus.lat,lng:focus.lon};
      if(threeD){
        const map=new lib.Map3DElement({center:pos,range:340000,tilt:30,mode:'HYBRID'});
        map.style.width='100%';map.style.height='100%';host.appendChild(map);
        const idle=()=>{if(map.center)setCenter({lat:map.center.lat,lon:map.center.lng});};
        map.addEventListener('gmp-steadychange',idle);map.addEventListener('gmp-error',fail);
        cleanup=()=>{map.removeEventListener('gmp-steadychange',idle);map.removeEventListener('gmp-error',fail);map.remove();};
        setView({map,lib,pin});
      }else{
        const map=new lib.Map(host,{center:pos,zoom:7,mapTypeId:'hybrid',mapId:process.env.NEXT_PUBLIC_GOOGLE_MAP_ID||'DEMO_MAP_ID',disableDefaultUI:true,zoomControl:true,gestureHandling:'greedy'});
        const listener=map.addListener('idle',()=>{const c=map.getCenter();if(c)setCenter({lat:c.lat(),lon:c.lng()});});
        const roads=new lib.TrafficLayer();
        cleanup=()=>{listener.remove();roads.setMap(null);host.replaceChildren();};
        setView({map,lib,pin,traffic:roads});
      }
    }).catch(fail);
    return ()=>{ended=true;cleanup();window.removeEventListener('arx:map-auth-error',fail);};
  },[threeD]);
  useEffect(()=>{if(view?.traffic)view.traffic.setMap(traffic?view.map:null);},[view,traffic]);
  useEffect(()=>{
    if(!view)return;
    const pos={lat:focus.lat,lng:focus.lon};
    if(threeD){view.map.center=pos;view.map.range=selected?55000:340000;}
    else {view.map.panTo(pos);view.map.setZoom(selected?10:7);}
    setCenter(focus);
  },[view,focus.lat,focus.lon,selected?.id,threeD]);
  useEffect(()=>{
    if(!view)return;
    const {map,lib,pin}=view;
    function distance(m:Marker) {
      if(m.id===selected?.id)return -1;
      const dx=Math.abs(m.lon-center.lon);
      return (m.lat-center.lat)**2+(Math.min(dx,360-dx)*Math.cos(center.lat*Math.PI/180))**2;
    }
    const nearest=points.map(m=>({m,d:distance(m)})).sort((a,b)=>a.d-b.d).slice(0,320);
    const remove:(()=>void)[]=[];
    try {
      for(const {m} of nearest){
        const position={lat:m.lat,lng:m.lon};
        const click=()=>onPick(m);
        const chosen=m.id===selected?.id;
        const markerPin=new pin.PinElement({background:chosen?'#ffe684':colors[m.kind],borderColor:'#173949',glyphColor:'#092741',scale:chosen?1.15:.72,glyphText:m.kind==='flight'?'✈':'●'});
        if(threeD){
          const marker=new lib.Marker3DInteractiveElement({position:{...position,altitude:Math.max(0,(m.alt||0)*.3048)},altitudeMode:'ABSOLUTE',label:chosen?m.title:'',extruded:chosen});
          marker.append(markerPin);marker.addEventListener('gmp-click',click);
          map.append(marker);remove.push(()=>marker.remove());
        }else{
          const marker=new pin.AdvancedMarkerElement({position,map,title:m.title});
          marker.append(markerPin);const listener=marker.addListener('click',click);
          remove.push(()=>{listener.remove();marker.map=null;});
        }
      }
    } catch {setError(true);}
    return ()=>remove.forEach(f=>f());
  },[points,view,selected?.id,onPick,center,threeD]);
  return <><div ref={root} className="absolute inset-0" dir="ltr"/>
    {(error||!view)&&<div className="map-fallback">{error?'بارگذاری Google Maps ناموفق بود. کلید و دسترسی نقشه را بررسی کن یا کرهٔ ARX را انتخاب کن.':'در حال دریافت نقشهٔ گوگل…'}</div>}</>;
}
