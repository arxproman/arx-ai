'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { regionLabel } from './anatomy-meta';

export default function RegionSelector({ regions, selected, onSelect }: {
  regions: string[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const normalize = (value: string) => value.replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
  const matches = regions.filter(id => normalize(regionLabel(id)).includes(normalize(query)));
  return (
    <div className="shrink-0">
      <label className="flex items-center gap-2 rounded-md border border-white/15 px-3 py-2">
        <Search size={16} aria-hidden="true" />
        <input aria-label="جستجوی ناحیه بدن" placeholder="جستجوی ناحیه بدن" value={query}
          onChange={event => setQuery(event.target.value)} className="min-w-0 w-full bg-transparent text-sm outline-none" />
      </label>
      <div className="mt-2 flex max-h-36 flex-wrap gap-2 overflow-y-auto" aria-label="نواحی بدن">
        {matches.map(id => <button key={id} type="button" aria-pressed={selected === id}
          onClick={() => onSelect(id)} className={`rounded-md border px-2 py-1 text-xs ${selected === id ? 'border-emerald-400 bg-emerald-400/15' : 'border-white/15 hover:bg-white/10'}`}>
          {regionLabel(id)} · {id.startsWith('back:') ? 'پشت' : 'جلو'}
        </button>)}
        {!matches.length && <p className="py-2 text-sm">ناحیه‌ای پیدا نشد</p>}
      </div>
    </div>
  );
}
