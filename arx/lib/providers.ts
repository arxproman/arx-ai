import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export type Kind = 'openai' | 'anthropic';
export interface Provider {
  id: string;
  name: string;
  kind: Kind;
  local: boolean;
  baseUrl: string;
  model: string;
  key: string;
  enabled: boolean;
}
export type PublicProvider = Omit<Provider, 'key'> & { hasKey: boolean };
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface Attempt { provider: string; error: string }

interface Config { token: string; localOnly: boolean; providers: Provider[] }

const preset = (id: string, name: string, baseUrl: string, local = false, kind: Kind = 'openai'): Provider =>
  ({ id, name, kind, local, baseUrl, model: '', key: '', enabled: false });

const PRESETS: Provider[] = [
  preset('omniroute', 'OmniRoute', 'http://127.0.0.1:20128/v1', true),
  preset('9router', '9Router', 'http://127.0.0.1:20128/v1', true),
  preset('ollama', 'Ollama', 'http://127.0.0.1:11434/v1', true),
  preset('lmstudio', 'LM Studio', 'http://127.0.0.1:1234/v1', true),
  preset('llamacpp', 'llama.cpp', 'http://127.0.0.1:8080/v1', true),
  preset('anthropic', 'Claude', 'https://api.anthropic.com/v1', false, 'anthropic'),
  preset('openai', 'OpenAI', 'https://api.openai.com/v1'),
  preset('gemini', 'Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'),
  preset('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1'),
  preset('groq', 'Groq', 'https://api.groq.com/openai/v1'),
  preset('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1'),
  preset('custom', 'سرور دلخواه', ''),
];

const dataDir = () => process.env.ARX_DATA_DIR || path.join(homedir(), '.arx');
const file = () => path.join(dataDir(), 'providers.json');

export function isLocalUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname;
    return host === 'localhost' || host === '[::1]' || /^127\./.test(host);
  } catch { return false; }
}

/** Older setups keep their router settings in the environment. */
function fromEnv(provider: Provider): Provider {
  const env = process.env;
  const [url, model, key] = ({
    '9router': [env.NINEROUTER_URL, env.NINEROUTER_MODEL, env.NINEROUTER_KEY],
    omniroute: [env.OMNIROUTE_URL, env.OMNIROUTE_MODEL, env.OMNIROUTE_KEY],
    ollama: [env.ARX_OLLAMA_URL, env.ARX_OLLAMA_MODEL, ''],
  } as Record<string, (string | undefined)[]>)[provider.id] ?? [];
  if (!url || !model) return provider;
  const baseUrl = url.replace(/\/+$/, '');
  return { ...provider, baseUrl: baseUrl.endsWith('/v1') ? baseUrl : baseUrl + '/v1', model, key: key ?? '', enabled: true };
}

