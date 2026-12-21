import { BACK_PARTS, FRONT_PARTS } from './anatomy-data';
import { LABELS, parseId } from './anatomy-labels';
import type { AnatomyLayer, OrganId } from './anatomy-meta';

export type BodyVariant = 'glass' | 'clinical' | 'vascular' | 'neural';

/** One instruction for the anatomy view, from the UI, voice or an agent. */
export interface AnatomyCommand {
  region?: string;
  organ?: OrganId;
  variant?: BodyVariant;
  layers?: Partial<Record<AnatomyLayer, boolean>>;
  side?: 'front' | 'back';
  reset?: boolean;
}

export const REGIONS = [
  ...Object.keys(FRONT_PARTS).map(k => `front:${k}`),
  ...Object.keys(BACK_PARTS).map(k => `back:${k}`),
];
const VARIANTS: BodyVariant[] = ['glass', 'clinical', 'vascular', 'neural'];
const LAYERS: AnatomyLayer[] = ['skin', 'muscles', 'skeleton', 'organs', 'nerves', 'vessels'];
const ORGAN_WORDS: [OrganId, RegExp][] = [
  ['brain', /مغز|نخاع|brain/], ['heart', /قلب|heart/], ['lungs', /ریه|lung/],
  ['stomach', /معده|stomach/], ['liver', /کبد|liver/], ['kidneys', /کلیه|kidney/],
];

const clean = (text: string) => ` ${text.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s،,.؟?!:]+/g, ' ').trim()} `;

function findRegion(text: string): string | undefined {
  const side = /چپ|left/.test(text) ? 'left' : 'right';
  let best: { id: string; size: number } | undefined;
  for (const id of REGIONS) {
    const [view, part] = id.split(':');
    const { slug, side: partSide } = parseId(part);
    if (partSide && partSide !== side) continue;
    const words = [LABELS[slug], slug.replace('-', ' '), slug.replace(/s$/, '')].filter(Boolean);
    const size = Math.max(0, ...words.filter(w => text.includes(` ${clean(w).trim()} `) || text.includes(` ${clean(w).trim()}ی `)).map(w => w.length));
    const wantsBack = / پشت | back /.test(text);
    const bonus = size && (view === 'back') === wantsBack ? 0.5 : 0;
    if (size && size + bonus > (best?.size ?? 0)) best = { id, size: size + bonus };
  }
  return best?.id;
}

/** Reads a spoken or typed request. Returns null when it names nothing in the anatomy view. */
export function parseAnatomyCommand(input: string): AnatomyCommand | null {
  const text = clean(input);
  const out: AnatomyCommand = {};
  const organ = ORGAN_WORDS.find(([, re]) => re.test(text));
  if (organ) out.organ = organ[0];
  if (/عروق|رگ|گردش خون|vascular|vessel/.test(text)) out.variant = 'vascular';
  else if (/اعصاب|عصب|nerve|neural/.test(text)) out.variant = 'neural';
  else if (/شیشه|glass/.test(text)) out.variant = 'glass';
  else if (/بالینی|عضلات|عضله|clinical|muscle/.test(text)) out.variant = 'clinical';
  if (/اسکلت|استخوان|skeleton|bone/.test(text)) out.layers = { skeleton: true, muscles: false, organs: false, skin: false, nerves: false, vessels: false };
  if (!out.organ) { const region = findRegion(text); if (region) out.region = region; }
  if (/بازنشانی|ریست|تمام بدن|کل بدن|reset|full body/.test(text)) out.reset = true;
  if (!out.region && / نمای پشت | از پشت /.test(text)) out.side = 'back';
  return Object.keys(out).length ? out : null;
}

/** Accepts only known values, so an agent cannot push arbitrary state into the view. */
export function checkAnatomyCommand(value: unknown): AnatomyCommand | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const out: AnatomyCommand = {};
  if (typeof v.region === 'string' && REGIONS.includes(v.region)) out.region = v.region;
  if (ORGAN_WORDS.some(([id]) => id === v.organ)) out.organ = v.organ as OrganId;
  if (VARIANTS.includes(v.variant as BodyVariant)) out.variant = v.variant as BodyVariant;
  if (v.side === 'front' || v.side === 'back') out.side = v.side;
  if (v.reset === true) out.reset = true;
  if (v.layers && typeof v.layers === 'object') {
    const layers = Object.fromEntries(Object.entries(v.layers).filter(([k, on]) => LAYERS.includes(k as AnatomyLayer) && typeof on === 'boolean'));
    if (Object.keys(layers).length) out.layers = layers;
  }
  return Object.keys(out).length ? out : null;
}
