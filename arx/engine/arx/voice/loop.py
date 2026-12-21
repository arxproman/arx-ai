"""Full-duplex Persian voice loop (ported from the arx-twin legacy scripts).

Pipeline: arecord (16k mono) -> webrtcvad segments -> faster_whisper (fa)
-> orchestrator.handle_message (routing + tools + local fallback charkhe)
-> piper fa voice -> pw-play, with speech barge-in during playback.

No PortAudio/sounddevice dependency: capture uses ``arecord`` and playback
uses ``pw-play``/``aplay``. webrtcvad is used when importable, otherwise an
energy-based VAD (pure numpy) keeps the loop working.
"""

import logging
import os
import subprocess
import threading
import time

import numpy as np

try:
    from .. import config as _config
except ImportError:  # flat import fallback
    import arx.config as _config

from .stt import STT
from .tts import synthesize

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000
FRAME_MS = 30
FRAME_BYTES = int(SAMPLE_RATE * FRAME_MS / 1000 * 2)  # int16 mono

SPEECH_START_FRAMES = 3       # ~90ms of speech opens a segment
TRAIL_SILENCE_FRAMES = 30    # ~900ms of trailing silence closes it
MAX_SPEECH_FRAMES = 300       # ~9s hard cap per utterance
BARGEIN_FRAMES = 10          # ~300ms of speech interrupts playback

YES_WORDS = ("بله", "آره", "اره", "تایید", "اوکی", "ok", "yes", "approve", "اجازه")
NO_WORDS = ("نه", "نچ", "لغو", "cancel", "no", "deny", "رد")


def _vad_factory():
    """Return is_speech(frame_bytes) with webrtcvad, else energy fallback."""
    try:
        import webrtcvad

        vad = webrtcvad.Vad(2)

        def wr(frame: bytes) -> bool:
            if len(frame) != FRAME_BYTES:
                return False
            try:
                return vad.is_speech(frame, SAMPLE_RATE)
            except Exception:
                return False

        return wr, "webrtcvad"
    except Exception:
        pass

    floor = {"energy": 300.0}

    def energy(frame: bytes) -> bool:
        arr = np.frombuffer(frame, dtype=np.int16)
        if arr.size == 0:
            return False
        rms = float(np.sqrt(np.mean(arr.astype(np.float32) ** 2)))
        # adaptive noise floor, latched from quiet frames
        if rms < floor["energy"] * 0.5:
            floor["energy"] = 0.9 * floor["energy"] + 0.1 * max(rms, 50.0)
        return rms > floor["energy"] * 2.2

    return energy, "energy"


