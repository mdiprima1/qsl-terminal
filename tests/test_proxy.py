"""QSL Terminal server: the allow-list, the key handling, the cache and the idea log, against a fake EODHD."""

import httpx
import pytest
from fastapi.testclient import TestClient

from terminal import app as term

CALLS: list[httpx.Request] = []


def fake_eodhd(request: httpx.Request) -> httpx.Response:
    CALLS.append(request)
    path = request.url.path
    if path.endswith("/mp/x") or "forbidden" in path:
        return httpx.Response(403, text="<html>no</html>", headers={"content-type": "text/html"})
    if "boom" in path:
        return httpx.Response(500, text="error for token " + request.url.params.get("api_token", ""))
    if path.endswith("fundamentals/FUND.US"):
        q = {"2024-06-30": {"filing_date": "2024-08-01", "totalStockholderEquity": "500", "commonStockSharesOutstanding": "10"},
             "2024-03-31": {"filing_date": "2024-05-01", "totalStockholderEquity": "480", "commonStockSharesOutstanding": "10"}}
        inc = {"2024-06-30": {"netIncome": "12"}, "2024-03-31": {"netIncome": None}}
        return httpx.Response(200, json={"General": {"Name": "x"}, "Financials": {"Balance_Sheet": {"quarterly": q}, "Income_Statement": {"quarterly": inc}}})
    return httpx.Response(200, json={"path": path, "fmt": request.url.params.get("fmt")})


@pytest.fixture()
def client(monkeypatch, tmp_path):
    CALLS.clear()
    monkeypatch.setattr(term, "DATA_DIR", tmp_path)
    monkeypatch.setattr(term, "USERS", {})
    monkeypatch.setattr(term, "DAILY_LIMIT", 0)
    monkeypatch.setattr(term, "KEY", "SECRETKEY123")
    monkeypatch.setattr(term, "cache", term.TTLCache(10))
    monkeypatch.setattr(term, "client", httpx.AsyncClient(base_url=term.UPSTREAM, transport=httpx.MockTransport(fake_eodhd)))
    return TestClient(term.app)


def test_allowed_path_adds_key_and_json(client):
    r = client.get("/api/eodhd/eod/AAPL.US", params={"from": "2026-01-01"})
    assert r.status_code == 200
    assert r.json()["fmt"] == "json"
    sent = CALLS[0].url.params
    assert sent["api_token"] == "SECRETKEY123" and sent["from"] == "2026-01-01"


def test_browser_cannot_override_key(client):
    client.get("/api/eodhd/eod/AAPL.US", params={"api_token": "other"})
    assert CALLS[0].url.params.get_list("api_token") == ["SECRETKEY123"]


@pytest.mark.parametrize("path", ["user", "mp/x", "..%2Fuser", "eod/../user", "https:/evil.com/x"])
def test_refuses_paths_off_the_list(client, path):
    r = client.get("/api/eodhd/" + path)
    assert r.status_code in (400, 404)
    assert not CALLS


def test_cache_serves_repeat_without_upstream_call(client):
    a = client.get("/api/eodhd/fundamentals/AAPL.US")
    b = client.get("/api/eodhd/fundamentals/AAPL.US")
    assert a.headers["x-cache"] == "miss" and b.headers["x-cache"] == "hit"
    assert len(CALLS) == 1


def test_subscription_refusal_is_explained(client):
    r = client.get("/api/eodhd/news/forbidden")
    assert r.status_code == 403 and "subscription" in r.json()["error"]


def test_upstream_error_never_echoes_key(client):
    r = client.get("/api/eodhd/eod/boom")
    assert r.status_code == 500 and "SECRETKEY123" not in r.text


def test_cache_bound_and_expiry():
    c = term.TTLCache(2)
    c.put("a", 60, 200, b"1", "x")
    c.put("b", 60, 200, b"2", "x")
    c.put("c", 60, 200, b"3", "x")
    assert c.get("a") is None and c.get("c") is not None
    c.put("d", -1, 200, b"4", "x")
    assert c.get("d") is None


def test_page_and_static_served(client):
    assert "QSL Terminal" in client.get("/").text
    assert client.get("/static/terminal.js").status_code == 200


@pytest.mark.parametrize("path", ["historical-market-cap/AAPL.US", "commodities/historical/WTI", "rates/policy-rates", "credit-risk/corporate/cmdi",
                                  "sanctions/programs", "sec-filings/AAPL.US/10q", "ticks/", "id-mapping", "v2/exchange-details/US"])
def test_new_data_sets_are_allowed(client, path):
    assert client.get("/api/eodhd/" + path).status_code == 200


def test_minutes_refuses_bad_input(client):
    assert client.get("/api/minutes", params={"symbol": "../x"}).status_code == 400
    assert client.get("/api/minutes", params={"symbol": "AAPL", "market": "xx"}).status_code == 400


def test_stream_refuses_unknown_feed_and_bad_symbols(client):
    assert client.get("/api/stream", params={"feed": "options", "s": "AAPL"}).status_code == 400
    assert client.get("/api/stream", params={"feed": "us", "s": "AA PL;x"}).status_code == 400


def test_ideas_round_trip(client, monkeypatch, tmp_path):
    monkeypatch.setattr(term, "DATA_DIR", tmp_path)
    assert client.post("/api/ideas", json={"note": ""}).status_code == 400
    r = client.post("/api/ideas", json={"note": "Test the 200-day rule on gold", "command": "BT GLD SMA 200", "symbol": "GLD.US"},
                    headers={"X-Remote-User": "marco"})
    idea = r.json()["id"]
    rows = client.get("/api/ideas").json()
    assert rows[0]["note"].startswith("Test the 200-day") and rows[0]["author"] == "marco" and rows[0]["status"] == "open"
    assert client.post(f"/api/ideas/{idea}/status", json={"status": "done"}).status_code == 200
    assert client.get("/api/ideas").json() == []
    assert client.get("/api/ideas", params={"status": "done"}).json()[0]["id"] == idea
    assert client.post(f"/api/ideas/{idea}/status", json={"status": "deleted"}).status_code == 400



