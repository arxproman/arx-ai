'use client';
// AR holographic content glass: floats over the live camera so the head and
// the panel blend into the real world. Content is real live data from the
// local engine (market overview through the same-origin desk proxy) plus the
// live tracking readout — not decoration.

import { useEffect, useState } from 'react';
import styles from './ar-glass.module.css';

interface Coin { usd?: number; change_24h_pct?: number }
interface Market { coins?: Record<string, Coin>; fear_greed?: { value: number; label: string }; usd_rates?: Record<string, number> }

async function fetchMarket(): Promise<Market | null> {
  try {
    const r = await fetch('/api/desk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ARX-Tools': '1' },
      body: JSON.stringify({ action: 'market' }),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export default function ARGlassPanel({ count, target }: { count: number; target: string }) {
  const [market, setMarket] = useState<Market | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => { const m = await fetchMarket(); if (alive) setMarket(m); };
    void load();
    const timer = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const coins = market?.coins || {};
  const rows: Array<[string, Coin]> = Object.entries(coins).slice(0, 4);
  const fng = market?.fear_greed;

  return (
    <aside className={styles.holoPanel} dir="rtl" aria-label="شیشهٔ محتوای واقعیت افزوده">
      <div className={styles.holoTag}><i />ARX · HOLO GLASS</div>
      <div className={styles.scanning} />
      {rows.length > 0 ? rows.map(([sym, c]) => {
        const up = (c.change_24h_pct ?? 0) >= 0;
        return (
          <div className={styles.row} key={sym}>
            <span className={styles.sym}>{sym}</span>
            <span>
              <span className={styles.price}>{c.usd?.toLocaleString?.() ?? '—'}</span>{' '}
              <span className={up ? styles.up : styles.down}>
                {up ? '▲' : '▼'}{Math.abs(c.change_24h_pct ?? 0).toFixed(1)}%
              </span>
            </span>
          </div>
        );
      }) : <div className={styles.dim}>در حال دریافت دادهٔ زنده…</div>}
      {fng && <div className={styles.row}><span className={styles.sym}>ترس‌و‌طمع</span>
        <span className={styles.price}>{fng.value} · {fng.label}</span></div>}
      {market?.usd_rates?.IRR && <div className={styles.row}><span className={styles.sym}>USD→IRR</span>
        <span className={styles.price}>{Math.round(market.usd_rates.IRR).toLocaleString('fa-IR')}</span></div>}
      <div className={styles.row}><span className={styles.sym}>ردیابی</span>
        <span className={styles.price}>{count.toLocaleString('fa-IR')} {target === 'head' ? 'چهره' : target === 'hand' ? 'دست' : 'بدن'}</span></div>
      <div className={styles.dim}>پنل محتوا در دنیای واقعی — دادههای زندهٔ موتور ARX</div>
    </aside>
  );
}
