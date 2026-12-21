'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useGLTF, MeshTransmissionMaterial } from '@react-three/drei';
import {
  ANATOMY_GLB_URL, type AnatomyLayer, type AnatomyMeta, type OrganId, type RegionPaint, ORGANS,
} from './anatomy-meta';
import {
  MAX_REGIONS, createGlassMaterial, createOrganMaterial, createRingMaterial, createTubeMaterial, makePalette,
} from './glass-materials';
import { buildTubes } from './tube-geometry';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NETWORK_LOOKS, createNetworkMaterial, loadNetworks, type Networks } from './networks';
import { buildMuscleAtlas, regionSides } from './muscle-atlas';
import type { BodyVariant } from './commands';

const ORGAN_COLORS: Record<string, [string, string]> = {
  'organ-heart': ['#e11d48', '#ff2d55'],
  'organ-lungs': ['#7aa7e8', '#3b82f6'],
  'organ-liver': ['#b45309', '#d97706'],
  'organ-stomach': ['#ec8fb5', '#f472b6'],
  'organ-intestine': ['#e9a0a7', '#fb7185'],
  'organ-kidneys': ['#9f1239', '#e11d48'],
  'organ-spleen': ['#0f8f73', '#14b8a6'],
  'organ-other': ['#a8b3c7', '#94a3b8'],
};

/**
 * glass: translucent muscle-glass body with every inner layer visible (organs, bones, nerves,
 *        vessels) and the clickable regions of the 2D map; selections light up in colour.
 * clinical: opaque atlas-style muscle view. vascular / neural: liquid-glass showcase with grown networks.
 */
export type { BodyVariant } from './commands';

export interface GlassBodyProps {
  meta: AnatomyMeta;
  dark: boolean;
  layers: Record<AnatomyLayer, boolean>;
  paints?: Record<string, RegionPaint>;
  interactive?: boolean;
  focusOrgan?: OrganId | null;
  quality?: 'high' | 'low';
  scan?: boolean;
  variant?: BodyVariant;
  /** 0..1 — how far the networks have grown out from heart / spine (story reveals). */
  reveal?: number;
  pulses?: boolean;
  onRegionClick?: (fullId: string) => void;
  onRegionHover?: (fullId: string | null) => void;
}

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = attr.getComponent(i, c);
  }
  return new THREE.BufferAttribute(out, attr.itemSize);
}

/**
 * keepNormals: the skin duplicates its vertices along region borders (one region per triangle);
 * its baked normals stay smooth across those seams, recomputed ones would not.
 */
function prepGeometry(src: THREE.BufferGeometry, keepNormals = false) {
  const g = src.clone();
  g.setAttribute('position', toFloat(g.getAttribute('position')));
  if (keepNormals && g.getAttribute('normal')) {
    g.setAttribute('normal', toFloat(g.getAttribute('normal')));
  } else {
    g.deleteAttribute('normal');
    g.computeVertexNormals();
  }
  if (g.getAttribute('uv')) g.setAttribute('uv', toFloat(g.getAttribute('uv')));
  g.computeBoundingSphere();
  return g;
}

/**
 * Marks skin vertices that sit on the border between two body regions (aBorder = 1), whether the
 * mesh shares seam vertices between regions or duplicates them. The shader turns this into the
 * thin part outlines that make every clickable region readable, like the 2D body map.
 */
function addRegionBorders(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color');
  if (!col) return;
  const n = pos.count;
  const region = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const r = col.getX(i);
    region[i] = Math.round((r > 1.001 ? r / 255 : r) * 255);
  }
  const border = new Float32Array(n);
  // 1) duplicated seam vertices: same position, different region
  const seen = new Map<string, number>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let i = 0; i < n; i++) {
    const k = key(i);
    const r = seen.get(k);
    if (r === undefined) seen.set(k, region[i]);
    else if (r !== region[i]) seen.set(k, -1);
  }
  for (let i = 0; i < n; i++) if (seen.get(key(i)) === -1) border[i] = 1;
  // 2) shared seam vertices: faces that span two regions
  const idx = g.getIndex();
  const tri = idx ? idx.count / 3 : n / 3;
  for (let t = 0; t < tri; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3;
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    if (region[a] !== region[b] || region[b] !== region[c]) { border[a] = 1; border[b] = 1; border[c] = 1; }
  }
  g.setAttribute('aBorder', new THREE.BufferAttribute(border, 1));
}

