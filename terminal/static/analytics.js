/* QSL Terminal analytics: pure functions over daily price series. No network, no page; the browser loads this file
 * before terminal.js, and tests/test_terminal_analytics.py runs it under Node against an independent Python calculation.
 *
 * Conventions (stated once, used everywhere):
 *  - A series is [{date: "YYYY-MM-DD", value: number}] in ascending date order; values are dividend-adjusted closes.
 *  - Daily return r_t = v_t / v_{t-1} - 1.
 *  - Compound annual growth rate (CAGR) = (v_end / v_start)^(365.25 / calendar days) - 1.
 *  - Volatility = sample standard deviation of daily returns x sqrt(252).
 *  - Sharpe ratio = mean daily excess return / sample std of daily excess return x sqrt(252); excess over the 3-month
 *    T-bill when a rate series is given (annual %, converted to a daily rate / 252), otherwise over zero.
 *  - Sortino ratio = mean daily excess return / downside deviation (root mean square of negative excess returns) x sqrt(252).
 *  - Maximum drawdown (MaxDD) = largest fall from a running peak, as a negative fraction.
 */
(function (root) {
  "use strict";
  const DAY = 86400000;

  function returns(series) {
    const out = [];
    for (let i = 1; i < series.length; i++) out.push({ date: series[i].date, r: series[i].value / series[i - 1].value - 1 });
    return out;
  }
  function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN; }
  function std(a) {
    if (a.length < 2) return NaN;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
  }
  function years(a, b) { return (Date.parse(b) - Date.parse(a)) / (365.25 * DAY); }
  function cagr(series) {
    if (series.length < 2) return NaN;
    const y = years(series[0].date, series[series.length - 1].date);
    return y > 0 ? Math.pow(series[series.length - 1].value / series[0].value, 1 / y) - 1 : NaN;
  }
  /* Daily risk-free rate by date from an annual-percent series (e.g. 13-week T-bill); carried forward over gaps. */
  function rfLookup(rfSeries) {
    if (!rfSeries || !rfSeries.length) return () => 0;
    const s = rfSeries.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    let i = 0;
    return (date) => {
      while (i + 1 < s.length && s[i + 1].date <= date) i++;
      return s[i].date <= date ? s[i].value / 100 / 252 : s[0].value / 100 / 252;
    };
  }
  function drawdowns(series) {
    let peak = -Infinity, peakDate = null, maxDd = 0, maxStart = null, maxTrough = null, longest = 0, curStart = null;
    const path = [];
    for (const p of series) {
      if (p.value >= peak) {
        if (curStart) longest = Math.max(longest, (Date.parse(p.date) - Date.parse(curStart)) / DAY);
        peak = p.value; peakDate = p.date; curStart = null;
      } else if (!curStart) curStart = peakDate;
      const dd = p.value / peak - 1;
      path.push({ date: p.date, value: dd });
      if (dd < maxDd) { maxDd = dd; maxStart = peakDate; maxTrough = p.date; }
    }
    if (curStart) longest = Math.max(longest, (Date.parse(series[series.length - 1].date) - Date.parse(curStart)) / DAY);
    return { maxDd, maxStart, maxTrough, longestDays: Math.round(longest), current: path.length ? path[path.length - 1].value : NaN, path };
  }
  function periodEnds(series, unit) { // last observation of each month ("M") or year ("Y")
    const out = [];
    for (let i = 0; i < series.length; i++) {
      const k = unit === "Y" ? series[i].date.slice(0, 4) : series[i].date.slice(0, 7);
      const next = series[i + 1];
      if (!next || (unit === "Y" ? next.date.slice(0, 4) : next.date.slice(0, 7)) !== k) out.push(series[i]);
    }
    return out;
  }
  function periodReturns(series, unit) { // calendar returns; the first period starts from the first observation
    const ends = periodEnds(series, unit);
    const out = [];
    let prev = series[0];
    for (const e of ends) {
      if (e.date !== series[0].date) out.push({ key: unit === "Y" ? e.date.slice(0, 4) : e.date.slice(0, 7), r: e.value / prev.value - 1, partial: out.length === 0 && prev === series[0] });
      prev = e;
    }
    return out;
  }
  function rolling(series, yrs) { // annualised return over every window of `yrs` years ending on each month end
    const ends = periodEnds(series, "M");
    const out = [];
    for (let i = 0; i < ends.length; i++) {
      const target = new Date(Date.parse(ends[i].date) - yrs * 365.25 * DAY).toISOString().slice(0, 10);
      let j = -1;
      for (let k = 0; k < series.length && series[k].date <= target; k++) j = k;
      if (j < 0 || years(series[0].date, target) < 0) continue;
      out.push({ date: ends[i].date, r: Math.pow(ends[i].value / series[j].value, 1 / yrs) - 1 });
    }
    return out;
  }
  function align(seriesList) { // keep the dates present in every series
    const sets = seriesList.map((s) => new Map(s.map((p) => [p.date, p.value])));
    const dates = seriesList[0].map((p) => p.date).filter((d) => sets.every((m) => m.has(d)));
    return seriesList.map((_, i) => dates.map((d) => ({ date: d, value: sets[i].get(d) })));
  }
  function correlation(a, b) {
    const n = Math.min(a.length, b.length);
    if (n < 3) return NaN;
    const ma = mean(a.slice(0, n)), mb = mean(b.slice(0, n));
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
    return sab / Math.sqrt(saa * sbb);
  }
  function stats(series, opts = {}) {
    const rs = returns(series);
    const rf = rfLookup(opts.rf);
    const ex = rs.map((x) => x.r - rf(x.date));
    const down = Math.sqrt(mean(ex.map((x) => (x < 0 ? x * x : 0))));
    const dd = drawdowns(series);
    const yr = periodReturns(series, "Y");
    const mo = periodReturns(series, "M");
    const full = yr.filter((y) => !y.partial);
    const out = {
      start: series[0].date, end: series[series.length - 1].date, years: years(series[0].date, series[series.length - 1].date),
      total: series[series.length - 1].value / series[0].value - 1, cagr: cagr(series), vol: std(rs.map((x) => x.r)) * Math.sqrt(252),
      sharpe: (mean(ex) / std(ex)) * Math.sqrt(252), sortino: (mean(ex) / down) * Math.sqrt(252),
      maxDd: dd.maxDd, maxDdStart: dd.maxStart, maxDdTrough: dd.maxTrough, longestDdDays: dd.longestDays, currentDd: dd.current,
      bestYear: full.length ? full.reduce((a, b) => (b.r > a.r ? b : a)) : null, worstYear: full.length ? full.reduce((a, b) => (b.r < a.r ? b : a)) : null,
      positiveMonths: mo.length ? mo.filter((m) => m.r > 0).length / mo.length : NaN, years_: yr, drawdownPath: dd.path,
      rfUsed: !!(opts.rf && opts.rf.length),
    };
    out.calmar = out.maxDd < 0 ? out.cagr / -out.maxDd : NaN;
    if (opts.bench && opts.bench.length > 2) {
      const [a, b] = align([series, opts.bench]);
      const ra = returns(a).map((x) => x.r), rb = returns(b).map((x) => x.r);
      const mb = mean(rb), ma = mean(ra);
      let cov = 0, vb = 0;
      for (let i = 0; i < ra.length; i++) { cov += (ra[i] - ma) * (rb[i] - mb); vb += (rb[i] - mb) ** 2; }
      out.beta = cov / vb;
      out.corrBench = correlation(ra, rb);
    }
    return out;
  }

  /* Seasonality: monthly returns grouped by calendar month; daily returns grouped by weekday (0 Sunday .. 6 Saturday). */
  function seasonality(series) {
    const mo = periodReturns(series, "M").filter((m) => !m.partial);
    const byMonth = Array.from({ length: 12 }, () => []);
    mo.forEach((m) => byMonth[Number(m.key.slice(5, 7)) - 1].push(m.r));
    const byDay = Array.from({ length: 7 }, () => []);
    returns(series).forEach((x) => byDay[new Date(x.date + "T00:00:00Z").getUTCDay()].push(x.r));
    const summ = (a) => {
      const s = a.slice().sort((x, y) => x - y);
      return { n: a.length, mean: mean(a), median: s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN,
        positive: a.length ? a.filter((x) => x > 0).length / a.length : NaN, best: s[s.length - 1], worst: s[0] };
    };
    return { months: byMonth.map(summ), weekdays: byDay.map(summ), monthly: mo };
  }

  /* Quick rule test. The signal uses closes up to day t; the position applies from day t+1 (no look-ahead).
   * Out of the market the strategy earns the risk-free rate (0 if none given). Costs: `costBps` per unit of turnover. */
  function smaSeries(vals, n) {
    const out = new Array(vals.length).fill(NaN);
    let s = 0;
    for (let i = 0; i < vals.length; i++) { s += vals[i]; if (i >= n) s -= vals[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function backtest(series, rule, opts = {}) {
    const v = series.map((p) => p.value);
    const rf = rfLookup(opts.rf);
    const cost = (opts.costBps ?? 5) / 10000;
    const pos = new Array(v.length).fill(0); // position decided at close t, held during t+1
    if (rule.type === "SMA") {
      const m = smaSeries(v, rule.n);
      for (let i = 0; i < v.length; i++) pos[i] = isNaN(m[i]) ? 0 : v[i] > m[i] ? 1 : 0;
    } else if (rule.type === "SMAX") {
      const f = smaSeries(v, rule.fast), s = smaSeries(v, rule.slow);
      for (let i = 0; i < v.length; i++) pos[i] = isNaN(s[i]) ? 0 : f[i] > s[i] ? 1 : 0;
    } else if (rule.type === "MOM") { // time-series momentum, decided at each month end on the trailing n-month return
      let cur = 0;
      for (let i = 0; i < v.length; i++) {
        const monthEnd = i === v.length - 1 || series[i + 1].date.slice(0, 7) !== series[i].date.slice(0, 7);
        if (monthEnd) {
          const target = new Date(Date.parse(series[i].date) - rule.n * 30.4375 * DAY).toISOString().slice(0, 10);
          let j = -1;
          for (let k = 0; k <= i && series[k].date <= target; k++) j = k;
          if (j >= 0 && Date.parse(series[0].date) <= Date.parse(target)) cur = v[i] / v[j] - 1 > 0 ? 1 : 0;
        }
        pos[i] = cur;
      }
    } else throw new Error("unknown rule " + rule.type);
    const eq = [{ date: series[0].date, value: 1 }];
    let trades = 0, inMkt = 0;
    for (let i = 1; i < v.length; i++) {
      const p = pos[i - 1], pPrev = i >= 2 ? pos[i - 2] : 0;
      const turn = Math.abs(p - pPrev);
      if (turn) trades++;
      const r = p ? v[i] / v[i - 1] - 1 : rf(series[i].date);
      if (p) inMkt++;
      eq.push({ date: series[i].date, value: eq[i - 1].value * (1 + r) * (1 - turn * cost) });
    }
    return { equity: eq, trades, timeInMarket: inMkt / (v.length - 1), position: pos };
  }

  /* Portfolio of weighted assets, rebalanced to target weights at each month ("M"), quarter ("Q") or year ("A") end;
   * weights drift in between. Inputs are aligned on common dates. */
  function portfolio(seriesList, weights, freq = "M") {
    const al = align(seriesList);
    const n = al[0].length;
    const wsum = weights.reduce((a, b) => a + b, 0);
    const w = weights.map((x) => x / wsum);
    let hold = w.slice();
    const eq = [{ date: al[0][0].date, value: 1 }];
    let value = 1;
    const isEnd = (i) => {
      if (i === n - 1) return false;
      const a = al[0][i].date, b = al[0][i + 1].date;
      if (freq === "A") return a.slice(0, 4) !== b.slice(0, 4);
      if (freq === "Q") return a.slice(0, 7) !== b.slice(0, 7) && ["03", "06", "09", "12"].includes(a.slice(5, 7));
      return a.slice(0, 7) !== b.slice(0, 7);
    };
    for (let i = 1; i < n; i++) {
      let next = 0;
      hold = hold.map((h, k) => { const x = h * (al[k][i].value / al[k][i - 1].value); next += x; return x; });
      value = next;
      eq.push({ date: al[0][i].date, value });
      if (isEnd(i)) hold = w.map((x) => x * value);
    }
    return { equity: eq, aligned: al };
  }

  /* Price reaction to earnings. Before the open: close on the report day vs the previous close. After the close: next
   * close vs report-day close. Unknown timing: next close vs previous close (two days). Drift: close 5 and 20 trading
   * days after the reaction day vs the reaction-day close. Excess figures subtract the benchmark over the same days. */
  function earningsReaction(series, events, bench) {
    const idx = new Map(series.map((p, i) => [p.date, i]));
    const bmap = bench ? new Map(bench.map((p) => [p.date, p.value])) : null;
    const firstOnOrAfter = (d) => { for (let i = 0; i < series.length; i++) if (series[i].date >= d) return i; return -1; };
    const ret = (i0, i1) => (i0 >= 0 && i1 < series.length && i1 > i0 ? series[i1].value / series[i0].value - 1 : NaN);
    const bret = (i0, i1) => {
      if (!bmap || !(i0 >= 0 && i1 < series.length && i1 > i0)) return NaN;
      const a = bmap.get(series[i0].date), b = bmap.get(series[i1].date);
      return a && b ? b / a - 1 : NaN;
    };
    const out = [];
    for (const e of events) {
      let d = firstOnOrAfter(e.reportDate);
      if (d < 0 || d === 0) continue;
      // A report dated on a non-trading day counts as before the open of the next trading day.
      let i0, i1;
      if (e.timing === "BeforeMarket" || series[d].date !== e.reportDate) { i0 = d - 1; i1 = d; }
      else if (e.timing === "AfterMarket") { i0 = d; i1 = d + 1; }
      else { i0 = d - 1; i1 = d + 1; }
      if (i1 >= series.length) continue;
      const react = ret(i0, i1);
      out.push({ ...e, from: series[i0].date, to: series[i1].date, reaction: react, excess: react - bret(i0, i1),
        drift5: ret(i1, i1 + 5), drift20: ret(i1, i1 + 20), excess20: ret(i1, i1 + 20) - bret(i1, i1 + 20) });
    }
    return out;
  }


  /* ---- strategy-idea tools (version 1.2) ---- */

  /* Rolling mean and sample standard deviation of an array over `w` values ending at each index (NaN before). */
  function rollingMeanStd(x, w) {
    const m = new Array(x.length).fill(NaN), sd = new Array(x.length).fill(NaN);
    for (let i = w - 1; i < x.length; i++) {
      const win = x.slice(i - w + 1, i + 1);
      m[i] = mean(win); sd[i] = std(win);
    }
    return { m, sd };
  }

  /* Pair spread of A against B on common dates.
   *  ratio      A / B (adjusted closes)
   *  rel        relative total return, (A_t/A_0) / (B_t/B_0) - 1
   *  z          z-score of log(A/B) against its rolling mean and standard deviation over `window` days (past data only)
   *  beta       slope of A's daily returns on B's over the whole period (descriptive, uses the whole sample)
   *  hedged     log(A) - beta * log(B), rebased to 0 at the start (descriptive)
   *  corr       rolling correlation of daily returns over `corrWindow` days
   *  rule       mean-reversion test on z: short the spread (short A, long B) when z rises above +entry, long it when z
   *             falls below -entry, close when |z| falls below exit. The signal uses the close of day t; the position
   *             earns day t+1's return rA - rB; `costBps` is charged on each leg at each change of position. */
  function spread(a, b, opts = {}) {
    const window = opts.window ?? 252, corrWindow = opts.corrWindow ?? 60, entry = opts.entry ?? 2, exit = opts.exit ?? 0.5;
    const cost = (opts.costBps ?? 5) / 10000;
    const [A, B] = align([a, b]);
    const n = A.length;
    const lr = A.map((p, i) => Math.log(p.value / B[i].value));
    const { m, sd } = rollingMeanStd(lr, window);
    const z = lr.map((x, i) => (isNaN(m[i]) || !sd[i] ? NaN : (x - m[i]) / sd[i]));
    const ra = returns(A).map((x) => x.r), rb = returns(B).map((x) => x.r);
    const ma = mean(ra), mb = mean(rb);
    let cov = 0, vb = 0;
    for (let i = 0; i < ra.length; i++) { cov += (ra[i] - ma) * (rb[i] - mb); vb += (rb[i] - mb) ** 2; }
    const beta = cov / vb;
    const corr = new Array(n).fill(NaN);
    for (let i = corrWindow; i < n; i++) corr[i] = correlation(ra.slice(i - corrWindow, i), rb.slice(i - corrWindow, i));
    const pos = new Array(n).fill(0);
    let cur = 0;
    for (let i = 0; i < n; i++) {
      if (!isNaN(z[i])) {
        if (cur === 0 && z[i] > entry) cur = -1;
        else if (cur === 0 && z[i] < -entry) cur = 1;
        else if (cur !== 0 && Math.abs(z[i]) < exit) cur = 0;
      }
      pos[i] = cur;
    }
    const eq = [{ date: A[0].date, value: 1 }];
    let trades = 0, inMkt = 0;
    for (let i = 1; i < n; i++) {
      const p = pos[i - 1], pp = i >= 2 ? pos[i - 2] : 0;
      const turn = Math.abs(p - pp);
      if (p !== pp && p !== 0) trades++;
      if (p) inMkt++;
      const r = p * (A[i].value / A[i - 1].value - B[i].value / B[i - 1].value);
      eq.push({ date: A[i].date, value: eq[i - 1].value * (1 + r) * (1 - turn * 2 * cost) });
    }
    return {
      dates: A.map((p) => p.date), ratio: A.map((p, i) => p.value / B[i].value),
      rel: A.map((p, i) => (p.value / A[0].value) / (B[i].value / B[0].value) - 1),
      logRatio: lr, mean: m, z, beta, hedged: A.map((p, i) => Math.log(p.value / A[0].value) - beta * Math.log(B[i].value / B[0].value)),
      corr, position: pos, equity: eq, trades, timeInMarket: inMkt / Math.max(1, n - 1),
    };
  }

  /* Wilder's relative strength index over n days. */
  function rsiSeries(vals, n = 14) {
    const out = new Array(vals.length).fill(NaN);
    let g = 0, l = 0;
    for (let i = 1; i < vals.length; i++) {
      const d = vals[i] - vals[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
      if (i <= n) { g += up / n; l += dn / n; if (i === n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); continue; }
      g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }

  /* Event study. `events` are indices into `series` (the event is known at that day's close). Forward return over h
   * trading days runs from the event day's close to the close h days later. Events closer than `gap` trading days to
   * the previous kept event are dropped, so one episode counts once. The baseline is every day with h days ahead. */
  function eventStudy(series, events, horizons = [1, 5, 20, 60, 120], gap = 20) {
    const kept = [];
    for (const i of events.slice().sort((x, y) => x - y)) if (!kept.length || i - kept[kept.length - 1] >= gap) kept.push(i);
    const v = series.map((p) => p.value);
    const summ = (arr) => {
      const s = arr.filter((x) => isFinite(x)).sort((x, y) => x - y);
      return { n: s.length, mean: mean(s), median: s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN,
        positive: s.length ? s.filter((x) => x > 0).length / s.length : NaN, worst: s[0], best: s[s.length - 1] };
    };
    const table = horizons.map((h) => {
      const ev = kept.filter((i) => i + h < v.length).map((i) => v[i + h] / v[i] - 1);
      const base = [];
      for (let i = 0; i + h < v.length; i++) base.push(v[i + h] / v[i] - 1);
      return { h, event: summ(ev), base: summ(base), values: ev };
    });
    return { events: kept, table };
  }

  /* Event finders, each returning indices where the condition first becomes true (past data only). */
  const conditions = {
    drop: (s, days, pct) => { const out = []; let was = false; for (let i = days; i < s.length; i++) { const now = s[i].value / s[i - days].value - 1 <= -pct / 100; if (now && !was) out.push(i); was = now; } return out; },
    rise: (s, days, pct) => { const out = []; let was = false; for (let i = days; i < s.length; i++) { const now = s[i].value / s[i - days].value - 1 >= pct / 100; if (now && !was) out.push(i); was = now; } return out; },
    drawdown: (s, pct) => { const out = []; let peak = -Infinity, was = false; for (let i = 0; i < s.length; i++) { peak = Math.max(peak, s[i].value); const now = s[i].value / peak - 1 <= -pct / 100; if (now && !was) out.push(i); was = now; } return out; },
    crossAbove: (s, n) => { const m = smaSeries(s.map((p) => p.value), n), out = []; for (let i = n; i < s.length; i++) if (s[i - 1].value <= m[i - 1] && s[i].value > m[i]) out.push(i); return out; },
    crossBelow: (s, n) => { const m = smaSeries(s.map((p) => p.value), n), out = []; for (let i = n; i < s.length; i++) if (s[i - 1].value >= m[i - 1] && s[i].value < m[i]) out.push(i); return out; },
    rsiBelow: (s, level, n = 14) => { const r = rsiSeries(s.map((p) => p.value), n), out = []; for (let i = 1; i < s.length; i++) if (r[i - 1] >= level && r[i] < level) out.push(i); return out; },
    rsiAbove: (s, level, n = 14) => { const r = rsiSeries(s.map((p) => p.value), n), out = []; for (let i = 1; i < s.length; i++) if (r[i - 1] <= level && r[i] > level) out.push(i); return out; },
    // Another series (for example the VIX) crossing above or below a level; dates are matched to `s`.
    otherAbove: (s, other, level) => { const m = new Map(other.map((p) => [p.date, p.value])), out = []; let prev = null; for (let i = 0; i < s.length; i++) { const x = m.get(s[i].date); if (x === undefined) continue; if (prev !== null && prev <= level && x > level) out.push(i); prev = x; } return out; },
    otherBelow: (s, other, level) => { const m = new Map(other.map((p) => [p.date, p.value])), out = []; let prev = null; for (let i = 0; i < s.length; i++) { const x = m.get(s[i].date); if (x === undefined) continue; if (prev !== null && prev >= level && x < level) out.push(i); prev = x; } return out; },
  };

  /* Momentum rotation: at each month end, rank the assets by their return since the month end `lookback` months earlier and hold the
   * top `top` in equal weight for the next month. A change of holdings costs `costBps` per unit of weight traded (sum of
   * |change in weight| over the assets), charged on the first day the new holdings earn; 0 by default, as ROT shows. With `absolute`, an asset is held only if its own return is above the
   * T-bill return over the lookback (else its share earns the T-bill). Benchmark: equal weight in all, monthly. */
  function rotation(seriesList, names, { lookback = 12, top = 1, absolute = false, rf = null, costBps = 0 } = {}) {
    const al = align(seriesList);
    const dates = al[0].map((p) => p.date);
    const n = dates.length, k = al.length;
    const rfAt = rfLookup(rf);
    const monthEnd = (i) => i === n - 1 || dates[i + 1].slice(0, 7) !== dates[i].slice(0, 7);
    const ends = []; // month-end indices seen so far; the lookback return runs from the month end `lookback` months earlier
    let hold = null; // array of weights per asset, cash = 1 - sum
    const eq = [{ date: dates[0], value: 1 }], bm = [{ date: dates[0], value: 1 }];
    const picks = [];
    const cost = costBps / 10000;
    const weights = [new Array(k).fill(0)]; // weights[i]: risky weights decided at close i, earned on day i + 1
    let pendingTurn = 0;
    let bmHold = new Array(k).fill(1 / k);
    for (let i = 1; i < n; i++) {
      const rets = al.map((s) => s[i].value / s[i - 1].value - 1);
      const rfd = rfAt(dates[i]);
      let r = 0;
      if (hold) { const cash = 1 - hold.reduce((x, y) => x + y, 0); r = hold.reduce((acc, w, j) => acc + w * rets[j], 0) + cash * rfd; }
      eq.push({ date: dates[i], value: eq[i - 1].value * (1 + r) * (1 - pendingTurn * cost) });
      pendingTurn = 0;
      let bv = 0; bmHold = bmHold.map((w, j) => { const x = w * (1 + rets[j]); bv += x; return x; });
      bm.push({ date: dates[i], value: bv });
      if (monthEnd(i)) {
        bmHold = new Array(k).fill(bv / k);
        ends.push(i);
        const j0 = ends.length > lookback ? ends[ends.length - 1 - lookback] : -1;
        if (j0 >= 0) {
          const tr = al.map((s) => s[i].value / s[j0].value - 1);
          let rfCum = 1; for (let q = j0 + 1; q <= i; q++) rfCum *= 1 + rfAt(dates[q]);
          const order = tr.map((x, j) => [x, j]).sort((x, y) => y[0] - x[0]).slice(0, top);
          const prev = hold || new Array(k).fill(0);
          hold = new Array(k).fill(0);
          const chosen = [];
          order.forEach(([x, j]) => { if (!absolute || x > rfCum - 1) { hold[j] = 1 / top; chosen.push(names[j]); } });
          pendingTurn = hold.reduce((acc, w, j) => acc + Math.abs(w - prev[j]), 0);
          picks.push({ date: dates[i], held: chosen.length ? chosen.join(", ") : "cash", returns: tr });
        }
      }
      weights.push(hold ? hold.slice() : new Array(k).fill(0));
    }
    const start = picks.length ? picks[0].date : dates[0];
    const trim = (s) => { const t = s.filter((p) => p.date >= start); return t.map((p) => ({ date: p.date, value: p.value / t[0].value })); };
    return { equity: trim(eq), benchmark: trim(bm), picks, start, full: eq, fullBenchmark: bm, weights };
  }

  /* Rolling statistics over `w` trading days: annualised return, volatility, Sharpe (over the T-bill), and beta and
   * correlation against a benchmark. Each value uses the w days ending that day. */
  function rollingStats(series, w = 252, opts = {}) {
    const rf = rfLookup(opts.rf);
    const rs = returns(series);
    const bmap = opts.bench ? new Map(returns(opts.bench).map((x) => [x.date, x.r])) : null;
    const out = [];
    for (let i = w; i <= rs.length; i++) {
      const win = rs.slice(i - w, i);
      const r = win.map((x) => x.r), ex = win.map((x) => x.r - rf(x.date));
      const row = { date: win[win.length - 1].date, ret: Math.pow(series[i].value / series[i - w].value, 252 / w) - 1, vol: std(r) * Math.sqrt(252), sharpe: (mean(ex) / std(ex)) * Math.sqrt(252) };
      if (bmap) {
        const pairs = win.filter((x) => bmap.has(x.date)).map((x) => [x.r, bmap.get(x.date)]);
        if (pairs.length > 20) {
          const a = pairs.map((p) => p[0]), b = pairs.map((p) => p[1]);
          const ma = mean(a), mb = mean(b);
          let cov = 0, vb = 0; for (let j = 0; j < a.length; j++) { cov += (a[j] - ma) * (b[j] - mb); vb += (b[j] - mb) ** 2; }
          row.beta = cov / vb; row.corr = correlation(a, b);
        }
      }
      out.push(row);
    }
    return out;
  }


  /* ---------- version 1.4: parameter grids, walk-forward tests and cross-sectional sorts ---------- */

  /* One-way turnover of a change in weights: the larger of total buys and total sells. A full switch from one asset to
   * another, or a move from cash into one asset, is 1 (100%). */
  function oneWay(prev, next) {
    let buy = 0, sell = 0;
    for (let j = 0; j < next.length; j++) { const d = next[j] - (prev[j] || 0); if (d > 0) buy += d; else sell -= d; }
    return Math.max(buy, sell);
  }
  /* Figures of one strategy run on its daily equity line: Sharpe over the T-bill, CAGR, MaxDD and, when the daily risky
   * weights are given (weights[i] decided at close i), one-way turnover a year. */
  function runMetrics(equity, opts = {}) {
    const st = stats(equity, { rf: opts.rf });
    const out = { sharpe: st.sharpe, cagr: st.cagr, maxDd: st.maxDd, vol: st.vol, total: st.total };
    if (opts.weights && opts.weights.length > 1) {
      let t = 0;
      for (let i = 1; i < opts.weights.length; i++) t += oneWay(opts.weights[i - 1], opts.weights[i]);
      out.turnover = st.years > 0 ? t / st.years : NaN;
    }
    return out;
  }

  /* Values in a grid between `a` and `b` inclusive, `step` apart (rounded to 6 decimals). */
  function rangeValues(a, b, step) {
    const out = [];
    if (!(step > 0) || b < a) return [a];
    for (let x = a; x <= b + 1e-9; x += step) out.push(Math.round(x * 1e6) / 1e6);
    return out;
  }
  function median(a) {
    const s = a.filter((x) => isFinite(x)).sort((x, y) => x - y);
    if (!s.length) return NaN;
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  }
  /* Summary of a grid of values (rows x columns). `higher`: whether a higher value is better.
   *  best       the best cell
   *  bestNb     median of the up-to-8 cells around the best cell
   *  isolated   the cell (other than the best) whose value beats the median of its own neighbours by the most
   *  above      cells better than `baseline`, when a baseline is given */
  function gridSummary(values, { higher = true, baseline = null } = {}) {
    const R = values.length, C = R ? values[0].length : 0;
    const sgn = higher ? 1 : -1;
    const nb = (r, c) => {
      const out = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < R && cc >= 0 && cc < C && isFinite(values[rr][cc])) out.push(values[rr][cc]);
      }
      return out;
    };
    let best = null, iso = null, above = 0, total = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const v = values[r][c];
      if (!isFinite(v)) continue;
      total++;
      if (baseline !== null && isFinite(baseline) && sgn * (v - baseline) > 0) above++;
      if (!best || sgn * (v - best.v) > 0) best = { r, c, v };
    }
    if (best) best.nbMedian = median(nb(best.r, best.c));
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const v = values[r][c];
      if (!isFinite(v) || (best && r === best.r && c === best.c)) continue;
      const m = median(nb(r, c));
      if (!isFinite(m)) continue;
      const gap = sgn * (v - m);
      if (!iso || gap > iso.gap) iso = { r, c, v, nbMedian: m, gap };
    }
    return { best, isolated: iso, above: baseline === null ? null : above, total };
  }

  /* Walk-forward test over a set of candidate runs that share one date line.
   *  dates      the common trading days; returns[c][i] is candidate c's return on day i (returns[c][0] unused)
   *  Each fold fits on the `fitYears` calendar years before its test window and tests on the next `testYears`; the
   *  candidate with the best `pick` ("sharpe" or "cagr") on the fitting window runs in the test window. Test windows
   *  follow each other without gaps from dates[0] + fitYears (moved to the next 1 January with `calendar`) to the last
   *  date; the last may be partial.
   *  weights[c][i] (optional): risky weights candidate c decides at close i. At a change of candidate the portfolio
   *  trades from the old candidate's holdings to the new one's, and the cost is corrected to that trade
   *  (`costBps` per unit of weight traded, as the strategies charge).
   *  rf[i]: daily risk-free return on day i (optional); bench[i]: baseline return on day i (optional). */
  function walkForward(dates, returnsByCand, { fitYears = 5, testYears = 1, pick = "sharpe", rf = null, weights = null, costBps = 0, bench = null, calendar = true } = {}) {
    const n = dates.length, C = returnsByCand.length;
    const addYears = (d, y) => { const t = new Date(d + "T00:00:00Z"); t.setUTCMonth(t.getUTCMonth() + Math.round(y * 12)); return t.toISOString().slice(0, 10); };
    const idx = (d) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] < d) lo = m + 1; else hi = m; } return lo; }; // first day >= d
    const rfAt = (i) => (rf ? rf[i] || 0 : 0);
    const score = (c, a, b) => { // days a..b-1
      const r = returnsByCand[c].slice(a, b), ex = r.map((x, k) => x - rfAt(a + k));
      const sharpe = (mean(ex) / std(ex)) * Math.sqrt(252);
      const g = r.reduce((acc, x) => acc * (1 + x), 1);
      const yrs = (b - a) / 252;
      return { sharpe, cagr: yrs > 0 ? Math.pow(g, 1 / yrs) - 1 : NaN };
    };
    const cost = costBps / 10000;
    const folds = [], oos = [], oosDates = [], oosIdx = [], baseR = [];
    // With `calendar`, the first test window starts on the first 1 January on or after dates[0] + fitYears, so test
    // windows are calendar years; its fitting window is the fitYears before that date.
    let testStart = addYears(dates[0], fitYears), prevCand = null;
    if (calendar && testStart.slice(5) !== "01-01") testStart = `${Number(testStart.slice(0, 4)) + 1}-01-01`;
    while (true) {
      const a = idx(testStart);
      if (a >= n) break;
      const testEnd = addYears(testStart, testYears);
      const b = Math.min(n, idx(testEnd));
      const f0 = idx(addYears(testStart, -fitYears));
      let bestC = 0, bestS = null;
      for (let c = 0; c < C; c++) {
        const s = score(c, Math.max(1, f0), a);
        const v = pick === "cagr" ? s.cagr : s.sharpe;
        if (isFinite(v) && (!bestS || v > (pick === "cagr" ? bestS.cagr : bestS.sharpe))) { bestC = c; bestS = s; }
      }
      let g = 1, gb = 1;
      for (let i = a; i < b; i++) {
        let r = returnsByCand[bestC][i];
        if (i === a && weights && prevCand !== null && prevCand !== bestC && i >= 2) {
          const wNew = weights[bestC][i - 1], wNewPrev = weights[bestC][i - 2], wOld = weights[prevCand][i - 2];
          const own = wNew.reduce((s, w, j) => s + Math.abs(w - wNewPrev[j]), 0);
          const real = wNew.reduce((s, w, j) => s + Math.abs(w - wOld[j]), 0);
          r = (1 + r) / (1 - own * cost) * (1 - real * cost) - 1;
        }
        oos.push(r); oosDates.push(dates[i]); oosIdx.push(i);
        g *= 1 + r;
        if (bench) { gb *= 1 + bench[i]; baseR.push(bench[i]); }
      }
      folds.push({ fitStart: dates[Math.max(0, f0)], fitEnd: dates[a - 1], testStart: dates[a], testEnd: dates[b - 1], cand: bestC,
        fitSharpe: bestS ? bestS.sharpe : NaN, fitCagr: bestS ? bestS.cagr : NaN, testReturn: g - 1, baseReturn: bench ? gb - 1 : NaN,
        partial: idx(testEnd) >= n });
      prevCand = bestC;
      if (b >= n) break;
      testStart = testEnd;
    }
    const ex = oos.map((r, k) => r - rfAt(oosIdx[k]));
    const oosSharpe = (mean(ex) / std(ex)) * Math.sqrt(252);
    const isSharpe = mean(folds.map((f) => f.fitSharpe).filter(isFinite));
    const equity = [{ date: oosIdx.length ? dates[Math.max(0, oosIdx[0] - 1)] : dates[0], value: 1 }];
    oos.forEach((r, k) => equity.push({ date: oosDates[k], value: equity[equity.length - 1].value * (1 + r) }));
    let base = null;
    if (bench) { base = [{ date: equity[0].date, value: 1 }]; baseR.forEach((r, k) => base.push({ date: oosDates[k], value: base[base.length - 1].value * (1 + r) })); }
    let changes = 0;
    for (let k = 1; k < folds.length; k++) if (folds[k].cand !== folds[k - 1].cand) changes++;
    return { folds, equity, base, oosSharpe, isSharpe, ratio: oosSharpe / isSharpe, changes,
      beatBase: bench ? folds.filter((f) => f.testReturn > f.baseReturn).length : null };
  }

  /* Spearman rank correlation; tied values share the average rank. */
  function ranks(a) {
    const o = a.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]);
    const r = new Array(a.length);
    for (let i = 0; i < o.length;) {
      let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++;
      for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  }
  function spearman(a, b) { return correlation(ranks(a), ranks(b)); }

  /* Cross-sectional sort.
   *  prices[sym]: [{date, value (dividend-adjusted close), close (raw close)}], daily or monthly; the last value of each
   *  calendar month is used. fund[sym] (value and quality only): quarterly [{date, filed, equity, netIncome, shares}].
   *  Signals, known at the month-end close t (m = months back):
   *    MOM      return from t-12 to t-1 (12-1 momentum)          REV      minus the return from t-1 to t
   *    LOWVOL   minus the standard deviation of the last 36 monthly returns (at least 24)
   *    VALUE    book equity / market value (shares x raw close) from the latest quarter filed by t
   *    QUALITY  net income of the last four quarters filed by t / book equity
   *  Every `hold` months from the first month end on or after `from`, the stocks with a signal and a price `hold`
   *  months later are ranked and split into `groups` equal groups (group 1 the lowest signal), held equal weight for
   *  `hold` months, without costs. IC is the Spearman correlation of the signal with that forward return. IC decay k is
   *  the correlation of the signal with the single month k months ahead (k = 1..12). rfAnnual(date): annual T-bill %. */
  function crossSection(prices, { signal = "MOM", groups = 5, hold = 1, from = "1900-01", fund = null, rfAnnual = null } = {}) {
    const monthly = {};
    const allMonths = new Set();
    for (const [sym, rows] of Object.entries(prices)) {
      const m = new Map();
      for (const r of rows) if (r && r.value > 0) m.set(r.date.slice(0, 7), r);
      monthly[sym] = m;
      m.forEach((_, k) => allMonths.add(k));
    }
    const months = [...allMonths].sort();
    const mi = new Map(months.map((k, i) => [k, i]));
    const px = (sym, t) => { const r = t >= 0 && t < months.length ? monthly[sym].get(months[t]) : null; return r ? r : null; };
    const val = (sym, t) => { const r = px(sym, t); return r ? r.value : null; };
    const syms = Object.keys(prices);
    const sig = (sym, t) => {
      const p = val(sym, t);
      if (p === null) return null;
      if (signal === "MOM") { const a = val(sym, t - 12), b = val(sym, t - 1); return a && b ? b / a - 1 : null; }
      if (signal === "REV") { const a = val(sym, t - 1); return a ? -(p / a - 1) : null; }
      if (signal === "LOWVOL") {
        const rs = [];
        for (let k = t - 35; k <= t; k++) { const a = val(sym, k - 1), b = val(sym, k); if (a && b) rs.push(b / a - 1); }
        return rs.length >= 24 ? -std(rs) : null;
      }
      const q = (fund && fund[sym] || []).filter((x) => x.filed && x.filed.slice(0, 7) <= months[t]).sort((x, y) => (x.date < y.date ? -1 : 1));
      if (!q.length) return null;
      const last = q[q.length - 1];
      if (!(last.equity > 0)) return null;
      if (signal === "VALUE") { const raw = px(sym, t).close; return last.shares > 0 && raw > 0 ? last.equity / (last.shares * raw) : null; }
      if (signal === "QUALITY") {
        const l4 = q.slice(-4);
        if (l4.length < 4 || l4.some((x) => !isFinite(x.netIncome))) return null;
        return l4.reduce((s, x) => s + x.netIncome, 0) / last.equity;
      }
      return null;
    };
    const start = months.findIndex((k) => k >= from.slice(0, 7));
    const periods = [], decay = Array.from({ length: 12 }, () => []);
    let prevGroups = null;
    for (let t = start < 0 ? months.length : start; t + hold < months.length; t += hold) {
      const rows = [];
      for (const sym of syms) {
        const s = sig(sym, t), a = val(sym, t), b = val(sym, t + hold);
        if (s !== null && isFinite(s) && a && b) rows.push({ sym, s, r: b / a - 1 });
      }
      if (rows.length < groups * 2) continue;
      rows.sort((x, y) => x.s - y.s);
      const G = Array.from({ length: groups }, () => []);
      rows.forEach((x, i) => G[Math.floor((i * groups) / rows.length)].push(x));
      const gr = G.map((g) => mean(g.map((x) => x.r)));
      const turn = prevGroups ? G.map((g, j) => { const old = prevGroups[j]; return g.filter((x) => !old.has(x.sym)).length / g.length; }) : null;
      prevGroups = G.map((g) => new Set(g.map((x) => x.sym)));
      const rfp = rfAnnual ? (rfAnnual(months[t]) || 0) / 100 * hold / 12 : 0;
      periods.push({ month: months[t], n: rows.length, sizes: G.map((g) => g.length), groupRets: gr, ic: spearman(rows.map((x) => x.s), rows.map((x) => x.r)), turnover: turn, rf: rfp });
      for (let k = 1; k <= 12; k++) {
        const pr = [];
        for (const x of rows) { const a = val(x.sym, t + k - 1), b = val(x.sym, t + k); if (a && b) pr.push([x.s, b / a - 1]); }
        if (pr.length >= groups * 2) decay[k - 1].push(spearman(pr.map((q) => q[0]), pr.map((q) => q[1])));
      }
    }
    const per = 12 / hold;
    const groupStats = Array.from({ length: groups }, (_, j) => {
      const r = periods.map((p) => p.groupRets[j]), ex = periods.map((p) => p.groupRets[j] - p.rf);
      const g = r.reduce((acc, x) => acc * (1 + x), 1);
      const tv = periods.filter((p) => p.turnover).map((p) => p.turnover[j]);
      return { annual: r.length ? Math.pow(g, per / r.length) - 1 : NaN, vol: std(r) * Math.sqrt(per), sharpe: (mean(ex) / std(ex)) * Math.sqrt(per),
        stocks: mean(periods.map((p) => p.sizes[j])), turnover: mean(tv) };
    });
    const ls = periods.map((p) => p.groupRets[groups - 1] - p.groupRets[0]);
    const lsG = ls.reduce((acc, x) => acc * (1 + x), 1);
    const longShort = { annual: ls.length ? Math.pow(lsG, per / ls.length) - 1 : NaN, vol: std(ls) * Math.sqrt(per), sharpe: (mean(ls) / std(ls)) * Math.sqrt(per),
      turnover: mean(periods.filter((p) => p.turnover).map((p) => p.turnover[groups - 1] + p.turnover[0])) };
    const ics = periods.map((p) => p.ic).filter(isFinite);
    return { periods, groupStats, longShort, icMean: mean(ics), icStd: std(ics), icT: mean(ics) / (std(ics) / Math.sqrt(ics.length)),
      icPositive: ics.length ? ics.filter((x) => x > 0).length / ics.length : NaN, icCount: ics.length, decay: decay.map((a) => mean(a)),
      start: periods.length ? periods[0].month : null, end: periods.length ? months[months.indexOf(periods[periods.length - 1].month) + hold] : null, stocks: syms.length };
  }

  const api = { returns, mean, std, cagr, stats, drawdowns, periodReturns, rolling, align, correlation, seasonality, backtest, portfolio, earningsReaction, smaSeries,
    spread, rsiSeries, eventStudy, conditions, rotation, rollingStats, rfLookup, oneWay, runMetrics, rangeValues, median, gridSummary, walkForward, ranks, spearman, crossSection };
  root.QA = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
