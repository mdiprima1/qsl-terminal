"""QSL Terminal: a read-only proxy over the EODHD API, and the terminal page itself.

The browser never sees the EODHD key. Every data request goes to /api/eodhd/<path>; this service checks the path
against an allow-list of EODHD endpoints, adds the key, caches the answer for a time that suits the endpoint, and
returns it.

Configuration (environment variables):
  EODHD_API_KEY        the key itself, if set
  TERMINAL_KEY_FILE    otherwise, a dotenv file holding a line EODHD_API_KEY=... (default: .env in the current folder)
  TERMINAL_DATA_DIR    folder for the research-idea database (default: ./data)

Run from the repository root:  uvicorn terminal.app:app --port 8210
"""

from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import time
from collections import OrderedDict
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

UPSTREAM = "https://eodhd.com/api/"
STATIC = Path(__file__).resolve().parent / "static"

# First path segment -> cache lifetime in seconds. Anything not listed is refused.
ALLOWED: dict[str, int] = {
    "real-time": 15,
    "intraday": 60,
    "eod": 900,
    "eod-bulk-last-day": 900,
    "fundamentals": 6 * 3600,
    "news": 300,
    "sentiments": 1800,
    "calendar": 1800,
    "economic-events": 900,
    "macro-indicator": 24 * 3600,
    "screener": 300,
    "search": 3600,
    "exchanges-list": 24 * 3600,
    "exchange-symbol-list": 24 * 3600,
    "exchange-details": 3600,
    "technical": 900,
    "div": 6 * 3600,
    "splits": 6 * 3600,
    "insider-transactions": 3600,
    "ust": 3600,
    "bond-fundamentals": 24 * 3600,
    "historical-market-cap": 6 * 3600,
    "symbol-change-history": 6 * 3600,
    "commodities": 6 * 3600,
    "congressional-trades": 3600,
    "sec-filings": 6 * 3600,
    "rates": 3600,
    "spreads": 3600,
    "credit-risk": 12 * 3600,
    "sanctions": 6 * 3600,
    "real-estate": 24 * 3600,
    "cboe": 6 * 3600,
    "us-quote-delayed": 15,
    "news-word-weights": 3600,
    "v2": 6 * 3600,
    "ticks": 300,
    "id-mapping": 24 * 3600,
}
# Live feeds over EODHD's WebSocket service (wss://ws.eodhistoricaldata.com/ws/<feed>).
STREAM_FEEDS = {"us", "us-quote", "eu", "eu-quote", "forex", "crypto"}
STREAM_MAX_SYMBOLS = 20  # EODHD allows 50 symbols per key across all open streams
WS_HOST = "ws.eodhistoricaldata.com"
CACHE_MAX = 800


def load_key() -> str:
    key = os.environ.get("EODHD_API_KEY", "").strip()
    if key:
        return key
    path = os.environ.get("TERMINAL_KEY_FILE", ".env")
    if path and Path(path).is_file():
        for line in Path(path).read_text().splitlines():
            if line.strip().startswith("EODHD_API_KEY="):
                return line.split("=", 1)[1].strip().strip("\"'")
    return ""


class TTLCache:
    """A bounded cache whose entries expire; the least recently used entry goes first when it is full."""

    def __init__(self, maxsize: int):
        self.maxsize = maxsize
        self.data: OrderedDict[str, tuple[float, int, bytes, str]] = OrderedDict()

    def get(self, key: str):
        item = self.data.get(key)
        if item is None:
            return None
        if item[0] < time.time():
            self.data.pop(key, None)
            return None
        self.data.move_to_end(key)
        return item

    def put(self, key: str, ttl: int, status: int, body: bytes, ctype: str) -> None:
        self.data[key] = (time.time() + ttl, status, body, ctype)
        self.data.move_to_end(key)
        while len(self.data) > self.maxsize:
            self.data.popitem(last=False)


app = FastAPI(title="QSL Terminal", docs_url=None, redoc_url=None, openapi_url=None)
cache = TTLCache(CACHE_MAX)
client = httpx.AsyncClient(base_url=UPSTREAM, timeout=httpx.Timeout(55.0, connect=10.0))
KEY = load_key()


def check_path(path: str) -> int:
    """Return the cache lifetime for an allowed EODHD path; refuse anything else."""
    parts = [p for p in path.split("/") if p]
    if not parts or any(p in (".", "..") for p in parts) or "\\" in path or ":" in parts[0]:
        raise HTTPException(400, "bad path")
    ttl = ALLOWED.get(parts[0])
    if ttl is None:
        raise HTTPException(404, f"'{parts[0]}' is not an endpoint this terminal serves")
    return ttl


@app.get("/api/health")
async def health():
    return {"ok": bool(KEY), "key_loaded": bool(KEY), "cache_entries": len(cache.data)}


@app.get("/api/usage")
async def usage():
    """Today's call count and the daily limit; personal fields are dropped."""
    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    r = await client.get("user", params={"api_token": KEY, "fmt": "json"})
    d = r.json() if r.status_code == 200 else {}
    return {k: d.get(k) for k in ("apiRequests", "apiRequestsDate", "dailyRateLimit", "extraLimit", "subscriptionType")}