/**
 * Organs were built from many small BodyParts3D parts (valves, coronary vessels, bronchi…) and
 * decimation broke the thin ones into scattered shards that render as speckle. Keep only the
 * connected pieces that carry real surface: the organ walls themselves.
 */
function dropFragments(g: THREE.BufferGeometry, minShare = 0.012, minTris = 120) {
  const index = g.getIndex();
  if (!index) return g;
  const n = g.getAttribute('position').count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const tris = index.count / 3;
  for (let t = 0; t < tris; t++) {
    const a = find(index.getX(t * 3)), b = find(index.getX(t * 3 + 1)), c = find(index.getX(t * 3 + 2));
    if (a !== b) parent[b] = a;
    const r = find(a);
    if (r !== c) parent[c] = r;
  }
  const count = new Map<number, number>();
  for (let t = 0; t < tris; t++) { const r = find(index.getX(t * 3)); count.set(r, (count.get(r) ?? 0) + 1); }
  const keepMin = Math.max(minTris, tris * minShare);
  const kept: number[] = [];
  for (let t = 0; t < tris; t++) {
    if ((count.get(find(index.getX(t * 3))) ?? 0) >= keepMin) kept.push(index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2));
  }
  if (kept.length < tris * 3 * 0.25) return g; // never strip an organ down to nothing
  g.setIndex(kept);
  g.computeVertexNormals();
  return g;
}

