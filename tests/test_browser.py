"""Browser tests: the real page in Chromium and WebKit (Safari's engine) against a simulated EODHD.

The server runs in a background thread with its EODHD client replaced by a fake that returns generated data, so the
tests need no API key and no network. TradingView's widget is blocked. Each test fails on any JavaScript error.
Skipped when Playwright is not installed; on CI (CI=true) a browser that cannot start fails the run instead.
"""

import asyncio
import datetime as dt
import functools
import json
import os
import random
import socket
import threading
import time

import httpx
import pytest

pw = pytest.importorskip("playwright.sync_api")

from terminal import app as term  # noqa: E402

TODAY = dt.date.today()


def business_days(n):
    d, out = TODAY, []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= dt.timedelta(days=1)
    return list(reversed(out))


DAYS = business_days(8500)  # about 33 years, as for SPY since 1993


@functools.lru_cache(maxsize=None)
def _series(sym):
    rnd = random.Random(sum(map(ord, sym)))
    v, rows = 50.0, []
    for d in DAYS:
        v *= 1 + 0.0003 + 0.011 * rnd.gauss(0, 1)
        rows.append({"date": d.isoformat(), "open": v * 0.998, "high": v * 1.006, "low": v * 0.994, "close": v, "adjusted_close": v, "volume": 1_000_000})
    return tuple(rows)


def series(sym):
    return [dict(r) for r in _series(sym)]


def quote(code):
    if code == "DXY.INDX":  # EODHD has no live quote for the dollar index: the terminal must fall back to the close
        return {"code": code, "timestamp": "NA", "close": "NA", "previousClose": "NA", "change": "NA", "change_p": "NA"}
    last = series(code)[-1]
    return {"code": code, "timestamp": int(time.time()) - 60, "open": last["open"], "high": last["high"], "low": last["low"],
            "close": last["close"], "previousClose": last["close"] * 0.99, "change": last["close"] * 0.01, "change_p": 1.0, "volume": 1000}


async def fake_eodhd(request: httpx.Request) -> httpx.Response:
    path = request.url.path.replace("/api/", "", 1).strip("/")
    q = request.url.params
    head = path.split("/")[0]
    if "SLOW" in path:
        await asyncio.sleep(2.5)
    if head == "eod":
        sym = path.split("/")[1]
        rows = [r for r in series(sym) if r["date"] >= q.get("from", "1900-01-01")]
        return httpx.Response(200, json=rows)
    if head == "real-time":
        codes = [path.split("/")[1]] + [s for s in q.get("s", "").split(",") if s]
        data = [quote(c) for c in codes]
        return httpx.Response(200, json=data if q.get("s") else data[0])
    if head == "fundamentals":
        return httpx.Response(200, json={"General": {"Name": "Test Company", "Type": "Common Stock", "Exchange": "NASDAQ", "CurrencyCode": "USD"},
                                         "Highlights": {"MarketCapitalization": 1e12}})
    if head == "screener":
        return httpx.Response(200, json={"data": [{"code": "AAA", "name": "Alpha Corp", "exchange": "US", "refund_1d_p": 3.2, "refund_5d_p": 4.0,
                                                   "market_capitalization": 2e11, "last_day_data_date": TODAY.isoformat()}]})
    if head == "news":
        return httpx.Response(200, json=[{"date": f"{TODAY}T12:00:00+00:00", "title": "Markets move", "content": "Text", "link": "https://example.com",
                                          "symbols": ["AAA.US"], "sentiment": {"polarity": 0.2}}])
    if head == "calendar":
        return httpx.Response(200, json={"earnings": [], "ipos": [], "splits": []})
    if head == "user":
        return httpx.Response(200, json={"apiRequests": 10, "dailyRateLimit": 100000})
    return httpx.Response(200, json=[])


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    term.KEY = "TESTKEY"
    term.USERS = {}
    term.DAILY_LIMIT = 0
    term.DATA_DIR = tmp_path_factory.mktemp("data")
    term.client = httpx.AsyncClient(base_url=term.UPSTREAM, transport=httpx.MockTransport(fake_eodhd))
    import uvicorn

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    srv = uvicorn.Server(uvicorn.Config(term.app, host="127.0.0.1", port=port, log_level="warning"))
    t = threading.Thread(target=srv.run, daemon=True)
    t.start()
    for _ in range(100):
        try:
            httpx.get(f"http://127.0.0.1:{port}/api/health", timeout=0.5)
            break
        except httpx.HTTPError:
            time.sleep(0.1)
    yield f"http://127.0.0.1:{port}/"
    srv.should_exit = True
    t.join(timeout=5)


@pytest.fixture(scope="module", params=["chromium", "webkit"])
def browser(request):
    with pw.sync_playwright() as p:
        try:
            b = getattr(p, request.param).launch()
        except Exception as exc:  # a missing browser build
            if os.environ.get("CI"):
                raise
            pytest.skip(f"{request.param} is not installed: {exc}")
        yield b
        b.close()


