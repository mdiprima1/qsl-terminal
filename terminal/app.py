"""QSL Terminal: a read-only proxy over the EODHD API, and the terminal page itself.

The browser never sees the EODHD key. Every data request goes to /api/eodhd/<path>; this service checks the path
against an allow-list of EODHD endpoints, adds the key, caches the answer for a time that suits the endpoint, and
returns it.

Configuration (environment variables):
  EODHD_API_KEY               the key itself, if set
  TERMINAL_KEY_FILE           otherwise, a dotenv file holding a line EODHD_API_KEY=... (default: .env)
  TERMINAL_DATA_DIR           folder for the terminal's SQLite database (default: ./data)
  TERMINAL_USERS              optional built-in login: "name:password,name2:password2"
  TERMINAL_PASSWORD           optional built-in login with one shared password (user name "terminal")
  TERMINAL_DAILY_CALL_LIMIT   optional cap on estimated EODHD calls per UTC day, across all users
  TERMINAL_PLUGINS            optional comma-separated Python modules that add routes and screens (docs/plugins.md)

Run from the repository root:  uvicorn terminal.app:app --port 8210
"""

from __future__ import annotations

import asyncio
import base64
import hmac
import importlib
import json
import os
import re
import sqlite3
import time
from collections import OrderedDict
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

__version__ = "1.5.1"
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
CACHE_MAX = 2000  # XSEC reads about 500 monthly price histories; each is a few tens of kilobytes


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

# Estimated EODHD call cost of one request, by endpoint (EODHD's pricing page, December 2026); 1 when not listed.
CALL_WEIGHT = {"fundamentals": 10, "intraday": 5, "news": 5, "technical": 5, "eod-bulk-last-day": 100, "historical-market-cap": 10,
               "macro-indicator": 10, "sec-filings": 10, "congressional-trades": 10, "cboe": 10, "commodities": 5,
               "real-estate": 5, "news-word-weights": 5}
DAILY_LIMIT = int(os.environ.get("TERMINAL_DAILY_CALL_LIMIT", "0") or 0)


def load_users() -> dict[str, str]:
    users = {}
    for pair in os.environ.get("TERMINAL_USERS", "").split(","):
        if ":" in pair:
            name, pw = pair.split(":", 1)
            if name.strip() and pw:
                users[name.strip()] = pw
    if os.environ.get("TERMINAL_PASSWORD"):
        users.setdefault("terminal", os.environ["TERMINAL_PASSWORD"])
    return users


USERS = load_users()


@app.middleware("http")
async def login_and_user(request: Request, call_next):
    """Optional built-in login (HTTP basic authentication). Without it, the user name comes from a proxy's
    X-Remote-User header, or is "local". /api/health stays open for monitoring."""
    user = None
    if USERS and request.url.path != "/api/health":
        auth = request.headers.get("authorization", "")
        ok = False
        if auth.lower().startswith("basic "):
            try:
                name, _, pw = base64.b64decode(auth[6:]).decode("utf-8").partition(":")
                ok = name in USERS and hmac.compare_digest(USERS[name].encode(), pw.encode())
                user = name
            except (ValueError, UnicodeDecodeError):
                ok = False
        if not ok:
            return Response("Login required", status_code=401, headers={"WWW-Authenticate": 'Basic realm="QSL Terminal"'})
    request.state.user = (user or request.headers.get("x-remote-user") or "local")[:80]
    return await call_next(request)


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
    return {"ok": bool(KEY), "key_loaded": bool(KEY), "cache_entries": len(cache.data), "version": __version__,
            "plugins": [m.__name__ for m in PLUGINS]}


@app.get("/api/usage")
async def usage():
    """Today's call count and the daily limit; personal fields are dropped."""
    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    r = await client.get("user", params={"api_token": KEY, "fmt": "json"})
    d = r.json() if r.status_code == 200 else {}
    out = {k: d.get(k) for k in ("apiRequests", "apiRequestsDate", "dailyRateLimit", "extraLimit", "subscriptionType")}
    out.update({"terminalEstimate": calls_today(), "terminalLimit": DAILY_LIMIT or None})
    return out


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
    weight = CALL_WEIGHT.get(path.split("/")[0], 1)
    if over_limit(weight):
        return JSONResponse({"error": f"The terminal's daily limit of {DAILY_LIMIT:,} estimated EODHD calls is reached; it resets at 00:00 UTC."}, status_code=429)
    count_calls(weight)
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


