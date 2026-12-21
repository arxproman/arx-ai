'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'error';

/**
 * One shared camera stream for the whole shell. Both the camera stage and the
 * gesture blackboard consume the same MediaStream, so we never fight over the
 * device or prompt the user twice.
 */
export function useCamera(autoStart = true) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>('idle');
  const startingRef = useRef(false);
  const current = useRef<MediaStream | null>(null);
  const generation = useRef(0);

  const stop = useCallback(() => {
    ++generation.current;
    startingRef.current = false;
    current.current?.getTracks().forEach(t => t.stop());
    current.current = null;
    setStream(null);
    setStatus('idle');
  }, []);

  const start = useCallback(async () => {
    if (startingRef.current || current.current?.getVideoTracks().some(t => t.readyState === 'live')) return;
    const id = ++generation.current;
    startingRef.current = true;
    setStatus('requesting');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
        // Microphone is requested separately by the voice layer. Requesting it
        // here would make the whole camera fail when only the mic is denied.
        audio: false,
      });
      if (id !== generation.current) { media.getTracks().forEach(t => t.stop()); return; }
      current.current = media;
      media.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (current.current === media) {current.current = null; setStream(null); setStatus('error');}
      });
      setStream(media);
      setStatus('active');
    } catch (err) {
      if (id !== generation.current) return;
      const name = (err as DOMException)?.name;
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error');
    } finally {
      if (id === generation.current) startingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!autoStart) return;
    void start();
    return stop;
  }, [autoStart, start, stop]);

  return { stream, status, start, stop };
}
