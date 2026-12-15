"""QSL Terminal analytics.js, checked against an independent Python calculation on synthetic and fixed series.

Each test builds a price series in Python, computes the expected figure here from first principles, runs the
JavaScript function under Node, and compares. Skipped when Node is not installed.
"""

import datetime as dt
import json
import math
import random
import shutil
import subprocess
from pathlib import Path

import pytest

JS = Path(__file__).resolve().parents[1] / "terminal" / "static" / "analytics.js"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node not installed")


def run_js(expr: str, data) -> object:
    script = f"const QA = require({json.dumps(str(JS))}); const D = JSON.parse(require('fs').readFileSync(0, 'utf8')); " \
             f"process.stdout.write(JSON.stringify({expr}));"
    out = subprocess.run([NODE, "-e", script], input=json.dumps(data), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def business_days(start: dt.date, n: int):
    d, out = start, []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += dt.timedelta(days=1)
    return out


def series(seed=7, n=1600, drift=0.0004, vol=0.012):
    rnd = random.Random(seed)
    dates = business_days(dt.date(2019, 1, 2), n)
    v, out = 100.0, []
    for d in dates:
        out.append({"date": d, "value": v})
        v *= 1 + drift + vol * rnd.gauss(0, 1)
    return out


def py_stats(s, rf_annual_pct=None):
    vals = [p["value"] for p in s]
    rs = [vals[i] / vals[i - 1] - 1 for i in range(1, len(vals))]
    days = (dt.date.fromisoformat(s[-1]["date"]) - dt.date.fromisoformat(s[0]["date"])).days
    cagr = (vals[-1] / vals[0]) ** (365.25 / days) - 1
    m = sum(rs) / len(rs)
    sd = math.sqrt(sum((r - m) ** 2 for r in rs) / (len(rs) - 1))
    rf = (rf_annual_pct or 0) / 100 / 252
    ex = [r - rf for r in rs]
    me = sum(ex) / len(ex)
    sde = math.sqrt(sum((r - me) ** 2 for r in ex) / (len(ex) - 1))
    down = math.sqrt(sum(min(r, 0) ** 2 for r in ex) / len(ex))
    peak, mdd = -1e18, 0.0
    for v in vals:
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    return {"cagr": cagr, "vol": sd * math.sqrt(252), "sharpe": me / sde * math.sqrt(252), "sortino": me / down * math.sqrt(252), "maxDd": mdd}


@pytest.mark.parametrize("rf", [None, 4.0])
def test_stats_match_python(rf):
    s = series()
    rfs = [{"date": s[0]["date"], "value": rf}] if rf else None
    got = run_js("QA.stats(D.s, {rf: D.rf})", {"s": s, "rf": rfs})
    want = py_stats(s, rf)
    for k, v in want.items():
        assert got[k] == pytest.approx(v, rel=1e-9, abs=1e-12), k


def test_drawdown_on_known_path():
    s = [{"date": f"2020-01-{d:02d}", "value": v} for d, v in [(1, 100), (2, 120), (3, 90), (6, 60), (7, 130), (8, 117)]]
    got = run_js("QA.drawdowns(D)", s)
    assert got["maxDd"] == pytest.approx(60 / 120 - 1)
    assert got["maxStart"] == "2020-01-02" and got["maxTrough"] == "2020-01-06"
    assert got["current"] == pytest.approx(117 / 130 - 1)


def test_correlation_and_beta():
    a = series(seed=1)
    rnd = random.Random(3)
    ra = [a[i]["value"] / a[i - 1]["value"] - 1 for i in range(1, len(a))]
    b_vals, v = [100.0], 100.0
    for r in ra:  # b = 0.5 * a + noise, so beta of b on a is near 0.5
        v *= 1 + 0.5 * r + 0.004 * rnd.gauss(0, 1)
        b_vals.append(v)
    b = [{"date": a[i]["date"], "value": b_vals[i]} for i in range(len(a))]
    rb = [b_vals[i] / b_vals[i - 1] - 1 for i in range(1, len(b_vals))]
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    beta = cov / sum((x - ma) ** 2 for x in ra)
    corr = cov / math.sqrt(sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb))
    got = run_js("QA.stats(D.b, {bench: D.a})", {"a": a, "b": b})
    assert got["beta"] == pytest.approx(beta, rel=1e-9)
    assert got["corrBench"] == pytest.approx(corr, rel=1e-9)


