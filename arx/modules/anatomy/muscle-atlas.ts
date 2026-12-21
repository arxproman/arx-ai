import * as THREE from 'three';
import { FRONT_PARTS, BACK_PARTS, FRONT_OUTLINE, BACK_OUTLINE } from './anatomy-data';

/**
 * The detailed 2D muscle map (the one clinicians already know) rendered into two high-resolution
 * textures — front and back. Every 3D skin vertex carries the point of the drawing it was
 * registered to (TEXCOORD_0, see scripts/anatomy/register_regions.py), so the 3D figure shows the
 * same muscle bellies, borders and clickable regions as the 2D map.
 */
export interface MuscleAtlas {
  front: THREE.CanvasTexture;
  back: THREE.CanvasTexture;
}

const VB_W = 724;
const VB_H = 1448;

function paint(parts: Record<string, string[]>, outline: string, xOffset: number, width: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = width * 2;
  const ctx = c.getContext('2d')!;
  const s = width / VB_W;
  ctx.setTransform(s, 0, 0, s, -xOffset * s, 0);
  ctx.lineJoin = 'round';

  // base silhouette (tendons, fascia between the muscle bellies)
  const base = ctx.createLinearGradient(xOffset, 0, xOffset + VB_W, VB_H);
  base.addColorStop(0, '#f0c7b0');
  base.addColorStop(0.5, '#e2a98d');
  base.addColorStop(1, '#c88468');
  ctx.fillStyle = base;
  ctx.fill(new Path2D(outline), 'evenodd');

  for (const paths of Object.values(parts)) {
    for (const d of paths) {
      const p = new Path2D(d);
      // each muscle belly: warm fibre-red with a soft highlight so it reads as volume
      const g = ctx.createLinearGradient(xOffset, 0, xOffset + VB_W, VB_H);
      g.addColorStop(0, '#e58a70');
      g.addColorStop(0.45, '#c9674d');
      g.addColorStop(1, '#9d4633');
      ctx.fillStyle = g;
      ctx.fill(p);
      ctx.save();
      ctx.clip(p);
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#fff1e8';
      ctx.lineWidth = 0.55;
      // fine fibre striation inside each belly
      for (let y = -VB_W; y < VB_H + VB_W; y += 5.5) {
        ctx.beginPath();
        ctx.moveTo(xOffset, y);
        ctx.lineTo(xOffset + VB_W, y + VB_W * 0.55);
        ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = '#5e2a1e';
      ctx.stroke(p);
    }
  }
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#4a2419';
  ctx.stroke(new Path2D(outline));
  return c;
}

let cached: MuscleAtlas | null = null;
let cachedWidth = 0;

export function buildMuscleAtlas(quality: 'high' | 'low'): MuscleAtlas {
  const width = quality === 'high' ? 2048 : 1024;
  if (cached && cachedWidth === width) return cached;
  const mk = (canvas: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16; // three clamps to the GPU maximum
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  cached = {
    front: mk(paint(FRONT_PARTS, FRONT_OUTLINE, 0, width)),
    back: mk(paint(BACK_PARTS, BACK_OUTLINE, VB_W, width)),
  };
  cachedWidth = width;
  return cached;
}

/** Which atlas texture each region reads: 1 = front drawing, 2 = back drawing. */
export function regionSides(regions: string[], max: number) {
  const sides = new Array<number>(max).fill(0);
  regions.slice(0, max).forEach((id, i) => { sides[i] = id.startsWith('back:') ? 2 : 1; });
  return sides;
}
