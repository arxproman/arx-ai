'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { CameraControls, PerformanceMonitor, useProgress } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { useReducedMotion } from 'framer-motion';
import {
  BicepsFlexed, Bone, Brain, Droplets, Hand, Info, Maximize2, Minimize2, Minus, Pause, PersonStanding, Play, Plus, RotateCcw,
  Scan,
} from 'lucide-react';
import GlassBodyScene, { MarkerTracker, type BodyVariant } from './GlassBodyScene';
import {
  type AnatomyLayer, type AnatomyMeta, type OrganId, type RegionPaint, ANATOMY_QUALITY_KEY, LAYER_LABELS, ORGANS, loadAnatomyMeta, regionLabel,
} from './anatomy-meta';
import { OrganGlyph } from './OrganGlyph';
import type { AnatomyCommand } from './commands';

type Controls = import('@react-three/drei').CameraControls;

const DEFAULT_LAYERS: Record<AnatomyLayer, boolean> = {
  skin: true, muscles: true, skeleton: true, organs: true, nerves: true, vessels: true,
};

const LAYER_ICONS: Record<AnatomyLayer, ReactNode> = {
  organs: <OrganGlyph organ="lungs" size={18} />,
  skeleton: <Bone size={18} />,
  muscles: <BicepsFlexed size={18} />,
  nerves: <Brain size={18} />,
  vessels: <Droplets size={18} />,
  skin: <PersonStanding size={18} />,
};

const ANGLES = [
  { deg: 0, label: 'جلو' },
  { deg: 45, label: '۴۵°' },
  { deg: 90, label: 'نیم‌رخ' },
  { deg: 180, label: 'پشت' },
  { deg: 270, label: 'نیم‌رخ' },
  { deg: 360, label: 'جلو' },
];

const TARGET: [number, number, number] = [0, 0.86, 0];

function detectQuality(): 'high' | 'low' {
  if (typeof window === 'undefined') return 'low';
  try {
    const pref = localStorage.getItem(ANATOMY_QUALITY_KEY);
    if (pref === 'high' || pref === 'low') return pref;
  } catch { /* storage unavailable */ }
  // Screen width alone no longer decides: current phones render the full-detail body well, and the
  // PerformanceMonitor below lowers the pixel ratio if a device cannot keep up.
  const nav = navigator as Navigator & { deviceMemory?: number };
  if ((nav.deviceMemory ?? 8) < 4 || (nav.hardwareConcurrency ?? 8) < 4) return 'low';
  return 'high';
}

