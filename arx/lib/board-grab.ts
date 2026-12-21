import * as T from 'three';
type Shape={object:T.Object3D;baseY:number};
export function boardGrab(canvas:HTMLCanvasElement,camera:T.PerspectiveCamera,shapes:Shape[]){
 const ray=new T.Raycaster(),plane=new T.Plane(),offset=new T.Vector3(),point=new T.Vector3();
 ray.params.Line.threshold=.04;
 let held:Shape|undefined;
 let startY=0;const start=new T.Vector3();
 function aim(e:PointerEvent){
   const r=canvas.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera);
 }
 return {
  start(e:PointerEvent){
   aim(e);
   const hit=ray.intersectObjects(shapes.map(s=>s.object),true)[0];
   if(!hit)return;
   held=shapes.find(s=>s.object===hit.object.parent);
   if(!held)return;
   plane.setFromNormalAndCoplanarPoint(new T.Vector3(0,0,1),hit.point);
   start.copy(held.object.position);startY=held.baseY;
   offset.copy(start).sub(hit.point);
  },
  move(e:PointerEvent){
   if(!held)return false;
   aim(e);
   if(ray.ray.intersectPlane(plane,point)){
     held.object.position.copy(point.add(offset));held.baseY=held.object.position.y;
   }
   return true;
  },
  end(cancel=false){
   if(cancel&&held){held.object.position.copy(start);held.baseY=startY}
   held=undefined;
  }
 };
}
