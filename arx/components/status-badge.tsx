'use client';

import React from 'react';

interface StatusBadgeProps {
  text: string;
  ok?: boolean;
}

export default function StatusBadge({ text, ok = true }: StatusBadgeProps) {
  return (
    <span
      className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors duration-200 ${
        ok
          ? 'bg-arx-ok/10 border-arx-ok/20 text-arx-ok shadow-[0_0_10px_rgba(52,211,153,0.2)]'
          : 'bg-arx-warn/10 border-arx-warn/20 text-arx-warn shadow-[0_0_10px_rgba(255,107,107,0.2)]'
      }`}
    >
      {text}
    </span>
  );
}
