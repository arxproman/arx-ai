'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Eraser, Hand, PenTool, Shapes, Sparkles } from 'lucide-react';
import {boardGrab} from '@/lib/board-grab';
import { OneEuroFilter } from '@/lib/one-euro';
import { HandSlots, drawFace, drawHand } from '@/lib/vision-geometry';
import { loadFaceLandmarker, loadHandLandmarker, type Landmark, type HandDetection, type FaceDetection } from '@/lib/mediapipe';
import { arxEmit, arxOn, type ShapeKind } from '@/lib/bus';

type Env = 'virtual' | 'mirror';
type Tool = 'pen' | 'shapes' | 'erase';
type Stroke = { line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>; count: number; born: number };
type ShapeObj = { object: THREE.Object3D; baseY: number };
const KINDS: ShapeKind[] = ['line', 'circle', 'square', 'cube', 'sphere'];
const LABELS: Record<ShapeKind, string> = { line: 'خط', circle: 'دایره', square: 'مربع', cube: 'مکعب', sphere: 'کره' };
const PEN_COLORS = [0x4fd1c5, 0x9caaff];
const MAX_POINTS = 1024;
const PINCH_ENTER = 0.39, PINCH_EXIT = 0.56;
const SHAPE_MS = 720, ERASE_MS = 1600;

const SHAPE_COLORS: Record<ShapeKind, string> = {
  line: '#35d07f', circle: '#ffd166', square: '#b36bff', cube: '#5b9dff', sphere: '#ff5b5b',
};
const COLOR_WORDS: Record<string, string> = {
  قرمز: '#ff5b5b', red: '#ff5b5b', آبی: '#5b9dff', blue: '#5b9dff',
  سبز: '#35d07f', green: '#35d07f', زرد: '#ffd166', yellow: '#ffd166',
  بنفش: '#b36bff', purple: '#b36bff', سفید: '#ffffff', white: '#ffffff',
};
function resolveColor(word?: string, fallback = '#4fd1c5'): string {
  if (!word) return fallback;
  return COLOR_WORDS[word] ?? (word.startsWith('#') ? word : fallback);
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((m) => m.dispose());
    }
  });
  object.removeFromParent();
}

function buildShape(kind: ShapeKind, color: string): THREE.Object3D {
  const group = new THREE.Group();
  const c = new THREE.Color(color);
  const solid = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.28, depthWrite: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95 });
  let mesh: THREE.Mesh | null = null;
  let geo: THREE.BufferGeometry | null = null;

  if (kind === 'sphere') {
    geo = new THREE.SphereGeometry(0.3, 24, 18);
    mesh = new THREE.Mesh(geo, solid);
    group.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), edgeMat));
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.006, 6, 64),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.6 }),
    );
    ring.rotation.x = Math.PI / 2.4;
    group.add(ring);
  } else if (kind === 'cube') {
    geo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
    mesh = new THREE.Mesh(geo, solid);
    group.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  } else if (kind === 'square') {
    geo = new THREE.PlaneGeometry(0.5, 0.5);
    mesh = new THREE.Mesh(geo, solid);
    group.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
  } else if (kind === 'circle') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }),
    );
    group.add(ring);
  } else {
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.45, 0, 0), new THREE.Vector3(0.45, 0, 0),
    ]);
    group.add(new THREE.Line(g, edgeMat));
  }
  return group;
}

interface BlackboardProps {
  stream: MediaStream | null;
  active: boolean;
  env:Env; pointing:boolean;
}

