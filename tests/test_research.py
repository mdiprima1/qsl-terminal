"""Version 1.4 calculations in analytics.js (GRID, WF, XSEC), checked against independent Python calculations under Node.

Each test builds its inputs in Python, computes the expected answer here from the definitions in analytics.js, runs the
JavaScript function and compares. Skipped when Node is not installed.
"""

import datetime as dt
import json
import math
import random
import shutil
import statistics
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


def bdays(start, n):
    d, out = start, []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += dt.timedelta(days=1)
    return out


def walk(seed, n, drift=0.0003, vol=0.01, start=dt.date(2010, 1, 4)):
    rnd = random.Random(seed)
    v, out = 100.0, []
    for d in bdays(start, n):
        out.append({"date": d, "value": v})
        v *= 1 + drift + vol * rnd.gauss(0, 1)
    return out


# ---------- turnover and grid summary ----------

def test_one_way_turnover():
    assert run_js("QA.oneWay([0], [1])", None) == 1
    assert run_js("QA.oneWay([1, 0], [0, 1])", None) == 1
    assert run_js("QA.oneWay([0.5, 0.5, 0], [0, 0.5, 0.5])", None) == pytest.approx(0.5)
    assert run_js("QA.oneWay([1, -1], [0, 0])", None) == 1


def py_grid_summary(v, higher=True, baseline=None):
    R, C, s = len(v), len(v[0]), (1 if higher else -1)

    def nb(r, c):
        return [v[r + a][c + b] for a in (-1, 0, 1) for b in (-1, 0, 1)
                if (a or b) and 0 <= r + a < R and 0 <= c + b < C]

    cells = [(r, c) for r in range(R) for c in range(C)]
    br, bc = max(cells, key=lambda rc: (s * v[rc[0]][rc[1]], -rc[0], -rc[1]))
    iso = max((rc for rc in cells if rc != (br, bc)), key=lambda rc: (s * (v[rc[0]][rc[1]] - statistics.median(nb(*rc))), -rc[0], -rc[1]))
    above = sum(1 for r, c in cells if s * (v[r][c] - baseline) > 0) if baseline is not None else None
    return (br, bc), statistics.median(nb(br, bc)), iso, above


@pytest.mark.parametrize("higher", [True, False])
def test_grid_summary(higher):
    rnd = random.Random(3)
    v = [[round(rnd.uniform(-1, 1), 4) for _ in range(7)] for _ in range(5)]
    got = run_js(f"QA.gridSummary(D, {{ higher: {json.dumps(higher)}, baseline: 0.1 }})", v)
    best, nbm, iso, above = py_grid_summary(v, higher, 0.1)
    assert (got["best"]["r"], got["best"]["c"]) == best
    assert got["best"]["nbMedian"] == pytest.approx(nbm)
    assert (got["isolated"]["r"], got["isolated"]["c"]) == iso
    assert got["above"] == above and got["total"] == 35


def test_range_values():
    assert run_js("QA.rangeValues(1, 12, 1)", None) == list(range(1, 13))
    assert run_js("QA.rangeValues(1, 3, 0.5)", None) == [1, 1.5, 2, 2.5, 3]
    assert run_js("QA.rangeValues(20, 100, 30)", None) == [20, 50, 80]


# ---------- rotation with costs ----------

def test_rotation_cost_is_charged_on_each_change_of_holdings():
    a, b, c = walk(1, 900), walk(2, 900), walk(3, 900)
    free = run_js("QA.rotation(D, ['A','B','C'], { lookback: 3, top: 1 })", [a, b, c])
    paid = run_js("QA.rotation(D, ['A','B','C'], { lookback: 3, top: 1, costBps: 10 })", [a, b, c])
    w = paid["weights"]
    traded = sum(sum(abs(x - y) for x, y in zip(w[i], w[i - 1])) for i in range(1, len(w)))
    expected = free["full"][-1]["value"]  # the free run, times the cost of each trade that has a following day
    factor = 1.0
    for i in range(1, len(w)):
        t = sum(abs(x - y) for x, y in zip(w[i], w[i - 1]))
        if t and i + 1 < len(w):
            factor *= 1 - t * 0.001
    assert traded > 0
    assert paid["full"][-1]["value"] == pytest.approx(expected * factor, rel=1e-12)
    # Without costs the result is unchanged from version 1.3.
    assert free["equity"][-1]["value"] == pytest.approx(free["full"][-1]["value"] / free["full"][[p["date"] for p in free["full"]].index(free["start"])]["value"])


