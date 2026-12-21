import type {Landmark} from './mediapipe';
export type Point={x:number;y:number};
export type Mode='off'|'hand'|'hybrid'|'gaze';
export const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export const clamp=(v:number)=>Math.max(0,Math.min(1,v));
export const targets=[[.1,.12],[.5,.12],[.9,.12],[.9,.5],[.5,.5],[.1,.5],[.1,.88],[.5,.88],[.9,.88],[.32,.33],[.69,.68]].map(([x,y])=>({x,y}));
export function eyeVector(face:Landmark[],aspect:number){
 if(face.length<478)return null;
 const p=(i:number)=>({x:face[i].x*aspect,y:face[i].y});
 const result:number[]=[];
 for(const [a,b,iris,top,bottom] of [[33,133,468,159,145],[362,263,473,386,374]]){
   const l=p(a),r=p(b),c=p(iris),w=distance(l,r);
   if(w<.022||distance(p(top),p(bottom))<w*.13)return null;
   const u=(r.x-l.x)/w,v=(r.y-l.y)/w;
   const dx=(c.x-(l.x+r.x)/2)/w,dy=(c.y-(l.y+r.y)/2)/w;
   result.push(dx*u+dy*v,dy*u-dx*v);
 }
 const nose=p(1),l=p(33),r=p(263),width=distance(l,r);
 if(width<.08)return null;
 const features=[(result[0]+result[2])/2,(result[1]+result[3])/2,
   (nose.x-(l.x+r.x)/2)/width,(nose.y-(l.y+r.y)/2)/width,nose.x/aspect,nose.y];
 return features.every(Number.isFinite)?features:null;
}
export function medianSample(rows:number[][]){
 return rows[0].map((_,i)=>rows.map(r=>r[i]).sort((a,b)=>a-b)[Math.floor(rows.length/2)]);
}
// Ridge regression on normalized eye offsets and head movement. The last two
// reference points are reserved for validation and never enter the fit.
export function calibrate(rows:number[][]){
 if(rows.length!==targets.length||rows.some(r=>r.length!==6||!r.every(Number.isFinite)))return null;
 const train=rows.slice(0,9),n=6;
 const mean=train[0].map((_,i)=>train.reduce((sum,r)=>sum+r[i],0)/train.length);
 const scale=mean.map((m,i)=>Math.max(i<2?.009:.035,Math.sqrt(train.reduce((sum,r)=>sum+(r[i]-m)**2,0)/train.length)));
 const norm=(r:number[])=>r.map((v,i)=>(v-mean[i])/scale[i]);
 const a=train.map(norm);
 const mat=mean.map((_,i)=>Array.from({length:n+2},(_,j)=>a.reduce((sum,r,k)=>
   sum+r[i]*(j<n?r[j]:targets[k][j===n?'x':'y']-.5),i===j?(i<2?.28:2):0)));
 for(let i=0;i<n;i++){
   const pivot=mat[i][i];
   mat[i]=mat[i].map(v=>v/pivot);
   for(let k=0;k<n;k++)if(k!==i){
     const f=mat[k][i];mat[k]=mat[k].map((v,j)=>v-f*mat[i][j]);
   }
 }
 const predict=(r:number[])=>{
   const z=norm(r);
   const axis=(j:number)=>z.reduce((v,x,i)=>v+x*mat[i][j],.5);
   return {x:axis(n),y:axis(n+1)};
 };
 const errors=rows.map((r,i)=>distance(predict(r),targets[i]));
 const error=Math.max(...errors.slice(9));
 if(!Number.isFinite(error)||error>.15||Math.max(...errors.slice(0,9))>.21)return null;
 return {predict,error};
}
export type ClickKind='left'|'right';
export function handSignal(hand:Landmark[],aspect:number,range:number){
 const d=(i:number,j:number)=>Math.hypot(aspect*(hand[i].x-hand[j].x),hand[i].y-hand[j].y);
 const palm=Math.max(d(0,9),d(5,17));
 if(palm<.036)return null;
 const ratio=d(4,8)/palm; // thumb-index pinch
 // Two-finger gesture: index(8)+middle(12) tips close together while curled.
 // Normalized by palm so it is scale independent. Two knuckles touching.
 const twoFinger=d(8,12)/palm;
 const point={x:clamp(.5+(.5-hand[8].x)/range),y:clamp(.5+(hand[8].y-.5)/range)};
 return [point.x,point.y,ratio,twoFinger].every(Number.isFinite)?{point,ratio,twoFinger}:null;
}
export class Pinch{
 down=false;armed=false;since=-1;
 reset(){this.down=this.armed=false;this.since=-1}
 update(ratio:number,time:number){
   if(!this.armed){if(ratio>.56)this.armed=true;return}
   const change=this.down?ratio>.53:ratio<.32;
   if(!change){this.since=-1;return}
   if(this.since<0)this.since=time;
   if(time-this.since<(this.down?32:48))return;
   this.down=!this.down;this.since=-1;
   return this.down?'press':'release';
 }
}
// Two-finger left click with hysteresis + a stable hold time, so a passing
// hand shape does not fire. epsilon is a deadzone in normalized palm units.
export class TwoFingerClick{
 down=false;private since=-1;
 constructor(private epsilon=0.03,private holdMs=55){}
 reset(){this.down=false;this.since=-1}
 update(value:number,time:number):'press'|'release'|null{
   const closed=value<.18+this.epsilon;
   const open=value>.30+this.epsilon;
   if(this.down?open:closed){
     if(this.since<0)this.since=time;
     if(time-this.since<this.holdMs)return null;
     this.down=!this.down;this.since=-1;
     return this.down?'press':'release';
   }
   this.since=-1;return null;
 }
}
