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
import re
import socket
import threading
import time
from pathlib import Path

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
    if code.startswith("M") and code[1:3].isdigit():  # index members: today's change varies, M39 best and M00 worst
        chg = int(code[1:3]) - 19.5
        return {"code": code, "timestamp": int(time.time()) - 60, "close": last["close"], "previousClose": last["close"] / (1 + chg / 100),
                "change": 0, "change_p": chg}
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
        sym = path.split("/")[1]
        if sym == "GSPC.INDX" and q.get("filter") == "Components":  # 40 members for XSEC
            return httpx.Response(200, json={str(i): {"Code": f"M{i:02d}", "Exchange": "US", "Name": f"Member {i}"} for i in range(40)})
        rnd = random.Random(sum(map(ord, sym)))
        quarters = [dt.date(y, m, 28) for y in range(2000, TODAY.year + 1) for m in (3, 6, 9, 12) if dt.date(y, m, 28) < TODAY - dt.timedelta(days=60)]
        bs = {d.isoformat(): {"filing_date": (d + dt.timedelta(days=40)).isoformat(), "totalStockholderEquity": str(1e9 * rnd.uniform(1, 5)),
                              "commonStockSharesOutstanding": str(1e8)} for d in quarters}
        inc = {d.isoformat(): {"netIncome": str(1e8 * rnd.uniform(-0.5, 2))} for d in quarters}
        return httpx.Response(200, json={"General": {"Name": "Test Company", "Type": "Common Stock", "Exchange": "NASDAQ", "CurrencyCode": "USD"},
                                         "Highlights": {"MarketCapitalization": 1e12},
                                         "Financials": {"Balance_Sheet": {"quarterly": bs}, "Income_Statement": {"quarterly": inc}}})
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
    assert cmds == ["MKT", "IMOV", "FUT", "DAY"]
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


# ---------- version 1.3: definitions, finder, typing hints, settings strip, next steps, symbol menu ----------

DOCS = Path(__file__).resolve().parents[1] / "docs" / "commands.md"


def documented_codes():
    """Every function code in the two command tables of docs/commands.md: (kind, code)."""
    out, kind = set(), None
    for line in DOCS.read_text().splitlines():
        if line.startswith("## "):
            kind = {"## Security functions": "security", "## Market screens": "global"}.get(line.strip())
        if kind and line.startswith("| `"):
            cell = line.split("|")[1]
            for item in re.findall(r"`([^`]+)`", cell):
                toks = item.split()
                out.add((kind, toks[1] if kind == "security" else toks[0]))
    return out


def screen_text(p):
    """The panel's title after its command, and its body: what the screen shows."""
    title = p.locator(".ptitle").inner_text()
    return title.split("·", 1)[-1] + "\n" + p.locator(".pbody").inner_text()


def test_every_documented_command_has_a_definition(page):
    codes = documented_codes()
    assert len(codes) > 55
    missing = page.evaluate("(codes) => codes.filter(([k, c]) => !QF.BY[k][c])", sorted(codes))
    assert missing == []
    page.click("[data-layout='1']")
    p = run(page, "HELP")
    n = page.evaluate("() => QF.FUNCS.filter((d) => !d.alias).length")
    assert p.locator(".pbody .cmdrow").count() == n + 10  # one line per function, and the ten symbol examples


# Commands typed by hand, and the same command written back from its fields, must draw the same screen.
SAME_SCREEN = ["SPY GP 5Y", "SPY HP 1M", "SPY STATS 5Y", "SPY SEAS", "SPY ROLL W3M 10Y", "AAPL FA BS Q", "AAPL TECH MACD",
               "CORR SPY TLT GLD", "COMP SPY QQQ GLD 5Y", "BT SPY SMAX 50 200 COST 10", "PORT SPY 60 TLT 40 Q 10Y",
               "SPRD SPY QQQ WIN 126 ENTRY 2.5", "EVT SPY DROP 5 10", "EVT SPY WHEN VIX.INDX ABOVE 30", "ROT SPY EFA EEM TLT GLD LB 6 TOP 2 ABS",
               "CCMP CPI USA JPN DEU 40Y", "YCRV REAL", "GOVT 2Y", "IDEAS ALL", "HELP SPRD",
               "GRID ROT SPY EFA TLT GLD LB 3-12/3 TOP 1-2", "GRID BT SPY SMA 100-200/50 METRIC CAGR", "WF BT SPY SMA 100-200/50 FIT 5Y",
               "XSEC GSPC.INDX MOM Q5 M 2010", "ROT SPY EFA TLT GLD LB 6 COST 5"]