export default function GlassBodyScene(props: GlassBodyProps) {
  const {
    meta, dark, layers, paints = {}, focusOrgan = null, quality = 'high', scan = true, variant = 'clinical',
    reveal = 1, pulses = true, interactive = true,
  } = props;
  const gltf = useGLTF(ANATOMY_GLB_URL, false, true);
  const palette = useMemo(() => makePalette(dark), [dark]);
  const hoverRef = useRef(-1);
  const [networks, setNetworks] = useState<Networks | null>(null);
  const showcase = variant === 'vascular' || variant === 'neural';
  const glass = variant === 'glass';

  useEffect(() => {
    let alive = true;
    loadNetworks().then(n => { if (alive) setNetworks(n); }).catch(() => { /* networks are an enhancement; trunks still render */ });
    return () => { alive = false; };
  }, []);

  const geos = useMemo(() => {
    const out: Record<string, THREE.BufferGeometry> = {};
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        const name = (mesh.name || mesh.parent?.name || '').replace(/_\d+$/, '');
        let g = prepGeometry(mesh.geometry, name === 'skin');
        g.applyMatrix4(mesh.matrixWorld);
        // organs are triangle soups: welding shared corners gives smooth shading instead of speckle
        if (name.startsWith('organ-') || name === 'brain') { g = mergeVertices(g, 1e-4); g.computeVertexNormals(); if (name !== 'brain') g = dropFragments(g); }
        if (name === 'skin') addRegionBorders(g);
        out[name] = g;
      }
    });
    return out;
  }, [gltf.scene]);

  // With grown networks loaded, the random schematic twigs are redundant; keep only the trunks.
  const nerveTubes = useMemo(() => buildTubes(meta.paths.nerves.filter(p => !networks || p.name !== 'twig'), 1, quality), [meta, quality, networks]);
  const vesselTubes = useMemo(() => buildTubes(meta.paths.vessels.filter(p => !networks || p.name !== 'twig'), 1, quality), [meta, quality, networks]);

  const mats = useMemo(() => {
    const skinFront = createGlassMaterial({ tint: palette.skinTint, rim: palette.skinRim, opacity: palette.skinOpacity, regions: true, atlas: true, scan: scan ? 1 : 0, height: meta.height, power: 2.4 });
    const skinBack = createGlassMaterial({ tint: palette.skinTint, rim: palette.skinRim, opacity: palette.skinOpacity * 0.45, side: THREE.BackSide, power: 1.8 });
    const muscles = createGlassMaterial({ tint: palette.muscle, rim: palette.muscleRim, opacity: palette.muscleOpacity, power: 1.7, additive: palette.additive });
    const skeleton = createGlassMaterial({ tint: palette.bone, rim: palette.boneRim, opacity: palette.boneOpacity, power: 1.5 });
    const brain = createGlassMaterial({ tint: palette.brain, rim: palette.nervePulse, opacity: dark ? 0.55 : 0.5, power: 1.4, additive: palette.additive });
    const vesselMesh = createOrganMaterial(dark ? '#ff2d55' : '#dc2626', dark);
    const organs: Record<string, THREE.ShaderMaterial> = {};
    Object.entries(ORGAN_COLORS).forEach(([k, [l, d]]) => { organs[k] = createOrganMaterial(dark ? d : l, dark); });
    const nerve = createTubeMaterial(palette.nerve, palette.nervePulse, palette.additive, 0.32);
    const vessel = createTubeMaterial(palette.vessel, palette.vesselPulse, palette.additive, 0.5);
    const ring = createRingMaterial(palette.ring, palette.additive);
    const vascularNet = createNetworkMaterial(dark ? NETWORK_LOOKS.vascularDark : NETWORK_LOOKS.vascularLight);
    const neuralNet = createNetworkMaterial(dark ? NETWORK_LOOKS.neuralDark : NETWORK_LOOKS.neuralLight, 0.00045);
    (skinFront.uniforms.uHoverColor.value as THREE.Color).copy(palette.hover);
    return { skinFront, skinBack, muscles, skeleton, brain, vesselMesh, organs, nerve, vessel, ring, vascularNet, neuralNet };
  }, [palette, dark, scan, meta.height]);

  useEffect(() => () => {
    Object.values(mats).forEach(m => {
      if (m instanceof THREE.Material) m.dispose();
      else Object.values(m).forEach(x => (x as THREE.Material).dispose());
    });
  }, [mats]);
  useEffect(() => () => { nerveTubes?.dispose(); vesselTubes?.dispose(); }, [nerveTubes, vesselTubes]);

  // The skin wears the detailed 2D muscle map; each vertex knows its point on the drawing (uv).
  const atlas = useMemo(() => (typeof document === 'undefined' ? null : buildMuscleAtlas(quality)), [quality]);
  useEffect(() => {
    const u = mats.skinFront.uniforms;
    if (!atlas || !u.uAtlasSide) return;
    u.uAtlasFront.value = atlas.front;
    u.uAtlasBack.value = atlas.back;
    u.uAtlasSide.value = regionSides(meta.regions, MAX_REGIONS);
  }, [atlas, meta.regions, mats]);
  useEffect(() => {
    if (mats.skinFront.uniforms.uAtlasMix) mats.skinFront.uniforms.uAtlasMix.value = !showcase && layers.skin ? 1 : 0;
    if (mats.skinFront.uniforms.uGlass) mats.skinFront.uniforms.uGlass.value = glass ? 1 : 0;
  }, [mats, showcase, glass, layers.skin]);

  // clinical paint (showcase variants keep the glass clean)
  useEffect(() => {
    const arr = mats.skinFront.uniforms.uRegion.value as THREE.Vector4[];
    arr.forEach(v => v.set(0, 0, 0, 0));
    if (showcase) return;
    const c = new THREE.Color();
    Object.entries(paints).forEach(([id, p]) => {
      const i = meta.regions.indexOf(id);
      if (i < 0 || i >= MAX_REGIONS) return;
      c.set(p.color);
      arr[i].set(c.r, c.g, c.b, p.strength);
    });
  }, [paints, meta.regions, mats, showcase]);

  // organ focus
  useEffect(() => {
    const focusMesh = focusOrgan ? ORGANS.find(o => o.id === focusOrgan)?.mesh : null;
    Object.entries(mats.organs).forEach(([k, m]) => { m.uniforms.uFocus.value = !focusMesh || k === focusMesh ? 1 : 0.18; });
    mats.brain.uniforms.uFocus.value = !focusMesh || focusMesh === 'brain' ? 1 : 0.25;
    const base = glass ? 0.82 : dark ? 0.5 : 0.55;
    Object.values(mats.organs).forEach(m => {
      m.uniforms.uOpacity.value = base;
      m.uniforms.uFill.value = glass ? 0.6 : 0;
      // glass body: organs are solid, depth-sorted tissue; the other views keep them as glass
      if (m.transparent !== !glass) { m.transparent = !glass; m.depthWrite = glass; m.needsUpdate = true; }
    });
    mats.brain.uniforms.uFill.value = glass ? 0.25 : 0;
    if (focusMesh && mats.organs[focusMesh]) mats.organs[focusMesh].uniforms.uOpacity.value = glass ? 1 : 0.85;
    mats.muscles.uniforms.uFocus.value = focusMesh ? 0.45 : 1;
  }, [focusOrgan, mats, dark, glass]);

  // showcase variants dim the clinical layers so the networks lead
  useEffect(() => {
    // glass: the muscle map on the skin already shows the muscles, so the inner muscle mesh stays faint
    mats.muscles.uniforms.uFocus.value = showcase ? 0.35 : glass ? 0.4 : 1;
    mats.skeleton.uniforms.uFocus.value = showcase ? 0.45 : 1;
    mats.nerve.uniforms.uOpacity.value = glass ? 1 : palette.additive ? 0.55 : 0.78;
    mats.skinFront.uniforms.uOpacity.value = layers.skin ? (showcase ? palette.skinOpacity * 0.55 : palette.skinOpacity) : 0;
    // Part borders make the clickable regions readable; the showcase variants keep the glass clean.
    mats.skinFront.uniforms.uOutline.value = !showcase && interactive ? 1 : 0;
  }, [showcase, glass, interactive, mats, layers.skin, palette.skinOpacity, palette.additive]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    mats.skinFront.uniforms.uTime.value = t;
    mats.nerve.uniforms.uTime.value = t;
    mats.vessel.uniforms.uTime.value = t;
    mats.ring.uniforms.uTime.value = t;
    mats.brain.uniforms.uTime.value = t;
    mats.vascularNet.uniforms.uTime.value = t;
    mats.neuralNet.uniforms.uTime.value = t;
    mats.vascularNet.uniforms.uReveal.value = reveal * 1.01;
    mats.neuralNet.uniforms.uReveal.value = reveal * 1.01;
    mats.vascularNet.uniforms.uPulseAmount.value = pulses ? 1 : 0;
    mats.neuralNet.uniforms.uPulseAmount.value = pulses ? 1 : 0;
    mats.skinFront.uniforms.uHover.value = hoverRef.current;
  });

  const shared = { props, geos, mats, networks, nerveTubes, vesselTubes, hoverRef, showcase };
  return <BodyInstance {...shared} position={[0, 0, 0]} rotationY={0} />;
}

