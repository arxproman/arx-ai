import * as THREE from 'three';
import {FACE_TRIS,type Landmark} from './mediapipe';

export function portraitAvatar(canvas:HTMLCanvasElement,texture:HTMLCanvasElement,face:Landmark[],talking:()=>boolean):()=>void {
 if(face.length<468||!texture.width||!texture.height)return ()=>{};
 const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
 renderer.setClearColor(0x000000,0);
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(32,1,.1,100);
 camera.position.z=4.4;
 const group=new THREE.Group();scene.add(group);
 const xs=face.slice(0,468).map(p=>p.x),ys=face.slice(0,468).map(p=>p.y);
 const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 const cx=(minX+maxX)/2,cy=(minY+maxY)/2,width=Math.max(.001,maxX-minX);
 const aspect=texture.width/texture.height;
 const pos:number[]=[],uv:number[]=[];
 for(const p of face.slice(0,468)){
   pos.push((p.x-cx)*aspect*2/width,-(p.y-cy)*2/width,-p.z*aspect*2/width);
   uv.push(p.x,1-p.y);
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setIndex(FACE_TRIS.flat());
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 geometry.computeVertexNormals();
 const image=new THREE.CanvasTexture(texture);image.colorSpace=THREE.SRGBColorSpace;
 const material=new THREE.MeshBasicMaterial({map:image,side:THREE.DoubleSide});
 const mesh=new THREE.Mesh(geometry,material);group.add(mesh);
 const original=Float32Array.from(pos);
 const jaw=new Set([17,18,19,20,21,32,57,84,91,146,148,149,150,152,169,170,171,175,176,178,181,194,199,200,201,208,210,211,214,287,314,321,375,377,378,379,396,395,400,405,402,369,391,428,430,431,434]);
 let frame=0,stopped=false,open=0;
 const resize=()=>{
   const w=canvas.clientWidth||canvas.width||640,h=canvas.clientHeight||canvas.height||480;
   renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
 };
 const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
 const animate=(t:number)=>{
   if(stopped)return;
   frame=requestAnimationFrame(animate);
   group.rotation.y=Math.sin(t*.00065)*.11;
   group.rotation.x=Math.sin(t*.0009)*.035;
   const desired=talking()?(.35+.65*Math.abs(Math.sin(t*.018)*Math.cos(t*.006))):0;
   open+=.24*(desired-open);
   const vertices=geometry.getAttribute('position') as THREE.BufferAttribute;
   for(const i of jaw)vertices.setY(i,original[3*i+1]-.065*open);
   vertices.needsUpdate=true;
   renderer.render(scene,camera);
 };
 frame=requestAnimationFrame(animate);
 return ()=>{stopped=true;cancelAnimationFrame(frame);observer.disconnect();geometry.dispose();material.dispose();image.dispose();renderer.dispose()};
}