@pytest.fixture()
def page(browser, server):
    ctx = browser.new_context(viewport={"width": 1600, "height": 950})
    pg = ctx.new_page()
    pg.errors = []
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))
    pg.route("**/*tradingview*/**", lambda r: r.abort())
    pg.goto(server)
    pg.wait_for_function("typeof panels !== 'undefined' && panels.length === 4")
    yield pg
    assert pg.errors == [], pg.errors
    ctx.close()


def run(pg, cmd, panel=0, wait=1.5):
    inp = pg.locator(".panel").nth(panel).locator(".cmd")
    inp.fill(cmd)
    inp.press("Enter")
    pg.wait_for_timeout(wait * 1000)
    return pg.locator(".panel").nth(panel)


def test_home_screen_loads_four_panels(page):
    page.click("#brand")
    page.wait_for_timeout(4000)
    cmds = [page.locator(".panel").nth(i).locator(".cmd").input_value() for i in range(4)]
    assert cmds == ["MKT", "MOVERS", "FUT", "DAY"]
    mkt = page.locator(".panel").nth(0).locator(".pbody")
    assert mkt.locator("tr.cmdrow").count() > 40


def test_dollar_index_falls_back_to_the_daily_close(page):
    page.click("#brand")
    page.wait_for_timeout(4000)
    row = page.locator(".panel").nth(0).locator("tr.cmdrow[data-cmd='DXY.INDX GP']")
    assert row.count() == 1 and row.locator("td").nth(1).inner_text().strip() not in ("", "—")
    page.click("[data-layout='1']")
    p = run(page, "XA", wait=3)
    dxy = p.locator("tr", has_text="US dollar index")
    assert dxy.count() == 1 and "close " in dxy.inner_text()  # the time column says which close is shown


def test_help_lines_run_their_command(page):
    page.click("[data-layout='1']")
    p = run(page, "HELP")
    p.locator(".cmdrow[data-cmd='WEI']").click()
    page.wait_for_timeout(1500)
    assert p.locator(".cmd").input_value() == "WEI"


def test_long_history_fits_the_chart(page):
    page.click("[data-layout='1']")
    run(page, "SPY GP MAX", wait=2.5)
    rng = page.evaluate("() => panels[0].charts[0].timeScale().getVisibleLogicalRange()")
    assert rng["from"] <= 1  # the first bar of about 33 years is visible, not cut off


def test_a_slow_screen_does_not_overwrite_a_newer_one(page):
    page.click("[data-layout='1']")
    run(page, "SLOW GP", wait=0.2)
    run(page, "HELP", wait=3.5)  # the SLOW answer arrives after HELP has rendered
    p = page.locator(".panel").nth(0)
    assert p.locator(".ptitle").inner_text().startswith("HELP")
    assert p.locator(".pbody .cmdrow").count() > 20


def test_research_screens_render(page):
    page.click("[data-layout='1']")
    for cmd in ["SPY STATS", "BT SPY SMA 200", "CORR SPY TLT GLD", "SPY SEAS", "PORT SPY 60 TLT 40",
                "SPRD SPY QQQ", "EVT SPY DROP 5 10", "EVT SPY WHEN VIX.INDX ABOVE 30", "ROT SPY EFA TLT GLD", "SPY ROLL"]:
        p = run(page, cmd, wait=2.5)
        assert p.locator(".pbody .err").count() == 0, cmd
        assert p.locator(".pbody table").count() + p.locator(".pbody canvas").count() > 0, cmd


def test_workspace_and_watchlist_are_kept_on_the_server(page, server):
    run(page, "WL ADD NVDA", wait=1.0)
    assert "NVDA" in httpx.get(server + "api/settings/watchlist").json()["value"]
    run(page, "AAPL GP", panel=1, wait=1.0)
    run(page, "WS SAVE Test desk", wait=1.0)
    ws = httpx.get(server + "api/workspaces").json()
    assert ws[0]["name"] == "Test desk" and ws[0]["panels"][1] == "AAPL GP"
    run(page, "HELP", panel=1, wait=0.5)
    run(page, "WS Test desk", wait=2.0)
    assert page.locator(".panel").nth(1).locator(".cmd").input_value() == "AAPL GP"


def test_narrow_screen_shows_one_panel(browser, server):
    ctx = browser.new_context(viewport={"width": 390, "height": 800})
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.route("**/*tradingview*/**", lambda r: r.abort())
    pg.goto(server)
    pg.wait_for_function("typeof panels !== 'undefined' && panels.length === 4")
    visible = lambda: [pg.locator(".panel").nth(i).is_visible() for i in range(4)]  # noqa: E731
    assert visible().count(True) == 1
    pg.click("#pswitch button[data-p='2']")
    assert visible() == [False, False, True, False]
    assert errors == []
    ctx.close()
