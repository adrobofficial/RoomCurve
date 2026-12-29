#!/usr/bin/env python3
"""RoomCurve USB Toslink DAC input bridge (CM6206/CM106-class and other IEC958 cards).

Captures IEC 61937 AC-3 or stereo PCM from an ALSA input, decodes or maps it to
8-channel 48 kHz float PCM, and publishes it to RoomCurve's PipeWire/Pulse sink.
RoomCurve owns CamillaDSP and room correction; this script never talks to
CamillaDSP or replaces its configuration.
"""
import logging
import os
import re
import signal
import subprocess
import sys
import threading
import time
from typing import Optional

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("roomcurve-spdif")

CAPTURE_DEV = os.getenv("CAPTURE_DEV", "auto").strip()
USB_IDS = [
    item.strip().lower()
    for item in os.getenv("SPDIF_USB_IDS", "0d8c:0102").split(",")
    if item.strip()
]
SINK = os.getenv("SPDIF_SINK", os.getenv("PULSE_SINK", "roomcurve"))
SAMPLE_RATE = int(os.getenv("SPDIF_SAMPLE_RATE", "48000"))
CHUNK_FRAMES = int(os.getenv("SPDIF_CHUNK_FRAMES", "512"))
DEBOUNCE_CHUNKS = int(os.getenv("SPDIF_DEBOUNCE_CHUNKS", "16"))
CAPTURE_PERIOD_US = int(os.getenv("SPDIF_CAPTURE_PERIOD_US", "10000"))
CAPTURE_BUFFER_US = int(os.getenv("SPDIF_CAPTURE_BUFFER_US", "200000"))
PULSE_BUFFER_MS = int(os.getenv("SPDIF_PULSE_BUFFER_MS", "30"))
BYTES_PER_FRAME = 4  # 2 channels * 16-bit (2 bytes)
CHUNK_BYTES = CHUNK_FRAMES * BYTES_PER_FRAME

# IEC 61937 sync word Pa (0xF872) + Pb (0x4E1F) in little-endian S16_LE bytes.
IEC61937_SYNC_LE = b"\x72\xf8\x1f\x4e"
# Longest distance between two bursts: 6144 frames (E-AC-3); AC-3 uses 1536.
SYNC_GAP_BYTES = 6144 * BYTES_PER_FRAME

# RoomCurve's virtual sink is 8 channels in WAV/Pulse order:
# FL FR FC LFE BL BR SL SR. AC-3 5.1 is placed in FL FR FC LFE and the side
# channels (SL/SR), leaving the rear pair silent so RoomCurve can fill or
# process it according to the selected speaker layout. Stereo uses FL/FR only.
PAN_5_1_TO_7_1 = "pan=7.1|FL=FL|FR=FR|FC=FC|LFE=LFE|BL=0*FL|BR=0*FL|SL=SL|SR=SR"
PAN_STEREO_TO_7_1 = "pan=7.1|FL=FL|FR=FR|FC=0*FL|LFE=0*FL|BL=0*FL|BR=0*FL|SL=0*FL|SR=0*FL"

CAPTURE_RETRY_SECONDS = 1.0
DECODER_RETRY_SECONDS = 1.0
SINK_RETRY_SECONDS = 2.0
SINK_LOG_SECONDS = 30.0
CAPTURE_LOG_SECONDS = 30.0

# Mixer controls to try before capturing. Some USB Toslink DACs (e.g. CM6206/CM106) need
# an explicit IEC958 capture source; others expose a single switch or nothing.
DEFAULT_CAPTURE_CONTROLS = (
    ("PCM Capture Source", "IEC958 In"),
    ("IEC958 In", "on"),
    ("IEC958 Capture Switch", "on"),
    ("IEC958 Capture Source", "IEC958 In"),
)


def parse_capture_controls(text: str):
    out = []
    for part in (text or "").split(";"):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k, v = k.strip(), v.strip()
        if k and v:
            out.append((k, v))
    return out


CAPTURE_CONTROLS = parse_capture_controls(os.getenv("SPDIF_CAPTURE_CONTROLS", "")) or list(DEFAULT_CAPTURE_CONTROLS)


def detect_mode(chunk: bytes) -> str:
    return "ac3" if IEC61937_SYNC_LE in chunk else "pcm"