def test_sma_rule_has_no_lookahead_and_matches_python():
    s = series(seed=11, n=900)
    n, cost = 50, 5 / 10000
    vals = [p["value"] for p in s]
    pos = [0] * len(vals)
    for i in range(len(vals)):
        if i >= n - 1:
            pos[i] = 1 if vals[i] > sum(vals[i - n + 1:i + 1]) / n else 0
    eq = [1.0]
    for i in range(1, len(vals)):
        p, pp = pos[i - 1], pos[i - 2] if i >= 2 else 0
        r = vals[i] / vals[i - 1] - 1 if p else 0.0
        eq.append(eq[-1] * (1 + r) * (1 - abs(p - pp) * cost))
    got = run_js("QA.backtest(D, {type: 'SMA', n: 50}, {costBps: 5})", s)
    assert got["equity"][-1]["value"] == pytest.approx(eq[-1], rel=1e-9)
    # A price jump on day t cannot change the return earned on day t.
    s2 = [dict(p) for p in s]
    s2[600]["value"] *= 1.5
    for p in s2[601:]:
        p["value"] *= 1.5
    g2 = run_js("QA.backtest(D, {type: 'SMA', n: 50}, {costBps: 0})", s2)
    g1 = run_js("QA.backtest(D, {type: 'SMA', n: 50}, {costBps: 0})", s)
    assert g2["position"][599] == g1["position"][599]


def test_portfolio_monthly_rebalance():
    a, b = series(seed=2, n=300), series(seed=5, n=300, drift=0.0001)
    va, vb = [p["value"] for p in a], [p["value"] for p in b]
    ha, hb, value = 0.6, 0.4, 1.0
    for i in range(1, len(va)):
        ha *= va[i] / va[i - 1]
        hb *= vb[i] / vb[i - 1]
        value = ha + hb
        if i < len(va) - 1 and a[i]["date"][:7] != a[i + 1]["date"][:7]:
            ha, hb = 0.6 * value, 0.4 * value
    got = run_js("QA.portfolio([D.a, D.b], [60, 40], 'M')", {"a": a, "b": b})
    assert got["equity"][-1]["value"] == pytest.approx(value, rel=1e-12)


def test_seasonality_months():
    s = series(seed=9, n=2600)
    ends = {}
    for p in s:
        ends[p["date"][:7]] = p
    keys = sorted(ends)
    by = {m: [] for m in range(1, 13)}
    for k0, k1 in zip(keys, keys[1:]):
        by[int(k1[5:7])].append(ends[k1]["value"] / ends[k0]["value"] - 1)
    got = run_js("QA.seasonality(D).months", s)
    for m in range(1, 13):
        assert got[m - 1]["n"] == len(by[m])
        assert got[m - 1]["mean"] == pytest.approx(sum(by[m]) / len(by[m]), rel=1e-9)


def test_earnings_reaction_windows():
    s = [{"date": d, "value": v} for d, v in [("2026-01-05", 100), ("2026-01-06", 110), ("2026-01-07", 99), ("2026-01-08", 100)]]
    ev = [{"reportDate": "2026-01-06", "timing": "BeforeMarket"}, {"reportDate": "2026-01-06", "timing": "AfterMarket"},
          {"reportDate": "2026-01-06", "timing": None}, {"reportDate": "2026-01-04", "timing": "AfterMarket"}]
    got = run_js("QA.earningsReaction(D.s, D.e, null)", {"s": s, "e": ev})
    assert got[0]["reaction"] == pytest.approx(0.10)          # 5 Jan close to 6 Jan close
    assert got[1]["reaction"] == pytest.approx(99 / 110 - 1)  # 6 Jan close to 7 Jan close
    assert got[2]["reaction"] == pytest.approx(-0.01)         # 5 Jan close to 7 Jan close
    assert len(got) == 3                                      # a Sunday report before the first close has no prior day