function write(config: Config): void {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  const next = `${file()}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify(config, null, 2), { mode: 0o600 });
  chmodSync(next, 0o600);
  renameSync(next, file());
}

export function readConfig(): Config {
  let saved: Partial<Config> = {};
  try {
    saved = JSON.parse(readFileSync(file(), 'utf8'));
  } catch (error) {
    // A damaged file must not be replaced silently: it may hold the only copy of a key.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`Cannot read ${file()}: ${(error as Error).message}`);
  }
  const stored = saved.providers ?? [];
  const known = [...stored.map(p => p.id), ...PRESETS.map(p => p.id).filter(id => !stored.some(p => p.id === id))];
  const providers = known.flatMap(id => {
    const base = PRESETS.find(p => p.id === id);
    const mine = stored.find(p => p.id === id);
    if (!base) return [];
    return [mine ? { ...base, ...mine, name: base.name, kind: base.kind, local: isLocalUrl(mine.baseUrl) } : fromEnv(base)];
  });
  const config = { token: saved.token ?? randomBytes(24).toString('hex'), localOnly: saved.localOnly ?? false, providers };
  if (!saved.token) write({ ...config, providers: stored });
  return config;
}

export const toPublic = ({ key, ...rest }: Provider): PublicProvider => ({ ...rest, hasKey: Boolean(key) });

export interface ProviderChange { id: string; baseUrl?: string; model?: string; key?: string; enabled?: boolean; move?: -1 | 1 }

/** Throws a message for the user when the change is not acceptable. */
export function changeProvider(change: ProviderChange): void {
  const config = readConfig();
  const index = config.providers.findIndex(p => p.id === change.id);
  if (index < 0) throw new Error('سرویس ناشناخته است');
  const next = { ...config.providers[index] };
  if (change.baseUrl !== undefined) {
    const baseUrl = change.baseUrl.trim().replace(/\/+$/, '');
    let url: URL;
    try { url = new URL(baseUrl); } catch { throw new Error('نشانی معتبر نیست'); }
    if (url.username || url.password) throw new Error('رمز را داخل نشانی نگذارید');
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalUrl(baseUrl))) throw new Error('برای سرور بیرون از این دستگاه https لازم است');
    // A saved key belongs to the server it was entered for.
    if (next.baseUrl && new URL(next.baseUrl).origin !== url.origin && change.key === undefined) next.key = '';
    next.baseUrl = baseUrl;
    next.local = isLocalUrl(baseUrl);
  }
  if (change.model !== undefined) next.model = change.model.trim();
  if (change.key !== undefined) next.key = change.key.trim();
  if (change.enabled !== undefined) next.enabled = change.enabled;
  if (next.enabled && (!next.baseUrl || !next.model)) throw new Error('اول نشانی و مدل را مشخص کنید');
  const providers = [...config.providers];
  providers[index] = next;
  const to = index + (change.move ?? 0);
  if (change.move && to >= 0 && to < providers.length) [providers[index], providers[to]] = [providers[to], providers[index]];
  write({ ...config, providers });
}

export function setLocalOnly(localOnly: boolean): void {
  write({ ...readConfig(), localOnly });
}

/** Providers in the order they are tried. */
export function route(config: Config, model?: string): Provider[] {
  const ready = config.providers.filter(p => p.enabled && p.baseUrl && p.model && (!config.localOnly || p.local));
  // "ollama/qwen3:4b" picks one provider and model; anything else uses the saved order.
  const slash = model?.indexOf('/') ?? -1;
  const picked = slash > 0 ? ready.find(p => p.id === model!.slice(0, slash)) : undefined;
  return picked ? [{ ...picked, model: model!.slice(slash + 1) }] : ready;
}

function headers(p: Provider): Record<string, string> {
  const base = { 'Content-Type': 'application/json' };
  if (p.kind === 'anthropic') return { ...base, 'x-api-key': p.key, 'anthropic-version': '2023-06-01' };
  return p.key ? { ...base, Authorization: `Bearer ${p.key}` } : base;
}

async function call(p: Provider, route: string, init: RequestInit = {}, timeout = p.local ? 120_000 : 60_000): Promise<Response> {
  const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
  // redirect: 'error' keeps the key from following a redirect to another host.
  const res = await fetch(p.baseUrl + route, { ...init, headers: headers(p), redirect: 'error', signal });
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`HTTP ${res.status}${body ? `: ${p.key ? body.replaceAll(p.key, '***') : body}` : ''}`);
  }
  return res;
}

const reason = (error: unknown): string => {
  const e = error as Error & { cause?: { code?: string } };
  if (e.name === 'TimeoutError') return 'پاسخ دیر شد';
  if (e.cause?.code === 'ECONNREFUSED') return 'روشن نیست';
  return e.message;
};

export async function listModels(p: Provider): Promise<string[]> {
  const data = await (await call(p, '/models', {}, 8000)).json();
  return (data.data ?? []).map((m: { id: string }) => m.id).filter(Boolean).slice(0, 500);
}

export async function testProvider(id: string): Promise<{ ok: boolean; ms: number; models: string[]; error?: string }> {
  const provider = readConfig().providers.find(p => p.id === id);
  const start = Date.now();
  if (!provider?.baseUrl) return { ok: false, ms: 0, models: [], error: 'نشانی خالی است' };
  try {
    return { ok: true, models: await listModels(provider), ms: Date.now() - start };
  } catch (error) {
    return { ok: false, models: [], ms: Date.now() - start, error: reason(error) };
  }
}

async function complete(p: Provider, messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  if (p.kind === 'anthropic') {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
    const res = await call(p, '/messages', {
      method: 'POST', signal,
      body: JSON.stringify({ model: p.model, max_tokens: 8192, ...(system && { system }), messages: messages.filter(m => m.role !== 'system') }),
    });
    const data = await res.json();
    return (data.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
  }
  const res = await call(p, '/chat/completions', { method: 'POST', signal, body: JSON.stringify({ model: p.model, messages, stream: false }) });
  return (await res.json()).choices?.[0]?.message?.content ?? '';
}

export interface Answer { text: string; provider: Provider; attempts: Attempt[] }

/** Tries each provider in order. `answer` is null when none replied. */
export async function chat(messages: ChatMessage[], model?: string, signal?: AbortSignal): Promise<{ answer: Answer | null; attempts: Attempt[] }> {
  const attempts: Attempt[] = [];
  for (const provider of route(readConfig(), model)) {
    try {
      const text = await complete(provider, messages, signal);
      if (text) return { answer: { text, provider, attempts }, attempts };
      attempts.push({ provider: provider.name, error: 'پاسخ خالی' });
    } catch (error) {
      if (signal?.aborted) throw error;
      attempts.push({ provider: provider.name, error: reason(error) });
    }
  }
  return { answer: null, attempts };
}

/** Passes an OpenAI-style request through unchanged, so tools and streaming keep working. */
export async function forward(body: Record<string, unknown>, signal: AbortSignal): Promise<{ response: Response | null; attempts: Attempt[] }> {
  const attempts: Attempt[] = [];
  for (const provider of route(readConfig(), typeof body.model === 'string' ? body.model : undefined)) {
    if (provider.kind !== 'openai') continue;
    try {
      const res = await call(provider, '/chat/completions', { method: 'POST', signal, body: JSON.stringify({ ...body, model: provider.model }) }, 600_000);
      return { response: new Response(res.body, { headers: { 'Content-Type': res.headers.get('content-type') ?? 'application/json', 'X-ARX-Provider': provider.id } }), attempts };
    } catch (error) {
      if (signal.aborted) throw error;
      attempts.push({ provider: provider.name, error: reason(error) });
    }
  }
  return { response: null, attempts };
}
