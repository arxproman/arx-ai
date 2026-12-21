// Pre-load channel probe: verify a stream is reachable before showing it.
// Keeps the UI from listing dead links. Uses HEAD then a short GET fallback;
// never downloads video content, only status bytes.
export type ProbeResult = { url: string; ok: boolean; ms: number; status?: number };

const DEAD_SUFFIX = /\.(m3u8|mp4|ts|m4u8)(\?|$)/i;

export async function probeChannel(
  url: string,
  signal?: AbortSignal,
  timeoutMs = 4000,
): Promise<ProbeResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    for (const method of ['HEAD', 'GET'] as const) {
      try {
        const res = await fetch(url, {
          method,
          headers: method === 'GET' ? { Range: 'bytes=0-0' } : undefined,
          signal: controller.signal,
          redirect: 'follow',
        });
        const status = res.status;
        // Some CDNs reject HEAD but serve GET; treat 200/206/3xx as alive.
        const ok = status >= 200 && status < 400;
        await res.body?.cancel?.().catch(() => {});
        return { url, ok, ms: Date.now() - started, status };
      } catch {
        // try next method
      }
    }
    return { url, ok: false, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Keep only live channels, capped in flight to avoid hammering providers.
export async function filterLive(
  channels: { name: string; url: string; group: string }[],
  limit = 12,
  concurrency = 6,
  signal?: AbortSignal,
): Promise<{ name: string; url: string; group: string }[]> {
  const out: { name: string; url: string; group: string }[] = [];
  let cursor = 0;
  async function worker() {
    while (cursor < channels.length && !signal?.aborted) {
      const item = channels[cursor++];
      if (!DEAD_SUFFIX.test(item.url)) continue;
      const result = await probeChannel(item.url, signal);
      if (result.ok) out.push(item);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, channels.length) }, worker),
  );
  return out.slice(0, limit);
}
