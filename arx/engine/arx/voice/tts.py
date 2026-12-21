"""Text-to-speech using piper (``synthesize``) and ``pw-play`` (``speak``)."""

import logging
import os
import subprocess
import tempfile

logger = logging.getLogger(__name__)


def _config_value(attr):
    """Read a constant from ``arx.config`` (module or object)."""
    try:
        import arx.config as config_module

        return getattr(config_module, attr, None)
    except Exception:
        pass
    try:
        from arx import config as config_module

        return getattr(config_module, attr, None)
    except Exception:
        pass
    return None


def _piper_exe():
    exe = os.environ.get("PIPER_EXE") or os.environ.get("JARVIS_PIPER_EXE")
    if not exe:
        exe = _config_value("PIPER_EXE")
    if not exe:
        raise RuntimeError("PIPER_EXE not available")
    return exe


def _piper_voice():
    voice = os.environ.get("PIPER_VOICE") or os.environ.get("JARVIS_PIPER_VOICE")
    if not voice:
        voice = _config_value("PIPER_VOICE")
    if not voice:
        raise RuntimeError("PIPER_VOICE not available")
    return voice


def _cleanup_temp(path):
    if not path:
        return
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        pass


def synthesize(text):
    """Synthesize ``text`` to a wav file.

    Runs ``PIPER_EXE --model PIPER_VOICE --output_file <tmp>`` with the
    text on stdin, and returns the path of the created wav file.
    Caller is responsible for deleting the returned file.
    """
    if not isinstance(text, str):
        text = str(text)

    exe = _piper_exe()
    voice = _piper_voice()

    fd, tmp_path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    # Remove the placeholder so piper can create the output file.
    try:
        os.unlink(tmp_path)
    except OSError:
        pass

    cmd = [exe, "--model", voice, "--output_file", tmp_path]
    try:
        try:
            proc = subprocess.run(
                cmd, input=text.encode("utf-8"), capture_output=True
            )
        except FileNotFoundError as exc:
            raise RuntimeError("piper executable not found: %s" % exe) from exc

        if proc.returncode != 0:
            stderr = proc.stderr or b""
            if isinstance(stderr, bytes):
                stderr = stderr.decode("utf-8", "replace")
            raise RuntimeError("piper failed: %s" % stderr)

        if not os.path.isfile(tmp_path):
            raise RuntimeError("piper did not create output file")

        return tmp_path
    except BaseException:
        # Never leak the temporary wav, whatever failed (including Ctrl-C).
        _cleanup_temp(tmp_path)
        raise


def speak(text):
    """Synthesize ``text`` and play the wav via ``pw-play``.

    Returns True on success, False if synthesis/playback is unavailable/failed.
    Logs a warning on failure and always cleans up the temporary wav file.
    """
    wav_path = None
    try:
        wav_path = synthesize(text)
        try:
            proc = subprocess.run(["pw-play", wav_path], capture_output=True)
        except FileNotFoundError:
            logger.warning(
                "speak: audio player 'pw-play' not found; install it or add it to PATH"
            )
            return False
        except Exception as exc:
            logger.warning("speak: playback failed: %s", exc)
            return False
        if proc.returncode != 0:
            logger.warning("speak: pw-play exited with code %s", proc.returncode)
            return False
        return True
    except Exception as exc:
        # Missing piper/config/synthesis errors are handled gracefully.
        logger.warning("speak: speech synthesis unavailable or failed: %s", exc)
        return False
    finally:
        # Runs after playback and on every failure path.
        _cleanup_temp(wav_path)
