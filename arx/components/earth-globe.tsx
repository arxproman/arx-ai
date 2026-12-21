'use client';
import { useEffect, useRef, useState } from 'react';
import { Crosshair, Move, Orbit, Plus, Minus } from 'lucide-react';
import * as T from 'three';
import { colors, type Location, type Marker } from '@/lib/map-data';
import { mapHands, type Point } from '@/lib/map-hands';

const RAD=Math.PI/180;
function unit(lat:number,lon:number) {
  return new T.Vector3(Math.cos(lat*RAD)*Math.cos(lon*RAD),Math.sin(lat*RAD),-Math.cos(lat*RAD)*Math.sin(lon*RAD));
}
type Props={trail:Marker[];points:Marker[];selected:Marker|null;focus:Location;onPick:(p:Marker)=>void;stream:MediaStream|null};
type Hit=Point & {m:Marker};
type Control={zoom:(factor:number)=>void;home:()=>void;update:()=>void;focus:()=>void;};
const plane='M0 -9 Q1 -9 1.4 -6 L1.6 -2 L8 2 L8 3.6 L1.5 2 L1 6 L3.2 7.8 L3.2 9 L0 8 L-3.2 9 L-3.2 7.8 L-1 6 L-1.5 2 L-8 3.6 L-8 2 L-1.6 -2 L-1.4 -6 Q-1 -9 0 -9 Z';

