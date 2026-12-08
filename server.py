#!/usr/bin/env python3
"""
server.py — Lightweight FastAPI bridge for the Brand AI-Readiness Audit frontend.

Serves the static HTML/CSS/JS frontend from ./frontend and exposes:
  - GET  /api/health
  - POST /api/audit          { "url": "https://example.com" }
  - GET  /api/audit/stream   ?url=https://example.com  (Server-Sent Events with live phases)

Run:
    python server.py
    python server.py --port 5050
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import socket
import sys
from pathlib import Path
from typing import Any, AsyncGenerator

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import uvicorn

_ROOT = Path(__file__).parent
_SCRIPTS = _ROOT / "skills" / "audit-orchestrator" / "scripts"
_FRONTEND = _ROOT / "frontend"

if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))

from audit_orchestrator import orchestrate  # type: ignore[import]

app = FastAPI(title="Brand AI-Readiness Audit API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class AuditRequest(BaseModel):
    url: str


def _compute_score(summary: dict[str, Any]) -> tuple[int, str]:
    """Compute canonical 0-100 AI Readiness Score and band from defect counts."""
    critical = int(summary.get("critical", 0) or 0)
    high = int(summary.get("high", 0) or 0)
    medium = int(summary.get("medium", 0) or 0)
    low = int(summary.get("low", 0) or 0)
    penalty = critical * 20 + high * 8 + medium * 3 + low * 1
    score = max(0, 100 - penalty)

    if score >= 80:
        band = "Excellent"
    elif score >= 60:
        band = "Good"
    elif score >= 40:
        band = "Fair"
    else:
        band = "Poor"
    return score, band


def _enrich_report(report: dict[str, Any]) -> dict[str, Any]:
    """Attach canonical score and band to the serialized audit report."""
    summary = report.get("summary", {})
    score, band = _compute_score(summary)
    report["ai_readiness_score"] = score
    report["score_band"] = band
    return report


def _phase_from_log(message: str) -> tuple[int, str] | None:
    """Map orchestrator log lines to plain-English frontend step indices (0..3)."""
    lower = message.lower()
    if "prefetching robots.txt" in lower or "prefetching homepage" in lower or "running crawl access" in lower:
        return 0, "Checking AI crawler rules and site access"
    if "rendering parity" in lower or "jsdom" in lower:
        return 1, "Reading your page the way an AI search tool sees it"
    if "cross-web corroboration" in lower:
        return 2, "Checking public brand recognition and freshness"
    if "on-site engagement" in lower or "audit completed" in lower:
        return 3, "Reviewing visitor experience and preparing your report"
    return None


class _QueueLogHandler(logging.Handler):
    """Forwards orchestrator phase updates into an asyncio.Queue for SSE."""

    def __init__(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[dict[str, Any] | None]) -> None:
        super().__init__()
        self._loop = loop
        self._queue = queue
        self._last_step = -1

    def emit(self, record: logging.LogRecord) -> None:
        mapped = _phase_from_log(record.getMessage())
        if mapped is None:
            return
        step, label = mapped
        if step > self._last_step:
            self._last_step = step
            self._loop.call_soon_threadsafe(
                self._queue.put_nowait,
                {"event": "phase", "step": step, "label": label},
            )


@app.get("/api/health")
async def health() -> dict[str, str]:
    """Health check endpoint."""
    return {"status": "ok", "version": "2.0.0"}


@app.post("/api/audit")
async def run_audit(payload: AuditRequest) -> dict[str, Any]:
    """Run the Brand AI-Readiness Audit on the submitted URL."""
    target = (payload.url or "").strip()
    if not target:
        raise HTTPException(status_code=400, detail="Please enter a website address.")

    try:
        report = await asyncio.wait_for(orchestrate(target), timeout=295)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail="The website check took longer than 5 minutes and timed out.",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Audit error: {exc}")

    return _enrich_report(report)


@app.get("/api/audit/stream")
async def stream_audit(url: str = Query(..., min_length=1)) -> StreamingResponse:
    """Stream real-time audit phases over Server-Sent Events, followed by the final report."""
    target = url.strip()
    if not target:
        raise HTTPException(status_code=400, detail="Please enter a website address.")

    async def event_stream() -> AsyncGenerator[str, None]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
        logger = logging.getLogger("audit_orchestrator")
        handler = _QueueLogHandler(loop, queue)
        logger.addHandler(handler)

        async def _worker() -> None:
            try:
                report = await asyncio.wait_for(orchestrate(target), timeout=295)
                await queue.put({"event": "complete", "report": _enrich_report(report)})
            except asyncio.TimeoutError:
                await queue.put({"event": "error", "detail": "The website check exceeded the 5-minute limit."})
            except Exception as exc:
                await queue.put({"event": "error", "detail": f"Audit error: {exc}"})
            finally:
                await queue.put(None)

        task = asyncio.create_task(_worker())
        try:
            yield f"data: {json.dumps({'event': 'phase', 'step': 0, 'label': 'Checking AI crawler rules and site access'})}\n\n"
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield f"data: {json.dumps(item)}\n\n"
        finally:
            logger.removeHandler(handler)
            if not task.done():
                task.cancel()

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/")
async def index() -> FileResponse:
    """Serve the single-page HTML frontend."""
    return FileResponse(_FRONTEND / "index.html")


if _FRONTEND.exists():
    app.mount("/", StaticFiles(directory=str(_FRONTEND), html=True), name="frontend")


def _can_bind(host: str, port: int) -> bool:
    """Return True if a TCP socket can bind to host:port on this machine."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((host, port))
            return True
        except OSError:
            return False


def _pick_port(host: str, requested_port: int | None) -> int:
    """Pick the requested port or fall back cleanly across common unreserved Windows ports."""
    if requested_port is not None:
        return requested_port
    for candidate in (8080, 5050, 3000, 8888, 8000):
        if _can_bind(host, candidate):
            return candidate
    return 8080


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Brand AI-Readiness Audit Server")
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ["PORT"]) if "PORT" in os.environ else None,
        help="Port to bind to (auto-selects an available port if omitted)",
    )
    args = parser.parse_args()
    host = "127.0.0.1"
    chosen_port = _pick_port(host, args.port)
    print(f"AI Readiness Audit running at http://{host}:{chosen_port}", flush=True)
    uvicorn.run(app, host=host, port=chosen_port, log_level="info")