class ModeDetector:
    """Tell IEC 61937 AC-3/E-AC-3 bursts from raw stereo PCM across chunks.

    Chunks are fixed-size raw S16_LE stereo blocks. A sync word may straddle a
    chunk boundary, and an AC-3 burst arrives only every 1536 frames (E-AC-3 can
    be spaced up to 6144 frames), so some chunks contain no sync word at all.
    Two sync words within SYNC_GAP_BYTES therefore mean coded audio; one lone
    sync word is treated as chance. After a quiet gap longer than the debounce
    window the detector returns to PCM. While a burst might be starting (or
    before enough bytes have arrived at service startup), `hold` tells the
    caller to mute the chunk instead of playing compressed data as noise.
    """

    def __init__(self) -> None:
        self.mode = "pcm"
        self._tail = b""  # last bytes of the previous chunk, for split sync words
        self._pos = 0  # absolute byte offset of the next chunk
        self._last_sync: Optional[int] = None

    def feed(self, chunk: bytes):
        """Return (mode, hold); hold means wait before playing this PCM chunk."""
        data = self._tail + chunk
        base = self._pos - len(self._tail)  # absolute position of data[0]
        i = data.find(IEC61937_SYNC_LE)
        while i >= 0:
            at = base + i
            # Two sync words close together mean a compressed stream.
            if self._last_sync is not None and at - self._last_sync <= SYNC_GAP_BYTES:
                self.mode = "ac3"
            self._last_sync = at
            i = data.find(IEC61937_SYNC_LE, i + 1)
        self._pos += len(chunk)
        self._tail = data[-(len(IEC61937_SYNC_LE) - 1):]
        quiet = None if self._last_sync is None else self._pos - self._last_sync
        # Fall back after a quiet gap; the debounce keeps the previous PCM/AC-3
        # transition timing independent of CHUNK_FRAMES.
        if self.mode == "ac3" and quiet > max(SYNC_GAP_BYTES, DEBOUNCE_CHUNKS * CHUNK_BYTES):
            self.mode = "pcm"
        # Service startup may land in the middle of a burst, before any sync
        # word: stay silent for up to one SYNC_GAP_BYTES window (128 ms) until
        # a possible sync word has had time to arrive.
        waited = self._pos if quiet is None else quiet
        hold = self.mode == "pcm" and waited <= SYNC_GAP_BYTES
        return self.mode, hold


def _usb_id_for_card(card_device: str) -> Optional[str]:
    """Return the USB vid:pid of an ALSA card, or None for non-USB cards."""
    path = os.path.realpath(card_device)
    while path and path != os.path.dirname(path):
        vid_path = os.path.join(path, "idVendor")
        pid_path = os.path.join(path, "idProduct")
        try:
            with open(vid_path, encoding="utf-8") as f:
                vid = f.read().strip().lower()
            with open(pid_path, encoding="utf-8") as f:
                pid = f.read().strip().lower()
            if vid and pid:
                return f"{vid}:{pid}"
        except OSError:
            pass
        path = os.path.dirname(path)
    return None


def detect_capture_device(usb_ids=None, sound_root: str = "/sys/class/sound") -> Optional[str]:
    """Find the ALSA capture card matching one of the configured USB IDs."""
    wanted = {item.strip().lower() for item in (USB_IDS if usb_ids is None else usb_ids) if item.strip()}
    if not wanted:
        return None
    try:
        entries = os.listdir(sound_root)
    except OSError:
        return None

    capture_devices: dict = {}
    for name in entries:
        match = re.fullmatch(r"pcmC(\d+)D(\d+)c", name)
        if match:
            card_no = int(match.group(1))
            dev_no = int(match.group(2))
            capture_devices.setdefault(card_no, []).append(dev_no)

    for card_no in sorted(capture_devices):
        card_dir = os.path.join(sound_root, f"card{card_no}")
        try:
            with open(os.path.join(card_dir, "id"), encoding="utf-8") as f:
                card_id = f.read().strip()
        except OSError:
            continue
        if not card_id:
            continue
        usb_id = _usb_id_for_card(os.path.join(card_dir, "device"))
        if usb_id in wanted:
            dev_no = min(capture_devices[card_no])
            return f"hw:CARD={card_id},DEV={dev_no}"
    return None


def resolve_capture_device(
    configured: Optional[str] = None,
    usb_ids=None,
    sound_root: str = "/sys/class/sound",
) -> Optional[str]:
    """Return the explicit CAPTURE_DEV, or auto-detect the configured USB card."""
    value = (CAPTURE_DEV if configured is None else configured).strip()
    if value and value.lower() != "auto":
        return value
    return detect_capture_device(usb_ids, sound_root)


def select_iec958_input(device: str = "") -> None:
    """Select the card's S/PDIF capture input before recording.

    Some USB Toslink DACs (CM6206/CM106-class) default the capture source to the analog microphone, so
    capturing without selecting IEC958 In silently records room/mic audio.
    Other S/PDIF cards may use another control name or none: override
    SPDIF_CAPTURE_CONTROLS (name=value;name=value) and ignore mixer errors.
    """
    device = device or CAPTURE_DEV
    m = re.search(r"CARD=([^,]+)", device)
    if m:
        card = m.group(1)
    else:
        n = re.match(r"^(?:hw|plughw|iec958|default):(\d+)(?:,|$)", device)
        if not n:
            return
        card = n.group(1)
    for control, value in CAPTURE_CONTROLS:
        try:
            subprocess.run(
                ["amixer", "-c", card, "sset", control, value],
                capture_output=True, text=True, timeout=3,
            )
        except Exception as exc:
            log.debug("amixer %s=%s failed: %s", control, value, exc)


