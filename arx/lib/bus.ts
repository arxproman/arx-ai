// Tiny typed event bus so the voice router, chat panel and sidebars can talk to
// the active stage without prop-drilling through the whole shell.

export type ShapeKind = 'line' | 'circle' | 'square' | 'cube' | 'sphere';

export type ArxEvent =
  | {type:'studio'; tool:'mechanical'|'electronics'|'systems'|'creative'}
  | { type: 'toast'; text: string; ok?: boolean }
  | {type:'request-clear'} | {type:'pen'}
  | { type: 'clear' }
  | { type: 'shape'; shape: ShapeKind; color?: string }
  | { type: 'mode'; mode: 'draw' | 'camera' | 'xray' }
  | { type: 'board-env'; env: 'virtual' | 'mirror' }
  | { type: 'chat'; text: string }
  | { type: 'confirm'; id: string; question: string; args?: unknown }
  | { type: 'log'; text: string };

const CHANNEL = 'arx:bus';

export function arxEmit(event: ArxEvent): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ArxEvent>(CHANNEL, { detail: event }));
}

export function arxOn(handler: (event: ArxEvent) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = (e: Event) => handler((e as CustomEvent<ArxEvent>).detail);
  window.addEventListener(CHANNEL, listener);
  return () => window.removeEventListener(CHANNEL, listener);
}