@app.get("/api/eodhd/{path:path}")
async def eodhd(path: str, request: Request):
    ttl = check_path(path)
    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    params = [(k, v) for k, v in request.query_params.multi_items() if k != "api_token"]
    if not any(k == "fmt" for k, _ in params) and not path.startswith("ust"):
        params.append(("fmt", "json"))
    ckey = path + "?" + "&".join(f"{k}={v}" for k, v in sorted(params))
    hit = cache.get(ckey)
    if hit is not None:
        _, status, body, ctype = hit
        return Response(body, status_code=status, media_type=ctype, headers={"X-Cache": "hit"})
    try:
        r = await client.get(path, params=params + [("api_token", KEY)])
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"EODHD did not answer: {type(exc).__name__}"}, status_code=502)
    if r.status_code in (401, 403):
        return JSONResponse({"error": "This data set is not included in the EODHD subscription."}, status_code=403)
    if r.status_code == 429:
        return JSONResponse({"error": "EODHD rate limit reached; try again in a minute."}, status_code=429)
    ctype = r.headers.get("content-type", "application/json").split(";")[0]
    if r.status_code >= 400:
        text = "EODHD returned an error page" if "html" in ctype else r.text[:300].replace(KEY, "***")
        return JSONResponse({"error": f"EODHD {r.status_code}: {text}"}, status_code=r.status_code)
    cache.put(ckey, ttl, r.status_code, r.content, ctype)
    return Response(r.content, status_code=r.status_code, media_type=ctype, headers={"X-Cache": "miss"})


@app.get("/api/minutes")
async def minutes(symbol: str, market: str = "us"):
    """Today's one-minute bars for a US stock from EODHD's live feed; the intraday API loads a day only after the close."""
    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    if market not in ("us", "eu") or not symbol.replace("-", "").replace(".", "").isalnum():
        raise HTTPException(400, "bad symbol or market")
    ckey = f"minutes:{market}:{symbol}"
    hit = cache.get(ckey)
    if hit is not None:
        return Response(hit[2], media_type="application/json", headers={"X-Cache": "hit"})
    try:
        r = await client.get(f"https://{WS_HOST}/history", params={"market": market, "symbol": symbol, "api_token": KEY})
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"EODHD did not answer: {type(exc).__name__}"}, status_code=502)
    if r.status_code != 200:
        return JSONResponse({"error": f"EODHD live history {r.status_code}"}, status_code=502)
    cache.put(ckey, 30, 200, r.content, "application/json")
    return Response(r.content, media_type="application/json", headers={"X-Cache": "miss"})


@app.get("/api/stream")
async def stream(feed: str, s: str, request: Request):
    """Relay EODHD's WebSocket feed to the browser as server-sent events, so the key stays on the server."""
    import websockets

    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    if feed not in STREAM_FEEDS:
        raise HTTPException(400, "unknown feed")
    syms = [x.strip() for x in s.split(",") if x.strip()][:STREAM_MAX_SYMBOLS]
    if not syms or not all(x.replace("-", "").replace(".", "").isalnum() for x in syms):
        raise HTTPException(400, "bad symbols")

    async def events():
        url = f"wss://{WS_HOST}/ws/{feed}?api_token={KEY}"
        try:
            async with websockets.connect(url, open_timeout=15, ping_interval=20) as ws:
                await ws.send(json.dumps({"action": "subscribe", "symbols": ",".join(syms)}))
                yield "event: open\ndata: {}\n\n"
                while not await request.is_disconnected():
                    try:
                        msg = await asyncio.wait_for(ws.recv(), timeout=15)
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
                        continue
                    yield f"data: {msg if isinstance(msg, str) else msg.decode()}\n\n"
        except Exception as exc:  # the browser shows the message and may reconnect
            yield f"event: fail\ndata: {json.dumps({'error': type(exc).__name__})}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---- research ideas: saved from any screen with the pencil button, listed by IDEAS ----
DATA_DIR = Path(os.environ.get("TERMINAL_DATA_DIR", "data"))


def ideas_db() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DATA_DIR / "ideas.db")
    con.execute("""CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL,
                   author TEXT, symbol TEXT, command TEXT, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open')""")
    return con


@app.get("/api/ideas")
async def list_ideas(status: str = "open"):
    with ideas_db() as con:
        con.row_factory = sqlite3.Row
        q = "SELECT * FROM ideas" + ("" if status == "all" else " WHERE status = ?") + " ORDER BY id DESC LIMIT 500"
        rows = con.execute(q, () if status == "all" else (status,)).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/ideas")
async def add_idea(request: Request):
    body = await request.json()
    note = str(body.get("note", "")).strip()
    if not note or len(note) > 4000:
        raise HTTPException(400, "a note of 1 to 4000 characters is required")
    author = request.headers.get("x-remote-user") or "unknown"
    with ideas_db() as con:
        cur = con.execute("INSERT INTO ideas (created_at, author, symbol, command, note) VALUES (?, ?, ?, ?, ?)",
                          (time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), author[:80], str(body.get("symbol", ""))[:40],
                           str(body.get("command", ""))[:200], note))
    return {"id": cur.lastrowid}


@app.post("/api/ideas/{idea_id}/status")
async def idea_status(idea_id: int, request: Request):
    status = (await request.json()).get("status")
    if status not in ("open", "done", "dropped"):
        raise HTTPException(400, "status must be open, done or dropped")
    with ideas_db() as con:
        n = con.execute("UPDATE ideas SET status = ? WHERE id = ?", (status, idea_id)).rowcount
    if not n:
        raise HTTPException(404, "no such idea")
    return {"id": idea_id, "status": status}


@app.get("/")
async def index():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/static", StaticFiles(directory=STATIC), name="static")