function useIsDark() {
  const read = () => document.documentElement.classList.contains('dark') || document.documentElement.classList.contains('pure-black');
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

function LoadingVeil() {
  const { progress, active } = useProgress();
  if (!active && progress >= 100) return null;
  return (
    <div className="anx-loading" role="status" aria-live="polite">
      <div className="anx-loading-body" />
      <span>بارگذاری مدل آناتومی {Math.round(progress).toLocaleString('fa-IR')}٪</span>
    </div>
  );
}

export interface AnatomyExplorerProps {
  title?: string;
  subtitle?: string;
  /** Clinical paint per region id (`front:knees-left`). */
  paints?: Record<string, RegionPaint>;
  markers?: { id: string; text?: string; color?: string }[];
  onRegionClick?: (fullId: string) => void;
  showOrganChips?: boolean;
  compact?: boolean;
  className?: string;
  fallback: ReactNode;
  infoSlot?: (hovered: string | null) => ReactNode;
  initialLayers?: Partial<Record<AnatomyLayer, boolean>>;
  /** Public cinematic scenes are always dark, whatever the site theme. */
  forceDark?: boolean;
  variant?: BodyVariant;
  /** Show the clinical / circulation / nerves mode switch. */
  variantSwitch?: boolean;
  reveal?: number;
  /** Hide chrome (rails, timeline, header) for cinematic embeds driven from outside. */
  bare?: boolean;
  cameraDistance?: number;
  /** Latest instruction from the shell, voice or an agent; a new object runs it once. */
  command?: AnatomyCommand | null;
}

export default function AnatomyExplorer({
  title = 'کاوشگر سه‌بعدی بدن', subtitle = 'بچرخانید، بزرگ کنید و روی هر ناحیه بزنید',
  paints, markers, onRegionClick, showOrganChips = false, compact = false, className = '', fallback, infoSlot,
  initialLayers, forceDark = false, variant: variantProp = 'clinical', variantSwitch = false, reveal = 1,
  bare = false, cameraDistance, command = null,
}: AnatomyExplorerProps) {
  const [variantState, setVariant] = useState<BodyVariant>(variantProp);
  useEffect(() => { setVariant(variantProp); }, [variantProp]);
  const variant = variantState;
  const dist = cameraDistance ?? 3.05;
  const themeDark = useIsDark();
  const dark = forceDark || themeDark;
  const reduceMotion = useReducedMotion();
  const [meta, setMeta] = useState<AnatomyMeta | null>(null);
  const [failed, setFailed] = useState(false);
  // the glass body opens with every inner layer visible, like the reference anatomy views
  const [layers, setLayers] = useState<Record<AnatomyLayer, boolean>>(() => ({
    ...DEFAULT_LAYERS,
    ...(variantProp === 'glass' ? { organs: true, skeleton: true, muscles: true, nerves: true, vessels: true, skin: true } : {}),
    ...initialLayers,
  }));
  // Switching the view mode brings its own layers in: the clinical map stays uncluttered so every
  // region is easy to read and click, the circulation / nerve views show their networks.
  const firstVariant = useRef(true);
  useEffect(() => {
    if (firstVariant.current) { firstVariant.current = false; return; }
    setLayers(prev => variant === 'glass' ? { organs: true, skeleton: true, muscles: true, nerves: true, vessels: true, skin: true }
      : variant === 'vascular' ? { ...prev, vessels: true, skin: true }
      : variant === 'neural' ? { ...prev, nerves: true, skin: true }
      : { ...prev, vessels: false, nerves: false, skin: true });
  }, [variant]);
  const [hovered, setHovered] = useState<string | null>(null);
  // The last clicked region stays highlighted and keeps the info card, so a click always has visible feedback.
  const [picked, setPicked] = useState<string | null>(null);
  // the picked part lights up in colour (a bright cyan that reads on both the glass and the atlas views)
  const shownPaints = picked && !paints?.[picked] ? { ...paints, [picked]: { color: variant === 'glass' ? '#22d3ee' : '#14b8a6', strength: 0.95 } } : paints;
  const [focusOrgan, setFocusOrgan] = useState<OrganId | null>(null);
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const handleRegionClick = useCallback((id: string) => { setPicked(id); setSpinning(false); onRegionClick?.(id); }, [onRegionClick]);
  const [fullscreen, setFullscreen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const [fullscreenError, setFullscreenError] = useState('');
  const [quality] = useState(detectQuality);
  // upper pixel-ratio bound; drops step by step when the frame rate cannot hold
  const [dprMax, setDprMax] = useState(2);
  const controls = useRef<Controls | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const markerLayer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadAnatomyMeta().then(m => { if (alive) setMeta(m); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const el = shell.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === shell.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const rotateTo = useCallback((deg: number) => {
    const c = controls.current;
    if (!c) return;
    setSpinning(false);
    c.rotateTo((deg * Math.PI) / 180, Math.PI / 2 - 0.04, !reduceMotion);
  }, [reduceMotion]);

  const showSide = (side: 'front' | 'back') => rotateTo(side === 'front' ? 0 : 180);
  const zoom = (dir: 1 | -1) => controls.current?.dolly(dir * 0.55, !reduceMotion);
  const reset = () => {
    setSpinning(false);
    setFocusOrgan(null);
    controls.current?.setLookAt(0, 0.95, dist, ...TARGET, !reduceMotion);
  };
  const toggleFullscreen = async () => {
    if (!shell.current) return;
    setFullscreenError('');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (shell.current.requestFullscreen) await shell.current.requestFullscreen();
      else setFullscreenError('نمای تمام‌صفحه در این مرورگر پشتیبانی نمی‌شود');
    } catch {
      setFullscreenError('نمای تمام‌صفحه در دسترس نیست؛ می‌توانید در همین نما ادامه دهید');
    }
  };

  useEffect(() => {
    if (!spinning || reduceMotion || !visible || !pageVisible) return;
    let raf = 0;
    const step = () => {
      controls.current?.rotate(0.006, 0, false);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [spinning, reduceMotion, visible, pageVisible]);

  // Runs a command once the camera exists. The ref stops a re-render from replaying it.
  const ran = useRef<AnatomyCommand | null>(null);
  useEffect(() => {
    if (!command || !meta || ran.current === command) return;
    const id = requestAnimationFrame(() => {
      ran.current = command;
      if (command.reset) { reset(); setPicked(null); }
      if (command.variant) setVariant(command.variant);
      if (command.layers) setLayers(prev => ({ ...prev, ...command.layers }));
      if (command.organ) { setFocusOrgan(command.organ); setLayers(prev => ({ ...prev, organs: true })); }
      if (command.region && meta.regions.includes(command.region)) setPicked(command.region);
      const face = command.side ?? (command.region ? (command.region.startsWith('back:') ? 'back' : 'front') : null);
      if (face) showSide(face);
    });
    return () => cancelAnimationFrame(id);
  }, [command, meta]);

  const onControlsUpdate = () => {
    const c = controls.current;
    if (!c) return;
    let deg = ((c.azimuthAngle * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    setAngle(Math.round(deg));
  };

  const side = angle > 90 && angle < 270 ? 'back' : 'front';
  const noWebGL = failed;

  return (
    <div ref={shell} className={`anx ${compact ? 'anx--compact' : ''} ${fullscreen ? 'anx--fullscreen' : ''} ${bare ? 'anx--bare' : ''} ${forceDark ? 'anx--dark' : ''} ${className}`} dir="rtl">
      <div className="anx-head">
        <div>
          <h3 className="anx-title">{title}</h3>
          <p className="anx-sub">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {variantSwitch && (
            <div className="anx-seg" role="tablist" aria-label="حالت نمایش">
              {([['glass', 'شیشه‌ای'], ['clinical', 'بالینی'], ['vascular', 'گردش خون'], ['neural', 'اعصاب']] as const).map(([v, label]) => (
                <button key={v} type="button" role="tab" aria-selected={variant === v} data-active={variant === v || undefined}
                  onClick={() => { setVariant(v); setLayers(prev => ({ ...prev, vessels: v === 'vascular' ? true : prev.vessels, nerves: v === 'neural' ? true : prev.nerves })); }}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="anx-seg" role="tablist" aria-label="نمای بدن">
            <button type="button" role="tab" aria-selected={side === 'front'} data-active={side === 'front' || undefined} onClick={() => showSide('front')}>جلو</button>
            <button type="button" role="tab" aria-selected={side === 'back'} data-active={side === 'back' || undefined} onClick={() => showSide('back')}>پشت</button>
          </div>
        </div>
      </div>

      <div className="anx-stage">
        {noWebGL ? fallback : (
          <>
            <Canvas
              className="anx-canvas"
              frameloop={visible ? 'always' : 'never'}
              dpr={[1, quality === 'high' ? dprMax : Math.min(dprMax, 1.5)]}
              camera={{ position: [0, 0.95, dist], fov: 30, near: 0.05, far: 30 }}
              gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
              onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
            >
              <PerformanceMonitor
                bounds={() => [45, 90]}
                flipflops={3}
                onDecline={() => setDprMax(d => Math.max(1, +(d - 0.5).toFixed(2)))}
                onIncline={() => setDprMax(d => Math.min(2, +(d + 0.25).toFixed(2)))}
                onFallback={() => setDprMax(1)}
              />
              <Suspense fallback={null}>
                {meta && (
                  <GlassBodyScene
                    meta={meta}
                    dark={dark}
                    layers={layers}
                    paints={shownPaints}
                    focusOrgan={focusOrgan}
                    quality={quality}
                    scan={!reduceMotion}
                    onRegionClick={handleRegionClick}
                    onRegionHover={setHovered}
                    variant={variant}
                    reveal={reveal}
                    pulses={!reduceMotion}
                  />
                )}
                {meta && <MarkerTracker meta={meta} layer={markerLayer} />}
              </Suspense>
              <CameraControls
                ref={controls}
                makeDefault
                minDistance={1.4}
                maxDistance={5.5}
                minPolarAngle={0.55}
                maxPolarAngle={2.2}
                truckSpeed={0}
                smoothTime={0.35}
                onUpdate={onControlsUpdate}
                onStart={() => setSpinning(false)}
                onChange={onControlsUpdate}
              />
              <ControlsTarget distance={dist} />
              {/* Bloom only for the glass showcases. The clinical muscle view renders straight to the
                  canvas: the composer's output pass re-encodes the shader's colours to sRGB, which
                  washed the tissue out in dark mode. */}
              {dark && quality === 'high' && (variant === 'vascular' || variant === 'neural') && (
                <EffectComposer multisampling={4}>
                  <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.42} luminanceSmoothing={0.3} radius={0.72} />
                </EffectComposer>
              )}
            </Canvas>
            <div ref={markerLayer} className="anx-markers" aria-hidden="true">
              {markers?.map(m => (
                <div key={m.id} data-id={m.id} className="anatomy-marker" style={{ opacity: 0, ['--marker' as string]: m.color ?? '#f97316' }}>
                  <span className="anatomy-marker-dot" /><span className="anatomy-marker-label">{m.text ?? regionLabel(m.id)}</span>
                </div>
              ))}
            </div>
            <LoadingVeil />
          </>
        )}

        <div className="anx-rail anx-rail--layers" aria-label="لایه‌های آناتومی">
          {(['organs', 'skeleton', 'muscles', 'nerves', 'vessels', 'skin'] as AnatomyLayer[]).map(layer => (
            <button
              key={layer}
              type="button"
              aria-pressed={layers[layer]}
              data-active={layers[layer] || undefined}
              title={LAYER_LABELS[layer]}
              onClick={() => setLayers(prev => ({ ...prev, [layer]: !prev[layer] }))}
            >
              {LAYER_ICONS[layer]}
              {!compact && <span>{LAYER_LABELS[layer]}</span>}
            </button>
          ))}
        </div>

        <div className="anx-rail anx-rail--tools" aria-label="کنترل نما">
          <span className="anx-badge-3d">3D</span>
          <button type="button" title={spinning ? 'توقف چرخش' : 'چرخش خودکار'} aria-pressed={spinning} data-active={spinning || undefined} onClick={() => setSpinning(s => !s)}><Hand size={17} /></button>
          <button type="button" title="بزرگ‌نمایی" onClick={() => zoom(1)}><Plus size={17} /></button>
          <button type="button" title="کوچک‌نمایی" onClick={() => zoom(-1)}><Minus size={17} /></button>
          <button type="button" title="بازنشانی" onClick={reset}><RotateCcw size={16} /></button>
          <button type="button" title={fullscreen ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه'} onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        </div>

        {(hovered || picked || infoSlot) && (
          <div className="anx-info" aria-live="polite">
            {infoSlot ? infoSlot(picked ?? hovered) : (
              <>
                <span className="anx-info-kicker"><Scan size={12} /> {hovered ? 'ناحیه' : 'ناحیه انتخاب‌شده'}</span>
                <strong>{regionLabel((picked ?? hovered) as string)}</strong>
                <small>{(picked ?? hovered)?.startsWith('back:') ? 'نمای پشت' : 'نمای جلو'}</small>
              </>
            )}
          </div>
        )}
      </div>

      {fullscreenError && <p role="status" className="px-3 py-2 text-sm">{fullscreenError}</p>}

      {!compact && (
        <div className="anx-timeline">
          <button type="button" className="anx-play" aria-label={spinning ? 'توقف چرخش' : 'چرخش خودکار'} onClick={() => setSpinning(s => !s)}>
            {spinning ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <div className="anx-track">
            <input
              type="range" min={0} max={360} step={1} value={angle} dir="ltr"
              aria-label="زاویه دید"
              onChange={e => rotateTo(Number(e.target.value))}
              style={{ ['--p' as string]: `${(angle / 360) * 100}%` }}
            />
            <div className="anx-ticks" dir="ltr">
              {ANGLES.map(a => (
                <button key={a.deg} type="button" onClick={() => rotateTo(a.deg)} style={{ left: `${(a.deg / 360) * 100}%` }}>
                  <i />{a.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showOrganChips && (
        <div className="anx-organs" role="toolbar" aria-label="تمرکز روی اندام">
          {ORGANS.map(o => (
            <button key={o.id} type="button" data-active={focusOrgan === o.id || undefined} aria-pressed={focusOrgan === o.id}
              onClick={() => { setFocusOrgan(f => (f === o.id ? null : o.id)); setLayers(prev => ({ ...prev, organs: true, nerves: o.id === 'brain' ? true : prev.nerves })); }}>
              <span className={`anx-organ-ic is-${o.id}`}><OrganGlyph organ={o.id} size={18} /></span>
              <span className="anx-organ-text"><b>{o.label}</b><small>{o.hint}</small></span>
            </button>
          ))}
        </div>
      )}

      <p className="anx-credit"><Info size={11} /> مدل: BodyParts3D (DBCLS، CC BY-SA 2.1 JP)؛ مسیر اعصاب محیطی و عروق اندام‌ها شماتیک است.</p>
    </div>
  );
}

function ControlsTarget({ distance }: { distance: number }) {
  const controls = useThree(state => state.controls) as Controls | null;
  useEffect(() => {
    controls?.setLookAt(0, 0.95, distance, ...TARGET, false);
  }, [controls, distance]);
  return null;
}
