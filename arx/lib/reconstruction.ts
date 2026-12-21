'use client';

import * as THREE from 'three';
import {
  FACE_CONNECTIONS,
  FACE_TRIS,
  HAND_CONNECTIONS,
  POSE_CONNECTIONS,
  type Landmark,
} from './mediapipe';

/** Map a normalized MediaPipe landmark into mirrored scene coordinates. */
export function mapLM(lm: Landmark, scale: number, mirror = true): [number, number, number] {
  return [
    (mirror ? 0.5 - lm.x : lm.x - 0.5) * scale,
    (0.5 - lm.y) * scale,
    -(lm.z || 0) * scale * 0.9,
  ];
}

type Canonical = [number, number, number][];
const toLandmarks = (pts: Canonical): Landmark[] =>
  pts.map(([x, y, z]) => ({ x, y, z }));

// Fallback hand pose (21 normalized points) when no hand is in frame.
const CANON_HAND: Canonical = [
  [0.50, 0.78, 0], [0.44, 0.70, 0], [0.40, 0.61, 0], [0.37, 0.54, 0], [0.35, 0.48, 0],
  [0.45, 0.66, 0], [0.43, 0.55, 0], [0.42, 0.46, 0], [0.41, 0.38, 0],
  [0.50, 0.65, 0], [0.50, 0.53, 0], [0.50, 0.44, 0], [0.50, 0.35, 0],
  [0.55, 0.66, 0], [0.57, 0.55, 0], [0.58, 0.46, 0], [0.59, 0.38, 0],
  [0.60, 0.70, 0], [0.64, 0.61, 0], [0.66, 0.55, 0], [0.68, 0.50, 0],
];

// Fallback pose (33 normalized points) when no body is in frame.
const CANON_POSE: Canonical = [
  [0.50, 0.12, 0], [0.48, 0.12, -0.01], [0.46, 0.12, -0.02], [0.44, 0.13, -0.03],
  [0.52, 0.12, -0.01], [0.54, 0.12, -0.02], [0.56, 0.13, -0.03], [0.50, 0.19, 0],
  [0.50, 0.29, 0], [0.44, 0.31, 0], [0.56, 0.31, 0],
  [0.40, 0.44, 0], [0.60, 0.44, 0], [0.35, 0.54, 0], [0.65, 0.54, 0],
  [0.38, 0.54, -0.02], [0.42, 0.54, -0.03], [0.46, 0.54, -0.02],
  [0.62, 0.54, -0.02], [0.58, 0.54, -0.03], [0.54, 0.54, -0.02],
  [0.40, 0.36, 0], [0.60, 0.36, 0],
  [0.46, 0.51, 0], [0.54, 0.51, 0], [0.44, 0.69, 0], [0.56, 0.69, 0],
  [0.43, 0.86, 0], [0.57, 0.86, 0], [0.42, 0.91, 0], [0.45, 0.91, 0],
  [0.58, 0.91, 0], [0.55, 0.91, 0],
];

/** Synthetic 478-point face oval for the "no face detected" state. */
function canonicalFace(): Landmark[] {
  const out: Landmark[] = [];
  for (let i = 0; i < 478; i++) {
    const ring = Math.floor(i / 120);
    const idx = i % 120;
    const a = (idx / 120) * Math.PI * 2;
    const rx = 0.09 + ring * 0.025;
    const ry = 0.13 + ring * 0.035;
    out.push({
      x: 0.5 + Math.cos(a) * rx,
      y: 0.46 + Math.sin(a) * ry,
      z: -Math.abs(Math.sin(a)) * 0.04 - ring * 0.006,
    });
  }
  return out;
}
const CANON_FACE = canonicalFace();