def sink_available() -> bool:
    """Return True when RoomCurve has created its virtual output sink."""
    try:
        result = subprocess.run(
            ["pactl", "list", "short", "sinks"],
            capture_output=True, text=True, timeout=2,
        )
    except Exception:
        return False
    if result.returncode != 0:
        return False
    for line in result.stdout.splitlines():
        cols = line.split("\t")
        if len(cols) > 1 and cols[1] == SINK:
            return True
    return False


def decoder_command(mode: str) -> list:
    base = ["ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "warning"]
    if mode == "ac3":
        # ffmpeg's default probe/analyze window would buffer ~5 s of input
        # before emitting the first AC-3 frame; keep only what the spdif
        # demuxer needs so audio stays in sync with the picture.
        source = [
            "-fflags", "nobuffer", "-flags", "low_delay",
            "-probesize", "32", "-analyzeduration", "0",
            "-f", "spdif", "-i", "pipe:0",
        ]
        pan = PAN_5_1_TO_7_1
    else:
        source = [
            "-fflags", "nobuffer", "-flags", "low_delay",
            "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", "2", "-i", "pipe:0",
        ]
        pan = PAN_STEREO_TO_7_1
    output = [
        "-af", pan,
        "-ar", str(SAMPLE_RATE),
        "-ac", "8",
        "-channel_layout", "7.1",
        "-c:a", "pcm_f32le",
        "-f", "pulse",
        "-buffer_duration", str(PULSE_BUFFER_MS),
        "-device", SINK,
        "-stream_name", "RoomCurve S/PDIF",
        "RoomCurve S/PDIF",
    ]
    return base + source + output


def _log_stderr(proc: subprocess.Popen, mode: str) -> None:
    if proc.stderr is None:
        return
    try:
        for raw in iter(proc.stderr.readline, b""):
            line = raw.decode("utf-8", "replace").strip()
            if line:
                log.warning("ffmpeg %s: %s", mode.upper(), line[-400:])
    except Exception:
        pass


def start_decoder(mode: str) -> subprocess.Popen:
    log.info("Starting ffmpeg in %s mode -> PipeWire/Pulse sink %s", mode.upper(), SINK)
    proc = subprocess.Popen(
        decoder_command(mode),
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    threading.Thread(target=_log_stderr, args=(proc, mode), daemon=True).start()
    return proc


def stop_process(proc: Optional[subprocess.Popen]) -> None:
    if proc is None:
        return
    try:
        if proc.stdin:
            proc.stdin.close()
    except Exception:
        pass
    if proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=1.5)
        except Exception:
            try:
                proc.kill()
                proc.wait(timeout=1.5)
            except Exception:
                pass


def capture_command(device: str) -> list:
    return [
        "arecord", "-q",
        "-D", device,
        "-f", "S16_LE",
        "-r", str(SAMPLE_RATE),
        "-c", "2",
        "-F", str(CAPTURE_PERIOD_US),
        "-B", str(CAPTURE_BUFFER_US),
        "-t", "raw",
    ]


def main() -> int:
    running = True

    def handle_sig(_signum, _frame):
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, handle_sig)
    signal.signal(signal.SIGINT, handle_sig)

    # Keep both decoders warm: spawning ffmpeg takes ~0.6 s on a small board,
    # which is enough to make AC-3 start late and pause/play feel sluggish.
    decoders: dict = {"pcm": None, "ac3": None}
    decoder_retry_at = {"pcm": 0.0, "ac3": 0.0}
    next_sink_check = 0.0
    next_sink_log = 0.0
    next_capture_at = 0.0
    next_capture_log = 0.0
    capture_proc: Optional[subprocess.Popen] = None
    capture_dev: Optional[str] = None
    selected_dev: Optional[str] = None
    capture_announced = False
    current_mode: Optional[str] = None
    detector = ModeDetector()

    def stop_decoders() -> None:
        for mode in ("pcm", "ac3"):
            if decoders[mode] is not None:
                stop_process(decoders[mode])
                decoders[mode] = None
            decoder_retry_at[mode] = 0.0

    try:
        while running:
            if capture_proc is None:
                now = time.monotonic()
                if now < next_capture_at:
                    time.sleep(min(0.2, next_capture_at - now))
                    continue
                capture_dev = resolve_capture_device()
                if not capture_dev:
                    selected_dev = None
                    if now >= next_capture_log:
                        log.warning(
                            "No S/PDIF capture card found for USB IDs %s; connect the adapter or set CAPTURE_DEV / "
                            "roomcurve_spdif_capture_device (waiting)",
                            ",".join(USB_IDS) or "(empty)",
                        )
                        next_capture_log = now + CAPTURE_LOG_SECONDS
                    next_capture_at = now + CAPTURE_RETRY_SECONDS
                    continue
                if capture_dev != selected_dev:
                    select_iec958_input(capture_dev)
                    selected_dev = capture_dev
                try:
                    capture_proc = subprocess.Popen(
                        capture_command(capture_dev),
                        stdout=subprocess.PIPE,
                        stderr=subprocess.DEVNULL,
                    )
                except OSError as exc:
                    log.warning("Could not start S/PDIF capture on %s: %s; retrying", capture_dev, exc)
                    capture_proc = None
                    next_capture_at = time.monotonic() + CAPTURE_RETRY_SECONDS
                    continue
                detector = ModeDetector()
                current_mode = None
                capture_announced = False

            if capture_proc.stdout is None:
                stop_process(capture_proc)
                capture_proc = None
                continue
            try:
                chunk = capture_proc.stdout.read(CHUNK_BYTES)
            except Exception as exc:
                log.warning("S/PDIF capture read failed: %s; retrying", exc)
                chunk = b""
            if not chunk or len(chunk) < CHUNK_BYTES:
                # USB S/PDIF cards report an I/O error while the source is
                # stopped or switching formats. Stay in this process: stop the
                # decoders, reset detection, and reopen capture when it returns.
                now = time.monotonic()
                if now >= next_capture_log:
                    log.warning(
                        "S/PDIF input stopped or unavailable on %s; waiting for signal",
                        capture_dev or "capture device",
                    )
                    next_capture_log = now + CAPTURE_LOG_SECONDS
                try:
                    if capture_proc.stdout:
                        capture_proc.stdout.close()
                except Exception:
                    pass
                stop_process(capture_proc)
                capture_proc = None
                stop_decoders()
                detector = ModeDetector()
                current_mode = None
                capture_announced = False
                next_capture_at = now + CAPTURE_RETRY_SECONDS
                next_sink_check = 0.0
                continue

            if not capture_announced:
                log.info("Capturing S/PDIF input %s at %d Hz", capture_dev, SAMPLE_RATE)
                capture_announced = True
                next_capture_log = 0.0

            detected, hold = detector.feed(chunk)
            if hold:
                # Coded data may have just started: never play it as music.
                chunk = bytes(CHUNK_BYTES)
            if detected != current_mode:
                if current_mode is None:
                    log.info("Detected %s input", detected.upper())
                else:
                    log.info("Input mode changed: %s -> %s", current_mode.upper(), detected.upper())
                current_mode = detected

            for mode in ("pcm", "ac3"):
                proc = decoders[mode]
                if proc is not None and proc.poll() is not None:
                    log.warning("ffmpeg %s exited with code %s; will retry", mode.upper(), proc.returncode)
                    stop_process(proc)
                    decoders[mode] = None
                    decoder_retry_at[mode] = time.monotonic() + DECODER_RETRY_SECONDS

            now = time.monotonic()
            need_start = [m for m in ("pcm", "ac3") if decoders[m] is None and now >= decoder_retry_at[m]]
            if need_start and now >= next_sink_check:
                if sink_available():
                    # Start the active mode first, then warm the other one.
                    for mode in sorted(need_start, key=lambda m: m != current_mode):
                        decoders[mode] = start_decoder(mode)
                else:
                    if now >= next_sink_log:
                        log.info("Waiting for RoomCurve sink %s; start correction in the web UI", SINK)
                        next_sink_log = now + SINK_LOG_SECONDS
                    next_sink_check = now + SINK_RETRY_SECONDS

            proc = decoders.get(current_mode)
            if proc is not None and proc.stdin:
                try:
                    proc.stdin.write(chunk)
                    proc.stdin.flush()
                except (BrokenPipeError, OSError) as exc:
                    log.warning("Writing to ffmpeg %s failed: %s; will retry", current_mode.upper(), exc)
                    stop_process(proc)
                    decoders[current_mode] = None
                    decoder_retry_at[current_mode] = time.monotonic() + DECODER_RETRY_SECONDS
    finally:
        stop_decoders()
        if capture_proc is not None:
            try:
                if capture_proc.stdout:
                    capture_proc.stdout.close()
            except Exception:
                pass
            stop_process(capture_proc)

    return 0


if __name__ == "__main__":
    sys.exit(main())
