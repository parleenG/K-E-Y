import io
import os
import secrets
from threading import Semaphore

import numpy as np
import soundfile as sf
import torch
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from omnivoice import OmniVoice

TOKEN = os.environ.get("OMNIVOICE_SERVICE_TOKEN", "")
DEVICE = os.environ.get("OMNIVOICE_DEVICE", "cuda:0" if torch.cuda.is_available() else "cpu")
DTYPE = torch.float16 if DEVICE.startswith("cuda") else torch.float32
MODEL_ID = os.environ.get("OMNIVOICE_MODEL", "k2-fsa/OmniVoice")
if not TOKEN:
    raise RuntimeError("OMNIVOICE_SERVICE_TOKEN must be configured")

model = OmniVoice.from_pretrained(MODEL_ID, device_map=DEVICE, dtype=DTYPE)
generation_slots = Semaphore(max(1, int(os.environ.get("OMNIVOICE_CONCURRENCY", "1"))))
app = FastAPI(title="KEY OmniVoice speech service", docs_url=None, redoc_url=None)

class SpeechRequest(BaseModel):
    input: str = Field(min_length=1, max_length=12000)
    model: str | None = None
    response_format: str = "wav"

@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_ID, "device": DEVICE}

@app.post("/v1/audio/speech")
def speech(payload: SpeechRequest, authorization: str | None = Header(default=None)):
    supplied = authorization.removeprefix("Bearer ").strip() if authorization else ""
    if not secrets.compare_digest(supplied, TOKEN):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if payload.response_format != "wav":
        raise HTTPException(status_code=400, detail="Only WAV output is supported")
    if not generation_slots.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="Speech service is busy")
    try:
        waves = model.generate(text=payload.input)
        if not waves:
            raise HTTPException(status_code=502, detail="No speech was generated")
        audio = np.asarray(waves[0], dtype=np.float32)
        if audio.ndim != 1 or audio.size == 0 or audio.size > 24_000 * 180:
            raise HTTPException(status_code=502, detail="Invalid generated audio")
        buffer = io.BytesIO()
        sf.write(buffer, audio, 24000, format="WAV", subtype="PCM_16")
        return Response(buffer.getvalue(), media_type="audio/wav", headers={"Cache-Control": "no-store"})
    finally:
        generation_slots.release()
