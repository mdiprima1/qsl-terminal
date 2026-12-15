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
   * top `top` in equal weight for the next month. With `absolute`, an asset is held only if its own return is above the
   * T-bill return over the lookback (else its share earns the T-bill). Benchmark: equal weight in all, monthly. */
  function rotation(seriesList, names, { lookback = 12, top = 1, absolute = false, rf = null } = {}) {
    const al = align(seriesList);
    const dates = al[0].map((p) => p.date);
    const n = dates.length, k = al.length;
    const rfAt = rfLookup(rf);
    const monthEnd = (i) => i === n - 1 || dates[i + 1].slice(0, 7) !== dates[i].slice(0, 7);
    const ends = []; // month-end indices seen so far; the lookback return runs from the month end `lookback` months earlier
    let hold = null; // array of weights per asset, cash = 1 - sum
    const eq = [{ date: dates[0], value: 1 }], bm = [{ date: dates[0], value: 1 }];
    const picks = [];
    let bmHold = new Array(k).fill(1 / k);
    for (let i = 1; i < n; i++) {
      const rets = al.map((s) => s[i].value / s[i - 1].value - 1);
      const rfd = rfAt(dates[i]);
      let r = 0;
      if (hold) { const cash = 1 - hold.reduce((x, y) => x + y, 0); r = hold.reduce((acc, w, j) => acc + w * rets[j], 0) + cash * rfd; }
      eq.push({ date: dates[i], value: eq[i - 1].value * (1 + r) });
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
          hold = new Array(k).fill(0);
          const chosen = [];
          order.forEach(([x, j]) => { if (!absolute || x > rfCum - 1) { hold[j] = 1 / top; chosen.push(names[j]); } });
          picks.push({ date: dates[i], held: chosen.length ? chosen.join(", ") : "cash", returns: tr });
        }
      }
    }
    const start = picks.length ? picks[0].date : dates[0];
    const trim = (s) => { const t = s.filter((p) => p.date >= start); return t.map((p) => ({ date: p.date, value: p.value / t[0].value })); };
    return { equity: trim(eq), benchmark: trim(bm), picks, start };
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

  const api = { returns, mean, std, cagr, stats, drawdowns, periodReturns, rolling, align, correlation, seasonality, backtest, portfolio, earningsReaction, smaSeries,
    spread, rsiSeries, eventStudy, conditions, rotation, rollingStats };
  root.QA = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
