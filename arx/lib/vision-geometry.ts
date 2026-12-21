import { FACE_CONNECTIONS, HAND_CONNECTIONS, type Landmark } from './mediapipe';

type Slot = { hand: Landmark[]; time: number; vx: number; vy: number };
// Track palms rather than relying on the detector's confidence-based output order.
export class HandSlots {
  private previous: (Slot | null)[] = [null, null];
  update(input: Landmark[][], now: number): (Landmark[] | null)[] {
    const hands = input.filter(h => h.length >= 21 &&
      h.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).slice(0,2);
    const old = this.previous.map(s => s && now - s.time < 230 ? s : null);
    const cost = (index:number, hand:Landmark[]) => {
      const s = old[index];
      if (!s) return .31;
      const dt = Math.min(80,now-s.time);
      return [0,5,9,17].reduce((sum,i) => sum + Math.hypot(
        hand[i].x - s.hand[i].x - s.vx*dt, hand[i].y - s.hand[i].y - s.vy*dt),0)/4;
    };
    const assigned: (Landmark[] | null)[] = [null,null];
    // An unmatched detection must not inherit a held gesture. Reserve its
    // predecessor's slot for 230 ms, allowing a brief occlusion.
    let best = Infinity;
    const choices = [...hands, null];
    for (const left of choices) for (const right of choices) {
      if (left && left === right) continue;
      const score = (i:number, h:Landmark[]|null) => {
        if (!h) return 1;
        const distance = cost(i,h);
        return old[i] && distance > .25 ? Infinity : distance;
      };
      const total = score(0,left) + score(1,right);
      if (total < best) {
        best = total;
        assigned[0] = left;
        assigned[1] = right;
      }
    }
    this.previous = assigned.map((hand,i) => {
      const s=old[i];
      if (!hand) return s;
      const dt=s?Math.max(10,now-s.time):1;
      const velocity = (delta:number) => Math.max(-.003, Math.min(.003,delta/dt));
      return {hand,time:now,vx:s?velocity(hand[9].x-s.hand[9].x):0,vy:s?velocity(hand[9].y-s.hand[9].y):0};
    });
    return assigned;
  }
}
const contours = [
  [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109,10],
  [33,160,158,133,153,144,33],[362,385,387,263,373,380,362],
  [70,63,105,66,107],[336,296,334,293,300],[168,6,197,4,1,2],
  [61,39,0,269,291,405,17,181,61],[78,13,308,14,78]
];
export function drawFace(ctx:CanvasRenderingContext2D, face:Landmark[],w:number,h:number,scan=false,iris=true) {
  if (face.length<468) return;
  ctx.save();
  ctx.lineJoin='round'; ctx.lineWidth=Math.max(1,w/1100);
  ctx.strokeStyle='rgba(118,249,223,.76)';
  ctx.beginPath();
  for (const line of contours) line.forEach((index,i) => {
    const p=face[index]; if (!i) ctx.moveTo(p.x*w,p.y*h); else ctx.lineTo(p.x*w,p.y*h);
  });
  ctx.stroke();
  if(scan){
    ctx.beginPath();
    for(const [a,b] of FACE_CONNECTIONS){
      if(a>=468||b>=468)continue;
      ctx.moveTo(face[a].x*w,face[a].y*h);ctx.lineTo(face[b].x*w,face[b].y*h);
    }
    ctx.lineWidth=Math.max(.55,w/2400);ctx.strokeStyle='rgba(99,228,255,.32)';ctx.stroke();
  }
  if(iris && face.length>=478) for(const [i,top,bottom] of [[468,159,145],[473,386,374]]){
    const c=face[i],a=face[i+1],b=face[i+2],d=face[i+3],e=face[i+4];
    const distance=(p:Landmark,q:Landmark)=>Math.hypot((p.x-q.x)*w,(p.y-q.y)*h);
    const rx=distance(a,d)/2,ry=distance(b,e)/2;
    if(rx<2||ry<2||distance(face[top],face[bottom])<ry*.7)continue;
    ctx.beginPath();ctx.ellipse(c.x*w,c.y*h,rx,ry,Math.atan2((a.y-d.y)*h,(a.x-d.x)*w),0,2*Math.PI);
    ctx.strokeStyle='#ffda78';ctx.lineWidth=Math.max(1,w/1050);ctx.stroke();
    ctx.beginPath();ctx.arc(c.x*w,c.y*h,Math.max(1,rx*.14),0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();
  }
  ctx.restore();
}
export function drawHand(ctx:CanvasRenderingContext2D, hand:Landmark[], w:number,h:number,slot:number) {
  if(hand.length<21) return;
  const color=slot?'#ffc875':'#58f9dd';
  const unit=Math.max(1,w/950);
  ctx.save();ctx.lineCap='round';ctx.lineWidth=1.65*unit;
  ctx.strokeStyle=color;ctx.fillStyle=color;
  ctx.beginPath();
  for (const [a,b] of HAND_CONNECTIONS) {
    ctx.moveTo(hand[a].x*w,hand[a].y*h);ctx.lineTo(hand[b].x*w,hand[b].y*h);
  }
  ctx.stroke();
  hand.slice(0,21).forEach((p,i)=>{
    ctx.beginPath();ctx.arc(p.x*w,p.y*h,(i%4===0?3.6:2)*unit,0,Math.PI*2);
    ctx.fillStyle=i%4===0?'#fff':color;ctx.fill();
  });
  ctx.restore();
}