def _num(x):
    try:
        v = float(x)
        return v if v == v else None
    except (TypeError, ValueError):
        return None


@app.get("/api/fund-history/{symbol}")
async def fund_history(symbol: str):
    """Quarterly book equity, net income and shares with their filing dates, for XSEC's value and quality signals.

    The full fundamentals answer is several hundred kilobytes a company; only these fields reach the browser. The short
    answer is cached like a fundamentals call, and an uncached request counts as one fundamentals call (weight 10)."""
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,30}", symbol):
        raise HTTPException(400, "bad symbol")
    if not KEY:
        raise HTTPException(503, "EODHD key not configured")
    ckey = "fund-history/" + symbol.upper()
    hit = cache.get(ckey)
    if hit is not None:
        return Response(hit[2], media_type="application/json", headers={"X-Cache": "hit"})
    weight = CALL_WEIGHT["fundamentals"]
    if over_limit(weight):
        return JSONResponse({"error": f"The terminal's daily limit of {DAILY_LIMIT:,} estimated EODHD calls is reached; it resets at 00:00 UTC."}, status_code=429)
    count_calls(weight)
    try:
        r = await client.get("fundamentals/" + symbol, params=[("fmt", "json"), ("api_token", KEY)])
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"EODHD did not answer: {type(exc).__name__}"}, status_code=502)
    if r.status_code != 200:
        return JSONResponse({"error": f"EODHD {r.status_code} for {symbol}"}, status_code=r.status_code if r.status_code >= 400 else 502)
    try:
        d = r.json()
    except ValueError:
        return JSONResponse({"error": "EODHD returned no data"}, status_code=502)
    fin = (d or {}).get("Financials") or {}
    bs = ((fin.get("Balance_Sheet") or {}).get("quarterly") or {})
    inc = ((fin.get("Income_Statement") or {}).get("quarterly") or {})
    rows = []
    for date in sorted(set(bs) | set(inc)):
        b, i = bs.get(date) or {}, inc.get(date) or {}
        filed = b.get("filing_date") or i.get("filing_date")
        rows.append({"date": date, "filed": filed, "equity": _num(b.get("totalStockholderEquity")), "netIncome": _num(i.get("netIncome")),
                     "shares": _num(b.get("commonStockSharesOutstanding"))})
    body = json.dumps(rows).encode()
    cache.put(ckey, ALLOWED["fundamentals"], 200, body, "application/json")
    return Response(body, media_type="application/json", headers={"X-Cache": "miss"})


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
    if over_limit(1):
        return JSONResponse({"error": "The terminal's daily call limit is reached."}, status_code=429)
    count_calls(1)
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


# ---- the terminal's own data: research ideas, workspaces, settings, call counts (one SQLite file) ----
DATA_DIR = Path(os.environ.get("TERMINAL_DATA_DIR", "data"))


def db() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = DATA_DIR / "terminal.db"
    if not path.exists() and (DATA_DIR / "ideas.db").exists():  # version 1.0 kept only ideas, in ideas.db
        (DATA_DIR / "ideas.db").rename(path)
    con = sqlite3.connect(path)
    con.executescript("""
        CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL,
            author TEXT, symbol TEXT, command TEXT, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open');
        CREATE TABLE IF NOT EXISTS workspaces (user TEXT NOT NULL, name TEXT NOT NULL, layout TEXT NOT NULL,
            panels TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user, name));
        CREATE TABLE IF NOT EXISTS settings (user TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (user, key));
        CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, calls INTEGER NOT NULL);""")
    return con


ideas_db = db  # name used by version 1.0


def today_utc() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime())


def calls_today() -> int:
    with db() as con:
        row = con.execute("SELECT calls FROM usage WHERE day = ?", (today_utc(),)).fetchone()
    return row[0] if row else 0


def over_limit(weight: int) -> bool:
    return bool(DAILY_LIMIT) and calls_today() + weight > DAILY_LIMIT


def count_calls(weight: int) -> None:
    with db() as con:
        con.execute("INSERT INTO usage (day, calls) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET calls = calls + ?",
                    (today_utc(), weight, weight))


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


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
    author = getattr(request.state, "user", None) or "unknown"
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