interface SceneMaterials {
  skinFront: THREE.ShaderMaterial; skinBack: THREE.ShaderMaterial; muscles: THREE.ShaderMaterial; skeleton: THREE.ShaderMaterial;
  brain: THREE.ShaderMaterial; vesselMesh: THREE.ShaderMaterial; organs: Record<string, THREE.ShaderMaterial>; nerve: THREE.ShaderMaterial;
  vessel: THREE.ShaderMaterial; ring: THREE.ShaderMaterial; vascularNet: THREE.ShaderMaterial; neuralNet: THREE.ShaderMaterial;
}

interface InstanceProps {
  props: GlassBodyProps;
  geos: Record<string, THREE.BufferGeometry>;
  mats: SceneMaterials;
  networks: Networks | null;
  nerveTubes: THREE.BufferGeometry | null;
  vesselTubes: THREE.BufferGeometry | null;
  hoverRef: React.MutableRefObject<number>;
  showcase: boolean;
  position: [number, number, number];
  rotationY: number;
}

function BodyInstance({ props, geos, mats, networks, nerveTubes, vesselTubes, hoverRef, showcase, position, rotationY }: InstanceProps) {
  const { meta, layers, interactive = true, quality = 'high', dark, variant = 'clinical', onRegionClick, onRegionHover } = props;

  const regionFromEvent = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const geo = (e.object as THREE.Mesh).geometry;
    const col = geo.getAttribute('color');
    if (!col || !e.face) return null;
    const r = col.getX(e.face.a);
    const idx = Math.round((r > 1.001 ? r / 255 : r) * 255);
    return meta.regions[idx] ? { idx, id: meta.regions[idx] } : null;
  };

  const organKeys = Object.keys(geos).filter(k => k.startsWith('organ-'));
  // the grown fine networks belong to the showcases; the glass and clinical views keep the main trunks only
  const showVascularNet = networks && layers.vessels && variant === 'vascular';
  const showNeuralNet = networks && layers.nerves && variant === 'neural';
  const skinGeo = geos.skin;
  const liquid = showcase && quality === 'high' && layers.skin;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {layers.skeleton && geos.skeleton && <mesh geometry={geos.skeleton} material={mats.skeleton} renderOrder={1} raycast={() => null} />}
      {layers.organs && organKeys.map(k => (
        <mesh key={k} geometry={geos[k]} material={mats.organs[k] ?? mats.organs['organ-other']} renderOrder={2} raycast={() => null} />
      ))}
      {layers.nerves && geos.brain && <mesh geometry={geos.brain} material={mats.brain} renderOrder={2} raycast={() => null} />}
      {/* the capillary mesh reads as red noise through the glass body; the glass view keeps the main vessels */}
      {layers.vessels && geos.vessels && variant !== 'glass' && <mesh geometry={geos.vessels} material={mats.vesselMesh} renderOrder={3} raycast={() => null} />}
      {layers.vessels && vesselTubes && <mesh geometry={vesselTubes} material={mats.vessel} renderOrder={3} raycast={() => null} />}
      {showVascularNet && <mesh geometry={networks.vascular} material={mats.vascularNet} renderOrder={3} frustumCulled={false} raycast={() => null} />}
      {layers.muscles && geos.muscles && <mesh geometry={geos.muscles} material={mats.muscles} renderOrder={4} raycast={() => null} />}
      {layers.nerves && nerveTubes && <mesh geometry={nerveTubes} material={mats.nerve} renderOrder={5} raycast={() => null} />}
      {showNeuralNet && <mesh geometry={networks.neural} material={mats.neuralNet} renderOrder={5} frustumCulled={false} raycast={() => null} />}
      {skinGeo && (
        <>
          {layers.skin && !liquid && <mesh geometry={skinGeo} material={mats.skinBack} renderOrder={6} raycast={() => null} />}
          {liquid && (
            <mesh geometry={skinGeo} renderOrder={6} raycast={() => null}>
              <MeshTransmissionMaterial
                backside
                samples={6}
                resolution={512}
                transmission={1}
                roughness={0.08}
                thickness={0.14}
                ior={1.22}
                chromaticAberration={0.07}
                anisotropy={0.25}
                distortion={0.22}
                distortionScale={0.35}
                temporalDistortion={0.06}
                clearcoat={1}
                attenuationDistance={0.9}
                attenuationColor={dark ? '#9ec5ff' : '#f2f5ff'}
                color={dark ? '#cfe2ff' : '#ffffff'}
                transparent
                opacity={dark ? 0.55 : 0.4}
              />
            </mesh>
          )}
          <mesh
            geometry={skinGeo}
            material={mats.skinFront}
            renderOrder={7}
            onPointerMove={interactive ? e => {
              e.stopPropagation();
              const hit = regionFromEvent(e);
              const next = hit ? hit.idx : -1;
              if (next !== hoverRef.current) {
                hoverRef.current = next;
                onRegionHover?.(hit ? hit.id : null);
                document.body.style.cursor = hit ? 'pointer' : '';
              }
            } : undefined}
            onPointerOut={interactive ? () => { hoverRef.current = -1; onRegionHover?.(null); document.body.style.cursor = ''; } : undefined}
            onClick={interactive ? e => {
              if (e.delta > 6) return;
              e.stopPropagation();
              const hit = regionFromEvent(e);
              if (hit) onRegionClick?.(hit.id);
            } : undefined}
          />
        </>
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0.01]} material={mats.ring} renderOrder={0} raycast={() => null}>
        <planeGeometry args={[0.95, 0.95]} />
      </mesh>
    </group>
  );
}

