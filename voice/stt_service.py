import os
import secrets
import tempfile
from pathlib import Path
from threading import Semaphore

from fastapi import FastAPI, Header, HTTPException, Request
from faster_whisper import WhisperModel

TOKEN = os.environ.get("KEY_STT_SERVICE_TOKEN", "")
MODEL_NAME = os.environ.get("KEY_STT_MODEL", "small")
DEVICE = os.environ.get("KEY_STT_DEVICE", "cpu")
COMPUTE_TYPE = os.environ.get("KEY_STT_COMPUTE_TYPE", "int8" if DEVICE == "cpu" else "float16")
if not TOKEN:
    raise RuntimeError("KEY_STT_SERVICE_TOKEN must be configured")

model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE_TYPE)
slots = Semaphore(max(1, int(os.environ.get("KEY_STT_CONCURRENCY", "1"))))
app = FastAPI(title="KEY local speech transcription", docs_url=None, redoc_url=None)
MAX_AUDIO_BYTES = 15 * 1024 * 1024

@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME, "device": DEVICE, "compute_type": COMPUTE_TYPE}

@app.post("/transcribe")
async def transcribe(request: Request, authorization: str | None = Header(default=None)):
    supplied = authorization.removeprefix("Bearer ").strip() if authorization else ""
    if not secrets.compare_digest(supplied, TOKEN):
        raise HTTPException(status_code=401, detail="Unauthorized")
    content_type = request.headers.get("content-type", "").split(";")[0].lower()
    suffix = {"audio/webm": ".webm", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mp4": ".mp4", "audio/ogg": ".ogg"}.get(content_type)
    if not suffix:
        raise HTTPException(status_code=415, detail="Unsupported audio format")
    audio = await request.body()
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio must be between 1 byte and 15 MB")
    if not slots.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="Transcription service is busy")
    path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
            handle.write(audio)
            path = handle.name
        segments, info = model.transcribe(path, beam_size=5, vad_filter=True)
        text = " ".join(segment.text.strip() for segment in segments if segment.text.strip())
        return {"text": text[:20000], "language": info.language, "language_probability": info.language_probability, "model": MODEL_NAME}
    finally:
        if path and Path(path).exists():
            Path(path).unlink(missing_ok=True)
        slots.release()