export default function Blackboard({ stream, active, env, pointing }: BlackboardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);


  const [tool, setTool] = useState<Tool>('pen');
  const [fade, setFade] = useState(true);
  const [counts, setCounts] = useState({ strokes: 0, shapes: 0 });
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [hud, setHud] = useState({ hands: 0, faces: 0, pens: 0, progress: 0 });
  const [gpuError, setGpuError] = useState(false);
  const state = useRef({ active, stream, env, tool, fade, pointing });
  state.current = { active, stream, env, tool, fade, pointing };
  const handModel = useRef<{ detectForVideo(v: HTMLVideoElement, t: number): HandDetection } | null>(null);
  const faceModel = useRef<{ detectForVideo(v: HTMLVideoElement, t: number): FaceDetection } | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = active ? stream : null;
    if (!active || !stream) return;
    let cancelled = false;
    void video.play().catch(() => { if (!cancelled) setStatus('offline'); });
    if (!handModel.current) {
      setStatus('loading');
      void loadHandLandmarker().then((model) => {
        if (cancelled) return;
        handModel.current = model;
        setStatus('ready');
      }).catch(() => { if (!cancelled) setStatus('offline'); });
    }
    return () => { cancelled = true; video.srcObject = null; };
  }, [stream, active]);

  useEffect(() => {
    if (!active || !stream || env !== 'mirror' || faceModel.current) return;
    let cancelled = false;
    void loadFaceLandmarker().then((model) => { if (!cancelled) faceModel.current = model; }).catch(() => {});
    return () => { cancelled = true; };
  }, [active, stream, env]);

  useEffect(() => {
    const canvas = canvasRef.current, video = videoRef.current, overlay = overlayRef.current;
    const ctx = overlay?.getContext('2d');
    if (!canvas || !video || !overlay || !ctx) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch { setGpuError(true); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x04060a, 0);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    cam.position.z = 3.4;
    const resize = () => {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const space = new THREE.Group();
    const grid = new THREE.GridHelper(12, 36, 0x2f8f86, 0x183047);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -1.4;
    grid.material.transparent = true;
    grid.material.opacity = 0.24;
    space.add(grid);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.55, .004, 4, 100),
        new THREE.MeshBasicMaterial({ color: i === 1 ? 0x7c9dff : 0x4fd1c5, transparent: true, opacity: .14 }));
      ring.position.z = -1.3;
      space.add(ring);
    }
    scene.add(space);

    // Both pens and the pointer share a bounded trail of short-lived particles.
    const trail = Array.from({ length: 240 }, () => ({ point: new THREE.Vector3(), velocity: new THREE.Vector3(), born: -Infinity }));
    const trailGeometry = new THREE.BufferGeometry();
    const trailXYZ = new THREE.BufferAttribute(new Float32Array(trail.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const trailRGB = new THREE.BufferAttribute(new Float32Array(trail.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
    trailGeometry.setAttribute('position', trailXYZ);
    trailGeometry.setAttribute('color', trailRGB);
    const sparks = new THREE.Points(trailGeometry, new THREE.PointsMaterial({
      size: .016, transparent: true, opacity: .8, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    sparks.frustumCulled = false;
    scene.add(sparks);
    let cursor = 0;

    const strokes: Stroke[] = [], shapes: ShapeObj[] = [];
    const grab=boardGrab(canvas,cam,shapes);
    const publishCounts = () => setCounts({ strokes: strokes.length, shapes: shapes.length });
    function addShape(kind: ShapeKind, color?: string, at?: THREE.Vector3) {
      const object = buildShape(kind, resolveColor(color, SHAPE_COLORS[kind]));
      object.position.copy(at ?? new THREE.Vector3(Math.random() - .5, Math.random() * .8 - .4, .1));
      scene.add(object);
      shapes.push({ object, baseY: object.position.y });
      publishCounts();
      arxEmit({ type: 'toast', text: LABELS[kind] + ' به تخته اضافه شد', ok: true });
    }

    // project normalized screen coordinates at a known z, including depth while pinching
    const toScene = (u: number, v: number, z = .3) => {
      const height = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (cam.position.z - z);
      return new THREE.Vector3((u - .5) * height * cam.aspect, (.5 - v) * height, z);
    };
    const pens = [...PEN_COLORS, 0x4fd1c5].map((color, i) => {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.018, 12, 8), new THREE.MeshBasicMaterial({ color, depthTest: false }));
      dot.visible = false;
      dot.renderOrder = 20;
      scene.add(dot);
      const fx = new OneEuroFilter(i === 2 ? 18 : 5, 3), fy = new OneEuroFilter(i === 2 ? 18 : 5, 3);
      let stroke: Stroke | null = null;
      let last = 0;
      const end = () => { stroke = null; fx.reset(); fy.reset(); dot.visible = false; };
      const move = (u: number, v: number, depth: number, down: boolean, now: number) => {
        if (!down) end();
        const pos = toScene(fx.filter(u, now / 1000), fy.filter(v, now / 1000), depth);
        if (down && stroke && now - last < 240 && dot.position.distanceTo(pos) > .035) {
          for (let k = 0; k < 3; k++) {
            const spark = trail[cursor++ % trail.length];
            spark.point.copy(pos);
            spark.velocity.set(Math.random() - .5, Math.random() - .5, Math.random() - .5);
            spark.born = now;
          }
        }
        dot.position.copy(pos);
        dot.visible = true;
        dot.scale.setScalar(down ? 1.5 : .8);
        if (!down) return;
        if (!stroke || stroke.count >= MAX_POINTS || (i !== 2 && now - last > 240)) {
          const geometry = new THREE.BufferGeometry();
          const positions = new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
          geometry.setAttribute('position', positions);
          const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true }));
          line.frustumCulled = false;
          scene.add(line);
          stroke = { line, count: 0, born: now };
          strokes.push(stroke);
          publishCounts();
        }
        const geom = stroke.line.geometry;
        const attr = geom.getAttribute('position');
        attr.setXYZ(stroke.count++, pos.x, pos.y, pos.z);
        attr.needsUpdate = true;
        geom.setDrawRange(0, stroke.count);
        last = now;
      };
      return { dot, move, end, drawing: () => !!stroke };
    });

    let pointerId: number | null = null;
    let dwellKey = '', dwellStart = 0, progress = 0, lockUntil = 0;
    const resetDwell = () => { dwellKey = ''; progress = 0; };
    const clear = () => {
      pointerId = null;grab.end();
      pens.forEach((p) => p.end());
      trail.forEach((spark) => { spark.born = -Infinity; });
      resetDwell();
      strokes.forEach((s) => disposeObject(s.line));
      shapes.forEach((s) => disposeObject(s.object));
      strokes.length = shapes.length = 0;
      publishCounts();
      arxEmit({ type: 'toast', text: 'تخته پاک شد', ok: true });
    };

    const onShape = (event: Event) => {
      const { shape, color } = (event as CustomEvent<{ shape: ShapeKind; color?: string }>).detail;
      if (KINDS.includes(shape)) addShape(shape, color);
    };
    window.addEventListener('arx:board-shape', onShape);
    const off = arxOn((event) => {
      if (event.type === 'clear') clear();
      if (event.type === 'shape') addShape(event.shape, event.color);
      if (event.type === 'pen') setTool('pen');
    });

    const pointerMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      if(grab.move(e))return;
      const r = canvas.getBoundingClientRect();
      pens[2].move((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, .3, true, performance.now());
    };
    const pointerDown = (e: PointerEvent) => {
      if (pointerId !== null || e.button !== 0 || !state.current.active) return;
      pointerId = e.pointerId;
      if(e.isTrusted)canvas.setPointerCapture(e.pointerId);
      grab.start(e);
      resetDwell();
      pointerMove(e);
    };
    const pointerUp = (e: PointerEvent) => {
      if (pointerId !== e.pointerId) return;
      pointerId = null;grab.end(e.type==='pointercancel');
      pens[2].end();
    };
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', pointerMove);
    canvas.addEventListener('pointerup', pointerUp);
    canvas.addEventListener('pointercancel', pointerUp);
    canvas.addEventListener('lostpointercapture', pointerUp);

    let slots = new HandSlots();
    let hands = 0, faces = 0, lastVideo = -1, lastFrame = 0, lastUi = 0, raf = 0;
    let lastStream: MediaStream | null = null, lastEnv: Env = 'virtual', wasActive = false;
    const loseTracks = () => {
      slots = new HandSlots();
      pens[0].end(); pens[1].end();
      hands = faces = 0;
      resetDwell();
      ctx.clearRect(0, 0, overlay.width, overlay.height);
    };
    const processFrame = (now: number, mirror: boolean, mode: Tool) => {
      const w = video.videoWidth, h = video.videoHeight;
      if (w !== overlay.width || h !== overlay.height) { overlay.width = w; overlay.height = h; }
      ctx.clearRect(0, 0, w, h);
      let detection: Landmark[][] = [];
      try { detection = handModel.current?.detectForVideo(video, now).landmarks ?? []; }
      catch { setStatus('offline'); }
      const tracked = slots.update(detection, now);
      hands = tracked.filter(Boolean).length;
      if (hands > 0) setStatus('ready');
      faces = 0;
      if (mirror && faceModel.current) {
        try {
          const meshes = faceModel.current.detectForVideo(video, performance.now()).faceLandmarks;
          meshes.forEach((mesh) => drawFace(ctx, mesh, w, h));
          faces = meshes.length;
        } catch { faces = 0; }
      }
      // The DOM overlay and video use the same center crop and horizontal reflection.
      const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
      const scale = mirror ? Math.max(W / w, H / h) : Math.min(W / w, H / h);
      const distance = (a: Landmark, b: Landmark) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
      if (hands !== 1 || pointerId !== null || mode === 'pen') resetDwell();
      if (hands === 2) lockUntil = now + 600;

      tracked.forEach((hand, index) => {
        const pen = pens[index];
        if (!hand || hand.length < 21) { pen.end(); return; }
        drawHand(ctx, hand, w, h, index);
        if(state.current.pointing){pen.end();resetDwell();return}
        const thumb = hand[4], finger = hand[8];
        const palm = Math.max(1, distance(hand[0], hand[9]), distance(hand[5], hand[17]));
        const ratio = distance(thumb, finger) / palm;
        const pinch = ratio < (pen.drawing() ? PINCH_EXIT : PINCH_ENTER);
        const u = .5 + (.5 - (thumb.x + finger.x) / 2) * w * scale / W;
        const v = .5 + ((thumb.y + finger.y) / 2 - .5) * h * scale / H;
        if (u < 0 || v < 0 || u > 1 || v > 1) { pen.end(); resetDwell(); return; }
        const depth = THREE.MathUtils.clamp(.3 - (thumb.z + finger.z) * .6, -.2, .8);
        pen.move(u, v, depth, pinch, now);
        if (pinch) { resetDwell(); lockUntil = now + 450; return; }
        if (hands !== 1 || pointerId !== null || mode === 'pen' || now < lockUntil) return;
        const extended = [8, 12, 16, 20].filter((tip) =>
          distance(hand[tip], hand[0]) > distance(hand[tip - 2], hand[0]) * 1.17).length;
        const count = extended + Number(distance(thumb, hand[17]) > distance(hand[3], hand[17]) * 1.14);
        if (count === 0 || (mode === 'erase' && count !== 5)) { resetDwell(); return; }
        const key = [mode, index, count].join('/');
        if (key !== dwellKey) { dwellKey = key; dwellStart = now; progress = 0; }
        if (progress === 1) return;
        progress = Math.min(1, (now - dwellStart) / (mode === 'erase' ? ERASE_MS : SHAPE_MS));
        if (progress === 1) {
          if (mode === 'erase') { arxEmit({type:'request-clear'}); setTool('pen'); }
          else addShape(KINDS[count - 1], undefined, pen.dot.position);
        }
      });
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const options = state.current;
      if (!options.active) {
        if (wasActive) { loseTracks(); pens[2].end();grab.end(true); pointerId = null; wasActive = false; }
        return;
      }
      if (!wasActive || options.stream !== lastStream || options.env !== lastEnv) {
        loseTracks();
        lastVideo = -1;
        lastStream = options.stream; lastEnv = options.env; wasActive = true;
      }
      const mirror = options.env === 'mirror' && !!options.stream;
      space.visible = !mirror;
      space.rotation.z = Math.sin(now / 10000) * .02;
      if (options.stream && video.readyState >= 2 && video.videoWidth && video.currentTime !== lastVideo) {
        if (now - lastFrame > 350) loseTracks();
        lastVideo = video.currentTime;
        lastFrame = now;
        processFrame(performance.now(), mirror, options.tool);
      } else if (now - lastFrame > 350 && (hands || faces)) loseTracks();
      for (const { object, baseY } of shapes) {
        object.rotation.y = now * .00024;
        object.rotation.x = Math.sin(now / 2000 + baseY) * .12;
        object.position.y = baseY + Math.sin(now * .0012 + baseY) * .05;
      }
      for (const s of strokes) s.line.material.opacity = options.fade ? Math.max(.15, 1 - (now - s.born) / 26000) : 1;
      let n = 0;
      for (const { point, velocity, born } of trail) {
        const dt = Math.max(0, now - born) / 1000;
        if (dt >= .36) continue;
        const brightness = 1 - dt / .36;
        trailXYZ.setXYZ(n, point.x + dt * velocity.x, point.y + dt * velocity.y, point.z + dt * velocity.z);
        trailRGB.setXYZ(n++, brightness * .45, brightness, brightness);
      }
      trailGeometry.setDrawRange(0, n);
      if (n) trailXYZ.needsUpdate = trailRGB.needsUpdate = true;
      if (now - lastUi > 120) {
        lastUi = now;
        setHud({ hands, faces, pens: pens.filter((p) => p.drawing()).length, progress });
        window.dispatchEvent(new CustomEvent('arx:faces', { detail: { count: faces } }));
      }
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      off();
      window.removeEventListener('arx:board-shape', onShape);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerUp);
      canvas.removeEventListener('lostpointercapture', pointerUp);

      disposeObject(scene);
      renderer.dispose();
    };
  }, []);

  const mirror = env === 'mirror' && !!stream;
  const toolHint = pointing?'برای جابه‌جایی شکل، روی آن بگیر و بکش. روی فضای خالی خط بکش.':tool === 'pen' ? 'با هر دست، شست و اشاره را به هم برسانید و بکشید.'
    : tool === 'shapes' ? 'با یک دست، ۱ تا ۵ انگشت را نگه دارید تا شکل بسازید.'
    : 'برای پاک کردن تخته، کف یک دست را ۱٫۶ ثانیه باز نگه دارید.';
  const trackerStatus = !stream ? 'دوربین خاموش' : status === 'loading' ? 'بارگذاری ردیابی دست…'
    : status === 'offline' ? 'ردیابی دست در دسترس نیست' : hud.hands + ' دست';
  const chip = 'flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] transition-colors hover:bg-white/10';
  const activeChip = ' bg-arx-accent/15 text-arx-accent';
  const panel = 'pointer-events-auto flex items-center justify-center gap-1 rounded-2xl border border-white/10 bg-[#07101b]/75 p-1.5 text-white/80 shadow-lg backdrop-blur-xl';
  return (
    <section className="absolute inset-0 overflow-hidden" aria-hidden={!active}
      style={{ visibility: active ? 'visible' : 'hidden', pointerEvents: active ? 'auto' : 'none' }}>
      <div className={`absolute inset-0 ${mirror ? 'bg-[#02060a]' : 'blackboard-grid'}`} />
      <video ref={videoRef} autoPlay playsInline muted className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        style={{ transform: 'scaleX(-1)', opacity: mirror ? 1 : 0 }} />
      <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ transform: 'scaleX(-1)', objectFit: mirror ? 'cover' : 'contain' }} />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full cursor-crosshair touch-none" aria-label="تخته سه‌بعدی" />
      {gpuError && <p role="alert" className="absolute inset-x-0 top-1/2 text-center text-arx-warn">رندر سه‌بعدی در این مرورگر در دسترس نیست.</p>}
      <div className="pointer-events-none absolute inset-x-0 top-[76px] z-20 flex flex-col items-center gap-1.5 px-2" dir="rtl">
        <div className={panel}>
          <span className="px-2 text-xs text-arx-accent">{env==='virtual'?'فضای سه‌بعدی':mirror?'آینه':'آینه · دوربین در دسترس نیست'}</span>
          <span className="inline-flex items-center gap-1.5 px-1.5 text-[10px]" aria-live="polite">
            <Hand size={14} className={hud.hands ? 'text-arx-accent' : 'text-white/50'} /> {trackerStatus}
            {mirror && hud.faces > 0 && <span className="hidden sm:inline"> · {hud.faces} چهره</span>}
          </span>
        </div>
        {hud.pens > 0 && <span className="hud-chip is-ok" role="status">{hud.pens === 2 ? 'دو قلم فعال' : 'در حال ترسیم'}</span>}
      </div>
      <div className="pointer-events-none absolute inset-x-2 bottom-3 z-20 flex flex-col items-center justify-between gap-2 sm:inset-x-5 sm:bottom-5 sm:flex-row sm:items-end" dir="rtl">
        <div className="flex flex-col items-center gap-1.5 sm:items-start">
          <div className={panel} hidden={pointing} style={{display:pointing?'none':undefined}}>
            {([{ id: 'pen', name: 'قلم', Icon: PenTool }, { id: 'shapes', name: 'شکل با دست', Icon: Shapes }, { id: 'erase', name: 'پاک‌کن', Icon: Hand }] as const)
              .map(({ id, name, Icon }) => (
                <button key={id} onClick={() => setTool(id)} aria-pressed={tool === id} className={chip + (tool === id ? activeChip : '')}>
                  <Icon size={14} /> {name}
                </button>))}
          </div>
          {hud.progress > 0 && hud.progress < 1 && <progress className="h-1 w-full accent-arx-accent" value={hud.progress} max={1} />}
          <div className="max-w-[280px] rounded-lg bg-black/50 px-2 py-1 text-[10px] leading-5 text-white/85">{toolHint}</div>
        </div>
        <div className="flex flex-col items-center gap-1.5 sm:items-end">
          <div className={panel}>
            <button className={chip + (fade ? activeChip : '')} title="محو تدریجی خطوط" aria-label="محو تدریجی خطوط"
              aria-pressed={fade} onClick={() => setFade((value) => !value)}><Sparkles size={15} /></button>
            <button className={chip} title="پاک کردن تخته" aria-label="پاک کردن تخته" onClick={() => arxEmit({type:'request-clear'})}><Eraser size={15} /></button>
          </div>
          <span className="hidden rounded-lg bg-black/50 px-2 py-1 text-[10px] leading-5 text-white/80 sm:inline">
            {counts.strokes} خط · {counts.shapes} شکل · با ماوس یا لمس هم می‌توانید بکشید.
          </span>
        </div>
      </div>
    </section>
  );
}