def test_a_command_built_from_its_fields_draws_the_same_screen(page):
    page.click("[data-layout='1']")
    for cmd in SAME_SCREEN:
        built = page.evaluate("(c) => { const r = QF.parse(c); return QF.build(r.def, r.v); }", cmd)
        a = screen_text(run(page, cmd, wait=2.0))
        b = screen_text(run(page, built, wait=2.0))
        assert a == b, (cmd, built)


def click_strip(p, key, text):
    p.locator(f".pstrip .sf[data-key='{key}'] button", has_text=text).first.click()


def test_settings_strip_rewrites_the_command_and_runs_it(page):
    page.click("[data-layout='1']")
    p = run(page, "SPY GP")
    click_strip(p, "per", "5Y")
    assert p.locator(".cmd").input_value() == "SPY GP 5Y"
    p.locator(".pstrip .run").click()
    page.wait_for_timeout(2000)
    by_strip = screen_text(p)
    assert by_strip == screen_text(run(page, "SPY GP 5Y", wait=2.0))

    p = run(page, "AAPL FA")
    click_strip(p, "stmt", "Balance sheet")
    click_strip(p, "freq", "Quarterly")
    assert p.locator(".cmd").input_value() == "AAPL FA BS Q"

    p = run(page, "ROT SPY EFA EEM TLT GLD", wait=2.5)
    p.locator(".pstrip .sf[data-key='lb'] button[title='Lookback down']").click()
    p.locator(".pstrip .sf[data-key='top'] button[title='Assets held up']").click()
    p.locator(".pstrip .sf[data-key='abs'] button").click()
    assert p.locator(".cmd").input_value() == "ROT SPY EFA EEM TLT GLD MAX LB 11 TOP 2 ABS"
    p.locator(".pstrip .run").click()
    page.wait_for_timeout(2500)
    assert screen_text(p) == screen_text(run(page, "ROT SPY EFA EEM TLT GLD LB 11 TOP 2 ABS", wait=2.5))

    p = run(page, "EVT SPY DROP 5 10", wait=2.5)
    p.locator(".pstrip .sf[data-key='cond'] select").select_option("WHEN")
    assert p.locator(".cmd").input_value() == "EVT SPY WHEN VIX.INDX ABOVE 30 MAX"
    p.locator(".pstrip .sf[data-key='per'] button", has_text="20Y").click()
    assert p.locator(".cmd").input_value() == "EVT SPY WHEN VIX.INDX ABOVE 30 20Y"

    # Typing in the command line moves the fields.
    inp = p.locator(".cmd")
    inp.fill("CORR SPY TLT 10Y")
    inp.dispatch_event("input")
    assert p.locator(".pstrip .sf[data-key='per'] button.on").inner_text() == "10Y"
    assert p.locator(".pstrip .sf[data-key='syms'] .chip").count() == 2


def test_function_finder_runs_on_the_panel_symbol(page):
    page.click("[data-layout='1']")
    run(page, "MSFT GP")
    page.keyboard.press("Control+k")
    page.keyboard.type("dividend")
    assert page.locator("#finder .fi.on .fc").inner_text() == "DVD"
    page.keyboard.press("Enter")
    page.wait_for_timeout(1000)
    assert page.locator("#finder").is_hidden()
    assert page.locator(".panel").nth(0).locator(".cmd").input_value() == "MSFT DVD"
    page.click("#finderbtn")
    page.keyboard.type("find a symbol")
    page.keyboard.press("Enter")  # SRCH needs a name: the command waits in the line
    assert page.locator(".panel").nth(0).locator(".cmd").input_value() == "SRCH "