def test_built_in_login(client, monkeypatch):
    import base64
    monkeypatch.setattr(term, "USERS", {"ann": "s3cret"})
    assert client.get("/api/ideas").status_code == 401
    assert client.get("/api/health").status_code == 200  # monitoring stays open
    bad = base64.b64encode(b"ann:wrong").decode()
    assert client.get("/api/ideas", headers={"Authorization": "Basic " + bad}).status_code == 401
    good = {"Authorization": "Basic " + base64.b64encode(b"ann:s3cret").decode()}
    client.post("/api/ideas", json={"note": "n"}, headers={**good, "X-Remote-User": "someone-else"})
    assert client.get("/api/ideas", headers=good).json()[0]["author"] == "ann"  # the login wins over the header


def test_daily_call_limit_counts_weighted_calls(client, monkeypatch):
    monkeypatch.setattr(term, "DAILY_LIMIT", 15)
    assert client.get("/api/eodhd/fundamentals/AAPL.US").status_code == 200   # weight 10
    assert client.get("/api/eodhd/fundamentals/AAPL.US").status_code == 200   # cached: free
    assert client.get("/api/eodhd/eod/AAPL.US").status_code == 200            # weight 1 -> 11
    r = client.get("/api/eodhd/fundamentals/MSFT.US")                          # 11 + 10 > 15
    assert r.status_code == 429 and "daily limit" in r.json()["error"]
    assert term.calls_today() == 11


def test_workspaces_are_per_user(client):
    body = {"layout": "4", "panels": ["MKT", "MOVERS", "FUT", "DAY"]}
    assert client.put("/api/workspaces/Morning", json=body, headers={"X-Remote-User": "ann"}).status_code == 200
    assert client.get("/api/workspaces", headers={"X-Remote-User": "ann"}).json()[0]["panels"][2] == "FUT"
    assert client.get("/api/workspaces", headers={"X-Remote-User": "bob"}).json() == []
    assert client.put("/api/workspaces/x", json={"panels": ["A"]}).status_code == 400
    assert client.delete("/api/workspaces/Morning", headers={"X-Remote-User": "ann"}).status_code == 200


def test_watchlist_setting(client):
    assert client.get("/api/settings/watchlist").json()["value"] is None
    assert client.put("/api/settings/watchlist", json={"value": ["SPY", "GLD"]}).status_code == 200
    assert client.get("/api/settings/watchlist").json()["value"] == ["SPY", "GLD"]
    assert client.put("/api/settings/watchlist", json={"value": "SPY"}).status_code == 400
    assert client.get("/api/settings/password").status_code == 404


def test_version_one_ideas_file_is_carried_over(monkeypatch, tmp_path):
    import sqlite3
    old = sqlite3.connect(tmp_path / "ideas.db")
    old.execute("CREATE TABLE ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, author TEXT, symbol TEXT, command TEXT, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open')")
    old.execute("INSERT INTO ideas (created_at, note) VALUES ('2026-12-15T00:00:00Z', 'kept')")
    old.commit(); old.close()
    monkeypatch.setattr(term, "DATA_DIR", tmp_path)
    with term.db() as con:
        assert con.execute("SELECT note FROM ideas").fetchone()[0] == "kept"
    assert (tmp_path / "terminal.db").exists() and not (tmp_path / "ideas.db").exists()


def test_plugin_adds_route_and_script(monkeypatch, tmp_path):
    import importlib
    import sys
    (tmp_path / "demo_plugin.py").write_text(
        "from pathlib import Path\n"
        "JS_FILE = str(Path(__file__).with_suffix('.js'))\n"
        "def register(app, terminal):\n"
        "    @app.get('/api/demo')\n"
        "    async def demo():\n"
        "        return {'ok': True, 'has_cache': hasattr(terminal, 'cache')}\n")
    (tmp_path / "demo_plugin.js").write_text("window.DEMO = 1;")
    monkeypatch.syspath_prepend(str(tmp_path))
    monkeypatch.setenv("TERMINAL_PLUGINS", "demo_plugin")
    sys.modules.pop("terminal.app", None)
    mod = importlib.import_module("terminal.app")
    try:
        c = TestClient(mod.app)
        assert c.get("/api/demo").json() == {"ok": True, "has_cache": True}
        assert "window.DEMO = 1;" in c.get("/api/plugins.js").text
        assert c.get("/api/health").json()["plugins"] == ["demo_plugin"]
    finally:
        sys.modules.pop("terminal.app", None)
        importlib.import_module("terminal.app")


def test_fund_history_returns_only_the_quarterly_fields(client):
    r = client.get("/api/fund-history/FUND.US")
    assert r.status_code == 200
    assert r.json() == [{"date": "2024-03-31", "filed": "2024-05-01", "equity": 480.0, "netIncome": None, "shares": 10.0},
                        {"date": "2024-06-30", "filed": "2024-08-01", "equity": 500.0, "netIncome": 12.0, "shares": 10.0}]
    assert "SECRETKEY123" not in r.text
    assert client.get("/api/fund-history/FUND.US").headers["X-Cache"] == "hit"
    assert client.get("/api/fund-history/..%2Fetc").status_code in (400, 404)
