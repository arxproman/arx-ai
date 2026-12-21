import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AnatomyPath } from './anatomy-meta';

/**
 * Merge schematic nerve/vessel polylines into one tube geometry.
 * `aT` runs 0..1 along each path so the shader can send pulses outward;
 * `aSeed` desynchronises neighbouring fibres.
 */
export function buildTubes(paths: AnatomyPath[], radiusScale = 1, detail: 'high' | 'low' = 'high'): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  const radial = detail === 'high' ? 6 : 4;
  paths.forEach((path, index) => {
    if (path.pts.length < 2) return;
    const points = path.pts.map(p => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
    const length = curve.getLength();
    const segments = Math.max(6, Math.min(160, Math.round(length * (detail === 'high' ? 160 : 90))));
    const geo = new THREE.TubeGeometry(curve, segments, Math.max(0.0006, path.r * radiusScale), radial, false);
    const count = geo.attributes.position.count;
    const t = new Float32Array(count);
    const seed = new Float32Array(count).fill(((index * 9301 + 49297) % 233280) / 233280);
    const ring = radial + 1;
    for (let i = 0; i < count; i++) t[i] = Math.floor(i / ring) / segments;
    geo.setAttribute('aT', new THREE.BufferAttribute(t, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.deleteAttribute('uv');
    parts.push(geo);
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach(g => g.dispose());
  return merged;
}
