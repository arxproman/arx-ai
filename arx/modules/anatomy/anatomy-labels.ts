export const LABELS: Record<string, string> = {
  chest: "\u0642\u0641\u0633\u0647 \u0633\u06CC\u0646\u0647", obliques: "\u067E\u0647\u0644\u0648", abs: "\u0634\u06A9\u0645", biceps: "\u062C\u0644\u0648 \u0628\u0627\u0632\u0648",
  triceps: "\u067E\u0634\u062A \u0628\u0627\u0632\u0648", forearm: "\u0633\u0627\u0639\u062F", hands: "\u0645\u0686 \u0648 \u062F\u0633\u062A",
  deltoids: "\u0634\u0627\u0646\u0647", trapezius: "\u0630\u0648\u0632\u0646\u0642\u0647", neck: "\u06AF\u0631\u062F\u0646", head: "\u0633\u0631",
  adductors: "\u062F\u0627\u062E\u0644 \u0631\u0627\u0646", quadriceps: "\u062C\u0644\u0648\u06CC \u0631\u0627\u0646", knees: "\u0632\u0627\u0646\u0648",
  tibialis: "\u0633\u0627\u0642 \u067E\u0627", calves: "\u067E\u0634\u062A \u0633\u0627\u0642", ankles: "\u0645\u0686 \u067E\u0627", feet: "\u067E\u0627",
  "upper-back": "\u0628\u0627\u0644\u0627\u06CC \u06A9\u0645\u0631", "lower-back": "\u06A9\u0645\u0631", gluteal: "\u0628\u0627\u0633\u0646",
  hamstring: "\u067E\u0634\u062A \u0631\u0627\u0646", abdomen: "\u0634\u06A9\u0645",
};

export function parseId(id: string) {
  const m = id.match(/^(.+?)-(left|right)$/);
  return m ? { slug: m[1], side: m[2] } : { slug: id, side: null };
}

export function labelFor(fullId: string) {
  const [, id] = fullId.split(':');
  const { slug, side } = parseId(id);
  const l = LABELS[slug] || slug;
  const sideLabel = side === 'left' ? '\u0686\u067E' : side === 'right' ? '\u0631\u0627\u0633\u062A' : '';
  return `${l} ${sideLabel}`.trim();
}

export function mirrorId(fullId: string): string | null {
  const [view, slug] = fullId.split(':');
  if (!slug) return null;
  const { slug: base, side } = parseId(slug);
  if (!side) return null;
  const opposite = side === 'left' ? 'right' : 'left';
  return `${view}:${base}-${opposite}`;
}