def test_typing_hints_complete_and_hide(page):
    page.click("[data-layout='1']")
    p = page.locator(".panel").nth(0)
    inp = p.locator(".cmd")
    inp.click()
    inp.fill("")
    inp.type("ROT SPY EFA L")
    assert p.locator(".phints").is_visible()
    assert "LB" in p.locator(".phints .hi.on").inner_text()
    inp.press("Tab")
    assert inp.input_value() == "ROT SPY EFA LB "
    inp.type("6")
    assert "now 6" in p.locator(".phints").inner_text()
    inp.press("Escape")
    assert p.locator(".phints").is_hidden()
    inp.press("Escape")  # the second Escape restores the current command, as before
    assert inp.input_value() == p.evaluate("() => panels[0].cmd")
    inp.fill("")
    inp.type("SPY G")
    page.keyboard.press("F1")
    page.wait_for_timeout(800)
    assert p.locator(".ptitle").inner_text().startswith("HELP G")


def test_next_steps_carry_the_settings(page):
    p = run(page, "CORR SPY TLT GLD 5Y", wait=2.0)
    btn = p.locator(".pnext button", has_text="SPRD")
    assert btn.get_attribute("data-cmd-next") == "SPRD SPY TLT 5Y"
    btn.click(modifiers=["ControlOrMeta"])  # Ctrl and click (Cmd on a Mac): the next panel
    page.wait_for_timeout(1500)
    assert page.locator(".panel").nth(1).locator(".cmd").input_value() == "SPRD SPY TLT 5Y"
    assert p.locator(".cmd").input_value() == "CORR SPY TLT GLD 5Y"


def test_symbol_menu_opens_functions_on_a_symbol(page):
    p = run(page, "MOVERS", panel=1, wait=2.5)
    p.locator("td.sym", has_text="AAA").first.click()
    menu = page.locator("#symmenu")
    assert menu.is_visible() and menu.locator(".mh").inner_text() == "AAA"
    menu.locator(".mi", has_text="Price chart").click()
    page.wait_for_timeout(1000)
    assert p.locator(".cmd").input_value() == "AAA GP 1Y"
    p = run(page, "TOP", panel=2, wait=1.5)
    p.locator(".news-item [data-sym]").first.click()
    page.locator("#symmenu .mi", has_text="Return and risk").click(modifiers=["ControlOrMeta"])
    page.wait_for_timeout(1500)
    assert page.locator(".panel").nth(3).locator(".cmd").input_value() == "AAA STATS 10Y"


# ---------- version 1.4: GRID, WF, XSEC ----------

def sharpe_in(p, row_text):
    """The Sharpe column of the statistics table row whose first cell is row_text."""
    heads = p.locator(".pbody table").first.locator("th").all_inner_texts()
    row = p.locator(".pbody table").first.locator("tr", has_text=row_text).first
    return row.locator("td").nth(heads.index("Sharpe")).inner_text().strip()


def test_a_grid_cell_is_the_base_screen_run(page):
    page.click("[data-layout='1']")
    p = run(page, "GRID BT SPY SMA 100-200/100", wait=4)
    cell = p.locator("td.gcell").nth(1).inner_text().strip()  # SMA 200: the latest start, so the same period as BT
    assert cell == sharpe_in(run(page, "BT SPY SMA 200", wait=3), "Rule")
    p = run(page, "GRID ROT SPY EFA TLT GLD LB 6-12/6", wait=4)
    cell = p.locator("td.gcell").nth(1).inner_text().strip()  # LB 12 with the GRID's 5 basis points
    assert cell == sharpe_in(run(page, "ROT SPY EFA TLT GLD LB 12 COST 5", wait=3), "Rotation")
    # Clicking a cell opens that run.
    p = run(page, "GRID BT SPY SMA 100-200/100", wait=4)
    p.locator("td.gcell").nth(0).click()
    page.wait_for_timeout(2500)
    assert p.locator(".cmd").input_value() == "BT SPY SMA 100"


