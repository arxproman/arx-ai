import { loadHandLandmarker, type Landmark } from './mediapipe';
import { HandSlots } from './vision-geometry';

export type Point={x:number;y:number};
type Actions={
  start:(at:Point)=>void;move:(dx:number,dy:number)=>void;zoom:(factor:number)=>void;
  end:(at:Point,click:boolean,cancel:boolean)=>void;status:(s:string)=>void;
};

export function mapHands(video:HTMLVideoElement,host:HTMLDivElement,actions:Actions) {
  let raf=0,stopped=false,last=-1,when=0;
  let previous:Point|null=null,base:Point|null=null,owner=-1,gap=0,lastMode='';
  let moved=false;
  const tracker=new HandSlots(),pinched=[false,false];
  const cursors=[0,1].map(i=>{
    const dot=document.createElement('span');dot.className='air-cursor hand-'+i;
    dot.hidden=true;host.appendChild(dot);return dot;
  });
  const status=(s:string)=>{if(s!==lastMode){lastMode=s;actions.status(s);}};
  const release=(click=false,cancel=false)=>{
    if(previous)actions.end(previous,click&&!moved,cancel);
    owner=-1;previous=base=null;gap=0;moved=false;
  };
  status('بارگذاری دست‌ها…');
  loadHandLandmarker().then(model=>{
    if(stopped)return;
    const run=(time:number)=>{
      raf=requestAnimationFrame(run);
      if(video.readyState<2||video.currentTime===last||time-when<32)return;
      last=video.currentTime;when=time;
      let raw:Landmark[][];
      try{raw=model.detectForVideo(video,performance.now()).landmarks||[];}
      catch{raw=[];}
      const hands=tracker.update(raw,time);
      const w=host.clientWidth,h=host.clientHeight,aspect=video.videoWidth/video.videoHeight;
      const tips=hands.map((hand,i)=>{
        const dot=cursors[i];dot.hidden=!hand;
        if(!hand){pinched[i]=false;return null;}
        const d=(a:number,b:number)=>Math.hypot((hand[a].x-hand[b].x)*aspect,hand[a].y-hand[b].y);
        pinched[i]=d(4,8)/Math.max(.001,d(0,9))<(pinched[i] ? .54 : .36);
        const point={x:(1-hand[8].x)*w,y:hand[8].y*h};
        dot.style.transform='translate('+point.x+'px,'+point.y+'px)';dot.dataset.grip=String(pinched[i]);
        return point;
      });
      if(pinched[0]&&pinched[1]&&tips[0]&&tips[1]){
        const dist=Math.hypot(tips[0].x-tips[1].x,tips[0].y-tips[1].y);
        if(previous)release(false,true);
        if(gap>35&&dist>35)actions.zoom(Math.max(.88,Math.min(1.14,dist/gap)));
        gap=dist;status('تغییر اندازه');return;
      }
      if(gap){gap=0;release();}
      const slot=pinched.indexOf(true);
      if(owner!==-1&&slot!==owner)release(!!tips[owner] && slot===-1,!tips[owner]||slot!==-1);
      const tip=tips[slot];
      if(!tip){status(raw.length?'برای گرفتن، شست و اشاره را به هم برسان':'دست‌ها را مقابل دوربین بگیر');return;}
      if(!previous||!base){previous=base=tip;owner=slot;actions.start(tip);}
      else {
        const dx=(tip.x-previous.x)*.58,dy=(tip.y-previous.y)*.58;
        if(Math.hypot(tip.x-base.x,tip.y-base.y)>14)moved=true;
        if(moved){actions.move(dx,dy);previous={x:previous.x+dx,y:previous.y+dy};}
      }
      status('گرفته شد');
    };
    raf=requestAnimationFrame(run);
  }).catch(()=>{if(!stopped)status('ردیاب دست در دسترس نیست');});
  return ()=>{stopped=true;cancelAnimationFrame(raf);cursors.forEach(c=>c.remove());};
}
