'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Copy } from 'lucide-react';
import type { PublicProvider } from '@/lib/providers';

interface State { localOnly: boolean; token: string; providers: PublicProvider[] }
interface Check { ok: boolean; ms: number; models: string[]; error?: string }
const field = 'w-full min-w-0 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white';
const button = 'rounded-lg border border-white/15 px-3 py-2 text-xs hover:bg-white/10 disabled:opacity-40';

export default function ProviderSettings() {
  const [state, setState] = useState<State | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ baseUrl: '', model: '', key: '' });
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(method: 'GET' | 'PATCH' | 'POST', body?: object) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/providers', { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally { setBusy(false); }
  }
  const patch = async (body: object) => { const next = await send('PATCH', body); if (next) setState(next); return Boolean(next); };
  useEffect(() => { void send('GET').then(data => { if (data) setState(data); }); }, []);

  const show = (p: PublicProvider) => { setOpen(open === p.id ? null : p.id); setForm({ baseUrl: p.baseUrl, model: p.model, key: '' }); };
  const save = (p: PublicProvider, enabled = p.enabled) => patch({ id: p.id, baseUrl: form.baseUrl, model: form.model, enabled, ...(form.key && { key: form.key }) });
  const check = async (p: PublicProvider) => {
    // Nothing to enable yet when no model is chosen: save the address and key, then list the models.
    if (!await save(p, Boolean(form.model) && p.enabled)) return;
    const result: Check | null = await send('POST', { id: p.id });
    if (!result) return;
    setChecks(old => ({ ...old, [p.id]: result }));
    setForm(old => ({ ...old, key: '', model: old.model || result.models[0] || '' }));
  };

  return (
    <section dir="rtl" className="space-y-3 text-sm text-white" aria-label="مدل‌ها و مسیریاب">
      <h3 className="font-bold">مدل‌ها و مسیریاب</h3>
      <p className="text-xs leading-6 text-slate-300">ARX از بالا به پایین سراغ مدل‌های روشن می‌رود و اگر یکی پاسخ نداد، بعدی را امتحان می‌کند. کلیدها فقط روی همین دستگاه ذخیره می‌شوند.</p>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {!state && !error && <p>در حال خواندن…</p>}
      {state && <>
        <label className="flex items-center gap-2"><input type="checkbox" checked={state.localOnly} disabled={busy} onChange={e => void patch({ localOnly: e.target.checked })} />فقط مدل‌های همین دستگاه</label>
        <ul className="space-y-2">
          {state.providers.map((p, i) => {
            const result = checks[p.id];
            return (
              <li key={p.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center gap-2">
                  <input type="checkbox" aria-label={`روشن بودن ${p.name}`} checked={p.enabled} disabled={busy}
                    onChange={async e => { const on = e.target.checked; if (on && !p.model) { if (open !== p.id) show(p); setError('اول مدل را انتخاب کنید'); } else void patch({ id: p.id, enabled: on }); }} />
                  <button type="button" className="min-w-0 flex-1 text-start" aria-expanded={open === p.id} onClick={() => show(p)}>
                    <b>{p.name}</b> <small className="text-slate-400">{p.local ? 'محلی' : 'API'}{p.model && ` · ${p.model}`}</small>
                  </button>
                  <button type="button" className={button} aria-label={`بالا بردن ${p.name}`} disabled={busy || i === 0} onClick={() => void patch({ id: p.id, move: -1 })}><ArrowUp size={13} /></button>
                  <button type="button" className={button} aria-label={`پایین بردن ${p.name}`} disabled={busy || i === state.providers.length - 1} onClick={() => void patch({ id: p.id, move: 1 })}><ArrowDown size={13} /></button>
                </div>
                {open === p.id && <div className="mt-3 space-y-2">
                  <label className="block text-xs">نشانی<input dir="ltr" className={field} value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} /></label>
                  <label className="block text-xs">کلید API<input dir="ltr" type="password" autoComplete="off" className={field} value={form.key}
                    placeholder={p.hasKey ? 'ذخیره شده' : p.local ? 'معمولاً لازم نیست' : ''} onChange={e => setForm({ ...form, key: e.target.value })} /></label>
                  <label className="block text-xs">مدل<input dir="ltr" className={field} list={`models-${p.id}`} value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} /></label>
                  <datalist id={`models-${p.id}`}>{result?.models.map(m => <option key={m} value={m} />)}</datalist>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={button} disabled={busy} onClick={() => void check(p)}>بررسی اتصال</button>
                    <button type="button" className={`${button} bg-sky-600`} disabled={busy || !form.model} onClick={async () => { if (await save(p, true)) setOpen(null); }}>ذخیره و روشن کردن</button>
                    {p.hasKey && <button type="button" className={button} disabled={busy} onClick={() => void patch({ id: p.id, key: '' })}>حذف کلید</button>}
                    {result && <span role="status" className={result.ok ? 'text-emerald-300' : 'text-rose-300'}>{result.ok ? `وصل است، ${result.models.length} مدل` : result.error}</span>}
                  </div>
                </div>}
              </li>
            );
          })}
        </ul>
        <details className="rounded-xl border border-white/10 p-3 text-xs leading-6">
          <summary>استفاده از ARX در برنامه‌های دیگر</summary>
          <p>این نشانی با OpenAI سازگار است. نام مدل را arx-auto بگذارید.</p>
          <code dir="ltr" className="block break-all">{typeof window !== 'undefined' && `${window.location.origin}/api/v1`}</code>
          <button type="button" className={button} onClick={() => void navigator.clipboard.writeText(state.token)}><Copy size={12} className="inline" /> کپی توکن محلی</button>
        </details>
      </>}
    </section>
  );
}
