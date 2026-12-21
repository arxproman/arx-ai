import * as THREE from 'three';
import { H, W, resolved, validSheet, type BoardMode, type Kind, type Sheet } from '@/components/engineering-geometry';

type Item = { kind: Kind; x: number; y: number; w: number; h: number };
export type Plan = { mode: BoardMode; depth: number; cutouts: boolean; items: Item[] };
const kinds = ['rect','circle','line','pad','wire','block','link','resistor','capacitor','cell','led','ground'];
const segments = ['line','wire','link'];
export const MAX_ITEMS = 256;

export function makePlan(sheet: Sheet, mode: BoardMode, depth: number, cutouts: boolean): Plan {
  if (!validSheet(sheet)) throw new Error('sheet');
  const items: Item[] = [];
  for (const raw of sheet) {
    const { kind, x, y, w, h, a, b } = resolved(raw, sheet);
    if (!kinds.includes(kind)) continue;
    if (kind === 'wire' || kind === 'link') {
      const vertical = (side?: string) => side === 'top' || side === 'bottom';
      const add = (dx: number, dy: number, dw: number, dh: number) => {
        if (dw || dh) items.push({ kind, x:x + dx, y:y + dy, w:dw, h:dh });
      };
      if (kind === 'wire' ? vertical(b?.side) : vertical(a?.side)) {
        add(0,0,0,h); add(0,h,w,0);
      } else if (kind === 'wire' || vertical(b?.side)) {
        add(0,0,w,0); add(w,0,0,h);
      } else { add(0,0,w/2,0); add(w/2,0,0,h); add(w/2,h,w/2,0); }
    } else if (kind === 'line' ? w || h : w > 0 && h > 0) items.push({ kind,x,y,w,h });
  }
  return { mode, depth, cutouts, items };
}

export function validPlan(value: unknown): value is Plan {
  const p = value as Plan;
  return !!p && ['mechanical','electronics','systems'].includes(p.mode)
    && Number.isFinite(p.depth) && p.depth >= .1 && p.depth <= 100 && typeof p.cutouts === 'boolean'
    && Array.isArray(p.items) && p.items.length > 0 && p.items.length <= MAX_ITEMS
    && p.items.every(item => item && kinds.includes(item.kind) &&
      [item.x,item.y,item.w,item.h].every(n => Number.isFinite(n) && Math.abs(n) <= 480)
      && (segments.includes(item.kind) ? Math.hypot(item.w,item.h) >= .001 : item.w >= .001 && item.h >= .001));
}

function contains(outer: Item, p: Item) {
  const dx = Math.abs(p.x - outer.x), dy = Math.abs(p.y - outer.y);
  if (outer.kind === 'circle') {
    const edge = p.kind === 'circle' ? Math.hypot(dx, dy) + p.w/2 : Math.hypot(dx + p.w/2, dy + p.h/2);
    return edge < outer.w/2 - .001;
  }
  return dx + p.w/2 < outer.w/2 - .001 && dy + p.h/2 < outer.h/2 - .001;
}
function contour(p: Item) {
  const shape = new THREE.Shape();
  const x = p.x - W/2, y = H/2 - p.y, w = p.w/2, h = p.h/2;
  if (p.kind === 'circle' || p.kind === 'pad') shape.absarc(x,y,w,0,Math.PI*2,false);
  else {
    shape.moveTo(x-w,y-h); shape.lineTo(x-w,y+h); shape.lineTo(x+w,y+h);
    shape.lineTo(x+w,y-h); shape.closePath();
  }
  return shape;
}

// World axes are X right, Y up the sheet, Z normal to it. One Blender unit equals one meter.
export function buildModel(plan: Plan) {
  if (!validPlan(plan)) throw new Error('sheet');
  const { items, depth, mode, cutouts } = plan;
  const shapes = items.filter(p => p.kind === 'rect' || p.kind === 'circle');
  const outer = cutouts ? shapes.filter(p => !shapes.some(q => q !== p && contains(q,p))) : shapes;
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  function add(kind: Kind, geometry: THREE.BufferGeometry, color: number) {
    geometry.scale(.001,.001,.001);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color, roughness: .48, metalness: color === 0xffaa44 ? .72 : .17,
    }));
    mesh.name = kind + '_' + (meshes.length+1);
    meshes.push(mesh);
  }
  for (const p of outer) {
    const shape = contour(p);
    if (cutouts) {
      const holes = shapes.filter(q => q !== p && contains(p,q));
      // Require disjoint interior profiles. Nested or crossing holes are ambiguous.
      for (let i=0; i<holes.length; i++) for (let j=i+1; j<holes.length; j++) {
        const a = holes[i], b = holes[j];
        const dx = Math.abs(a.x-b.x), dy = Math.abs(a.y-b.y);
        if (a.kind === 'circle' && b.kind === 'circle' ? Math.hypot(dx,dy) <= (a.w+b.w)/2 :
          dx <= (a.w+b.w)/2 && dy <= (a.h+b.h)/2) throw new Error('overlap');
      }
      shape.holes = holes.map(contour);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled:false, curveSegments:24 });
    add(p.kind, geometry, mode === 'electronics' ? 0x127465 : 0x7796bc);
  }
  const top = outer.length ? depth : 0;
  for (const p of items) {
    if (p.kind === 'rect' || p.kind === 'circle') continue;
    const x = p.x-W/2, y = H/2-p.y;
    if (segments.includes(p.kind)) {
      const height = p.kind === 'line' ? depth : .35;
      const shape = new THREE.BoxGeometry(Math.hypot(p.w,p.h), p.kind === 'link' ? 1.15 : .82, height);
      shape.rotateZ(Math.atan2(-p.h,p.w));
      shape.translate(x+p.w/2,y-p.h/2,top+height/2);
      add(p.kind, shape, p.kind === 'wire' ? 0xffaa44 : 0x42c8bb);
    } else if (p.kind === 'pad') {
      const pad = contour(p);
      pad.holes.push(contour({...p,w:p.w*.4,h:p.h*.4}));
      add(p.kind, new THREE.ExtrudeGeometry(pad, {depth:.45,bevelEnabled:false,curveSegments:18}).translate(0,0,top),0xffaa44);
    } else {
      const height = p.kind === 'block' ? depth : Math.min(7,p.h*.5);
      const body = new THREE.BoxGeometry(p.w,p.h,height).translate(x,y,top+height/2);
      add(p.kind, body, p.kind === 'led' ? 0xf06e63 : 0x42aacf);
    }
  }
  if (!meshes.length) throw new Error('sheet');
  return meshes;
}

export function triangleData(model: ReturnType<typeof buildModel>) {
  return model.map(({name, geometry, material}) => {
    const points = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const vertices: number[][] = [], faces: number[][] = [];
    const vertexMap = new Map<string, number>();
    const length = index ? index.count : points.count;
    for (let i=0; i<length; i+=3) {
      const face: number[] = [];
      for (let j=i; j<i+3; j++) {
        const k = index ? index.getX(j) : j;
        const vertex = [points.getX(k),points.getY(k),points.getZ(k)].map(n => Math.round(n*1e8)/1e8);
        const key = vertex.join('/');
        let id = vertexMap.get(key);
        if (id === undefined) { id = vertices.length; vertexMap.set(key,id); vertices.push(vertex); }
        face.push(id);
      }
      if (new Set(face).size === 3) faces.push(face);
    }
    return {name, vertices, faces, color:material.color.toArray()};
  });
}
