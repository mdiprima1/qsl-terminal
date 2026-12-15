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
    return httpx.Response(200, json={"path": path, "fmt": request.url.params.get("fmt")})


@pytest.fixture()
def client(monkeypatch):
    CALLS.clear()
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
