'use client';

import { Mic, MicOff, AudioLines } from 'lucide-react';
import { motion } from 'framer-motion';

interface EngineLoopState {
  running: boolean;
  busy: boolean;
  onToggle: () => void;
}

interface VoiceCommandPanelProps {
  active: boolean;
  onToggle: () => void;
  listenText: string;
  level: number;
  engineLoop?: EngineLoopState;
}

export default function VoiceCommandPanel({ active, onToggle, listenText, level, engineLoop }: VoiceCommandPanelProps) {
  return (
    <motion.div
      style={{x:"-50%"}}
      initial={{ opacity: 0, scale: 0.9, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      className={`pointer-events-auto absolute bottom-44 sm:bottom-36 left-1/2 z-40 flex flex-col items-center gap-1 transition-opacity duration-300 ${
        active ? 'opacity-100' : 'opacity-80'
      }`}
    >
      <div className="hidden sm:flex items-end justify-center gap-[3px] h-6" aria-hidden>
        {Array.from({ length: 18 }).map((_, i) => {
          const h = active
            ? 4 + Math.abs(Math.sin(i * 0.9 + Date.now() / 220)) * (6 + level * 26)
            : 3 + (i % 4) * 2;
          return (
            <motion.span
              key={i}
              className="w-[3px] rounded-full bg-arx-accent"
              animate={{ height: h }}
              transition={{ duration: 0.18 }}
              style={{ boxShadow: '0 0 8px rgba(79,209,197,.5)', opacity: active ? 1 : 0.4 }}
            />
          );
        })}
      </div>

      <button
        onClick={onToggle}
        title={active ? 'توقف شنوندگی' : 'آغاز دستور صوتی'}
        className={`relative flex h-14 w-14 items-center justify-center rounded-full border-2 transition-all duration-300 ${
          active
            ? 'border-arx-warn/60 bg-arx-warn/20 text-arx-warn shadow-[0_0_30px_rgba(255,107,107,.35)] animate-ring'
            : 'border-arx-line/60 bg-arx-panel/70 text-arx-muted hover:border-arx-accent2/60 hover:text-arx-accent2'
        }`}
      >
        {active && (
          <motion.span
            className="absolute inset-0 rounded-full border-2 border-arx-warn/40"
            animate={{ scale: [1, 1.35, 1], opacity: [0.8, 0, 0.8] }}
            transition={{ duration: 1.8, repeat: Infinity }}
          />
        )}
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-arx-warn/90 text-white shadow-[0_0_18px_rgba(255,107,107,.5)]">
          {active ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </span>
      </button>

      <div className="max-w-[280px] text-center">
        {active && <AudioLines className="mx-auto mb-1 h-3 w-3 text-arx-accent" />}
        <div className="text-xs font-medium text-arx-text">{active ? listenText : 'بزنید و بگویید «ARX…»'}</div>
        <div className="hidden md:block mt-0.5 text-[10px] text-arx-muted">
          {active ? 'دستور: دوربین · تخته سیاه · X-Ray · پاک · کره' : 'دستور صوتی'}
        </div>
      </div>

      {engineLoop && (
        <button
          onClick={engineLoop.onToggle}
          disabled={engineLoop.busy}
          title="حلقهٔ صوتی موتور (whisper محلی + صدای فارسی + مسیریابی مدل)"
          className={`mt-1 rounded-full border px-3 py-1 text-[10px] transition-all ${
            engineLoop.running
              ? 'border-arx-accent/70 bg-arx-accent/15 text-arx-accent shadow-[0_0_16px_rgba(79,209,197,.35)]'
              : 'border-arx-line/60 bg-arx-panel/70 text-arx-muted hover:border-arx-accent2/60 hover:text-arx-accent2'
          } ${engineLoop.busy ? 'opacity-50' : ''}`}
        >
          {engineLoop.busy
            ? '…'
            : engineLoop.running
              ? 'حلقهٔ موتور روشن — بگو «رایان…»'
              : 'حلقهٔ موتور: خاموش'}
        </button>
      )}
    </motion.div>
  );
}