export default function EarthGlobe(props:Props){
  const host=useRef<HTMLDivElement>(null),video=useRef<HTMLVideoElement>(null);
  const connect=useRef<((s:MediaStream|null)=>void)|null>(null);
  const api=useRef<Control|null>(null),current=useRef(props);
  current.current=props;
  const [move,setMove]=useState(false),moveRef=useRef(false);
  const [status,setStatus]=useState(''),[fallback,setFallback]=useState(false);
  moveRef.current=move;
  useEffect(()=>{
    const target=host.current!,v=video.current!;
    const ink=document.createElement('canvas'),ctx=ink.getContext('2d')!;
    const jet=new Path2D(plane);
    const scene=new T.Scene(),globe=new T.Group();
    const camera=new T.PerspectiveCamera(42,1,.04,40);
    camera.position.z=3.55;
    const mesh=new T.Mesh(new T.SphereGeometry(1,112,72),new T.MeshStandardMaterial({color:0x255276,roughness:1}));
    const rim=new T.Mesh(new T.SphereGeometry(1.015,96,64),new T.MeshBasicMaterial({color:0x32bada,transparent:true,opacity:.26,side:T.BackSide}));
    const light=new T.DirectionalLight(0xfff8ee,2.25);light.position.set(-2,3,4);
    globe.add(mesh,rim);
    scene.add(globe,new T.AmbientLight(0xc6deff,1.25),light);
    let disposed=false,frame=0,w=1,h=1,sx=0,sy=0;
    let renderer:T.WebGLRenderer;
    try{renderer=new T.WebGLRenderer({alpha:true,antialias:true});}
    catch {setFallback(true);mesh.geometry.dispose();mesh.material.dispose();rim.geometry.dispose();rim.material.dispose();return;}
    target.append(renderer.domElement,ink);
    setFallback(false);
    const texture=new T.TextureLoader().load('/globe.jpg',tex=>{
      if(disposed)return;
      tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
      mesh.material.map=tex;mesh.material.color.set(0xffffff);mesh.material.needsUpdate=true;schedule();
    });
    let hits:Hit[]=[];
    let coords:{m:Marker;p:T.Vector3;heading:T.Vector3}[]=[];
    const point=new T.Vector3(),toward=new T.Vector3();
    function paint(){
      frame=0;
      camera.setViewOffset(w,h,-sx,-sy,w,h);
      renderer.render(scene,camera);
      ctx.clearRect(0,0,w,h);
      const occupied=new Set<number>(),selected=current.current.selected;
      hits=[];
      if(selected && current.current.trail.length>1){
        ctx.save();ctx.beginPath();ctx.strokeStyle='#ffde82';ctx.lineWidth=2;ctx.setLineDash([5,4]);
        let pen=false;
        for(const m of current.current.trail){
          if(m.id!==selected.id)continue;
          const v=unit(m.lat,m.lon).applyQuaternion(globe.quaternion);
          if(v.z<1/camera.position.z){pen=false;continue;}
          v.project(camera);
          const x=(v.x+1)*w/2,y=(1-v.y)*h/2;
          if(pen)ctx.lineTo(x,y);else ctx.moveTo(x,y);
          pen=true;
        }
        ctx.stroke();ctx.restore();
      }
      const close=camera.position.z<1.6;
      for(const row of coords){
        const {p,m}=row;
        point.copy(p).applyQuaternion(globe.quaternion);
        if(point.z<1/camera.position.z)continue;
        point.project(camera);
        const x=(point.x+1)*w/2,y=(1-point.y)*h/2;
        if(x<0||y<0||x>w||y>h) continue;
        const chosen=m.id===selected?.id;
        const bucket=(x/13|0)+(y/13|0)*10000;
        if(m.kind==='flight'&&!chosen&&occupied.has(bucket))continue;
        occupied.add(bucket);
        hits.push({m,x,y});
        ctx.save();ctx.translate(x,y);
        ctx.fillStyle=chosen?'#ffde82':colors[m.kind];
        if(chosen){
          ctx.strokeStyle='#ffde82';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(0,0,26,0,Math.PI*2);ctx.stroke();
        }
        if(m.kind==='flight'){
          toward.copy(row.heading).applyQuaternion(globe.quaternion).project(camera);
          ctx.rotate(Math.atan2((toward.x-point.x)*w,(toward.y-point.y)*h));
          const size=chosen?2.45:close?1:.64;
          ctx.scale(size,size);ctx.lineWidth=1;ctx.strokeStyle='#002943';ctx.stroke(jet);ctx.fill(jet);
        } else {
          ctx.beginPath();ctx.arc(0,0,5,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#061322';ctx.stroke();
          ctx.beginPath();ctx.arc(0,0,8,0,Math.PI*2);ctx.strokeStyle=colors[m.kind];ctx.stroke();
        }
        ctx.restore();
      }
    }
    function schedule(){if(!disposed&&!frame)frame=requestAnimationFrame(paint);}
    const update=()=>{
      coords=current.current.points.map(m=>{
        const p=unit(m.lat,m.lon),heading=(m.track||0)*RAD;
        const north=unit(m.lat+90,m.lon),east=unit(0,m.lon+90);
        return {p,m,heading:p.clone().addScaledVector(north,.001*Math.cos(heading)).addScaledVector(east,.001*Math.sin(heading))};
      });
      coords.sort((a,b)=>Number(a.m.id===current.current.selected?.id)-Number(b.m.id===current.current.selected?.id));
      schedule();
    };
    const focus=()=>{
      const f=current.current.focus;
      globe.rotation.set(f.lat*RAD,(-90-f.lon)*RAD,0);
      if(current.current.selected)camera.position.z=1.38;
      sx=sy=0;schedule();
    };
    const home=()=>{focus();camera.position.z=1+2.55*Math.max(1,h/w);schedule();};
    const zoom=(factor:number)=>{camera.position.z=T.MathUtils.clamp(1+(camera.position.z-1)/factor,1.075,12);schedule();};
    const drag=(dx:number,dy:number)=>{
      if(moveRef.current){
        sx=T.MathUtils.clamp(sx+dx,-w*.46,w*.46);sy=T.MathUtils.clamp(sy+dy,-h*.46,h*.46);
      } else {
        const rate=(camera.position.z-1)*.92/h;
        globe.rotation.y+=dx*rate;
        globe.rotation.x=T.MathUtils.clamp(globe.rotation.x+dy*rate,-1.558,1.558);
      }
      schedule();
    };
    function nearest(p:Point,radius=16){
      let best:Marker|undefined,dist=radius;
      for(const row of hits){
        const d=Math.hypot(row.x-p.x,row.y-p.y);
        if(d<=dist){dist=d;best=row.m;}
      }
      return best;
    }
    function pick(p:Point){const marker=nearest(p);if(marker)current.current.onPick(marker);}
    const resize=()=>{
      w=target.clientWidth||1;h=target.clientHeight||1;
      const dpr=Math.min(window.devicePixelRatio||1,1.65);
      renderer.setPixelRatio(dpr);renderer.setSize(w,h,false);
      ink.width=w*dpr;ink.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
      camera.aspect=w/h;camera.updateProjectionMatrix();schedule();
    };
    resize();home();update();
    const observer=new ResizeObserver(resize);observer.observe(target);
    api.current={focus,update,home,zoom};
    const pointers=new Map<number,Point>();
    let start:Point|null=null,grip:Marker|undefined;
    const pos=(e:PointerEvent)=>{const rect=ink.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};};
    const distance=()=>{const [a,b]=Array.from(pointers.values());return Math.hypot(a.x-b.x,a.y-b.y);};
    ink.onpointerdown=e=>{
      if(e.button!==0)return;
      if(e.isTrusted)ink.setPointerCapture(e.pointerId);pointers.set(e.pointerId,pos(e));start=pointers.size===1?pos(e):null;
    };
    ink.onpointermove=e=>{
      const p=pos(e),prev=pointers.get(e.pointerId);
      if(!prev){ink.style.cursor=nearest(p)?'pointer':'grab';return;}
      if(pointers.size>1){
        const d=distance();pointers.set(e.pointerId,p);
        if(d>10)zoom(distance()/d);
      }else{
        if(start&&Math.hypot(start.x-p.x,start.y-p.y)>5)start=null;
        drag(p.x-prev.x,p.y-prev.y);pointers.set(e.pointerId,p);
      }
    };
    ink.onpointerup=e=>{if(start){const chosen=nearest(start,e.isTrusted?16:25);if(chosen)current.current.onPick(chosen);}pointers.delete(e.pointerId);start=null;};
    ink.onpointercancel=e=>{pointers.delete(e.pointerId);start=null;};
    ink.onwheel=e=>{e.preventDefault();zoom(Math.exp(T.MathUtils.clamp(-e.deltaY*.0018,-.4,.4)));};
    const attach=(stream:MediaStream|null)=>{
    if(stream){
      v.srcObject=stream;void v.play().catch(()=>setStatus('دوربین آماده نیست'));
      return mapHands(v,target,{
        start:p=>{grip=nearest(p,25);},move:(x,y)=>{if(!grip)drag(x,y);},zoom,
        end:(p,click,cancel)=>{if(cancel){grip=undefined;return;}if(grip)current.current.onPick(grip);else if(click)pick(p);grip=undefined;},status:setStatus,
      });
    }
    setStatus('');v.srcObject=null;
    };
    const disconnect=()=>{stopHands?.();stopHands=undefined;grip=undefined;v.srcObject=null};
    let stopHands:(()=>void)|undefined;
    connect.current=(stream)=>{disconnect();stopHands=attach(stream)};

    return ()=>{
      disposed=true;api.current=null;connect.current=null;disconnect();observer.disconnect();
      cancelAnimationFrame(frame);texture.dispose();mesh.geometry.dispose();mesh.material.dispose();rim.geometry.dispose();rim.material.dispose();
      renderer.dispose();target.replaceChildren();
    };
  },[]);
  useEffect(()=>{connect.current?.(props.stream)},[props.stream]);
  useEffect(()=>{api.current?.update();},[props.points,props.selected?.id,props.trail]);
  const focusKey=props.selected?.id??(props.focus.lat+','+props.focus.lon);
  useEffect(()=>{api.current?.focus();},[focusKey]);
  return <>
    <div ref={host} className="earth-globe-host" aria-label="کرهٔ زمین" />
    <video ref={video} playsInline muted autoPlay className="pointer-events-none absolute h-px w-px opacity-0"/>
    {fallback && <div className="map-fallback">WebGL در دسترس نیست. از فهرست داده‌ها استفاده کن.</div>}
    <div className="map-orbit">
      <button title="بزرگ‌نمایی" onClick={()=>api.current?.zoom(1.4)}><Plus/></button>
      <button title="کوچک‌نمایی" onClick={()=>api.current?.zoom(1/1.4)}><Minus/></button>
      <button title={move?'فعال کردن چرخش':'فعال کردن جابه‌جایی'} aria-pressed={move} onClick={()=>setMove(s=>!s)}>{move?<Move/>:<Orbit/>}</button>
      <button title="نمای اولیه" onClick={()=>api.current?.home()}><Crosshair/></button>
    </div>
    {status && <div className="hand-guide">{status} · دو پینچ برای زوم</div>}
  </>;
}
