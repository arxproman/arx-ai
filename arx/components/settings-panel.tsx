'use client';

import type React from 'react';

interface SettingsPanelProps {
  children?: React.ReactNode;
  onClose: () => void;
}

export default function SettingsPanel({ onClose, children }: SettingsPanelProps) {
  return (
    <div className="flex flex-col h-full bg-[#04060a]/96 backdrop-blur-[24px] border border-white/10 shadow-2xl">
      <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
        <h2 className="text-lg font-bold text-white">تنظیمات ARX</h2>
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-full flex items-center justify-center bg-white/5 text-white/60 hover:bg-white/10 hover:text-white transition-colors"
        >
          <span className="text-sm">✕</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {children}
      </div>

      <div className="p-6 border-t border-white/10">
        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl border border-white/20 text-white/70 hover:bg-white/10 hover:text-white transition-colors text-sm font-medium"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
}