# ---- workspaces (named sets of panels) and settings such as the watchlist, kept per user ----
def _user(request: Request) -> str:
    return getattr(request.state, "user", None) or "local"


@app.get("/api/workspaces")
async def list_workspaces(request: Request):
    with db() as con:
        con.row_factory = sqlite3.Row
        rows = con.execute("SELECT name, layout, panels, updated_at FROM workspaces WHERE user = ? ORDER BY name", (_user(request),)).fetchall()
    return [{**dict(r), "panels": json.loads(r["panels"])} for r in rows]


@app.put("/api/workspaces/{name}")
async def save_workspace(name: str, request: Request):
    body = await request.json()
    panels = body.get("panels")
    if not (1 <= len(name) <= 40) or not isinstance(panels, list) or len(panels) != 4 or not all(isinstance(x, str) and len(x) <= 200 for x in panels):
        raise HTTPException(400, "a name of 1 to 40 characters and four panel commands are required")
    layout = str(body.get("layout", "4"))
    if layout not in ("1", "2", "4"):
        raise HTTPException(400, "layout must be 1, 2 or 4")
    with db() as con:
        con.execute("INSERT INTO workspaces (user, name, layout, panels, updated_at) VALUES (?, ?, ?, ?, ?) "
                    "ON CONFLICT(user, name) DO UPDATE SET layout = excluded.layout, panels = excluded.panels, updated_at = excluded.updated_at",
                    (_user(request), name, layout, json.dumps(panels), now_iso()))
    return {"name": name}


@app.delete("/api/workspaces/{name}")
async def delete_workspace(name: str, request: Request):
    with db() as con:
        n = con.execute("DELETE FROM workspaces WHERE user = ? AND name = ?", (_user(request), name)).rowcount
    if not n:
        raise HTTPException(404, "no such workspace")
    return {"deleted": name}


SETTING_KEYS = {"watchlist"}


@app.get("/api/settings/{key}")
async def get_setting(key: str, request: Request):
    if key not in SETTING_KEYS:
        raise HTTPException(404, "unknown setting")
    with db() as con:
        row = con.execute("SELECT value FROM settings WHERE user = ? AND key = ?", (_user(request), key)).fetchone()
    return {"key": key, "value": json.loads(row[0]) if row else None}


@app.put("/api/settings/{key}")
async def put_setting(key: str, request: Request):
    if key not in SETTING_KEYS:
        raise HTTPException(404, "unknown setting")
    value = (await request.json()).get("value")
    if key == "watchlist" and (not isinstance(value, list) or len(value) > 40 or not all(isinstance(x, str) and len(x) <= 30 for x in value)):
        raise HTTPException(400, "the watchlist is a list of up to 40 symbols")
    with db() as con:
        con.execute("INSERT INTO settings (user, key, value) VALUES (?, ?, ?) ON CONFLICT(user, key) DO UPDATE SET value = excluded.value",
                    (_user(request), key, json.dumps(value)))
    return {"key": key}


# ---- plug-ins: Python modules named in TERMINAL_PLUGINS; each may add routes and a browser script ----
def load_plugins() -> list:
    mods = []
    for name in [x.strip() for x in os.environ.get("TERMINAL_PLUGINS", "").split(",") if x.strip()]:
        mod = importlib.import_module(name)
        if hasattr(mod, "register"):
            mod.register(app, __import__(__name__, fromlist=["*"]))
        mods.append(mod)
    return mods


PLUGINS = load_plugins()


@app.get("/api/plugins.js")
async def plugins_js():
    parts = []
    for mod in PLUGINS:
        js = getattr(mod, "JS_FILE", None)
        if js and Path(js).is_file():
            parts.append(f"/* plug-in {mod.__name__} */\n" + Path(js).read_text())
    return Response("\n".join(parts) or "/* no plug-ins */", media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/")
async def index():
    # Each release gives the scripts a new address, so a browser cannot keep running the previous version's code.
    html = (STATIC / "index.html").read_text().replace('.js"></script>', f'.js?v={__version__}"></script>')
    return Response(html, media_type="text/html", headers={"Cache-Control": "no-cache"})


app.mount("/static", StaticFiles(directory=STATIC), name="static")