function pointsMaterial(color: number, size: number): THREE.PointsMaterial {
  return new THREE.PointsMaterial({
    color, size, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
}

type SizeInfo = { size: number; cx: number; cy: number; minZ: number; maxZ: number };

/**
 * Bounding-box + mean-depth scaling. MediaPipe gives normalized coordinates:
 * a bigger bbox or a smaller (more negative) z means the subject is closer, so
 * the reconstructed rig must grow to match its real-world on-screen size.
 */
function sizeInfo(
  pts: Landmark[], refDiag: number, scale: number, zGain: number,
): SizeInfo {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let sx = 0, sy = 0, sz = 0, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    sx += p.x; sy += p.y; sz += p.z || 0;
    minZ = Math.min(minZ, p.z || 0); maxZ = Math.max(maxZ, p.z || 0);
  }
  const n = pts.length;
  const diag = Math.hypot(maxX - minX, maxY - minY);
  const meanZ = sz / n;
  const size = THREE.MathUtils.clamp(diag / refDiag, 0.55, 2.2)
    * THREE.MathUtils.clamp(1 + (-meanZ) * zGain, 0.6, 2.4);
  const [cx, cy] = mapLM({ x: sx / n, y: sy / n, z: meanZ }, scale);
  return { size, cx, cy, minZ, maxZ };
}

/** Live face reconstruction: point cloud + full wireframe + real shell mesh + brain core. */
export class FaceReconstruction {
  readonly group = new THREE.Group();
  private cloud: THREE.Points;
  private wire: THREE.LineSegments;
  private shell: THREE.Mesh;
  private core: THREE.Mesh;
  private coreInner: THREE.Mesh;
  private pos: Float32Array;
  private wirePos: Float32Array;
  private shellCol: Float32Array;
  private shellGeo: THREE.BufferGeometry;

  constructor() {
    this.pos = new Float32Array(478 * 3);
    this.wirePos = new Float32Array(FACE_CONNECTIONS.length * 2 * 3);
    this.shellCol = new Float32Array(478 * 3);

    const posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);

    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', posAttr);
    this.cloud = new THREE.Points(cg, pointsMaterial(0x9fe4ff, 0.024));
    this.cloud.renderOrder = 12;

    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(this.wirePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.wire = new THREE.LineSegments(
      wg,
      new THREE.LineBasicMaterial({
        color: 0x8df0ff, transparent: true, opacity: 0.9,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.wire.renderOrder = 13;

    // A real indexed shell over the 478 FaceMesh landmark positions — no sphere.
    this.shellGeo = new THREE.BufferGeometry();
    this.shellGeo.setAttribute('position', posAttr);
    this.shellGeo.setAttribute('color', new THREE.BufferAttribute(this.shellCol, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (const t of FACE_TRIS) index.push(t[0], t[1], t[2]);
    this.shellGeo.setIndex(index);
    this.shell = new THREE.Mesh(
      this.shellGeo,
      new THREE.MeshPhysicalMaterial({
        vertexColors: true, transparent: true, opacity: 0.1, metalness: 0.05,
        roughness: 0.3, side: THREE.DoubleSide, depthWrite: false,
        blending: THREE.AdditiveBlending, clearcoat: 1, clearcoatRoughness: 0.2,
      }),
    );
    this.shell.renderOrder = 10;

    // Inner "brain" core: two bright wireframe shells visible through the face.
    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.34, 2),
      new THREE.MeshBasicMaterial({
        color: 0xbfe9ff, wireframe: true, transparent: true, opacity: 0.85,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.coreInner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.21, 1),
      new THREE.MeshBasicMaterial({
        color: 0xff9ad5, wireframe: true, transparent: true, opacity: 0.6,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.core.renderOrder = 14;
    this.coreInner.renderOrder = 15;

    this.group.add(this.shell, this.core, this.coreInner, this.wire, this.cloud);
  }

  update(landmarks: Landmark[], scale = 2.6, t = 0): void {
    const pts = landmarks.length >= 478 ? landmarks : CANON_FACE;
    const info = sizeInfo(pts, 0.55, scale, 1.5);
    const { cx, cy, minZ, maxZ } = info;
    const zSpan = Math.max(1e-4, maxZ - minZ);
    const base = new THREE.Color(0x7ce8ff);

    for (let i = 0; i < 478; i++) {
      const m = mapLM(pts[i], scale);
      const x = m[0] - cx, y = m[1] - cy, z = m[2];
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      // Depth falloff: nearer landmarks (smaller MediaPipe z) glow brighter.
      const near = THREE.MathUtils.clamp((maxZ - (pts[i].z || 0)) / zSpan, 0, 1);
      const f = 0.35 + 0.65 * near;
      this.shellCol[i * 3] = base.r * f;
      this.shellCol[i * 3 + 1] = base.g * f;
      this.shellCol[i * 3 + 2] = base.b * f;
    }

    // Wireframe endpoints read straight from the shared position buffer —
    // guaranteed to match the shell and cloud, and avoids re-mapping 2572 edges.
    for (let i = 0; i < FACE_CONNECTIONS.length; i++) {
      const a = FACE_CONNECTIONS[i][0] * 3;
      const b = FACE_CONNECTIONS[i][1] * 3;
      const o = i * 6;
      this.wirePos[o] = this.pos[a];
      this.wirePos[o + 1] = this.pos[a + 1];
      this.wirePos[o + 2] = this.pos[a + 2];
      this.wirePos[o + 3] = this.pos[b];
      this.wirePos[o + 4] = this.pos[b + 1];
      this.wirePos[o + 5] = this.pos[b + 2];
    }

    (this.cloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.wire.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.shellGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.shellGeo.computeVertexNormals();

    // Real-world size / distance tracking.
    this.group.scale.setScalar(info.size);
    this.group.position.x = cx;
    this.group.position.y = cy;

    this.shell.position.set(0, 0, -0.03);
    (this.shell.material as THREE.MeshPhysicalMaterial).opacity = 0.1 + Math.sin(t * 1.8) * 0.015;
    this.core.position.set(0, 0.01, -0.12);
    this.core.rotation.y = t * 0.25;
    this.core.rotation.x = Math.sin(t * 0.4) * 0.1;
    this.coreInner.position.set(0, -0.01, -0.16);
    this.coreInner.rotation.y = -t * 0.35;
    this.coreInner.rotation.z = Math.sin(t * 0.3) * 0.12;
  }

  dispose(): void {
    this.cloud.geometry.dispose();
    (this.cloud.material as THREE.Material).dispose();
    this.wire.geometry.dispose();
    (this.wire.material as THREE.Material).dispose();
    this.shellGeo.dispose();
    (this.shell.material as THREE.Material).dispose();
    this.core.geometry.dispose();
    (this.core.material as THREE.Material).dispose();
    this.coreInner.geometry.dispose();
    (this.coreInner.material as THREE.Material).dispose();
  }
}

/** Live 21-point hand skeleton: bones + joints, buffers updated in place. */
export class HandReconstruction {
  readonly group = new THREE.Group();
  private wire: THREE.LineSegments;
  private cloud: THREE.Points;
  private wirePos: Float32Array;
  private cloudPos: Float32Array;

  constructor(private scale = 2.6) {
    this.wirePos = new Float32Array(HAND_CONNECTIONS.length * 2 * 3);
    this.cloudPos = new Float32Array(21 * 3);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(this.wirePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.wire = new THREE.LineSegments(
      wg,
      new THREE.LineBasicMaterial({
        color: 0x8df0ff, transparent: true, opacity: 0.95,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.wire.renderOrder = 13;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(this.cloudPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.cloud = new THREE.Points(cg, pointsMaterial(0x9fe4ff, 0.055));
    this.cloud.renderOrder = 12;
    this.group.add(this.wire, this.cloud);
  }

  update(landmarks: Landmark[]): void {
    const h = landmarks.length >= 21 ? landmarks : CANON_HAND.map((p) => toLandmarks([p])[0]);
    const info = sizeInfo(h, 0.42, this.scale, 1.2);
    for (let i = 0; i < 21; i++) {
      const m = mapLM(h[i], this.scale);
      this.cloudPos[i * 3] = m[0] - info.cx;
      this.cloudPos[i * 3 + 1] = m[1] - info.cy;
      this.cloudPos[i * 3 + 2] = m[2];
    }
    for (let i = 0; i < HAND_CONNECTIONS.length; i++) {
      const a = HAND_CONNECTIONS[i][0] * 3;
      const b = HAND_CONNECTIONS[i][1] * 3;
      const o = i * 6;
      this.wirePos[o] = this.cloudPos[a];
      this.wirePos[o + 1] = this.cloudPos[a + 1];
      this.wirePos[o + 2] = this.cloudPos[a + 2];
      this.wirePos[o + 3] = this.cloudPos[b];
      this.wirePos[o + 4] = this.cloudPos[b + 1];
      this.wirePos[o + 5] = this.cloudPos[b + 2];
    }
    (this.cloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.wire.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.group.scale.setScalar(info.size);
    this.group.position.x = info.cx;
    this.group.position.y = info.cy;
  }

  dispose(): void {
    this.wire.geometry.dispose();
    (this.wire.material as THREE.Material).dispose();
    this.cloud.geometry.dispose();
    (this.cloud.material as THREE.Material).dispose();
  }
}

/** Live 33-point pose skeleton for the body X-Ray target. */
export class PoseReconstruction {
  readonly group = new THREE.Group();
  private wire: THREE.LineSegments;
  private cloud: THREE.Points;
  private wirePos: Float32Array;
  private cloudPos: Float32Array;

  constructor(private scale = 2.5) {
    this.wirePos = new Float32Array(POSE_CONNECTIONS.length * 2 * 3);
    this.cloudPos = new Float32Array(33 * 3);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(this.wirePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.wire = new THREE.LineSegments(
      wg,
      new THREE.LineBasicMaterial({
        color: 0x9fe4ff, transparent: true, opacity: 0.9,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.wire.renderOrder = 13;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(this.cloudPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.cloud = new THREE.Points(cg, pointsMaterial(0x8df0ff, 0.05));
    this.cloud.renderOrder = 12;
    this.group.add(this.wire, this.cloud);
  }

  update(landmarks: Landmark[]): void {
    const p = landmarks.length >= 33 ? landmarks : CANON_POSE.map((p) => toLandmarks([p])[0]);
    const info = sizeInfo(p, 1.0, this.scale, 0.8);
    for (let i = 0; i < 33; i++) {
      const m = mapLM(p[i], this.scale);
      this.cloudPos[i * 3] = m[0] - info.cx;
      this.cloudPos[i * 3 + 1] = m[1] - info.cy;
      this.cloudPos[i * 3 + 2] = m[2];
    }
    for (let i = 0; i < POSE_CONNECTIONS.length; i++) {
      const a = POSE_CONNECTIONS[i][0] * 3;
      const b = POSE_CONNECTIONS[i][1] * 3;
      const o = i * 6;
      this.wirePos[o] = this.cloudPos[a];
      this.wirePos[o + 1] = this.cloudPos[a + 1];
      this.wirePos[o + 2] = this.cloudPos[a + 2];
      this.wirePos[o + 3] = this.cloudPos[b];
      this.wirePos[o + 4] = this.cloudPos[b + 1];
      this.wirePos[o + 5] = this.cloudPos[b + 2];
    }
    (this.cloud.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.wire.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.group.scale.setScalar(info.size);
    this.group.position.x = info.cx;
    this.group.position.y = info.cy;
  }

  dispose(): void {
    this.wire.geometry.dispose();
    (this.wire.material as THREE.Material).dispose();
    this.cloud.geometry.dispose();
    (this.cloud.material as THREE.Material).dispose();
  }
}

export const CANONICAL = { face: CANON_FACE, hand: CANON_HAND, pose: CANON_POSE };