# ---------- walk-forward ----------

def py_walk_forward(dates, rets, fit_years, test_years, rf):
    def add(d, y):
        t = dt.date.fromisoformat(d)
        m = t.month - 1 + round(y * 12)
        yr, mo = t.year + m // 12, m % 12 + 1
        day = min(t.day, [31, 29 if yr % 4 == 0 and (yr % 100 or yr % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1])
        return dt.date(yr, mo, day).isoformat()

    def first_at_or_after(d):
        return next((i for i, x in enumerate(dates) if x >= d), len(dates))

    def sharpe(xs):
        return statistics.mean(xs) / statistics.stdev(xs) * math.sqrt(252)

    folds, oos = [], []
    ts = add(dates[0], fit_years)
    if ts[5:] != "01-01":
        ts = f"{int(ts[:4]) + 1}-01-01"
    while True:
        a = first_at_or_after(ts)
        if a >= len(dates):
            break
        te = add(ts, test_years)
        b = min(len(dates), first_at_or_after(te))
        f0 = first_at_or_after(add(ts, -fit_years))
        scores = [sharpe([r[i] - rf for i in range(max(1, f0), a)]) for r in rets]
        c = max(range(len(rets)), key=lambda k: (scores[k], -k))
        folds.append((c, scores[c]))
        oos += [rets[c][i] - rf for i in range(a, b)]
        if b >= len(dates):
            break
        ts = te
    return folds, sharpe(oos)


def test_walk_forward_picks_best_fit_and_joins_test_windows():
    dates = bdays(dt.date(2012, 1, 2), 2600)
    rnd = random.Random(9)
    rets = [[0.0] + [0.0002 * k + 0.01 * rnd.gauss(0, 1) for _ in range(len(dates) - 1)] for k in range(4)]
    rf = 0.00005
    got = run_js("QA.walkForward(D.dates, D.rets, { fitYears: 3, testYears: 1, rf: D.dates.map(() => D.rf) })", {"dates": dates, "rets": rets, "rf": rf})
    folds, oos_sharpe = py_walk_forward(dates, rets, 3, 1, rf)
    assert [f["cand"] for f in got["folds"]] == [c for c, _ in folds]
    assert [f["fitSharpe"] for f in got["folds"]] == pytest.approx([s for _, s in folds])
    assert got["oosSharpe"] == pytest.approx(oos_sharpe)
    assert got["isSharpe"] == pytest.approx(statistics.mean(s for _, s in folds))
    assert got["changes"] == sum(1 for i in range(1, len(folds)) if folds[i][0] != folds[i - 1][0])
    assert got["folds"][0]["testStart"] == "2016-01-01" and all(f["testStart"][5:] <= "01-03" for f in got["folds"])


def test_walk_forward_charges_the_trade_between_candidates():
    dates = bdays(dt.date(2015, 1, 1), 800)
    # Candidate 0 is always in the asset, candidate 1 always out; each fold flips which one fits best.
    rets = [[0.0] * len(dates), [0.0] * len(dates)]
    for i in range(1, len(dates)):
        yr = int(dates[i][:4])
        rets[0][i] = 0.001 if yr % 2 else -0.001
        rets[1][i] = -rets[0][i]
    w = [[[1.0]] * len(dates), [[0.0]] * len(dates)]
    got = run_js("QA.walkForward(D.dates, D.rets, { fitYears: 1, testYears: 1, weights: D.w, costBps: 10, pick: 'cagr' })",
                 {"dates": dates, "rets": rets, "w": w})
    switches = got["changes"]
    assert switches >= 1
    raw = math.prod(1 + rets[f["cand"]][i] for f in got["folds"] for i in range(dates.index(f["testStart"]), dates.index(f["testEnd"]) + 1))
    assert got["equity"][-1]["value"] == pytest.approx(raw * (1 - 0.001) ** switches)


# ---------- cross-sectional sort ----------

def py_ranks(a):
    order = sorted(range(len(a)), key=lambda i: a[i])
    r = [0.0] * len(a)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and a[order[j + 1]] == a[order[i]]:
            j += 1
        for k in range(i, j + 1):
            r[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def py_spearman(a, b):
    ra, rb = py_ranks(a), py_ranks(b)
    return statistics.correlation(ra, rb)


def month_list(start_year, n):
    out, y, m = [], start_year, 1
    for _ in range(n):
        out.append(f"{y}-{m:02d}-28")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def test_spearman_with_ties():
    a, b = [1, 2, 2, 3, 5, 5, 5], [3, 1, 4, 1, 5, 9, 2]
    assert run_js("QA.spearman(D.a, D.b)", {"a": a, "b": b}) == pytest.approx(py_spearman(a, b))


def test_cross_section_momentum_groups_and_ic():
    rnd = random.Random(5)
    months = month_list(2005, 60)
    prices = {}
    for k in range(40):
        v, rows = 50.0, []
        for d in months:
            rows.append({"date": d, "value": v, "close": v})
            v *= 1 + 0.004 * (k % 7) / 6 + 0.06 * rnd.gauss(0, 1)
        prices[f"S{k:02d}"] = rows
    got = run_js("QA.crossSection(D, { signal: 'MOM', groups: 5, hold: 1, from: '2006-06' })", prices)

    val = {s: {r["date"][:7]: r["value"] for r in rows} for s, rows in prices.items()}
    keys = [d[:7] for d in months]
    t0 = keys.index("2006-06")
    exp_ic, exp_groups = [], []
    for t in range(t0, len(keys) - 1):
        rows = []
        for s in prices:
            if t - 12 < 0:
                continue
            sig = val[s][keys[t - 1]] / val[s][keys[t - 12]] - 1
            rows.append((sig, val[s][keys[t + 1]] / val[s][keys[t]] - 1, s))
        rows.sort(key=lambda x: x[0])
        groups = [[] for _ in range(5)]
        for i, row in enumerate(rows):
            groups[i * 5 // len(rows)].append(row[1])
        exp_groups.append([statistics.mean(g) for g in groups])
        exp_ic.append(py_spearman([r[0] for r in rows], [r[1] for r in rows]))
    assert len(got["periods"]) == len(exp_ic)
    assert [p["ic"] for p in got["periods"]] == pytest.approx(exp_ic)
    assert [p["groupRets"] for p in got["periods"]] == [pytest.approx(g) for g in exp_groups]
    assert got["icMean"] == pytest.approx(statistics.mean(exp_ic))
    assert got["icT"] == pytest.approx(statistics.mean(exp_ic) / (statistics.stdev(exp_ic) / math.sqrt(len(exp_ic))))
    top = [g[4] for g in exp_groups]
    assert got["groupStats"][4]["annual"] == pytest.approx(math.prod(1 + x for x in top) ** (12 / len(top)) - 1)
    ls = [g[4] - g[0] for g in exp_groups]
    assert got["longShort"]["sharpe"] == pytest.approx(statistics.mean(ls) / statistics.stdev(ls) * math.sqrt(12))


def test_cross_section_value_uses_only_filed_quarters():
    months = month_list(2010, 30)
    prices, fund = {}, {}
    for k in range(12):
        prices[f"S{k}"] = [{"date": d, "value": 10 + k, "close": 20 + k} for d in months]
        # The book value jumps in a quarter filed in 2011-05; before that filing the old value must be used.
        fund[f"S{k}"] = [{"date": "2010-12-31", "filed": "2011-02-15", "equity": 100 + 30 * k, "netIncome": 1, "shares": 10},
                         {"date": "2011-03-31", "filed": "2011-05-10", "equity": 1000 - 50 * k, "netIncome": 1, "shares": 10}]
    got = run_js("QA.crossSection(D.p, { signal: 'VALUE', groups: 3, hold: 1, from: '2011-03', fund: D.f })", {"p": prices, "f": fund})
    # In 2011-03 and 2011-04 only the first quarter is known: book/price rises with k, so S11 is in the top group.
    # From 2011-05 the second quarter is known: book/price falls with k. The IC sign flips accordingly only if returns
    # are flat; here prices are flat, so check the turnover of the top group instead: it changes completely in 2011-05.
    p = {x["month"]: x for x in got["periods"]}
    assert p["2011-04"]["turnover"][2] == 0
    assert p["2011-05"]["turnover"][2] == 1
