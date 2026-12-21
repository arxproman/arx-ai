import * as THREE from 'three';
import { ANATOMY_ASSET_VERSION } from './anatomy-meta';

/**
 * Grown vascular / neural networks (scripts/anatomy/grow_networks.py).
 * Binary: Uint16 x 8 per segment — ax ay az bx by bz radius pathDist — quantised
 * into the bbox given by the JSON header.
 */
export const NETWORKS_BIN_URL = `/media/anatomy/kimia-networks.bin?v=${ANATOMY_ASSET_VERSION}`;
export const NETWORKS_META_URL = `/media/anatomy/kimia-networks.json?v=${ANATOMY_ASSET_VERSION}`;

interface NetworkHeader {
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  radiusMax: number;
  distMax: number;
  vascular: { offset: number; count: number };
  neural: { offset: number; count: number };
}

export interface Networks {
  vascular: THREE.BufferGeometry;
  neural: THREE.BufferGeometry;
  distMax: number;
}

let pending: Promise<Networks> | null = null;

export function loadNetworks(): Promise<Networks> {
  if (!pending) {
    pending = Promise.all([
      fetch(NETWORKS_META_URL, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error('networks meta'); return r.json() as Promise<NetworkHeader>; }),
      fetch(NETWORKS_BIN_URL, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error('networks bin'); return r.arrayBuffer(); }),
    ]).then(([h, buf]) => {
      const q = new Uint16Array(buf);
      const build = (part: { offset: number; count: number }) => ribbons(q, part.offset, part.count, h);
      return { vascular: build(h.vascular), neural: build(h.neural), distMax: h.distMax };
    }).catch(err => { pending = null; throw err; });
  }
  return pending;
}

/** One camera-facing quad per segment; the vertex shader expands it to the segment's radius. */
function ribbons(q: Uint16Array, first: number, count: number, h: NetworkHeader) {
  const min = h.bboxMin, max = h.bboxMax;
  const span = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const a = new Float32Array(count * 4 * 3);
  const b = new Float32Array(count * 4 * 3);
  const rd = new Float32Array(count * 4 * 2);
  const corner = new Float32Array(count * 4 * 2);
  const index = new Uint32Array(count * 6);
  const CORNERS = [[0, -1], [0, 1], [1, 1], [1, -1]];
  for (let s = 0; s < count; s++) {
    const o = (first + s) * 8;
    const ax = min[0] + (q[o] / 65535) * span[0], ay = min[1] + (q[o + 1] / 65535) * span[1], az = min[2] + (q[o + 2] / 65535) * span[2];
    const bx = min[0] + (q[o + 3] / 65535) * span[0], by = min[1] + (q[o + 4] / 65535) * span[1], bz = min[2] + (q[o + 5] / 65535) * span[2];
    const r = (q[o + 6] / 65535) * h.radiusMax;
    const d = q[o + 7] / 65535; // normalised path distance from the heart / spinal cord
    for (let c = 0; c < 4; c++) {
      const v = s * 4 + c;
      a.set([ax, ay, az], v * 3);
      b.set([bx, by, bz], v * 3);
      rd.set([r, d], v * 2);
      corner.set(CORNERS[c], v * 2);
    }
    index.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4, s * 4 + 2, s * 4 + 3], s * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a, 3)); // A end; also keeps three's bounds/culling sane
  g.setAttribute('aB', new THREE.BufferAttribute(b, 3));
  g.setAttribute('aRD', new THREE.BufferAttribute(rd, 2));
  g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 0.05;
  return g;
}

const VERT = /* glsl */ `
  attribute vec3 aB;
  attribute vec2 aRD;
  attribute vec2 aCorner;
  uniform float uMinWidth;
  uniform float uWidthScale;
  varying float vSide;
  varying float vDist;
  varying float vRadius;
  void main() {
    vec4 wa = modelMatrix * vec4(position, 1.0);
    vec4 wb = modelMatrix * vec4(aB, 1.0);
    vec3 p = mix(wa.xyz, wb.xyz, aCorner.x);
    vec3 dir = normalize(wb.xyz - wa.xyz + 1e-6);
    vec3 toCam = normalize(cameraPosition - p);
    vec3 side = normalize(cross(dir, toCam) + 1e-6);
    float w = max(aRD.x * uWidthScale, uMinWidth);
    p += side * w * aCorner.y;
    vSide = aCorner.y;
    vDist = aRD.y;
    vRadius = aRD.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uGlow;
  uniform vec3 uPulse;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOpacity;
  uniform float uPulseAmount;
  uniform float uReveal;
  varying float vSide;
  varying float vDist;
  varying float vRadius;
  void main() {
    if (vDist > uReveal) discard;                      // grows outward from the source during reveals
    float edge = 1.0 - abs(vSide);
    float core = smoothstep(0.0, 0.85, edge);
    float thick = clamp(vRadius / 0.0025, 0.0, 1.0);
    vec3 col = mix(uGlow, uCore, core * (0.55 + 0.45 * thick));
    float wave = fract(vDist * 7.0 - uTime * uSpeed);
    float pulse = smoothstep(0.0, 0.05, wave) * smoothstep(0.16, 0.05, wave) * uPulseAmount;
    col = mix(col, uPulse, pulse);
    float a = uOpacity * (0.25 + 0.75 * core) * (0.55 + 0.45 * thick) + pulse * 0.5;
    float tip = smoothstep(uReveal, uReveal - 0.02, vDist);
    gl_FragColor = vec4(col * (1.0 + pulse * 1.4), clamp(a * tip, 0.0, 1.0));
  }
`;

export interface NetworkLook { core: string; glow: string; pulse: string; opacity: number; speed: number; additive: boolean }

export const NETWORK_LOOKS: Record<'vascularDark' | 'vascularLight' | 'neuralDark' | 'neuralLight', NetworkLook> = {
  vascularDark: { core: '#ff4d5e', glow: '#b3002d', pulse: '#ffd0d6', opacity: 0.9, speed: 0.35, additive: true },
  vascularLight: { core: '#d0142c', glow: '#8f0d22', pulse: '#ff6b7d', opacity: 0.85, speed: 0.35, additive: false },
  neuralDark: { core: '#6cc4ff', glow: '#1d4ed8', pulse: '#e0f4ff', opacity: 0.85, speed: 0.6, additive: true },
  neuralLight: { core: '#1d4ed8', glow: '#1e3a8a', pulse: '#38bdf8', opacity: 0.8, speed: 0.6, additive: false },
};

export function createNetworkMaterial(look: NetworkLook, minWidth = 0.00055) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCore: { value: new THREE.Color(look.core) },
      uGlow: { value: new THREE.Color(look.glow) },
      uPulse: { value: new THREE.Color(look.pulse) },
      uTime: { value: 0 },
      uSpeed: { value: look.speed },
      uOpacity: { value: look.opacity },
      uPulseAmount: { value: 1 },
      uReveal: { value: 1.01 },
      uMinWidth: { value: minWidth },
      uWidthScale: { value: 1 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: look.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
