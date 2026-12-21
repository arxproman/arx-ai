'use client';

import React from 'react';

export default function ArxOverlay() {
  return (
    <div className="absolute top-4 left-4 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/30 backdrop-blur-md border border-white/10">
      <div className="w-2 h-2 rounded-full bg-arx-ok animate-pulse" />
      <span className="text-xs font-medium text-arx-text">سیستم آماده</span>
    </div>
  );
}