class VoiceLoop:
    """Single instance; started/stopped through the web API."""

    def __init__(self, orchestrator):
        self.orch = orchestrator
        self._thread = None
        self._stop = threading.Event()
        self._proc = None
        self._player = None
        self._lock = threading.Lock()
        self.status = {
            "running": False,
            "state": "idle",
            "vad": None,
            "device": None,
            "wake_words": None,
            "wake_required": None,
            "utterances": 0,
            "last_transcript": None,
            "last_reply": None,
            "interrupted": 0,
            "errors": [],
        }

    # ------------------------------------------------------------------
    def _status_update(self, **kw):
        with self._lock:
            self.status.update(kw)

    def _error(self, text: str):
        logger.warning("voice loop: %s", text)
        with self._lock:
            self.status["errors"] = (self.status["errors"] + [text])[-10:]

    # ------------------------------------------------------------------
    def start(self) -> dict:
        if self._thread and self._thread.is_alive():
            return {"ok": True, "already_running": True}
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, daemon=True, name="arx-voice-loop")
        self._thread.start()
        return {"ok": True}

    def stop(self) -> dict:
        self._stop.set()
        self._kill_capture()
        self._stop_player()
        if self._thread:
            self._thread.join(timeout=5)
        self._status_update(running=False, state="idle")
        return {"ok": True}

    def _kill_capture(self):
        proc = self._proc
        self._proc = None
        if proc and proc.poll() is None:
            try:
                proc.kill()
            except Exception:
                pass

    def _stop_player(self):
        player = self._player
        self._player = None
        if player and player.poll() is None:
            try:
                player.terminate()
            except Exception:
                pass

    # ------------------------------------------------------------------
    def _run(self):
        device = os.environ.get("JARVIS_ARECORD_DEV", getattr(_config, "VOICE_ARECORD_DEV", "default"))
        is_speech, vad_name = _vad_factory()
        wake_words = getattr(_config, "VOICE_WAKE_WORDS", ["رایان", "ارکس", "arx"])
        wake_required = bool(getattr(_config, "VOICE_WAKE_REQUIRED", True))
        self._status_update(
            running=True, state="listening", vad=vad_name, device=device,
            wake_words=wake_words, wake_required=wake_required,
        )
        logger.info("voice loop started (vad=%s device=%s)", vad_name, device)
        try:
            while not self._stop.is_set():
                cmd = ["arecord", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(SAMPLE_RATE), "-c", "1"]
                if device and device != "default":
                    cmd += ["-D", device]
                try:
                    self._proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                except FileNotFoundError:
                    self._error("arecord not installed")
                    time.sleep(2)
                    continue
                try:
                    self._capture_loop(self._proc.stdout, is_speech, wake_words, wake_required)
                except Exception as exc:
                    self._error(f"capture loop: {exc}")
                finally:
                    self._kill_capture()
        finally:
            self._status_update(running=False, state="idle")
            logger.info("voice loop stopped")

    def _capture_loop(self, stdout, is_speech, wake_words, wake_required):
        while not self._stop.is_set():
            frame = stdout.read(FRAME_BYTES)
            if not frame or len(frame) < FRAME_BYTES:
                if self._proc and self._proc.poll() is not None:
                    self._error("arecord exited (device busy or missing)")
                    time.sleep(1)
                    return
                continue
            if not is_speech(frame):
                continue
            # speech opening: collect the segment
            frames = [frame]
            speech_run = 1
            trail = 0
            self._status_update(state="listening")
            while not self._stop.is_set() and len(frames) < MAX_SPEECH_FRAMES:
                nxt = stdout.read(FRAME_BYTES)
                if not nxt or len(nxt) < FRAME_BYTES:
                    break
                frames.append(nxt)
                if is_speech(nxt):
                    speech_run += 1
                    trail = 0
                elif speech_run >= SPEECH_START_FRAMES:
                    trail += 1
                    if trail >= TRAIL_SILENCE_FRAMES:
                        break
            if speech_run < SPEECH_START_FRAMES:
                continue
            audio = np.concatenate([np.frombuffer(f, dtype=np.int16) for f in frames]).astype(np.float32) / 32768.0
            self._handle_utterance(audio, wake_words, wake_required)
            self._status_update(state="listening")

    # ------------------------------------------------------------------
    def _handle_utterance(self, audio, wake_words, wake_required):
        self._status_update(state="transcribing")
        text = ""
        try:
            stt = STT()
            text = (stt.transcribe(audio, language=getattr(_config, "WHISPER_LANG", "fa")) or "").strip()
        except Exception as exc:
            self._error(f"stt: {exc}")
        if not text:
            return
        with self._lock:
            self.status["last_transcript"] = text
            self.status["utterances"] += 1
        logger.info("voice loop heard: %s", text)
        low = text.lower()

        # pending confirmation -> yes/no by voice
        pending = getattr(self.orch, "pending", None)
        if pending:
            confirm_id = next(iter(pending))
            if any(w in low for w in YES_WORDS):
                result = self.orch.confirm(confirm_id, True)
                self._speak("اجازه داده شد؛ اجرا میکنم.")
                return
            if any(w in low for w in NO_WORDS):
                self.orch.confirm(confirm_id, False)
                self._speak("باشه، انجامش ندادم.")
                return

        if wake_required and not any(w in low for w in [w.lower() for w in wake_words]):
            logger.info("voice loop: no wake word in %r, ignored", text)
            return

        self._status_update(state="thinking")
        try:
            result = self.orch.handle_message(text)
        except Exception as exc:
            self._error(f"orchestrator: {exc}")
            self._speak("پردازش با خطا مواجه شد.")
            return
        reply = ""
        if isinstance(result, dict):
            reply = str(result.get("text") or "")
            if result.get("type") == "confirm":
                reply = result.get("question") or "اجازه میخواهم."
        with self._lock:
            self.status["last_reply"] = reply[:400]
        if reply:
            self._speak(reply)

    # ------------------------------------------------------------------
    def _speak(self, text: str):
        if not text:
            return
        self._status_update(state="speaking")
        try:
            wav = synthesize(text)
        except Exception as exc:
            self._error(f"tts: {exc}")
            return
        if not wav:
            return
        player_bin = "pw-play"
        args = [player_bin, wav]
        try:
            self._player = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except FileNotFoundError:
            try:
                self._player = subprocess.Popen(["aplay", "-q", wav],
                                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except FileNotFoundError:
                self._error("no audio player (pw-play/aplay)")
                return
        # barge-in watch: speech during playback stops it
        watched = 0
        while self._player and self._player.poll() is None:
            if self._stop.is_set():
                self._stop_player()
                break
            proc = self._proc
            if proc and proc.stdout:
                try:
                    frame = proc.stdout.read(FRAME_BYTES)
                except Exception:
                    frame = None
                if frame and len(frame) == FRAME_BYTES:
                    watched += 1
                    if watched >= BARGEIN_FRAMES:
                        is_speech, _ = _vad_factory()
                        if is_speech(frame):
                            self._stop_player()
                            with self._lock:
                                self.status["interrupted"] += 1
                            break
            time.sleep(0.03)
        self._player = None
        try:
            os.remove(wav)
        except OSError:
            pass
        self._status_update(state="listening")


_loop = None


def get_loop(orchestrator) -> VoiceLoop:
    global _loop
    if _loop is None:
        _loop = VoiceLoop(orchestrator)
    else:
        _loop.orch = orchestrator
    return _loop
