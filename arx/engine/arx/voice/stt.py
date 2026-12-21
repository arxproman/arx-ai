"""Speech-to-text using faster_whisper (lazy model load)."""

class STT:
    """Thin wrapper around faster_whisper's ``WhisperModel``.

    The model is loaded lazily (on first use) with
    ``WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")``.
    """

    def __init__(self, model_id=None):
        self._model = None
        self._model_id = model_id

    # -- model loading ------------------------------------------------------

    def _default_model_id(self):
        """Resolve the configured whisper model id."""
        try:
            from arx.config import WHISPER_MODEL

            return WHISPER_MODEL
        except Exception:
            pass
        try:
            import arx.config as config_module

            return getattr(config_module, "WHISPER_MODEL", None)
        except Exception:
            pass
        try:
            from arx import config as config_module

            return getattr(config_module, "WHISPER_MODEL", None)
        except Exception:
            pass
        return "tiny"

    def _load_model(self):
        if self._model is not None:
            return self._model
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise RuntimeError("faster_whisper not available") from exc
        model_id = self._model_id or self._default_model_id()
        self._model = WhisperModel(
            model_id, device="cpu", compute_type="int8"
        )
        return self._model

    # -- transcription ------------------------------------------------------

    def transcribe(self, audio, language=None):
        """Transcribe ``audio`` (numpy float32, 1-D) and return the text."""
        import numpy as np

        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        model = self._load_model()
        try:
            if language:
                result = model.transcribe(audio, language=language)
            else:
                result = model.transcribe(audio)
        except AttributeError:
            result = model(audio)
        # faster_whisper >= 1.x: model.transcribe() -> (segments, info)
        if isinstance(result, (tuple, list)):
            texts = []
            segments = result[0] if len(result) > 0 else None
            if segments is not None:
                for segment in segments:
                    text = getattr(segment, "text", None)
                    if text:
                        texts.append(text)
            return " ".join(texts) if texts else ""
        if isinstance(result, dict):
            return result.get("text") or ""
        if hasattr(result, "text"):
            return result.text or ""
        return str(result)

    # -- microphone capture -------------------------------------------------

    def listen(self, callback=None, timeout=None):
        """Capture audio from the microphone until audio is available.

        Uses ``sounddevice.InputStream``; when audio arrives the user
        ``callback`` is invoked (once per chunk and once with the
        concatenated capture).  Raises ``RuntimeError`` when
        ``sounddevice`` is not installed.
        """
        try:
            import sounddevice as sd
        except ImportError as exc:
            raise RuntimeError("sounddevice not available; STT disabled") from exc

        import time

        import numpy as np

        recorded = {"chunks": []}

        def _on_audio(indata, frames, time_info, status):
            arr = np.asarray(indata, dtype=np.float32).reshape(-1)
            if arr.size > 0:
                recorded["chunks"].append(arr)
                if callback is not None:
                    callback(arr)

        stream = sd.InputStream(
            channels=1,
            samplerate=16000,
            dtype="float32",
            callback=_on_audio,
        )
        stream.start()
        try:
            deadline = time.monotonic() + timeout if timeout is not None else None
            while not recorded["chunks"]:
                if deadline is not None and time.monotonic() > deadline:
                    break
                time.sleep(0.05)
            if recorded["chunks"] and callback is not None:
                callback(np.concatenate(recorded["chunks"]))
        finally:
            try:
                stream.stop()
            except Exception:
                pass
            try:
                stream.close()
            except Exception:
                pass
