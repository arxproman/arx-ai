import { labelFor } from './anatomy-labels';

/** Bump ANATOMY_ASSET_VERSION whenever the model is rebuilt; the service worker caches by full URL. */
export const ANATOMY_ASSET_VERSION = '2026-10-01-single-modest';
export const ANATOMY_GLB_URL = `/media/anatomy/kimia-anatomy.glb?v=${ANATOMY_ASSET_VERSION}`;
export const ANATOMY_META_URL = `/media/anatomy/kimia-anatomy.json?v=${ANATOMY_ASSET_VERSION}`;
/** Per-device preferences (Settings → ظاهر). */
export const ANATOMY_QUALITY_KEY = 'arx-anatomy-quality';
export const ANATOMY_MODE_KEY = 'arx-anatomy-mode';

export type Vec3 = [number, number, number];

export interface AnatomyPath {
  name: string;
  r: number;
  pts: Vec3[];
}

export interface AnatomyMeta {
  source: string;
  height: number;
  /** Region index (baked into skin COLOR_0.r) -> clinical id such as `front:knees-left`. */
  regions: string[];
  anchors: Record<string, { p: Vec3; n: Vec3; count: number }>;
  paths: { nerves: AnatomyPath[]; vessels: AnatomyPath[] };
}

export type AnatomyLayer = 'skin' | 'muscles' | 'skeleton' | 'organs' | 'nerves' | 'vessels';

export const LAYER_LABELS: Record<AnatomyLayer, string> = {
  skin: 'پوست',
  muscles: 'عضلات',
  skeleton: 'اسکلت',
  organs: 'اندام‌ها',
  nerves: 'اعصاب',
  vessels: 'عروق',
};

export const ORGANS = [
  { id: 'brain', label: 'مغز و نخاع', mesh: 'brain', hint: 'فرمان حرکتی و حس' },
  { id: 'heart', label: 'قلب', mesh: 'organ-heart', hint: 'قلب و عروق کرونر' },
  { id: 'lungs', label: 'ریه‌ها', mesh: 'organ-lungs', hint: 'تنفس و ظرفیت ورزشی' },
  { id: 'stomach', label: 'معده', mesh: 'organ-stomach', hint: 'مری، معده و پانکراس' },
  { id: 'liver', label: 'کبد', mesh: 'organ-liver', hint: 'کبد و کیسه صفرا' },
  { id: 'kidneys', label: 'کلیه‌ها', mesh: 'organ-kidneys', hint: 'کلیه، آدرنال و مثانه' },
] as const;

export type OrganId = (typeof ORGANS)[number]['id'];

let metaPromise: Promise<AnatomyMeta> | null = null;

export function loadAnatomyMeta(): Promise<AnatomyMeta> {
  if (!metaPromise) {
    metaPromise = fetch(ANATOMY_META_URL, { cache: 'force-cache' })
      .then(res => {
        if (!res.ok) throw new Error(`anatomy meta ${res.status}`);
        return res.json() as Promise<AnatomyMeta>;
      })
      .catch(err => {
        metaPromise = null;
        throw err;
      });
  }
  return metaPromise;
}

export function regionLabel(fullId: string) {
  return labelFor(fullId);
}

export function viewOf(fullId: string): 'front' | 'back' {
  return fullId.startsWith('back:') ? 'back' : 'front';
}

/** Visual state of one clinical region, painted onto the glass skin. */
export interface RegionPaint {
  color: string;
  strength: number;
}

export function painColor(intensity: number): string {
  if (intensity <= 3) return '#10b981';
  if (intensity <= 5) return '#f59e0b';
  if (intensity <= 7) return '#f97316';
  return '#ef4444';
}

export function hasWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (probe.getContext('webgl2') || probe.getContext('webgl')));
  } catch {
    return false;
  }
}