/**
 * Moves the marker elements in `layer` onto their regions. They are plain page elements outside the
 * canvas, so adding or removing one never touches the 3D tree.
 */
export function MarkerTracker({ meta, layer }: { meta: AnatomyMeta; layer: React.RefObject<HTMLDivElement | null> }) {
  const tmp = useMemo(() => ({ point: new THREE.Vector3(), normal: new THREE.Vector3(), eye: new THREE.Vector3() }), []);
  useFrame(({ camera, size }) => {
    for (const el of Array.from(layer.current?.children ?? []) as HTMLElement[]) {
      const anchor = meta.anchors[el.dataset.id ?? ''];
      if (!anchor) { el.style.opacity = '0'; continue; }
      tmp.point.set(...anchor.p);
      tmp.normal.set(...anchor.n);
      const facing = tmp.eye.copy(camera.position).sub(tmp.point).normalize().dot(tmp.normal) > 0.05;
      tmp.point.project(camera);
      el.style.opacity = facing ? '1' : '0';
      el.style.transform = `translate(${(tmp.point.x * 0.5 + 0.5) * size.width}px, ${(0.5 - tmp.point.y * 0.5) * size.height}px)`;
      // labels grow away from the body so left and right do not cover each other
      el.dataset.side = tmp.point.x < 0 ? 'left' : 'right';
    }
  });
  return null;
}

useGLTF.preload(ANATOMY_GLB_URL, false, true);