def test_research_screens_of_version_1_4_render(page):
    page.click("[data-layout='1']")
    for cmd, need in [("GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3", "td.gcell"), ("GRID SPRD SPY QQQ WIN 126-252/126 ENTRY 1-2/0.5", "td.gcell"),
                      ("GRID EVT SPY WHEN VIX.INDX ABOVE 20-40/10", "td.gcell"), ("WF ROT SPY EFA EEM TLT GLD LB 3-12/3 TOP 1-2 FIT 3Y", ".folds"),
                      ("WF SPRD SPY QQQ WIN 126-252/126 ENTRY 1-2/1", ".folds"), ("XSEC GSPC.INDX MOM Q5 M 2010", ".warnbox"),
                      ("XSEC GSPC.INDX QUALITY Q3 Q 2012", ".warnbox"), ("XSEC GSPC.INDX VALUE Q5 M 2012", ".warnbox")]:
        p = run(page, cmd, wait=6)
        assert p.locator(".pbody .err").count() == 0, (cmd, p.locator(".pbody").inner_text()[:300])
        assert p.locator(f".pbody {need}").count() > 0, cmd
    p = run(page, "GRID ROT SPY EFA LB 1-40 TOP 1-20", wait=1)
    assert "limit is 400" in p.locator(".pbody .err").inner_text()


def test_walk_forward_folds_are_calendar_years(page):
    page.click("[data-layout='1']")
    p = run(page, "WF ROT SPY EFA EEM TLT GLD LB 3-12/3 TOP 1-2 FIT 5Y TEST 1Y", wait=6)
    tests = [t for t in p.locator(".pbody table").last.locator("tbody tr td:nth-child(2)").all_inner_texts()]
    years = [int(t[:4]) for t in tests]
    assert years == list(range(years[0], years[0] + len(years)))
    assert tests[-1].endswith("to date")


def test_index_movers_rank_the_best_and_worst_members(page):
    p = run(page, "IMOV", panel=2, wait=3)
    body = p.locator(".pbody")
    codes = body.locator("td.sym").all_inner_texts()
    assert codes[:10] == [f"M{i:02d}" for i in range(39, 29, -1)]  # best 10, best first
    assert codes[10:] == [f"M{i:02d}" for i in range(10)]  # worst 10, worst first
    assert "20 of 40 members up" in body.inner_text()
    assert body.locator("tr.sect").all_text_contents() == ["Best 10 today", "Worst 10 today"]
    body.locator("tr.cmdrow").first.click()
    page.wait_for_timeout(800)
    assert p.locator(".cmd").input_value() == "M39 GP"


def test_remembered_home_panels_move_to_the_new_home_once(page):
    page.evaluate("""localStorage.setItem("qslterm.panels", JSON.stringify(["MKT", "MOVERS", "IMOV", "DAY"])); localStorage.removeItem("qslterm.home151")""")
    page.reload()
    page.wait_for_timeout(3000)
    assert [page.locator(".panel").nth(i).locator(".cmd").input_value() for i in range(4)] == ["MKT", "IMOV", "FUT", "DAY"]
    run(page, "MOVERS", panel=1, wait=1.5)  # chosen by hand afterwards: kept on the next load
    page.reload()
    page.wait_for_timeout(3000)
    assert page.locator(".panel").nth(1).locator(".cmd").input_value() == "MOVERS"


def test_scripts_load_at_a_versioned_address(page):
    srcs = page.eval_on_selector_all("script[src]", "els => els.map(e => e.getAttribute('src'))")
    own = [s for s in srcs if s.startswith("static/")]  # TradingView's futures widget adds its own script
    assert len(own) >= 6 and all("?v=" in s for s in own)
