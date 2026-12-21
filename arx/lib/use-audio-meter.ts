'use client';

import { useEffect, useRef, useState } from 'react';

export type AudioLevels = { level: number; pitch: number };

/** Real mic energy (RMS) + a lightweight autocorrelation pitch estimate. */
export function useAudioMeter(stream: MediaStream | null): AudioLevels {
  const [levels, setLevels] = useState<AudioLevels>({ level: 0, pitch: 0 });
  const levelRef = useRef(0);

  useEffect(() => {
    if (!stream || !stream.getAudioTracks().length) {
      setLevels({ level: 0, pitch: 0 });
      return;
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    const audioCtx: AudioContext = ctx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser);

    const time = new Float32Array(analyser.fftSize);
    let raf = 0;
    let frame = 0;

    const estimatePitch = (buf: Float32Array, sampleRate: number): number => {
      // autocorrelation over a 40..400 Hz window, downsampled for speed
      const size = buf.length;
      const minLag = Math.floor(sampleRate / 400);
      const maxLag = Math.floor(sampleRate / 70);
      let bestLag = -1;
      let bestCorr = 0;
      for (let lag = minLag; lag <= maxLag; lag += 2) {
        let corr = 0;
        for (let i = 0; i < size - lag; i += 4) corr += buf[i] * buf[i + lag];
        if (corr > bestCorr) {
          bestCorr = corr;
          bestLag = lag;
        }
      }
      if (bestLag < 0 || bestCorr < 0.002) return 0;
      return Math.round(sampleRate / bestLag);
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      analyser.getFloatTimeDomainData(time);
      let sum = 0;
      for (let i = 0; i < time.length; i++) sum += time[i] * time[i];
      const rms = Math.sqrt(sum / time.length);
      const next = Math.min(1, rms * 6);
      levelRef.current = levelRef.current * 0.7 + next * 0.3;

      frame++;
      if (frame % 6 === 0) {
        setLevels({
          level: levelRef.current,
          pitch: estimatePitch(time, audioCtx.sampleRate),
        });
      }
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      try {
        source.disconnect();
        analyser.disconnect();
        void audioCtx.close();
      } catch {
        /* already closed */
      }
    };
  }, [stream]);

  return levels;
}
