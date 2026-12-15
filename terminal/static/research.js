/* QSL Terminal 1.4: three screens that test whether a strategy idea holds up beyond its best backtest.

  GRID base args…   runs a base strategy (BT, SPRD, ROT or EVT) once for every combination of one or two settings written
                    as ranges, from-to or from-to/step, and maps a figure over the grid.
                    GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3      GRID BT SPY SMAX 20-100/20 100-300/50
  WF base args…     walk-forward test over the same grid: on each fitting period the best setting is chosen, then run on
                    the next, unseen period.   WF ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3 FIT 5Y TEST 1Y
  XSEC index signal ranks an index's members each month on a signal and measures the next month's returns by group.
                    XSEC GSPC.INDX MOM Q5 M 2004

Each grid cell is computed with the same functions and the same rules as the base screen (analytics.js), on prices
loaded once. The calculations are in analytics.js (gridSummary, walkForward, crossSection) and tested against Python.
This file uses the page's helpers from terminal.js at call time (get, adjSeries, tbill, table, esc, setMeta). */

const RANGE_RE = /^(-?\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/;
const GRID_MAX_CELLS = 400;
const GRID_METRICS = {
  SHARPE: { k: "sharpe", h: "Sharpe", higher: true, f: (x) => F2(x) },
  CAGR: { k: "cagr", h: "CAGR", higher: true, f: (x) => P(x) },
  MAXDD: { k: "maxDd", h: "MaxDD", higher: true, f: (x) => P(x, 0) },
  TURNOVER: { k: "turnover", h: "Turnover a year", higher: false, f: (x) => P(x, 0) },
  EDGE: { k: "edge", h: "Average less all days", higher: true, f: (x) => P(x, 2) },
  AVG: { k: "avg", h: "Average return", higher: true, f: (x) => P(x, 2) },
  UP: { k: "up", h: "Share up", higher: true, f: (x) => P(x, 0) },
  N: { k: "n", h: "Episodes", higher: true, f: (x) => fmt(x, 0) },
};
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

/* Split "GRID ROT SPY … LB 1-12 TOP 1-3 METRIC CAGR" into the base, its words, the ranges and the screen's own options. */
function parseGridArgs(args, own = []) {
  const base = args[0];
  const opts = {};
  const words = [];
  for (let i = 1; i < args.length; i++) {
    if (own.includes(args[i]) && args[i + 1] !== undefined) { opts[args[i]] = args[i + 1]; i++; continue; }
    words.push(args[i]);
  }
  const ranges = [];
  words.forEach((w, i) => {
    const m = RANGE_RE.exec(w);
    if (!m) return;
    const a = Number(m[1]), b = Number(m[2]);
    const dec = /\./.test(w);
    const step = m[3] ? Number(m[3]) : (dec ? 0.5 : 1);
    const values = QA.rangeValues(Math.min(a, b), Math.max(a, b), step);
    ranges.push({ i, word: w, values, label: rangeLabel(base, words, i) });
  });
  return { base, words, ranges, opts };
}
/* A range's name: the keyword before it (LB, TOP, WIN…), or the field of the base screen's definition it fills. */
function rangeLabel(base, words, i) {
  const kw = { LB: "Lookback, months", TOP: "Assets held", WIN: "Window, days", ENTRY: "Entry z", EXIT: "Exit z", COST: "Cost, bps", ABOVE: "Level", BELOW: "Level" };
  if (kw[words[i - 1]]) return kw[words[i - 1]];
  const probe = words.map((w, j) => (j === i ? "987654" : RANGE_RE.test(w) ? RANGE_RE.exec(w)[1] : w));
  const r = QF.parse(`${base} ${probe.join(" ")}`);
  if (r) {
    const f = QF.fieldsOf(r.def).find((x) => String(r.v[x.key]) === "987654");
    if (f) return QF.labelOf(f, r.v);
  }
  return `Setting ${i + 1}`;
}
function cellWords(g, vals) {
  return g.words.map((w, j) => { const k = g.ranges.findIndex((r) => r.i === j); return k >= 0 ? String(vals[k]) : w; });
}

/* Base strategies: load prices once, then run one cell on them. Each run follows the base screen's own rules. */
const GRID_BASES = {
  BT: {
    async load(w) {
      const sym = normSym(w[0] || "SPY"), per = rPeriod(w, "MAX"), from = rFrom(per);
      const [s, rf] = await Promise.all([adjSeries(sym, from), tbill(from)]);
      return { s, rf, label: shortSym(sym), asset: sym };
    },
    run(d, w) {
      const rule = parseRule(w.slice(1));
      const ci = w.indexOf("COST");
      const cost = ci >= 0 && num(w[ci + 1]) !== null ? Number(w[ci + 1]) : 5;
      if (rule.type === "SMAX" && rule.fast >= rule.slow) return null;
      const res = QA.backtest(d.s, rule, { rf: d.rf, costBps: cost });
      const warm = rule.type === "SMAX" ? rule.slow : rule.type === "SMA" ? rule.n : Math.ceil(rule.n * 21);
      return { equity: res.equity, weights: res.position.map((x) => [x]), warm: d.s[Math.min(warm, d.s.length - 2)].date };
    },
    baseline: (d) => ({ equity: d.s.map((x) => ({ date: x.date, value: x.value })), name: "Buy and hold" }),
    rules: "signal at the close, position from the next day, cash earns the 3-month T-bill",
  },
  ROT: {
    async load(w) {
      const per = rPeriod(w, "MAX"), from = rFrom(per);
      const syms = w.filter((a, i) => !R_PERIODS.includes(a) && !["LB", "TOP", "ABS", "COST"].includes(a) && !["LB", "TOP", "COST"].includes(w[i - 1])).map(normSym).slice(0, 12);
      if (syms.length < 2) throw new Error("ROT needs 2 to 12 symbols, for example GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3.");
      const [ss, rf] = await Promise.all([Promise.all(syms.map((x) => adjSeries(x, from))), tbill(from)]);
      return { ss, rf, names: syms.map(shortSym), label: syms.map(shortSym).join(" "), asset: syms.join(", ") };
    },
    run(d, w) {
      const opt = (k, def) => { const i = w.indexOf(k); return i >= 0 && num(w[i + 1]) !== null ? Number(w[i + 1]) : def; };
      const top = opt("TOP", 1), lb = opt("LB", 12);
      if (top >= d.names.length || top < 1 || lb < 1) return null;
      const res = QA.rotation(d.ss, d.names, { lookback: lb, top, absolute: w.includes("ABS"), rf: d.rf, costBps: opt("COST", 0) });
      d.bench = res.fullBenchmark;
      return { equity: res.full, weights: res.weights, warm: res.start };
    },
    baseline: (d) => ({ equity: d.bench, name: "Equal weight" }),
    rules: "signal at the month-end close, holdings from the next day",
  },
  SPRD: {
    async load(w) {
      const per = rPeriod(w, "10Y");
      const syms = w.filter((a, i) => !R_PERIODS.includes(a) && !RANGE_RE.test(a) && !["WIN", "ENTRY", "EXIT", "COST"].includes(a) && !["WIN", "ENTRY", "EXIT", "COST"].includes(w[i - 1])).map(normSym);
      if (syms.length !== 2) throw new Error("SPRD needs two symbols, for example GRID SPRD SPY QQQ WIN 126-504/63 ENTRY 1-3/0.5.");
      const from = rFrom(per === "MAX" ? "MAX" : `${Number(per.replace("Y", "")) + 1}Y`);
      const [a, b, rf] = await Promise.all([adjSeries(syms[0], from), adjSeries(syms[1], from), tbill(from)]);
      return { a, b, rf, per, label: syms.map(shortSym).join(" / "), asset: syms.join(", ") };
    },
    run(d, w) {
      const opt = (k, def) => { const i = w.indexOf(k); return i >= 0 && num(w[i + 1]) !== null ? Number(w[i + 1]) : def; };
      const win = opt("WIN", 252), entry = opt("ENTRY", 2), exit = opt("EXIT", 0.5);
      if (exit >= entry || win < 10) return null;
      const sp = QA.spread(d.a, d.b, { window: win, entry, exit, costBps: opt("COST", 5) });
      const keep = d.per === "MAX" ? sp.dates[Math.min(win, sp.dates.length - 1)] : rFrom(d.per);
      return { equity: sp.equity, weights: sp.position.map((x) => [x, -x]), warm: keep };
    },
    baseline: () => null,
    rules: "signal at the close, position from the next day",
  },
};

/* Run every cell of a strategy grid on one common period: from the latest first day any cell can act. */
async function runStrategyGrid(p, g) {
  const B = GRID_BASES[g.base];
  const d = await B.load(g.words);
  const combos = gridCombos(g);
  const runs = [];
  for (let k = 0; k < combos.length; k++) {
    if (k % 8 === 0) { if (p.stale()) return null; p.loading(`Running ${k + 1} of ${combos.length} backtests…`); await yieldUI(); }
    runs.push(B.run(d, cellWords(g, combos[k])));
  }
  const ok = runs.filter(Boolean);
  if (!ok.length) throw new Error("No setting in this grid can run. Check the ranges.");
  const dates = ok[0].equity.map((x) => x.date);
  const start = ok.reduce((m, r) => (r.warm > m ? r.warm : m), dates[0]);
  const i0 = Math.max(1, dates.findIndex((x) => x >= start));
  const base = B.baseline(d);
  const cut = (eq) => { const t = eq.slice(i0 - 1); return t.map((x) => ({ date: x.date, value: x.value / t[0].value })); };
  const rfDaily = (() => { const f = QA.rfLookup(d.rf); return dates.map((x) => f(x)); })();
  const cells = runs.map((r) => {
    if (!r) return null;
    const eq = cut(r.equity);
    const w = r.weights.slice(i0 - 1);
    return { eq, w, m: QA.runMetrics(eq, { rf: d.rf, weights: w }), rets: [0].concat(eq.slice(1).map((x, j) => x.value / eq[j].value - 1)) };
  });
  const beq = base && base.equity ? cut(base.equity) : null;
  return { d, combos, cells, dates: dates.slice(i0 - 1), rfDaily: rfDaily.slice(i0 - 1), base: beq ? { name: base.name, eq: beq, m: QA.runMetrics(beq, { rf: d.rf }) } : null };
}
function gridCombos(g) {
  if (g.ranges.length === 1) return g.ranges[0].values.map((x) => [x]);
  const out = [];
  for (const y of g.ranges[1].values) for (const x of g.ranges[0].values) out.push([x, y]);
  return out;
}
function checkGrid(g, allowed, code) {
  if (!allowed.includes(g.base)) throw new Error(`Type ${code} and one of ${allowed.join(", ")}, then its settings with one or two ranges, for example ${code} ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3.`);
  if (!g.ranges.length) throw new Error(`Write one or two settings as ranges, from-to or from-to/step, for example LB 1-12 or SMA 50-250/25.`);
  if (g.ranges.length > 2) throw new Error("A grid takes at most two ranges.");
  const n = g.ranges.reduce((m, r) => m * r.values.length, 1);
  if (n > GRID_MAX_CELLS) throw new Error(`This grid has ${n} settings; the limit is ${GRID_MAX_CELLS}. Use a larger step, for example 20-200/20.`);
}
function settingText(g, vals) { return g.ranges.map((r, k) => `${r.label.replace(/,.*$/, "")} ${vals[k]}`).join(" · "); }

/* ---------- GRID ---------- */
async function gridScreen(p, args) {
  const g = parseGridArgs(args, ["METRIC", "H"]);
  checkGrid(g, ["BT", "SPRD", "ROT", "EVT"], "GRID");
  if (g.base === "ROT" && !g.words.includes("COST")) g.words.push("COST", "5"); // GRID charges ROT 5 basis points per unit traded, as the mockup's rules say
  const isEvt = g.base === "EVT";
  const metricKey = g.opts.METRIC && GRID_METRICS[g.opts.METRIC] ? g.opts.METRIC : (isEvt ? "EDGE" : "SHARPE");
  const M = GRID_METRICS[metricKey];
  p.setTitle(`GRID · parameter map · ${g.base}`);
  p.loading();
  let res;
  if (isEvt) res = await runEventGrid(p, g, Number(g.opts.H) || 20);
  else res = await runStrategyGrid(p, g);
  if (!res) return;
  const vals = res.cells.map((c) => (c ? c.m[M.k] : NaN));
  const X = g.ranges[0].values, Y = g.ranges[1] ? g.ranges[1].values : [null];
  const grid = Y.map((_, r) => X.map((__, c) => vals[r * X.length + c]));
  const baseVal = isEvt ? (metricKey === "EDGE" ? 0 : metricKey === "AVG" ? res.baseAvg : metricKey === "UP" ? res.baseUp : null)
    : (res.base ? res.base.m[M.k] : (["SHARPE", "CAGR"].includes(metricKey) ? 0 : null));
  const sum = QA.gridSummary(grid, { higher: M.higher, baseline: baseVal });
  const cmdOf = (k) => `${g.base} ${cellWords(g, res.combos[k]).join(" ")}`;
  const period = isEvt ? `${res.s[0].date} to ${res.s[res.s.length - 1].date}` : `${res.dates[0]} to ${res.dates[res.dates.length - 1]}`;
  setMeta(p, { title: `GRID ${g.base} ${res.d.label}: ${M.h}`, asset: res.d.asset, period, unit: M.h });

  p.body.innerHTML = "";
  const tabs = document.createElement("div");
  tabs.className = "toolbar";
  const keys = isEvt ? ["EDGE", "AVG", "UP", "N"] : ["SHARPE", "CAGR", "MAXDD", "TURNOVER"];
  tabs.innerHTML = keys.map((k) => `<button data-m="${k}" class="${k === metricKey ? "on" : ""}">${esc(GRID_METRICS[k].h)}</button>`).join("") +
    `<span class="muted">${esc(res.d.label)} · ${esc(period)} · ${res.combos.length} runs${isEvt ? ` · ${res.h}-day forward returns` : ""}</span>`;
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-m]"); if (b) p.run(`GRID ${g.base} ${g.words.join(" ")} METRIC ${b.dataset.m}${isEvt && g.opts.H ? " H " + g.opts.H : ""}`); });
  p.body.append(tabs);

  // The map: columns are the first range, rows the second. Colour shows the distance from the baseline.
  const finite = vals.filter(isFinite);
  const ref = baseVal !== null && isFinite(baseVal) ? baseVal : QA.median(finite);
  const span = Math.max(...finite.map((v) => Math.abs(v - ref)), 1e-9);
  const color = (v) => {
    if (!isFinite(v)) return "transparent";
    const good = (M.higher ? v - ref : ref - v) >= 0, a = 0.12 + 0.6 * Math.abs(v - ref) / span;
    return `rgba(${good ? "34,211,107" : "255,77,77"},${a.toFixed(2)})`;
  };
  const yl = g.ranges[1] ? g.ranges[1].label : "";
  const head = `<tr><th class="l">${esc(yl ? `${yl} ↓ · ${g.ranges[0].label} →` : `${g.ranges[0].label} →`)}</th>${X.map((x) => `<th>${esc(x)}</th>`).join("")}</tr>`;
  const body = Y.map((y, r) => `<tr><td class="l amber">${y === null ? esc(M.h) : esc(y)}</td>${X.map((x, c) => {
    const k = r * X.length + c, v = grid[r][c];
    const cls = sum.best && sum.best.r === r && sum.best.c === c ? "best" : sum.isolated && sum.isolated.r === r && sum.isolated.c === c ? "iso" : "";
    return `<td class="gcell ${cls}" data-k="${k}" style="background:${color(v)}" title="${esc(cmdOf(k))}">${isFinite(v) ? M.f(v) : "—"}</td>`;
  }).join("")}</tr>`).join("");
  const wrap = document.createElement("div");
  wrap.className = "gridmap";
  wrap.innerHTML = `<table class="heat"><thead>${head}</thead><tbody>${body}</tbody></table>
    <div class="legend"><span><span class="sw best"></span> best setting</span><span><span class="sw iso"></span> isolated peak</span>
    <span class="muted">Green: better than ${esc(isEvt ? (metricKey === "EDGE" ? "zero" : "all days") : res.base ? res.base.name.toLowerCase() : "zero")} (${baseVal !== null && isFinite(baseVal) ? esc(M.f(baseVal)) : "median"}); red: worse. Click a cell to open that run.</span></div>`;
  wrap.addEventListener("click", (e) => { const td = e.target.closest("td.gcell"); if (td) p.run(cmdOf(Number(td.dataset.k))); });
  p.body.append(wrap);

  // Two rows of the grid across the first range: the best setting's and the isolated peak's.
  if (g.ranges[1] && sum.best) {
    const rows = [[sum.best.r, "#ffa028", "best"]];
    if (sum.isolated && sum.isolated.r !== sum.best.r) rows.push([sum.isolated.r, "#5ab0ff", "isolated peak"]);
    p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 2px;font-weight:400">${esc(M.h.toUpperCase())} ALONG ${esc(g.ranges[0].label.toUpperCase())}</h4>` +
      lineSvg(X, rows.map(([r, col]) => ({ col, vals: grid[r] })), M.f) +
      `<div class="legend">${rows.map(([r, col, what]) => `<span style="color:${col}">— ${esc(g.ranges[1].label)} ${esc(Y[r])} (${what})</span>`).join("")}</div>`);
  }

  // Figures that say whether the best setting stands in a wide area of good settings or alone.
  const set = (cell) => settingText(g, res.combos[cell.r * X.length + cell.c]);
  const boxes = [];
  if (sum.best) boxes.push(["Best setting", esc(set(sum.best)), `${M.h} ${M.f(sum.best.v)}`]);
  if (sum.best && isFinite(sum.best.nbMedian)) boxes.push(["Neighbours of the best", M.f(sum.best.nbMedian), `median ${M.h} of the ${Math.min(8, finite.length - 1)} settings around it at most`]);
  if (sum.above !== null) boxes.push([`Settings better than ${isEvt ? (metricKey === "EDGE" ? "zero" : "all days") : res.base ? res.base.name.toLowerCase() : "zero"}`, `${sum.above} of ${sum.total}`, `${res.base ? res.base.name : "Reference"} ${baseVal !== null && isFinite(baseVal) ? M.f(baseVal) : "—"}`]);
  if (sum.isolated) boxes.push(["Isolated peak", esc(set(sum.isolated)), `${M.h} ${M.f(sum.isolated.v)}, neighbours' median ${M.f(sum.isolated.nbMedian)}`]);
  p.body.insertAdjacentHTML("beforeend", `<div class="cards">${boxes.map(([h, v, s]) => `<div class="card"><div class="ch">${esc(h)}</div><div class="cv">${v}</div><div class="cs">${esc(s)}</div></div>`).join("")}</div>`);

  const B = GRID_BASES[g.base];
  const cost = g.words.indexOf("COST") >= 0 ? g.words[g.words.indexOf("COST") + 1] : 5; // BT and SPRD charge 5 when COST is not written
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">${isEvt
    ? `Each cell is one EVT study with the same rules as EVT: forward returns over ${res.h} trading days after each episode, a new episode needs 20 trading days since the last, compared with all days.`
    : `Each cell is one full ${g.base} backtest with the same rules as ${g.base}: ${B.rules}, ${cost} basis points per unit of weight traded. Every cell is measured over the same period, from the first day all settings can act.`} The prices are loaded once for the whole grid. A grid of backtests is a search: the best cell's figure is biased upward by the number of settings tried. WF tests the choice on unseen years.</div>`);
  if (sum.best) {
    const k = sum.best.r * X.length + sum.best.c;
    p.body.insertAdjacentHTML("beforeend", `<div class="toolbar" style="margin-top:6px"><button data-cmd="${esc(cmdOf(k))}">Open the best setting in ${esc(g.base)}</button>${isEvt ? "" : `<button data-cmd="WF ${esc(g.base)} ${esc(g.words.join(" "))}">Walk-forward this grid in WF</button>`}</div>`);
  }
}

/* EVT over a grid: each cell is one event study; the figure is the forward return after the episodes. */
async function runEventGrid(p, g, h) {
  const w = g.words;
  const sym = normSym(w[0] || ""), per = rPeriod(w, "MAX"), from = rFrom(per);
  if (!w[0] || !w[1]) throw new Error("Type GRID EVT, a symbol, a condition and its numbers with a range, for example GRID EVT SPY DROP 3-10 5-20/5 or GRID EVT SPY WHEN VIX.INDX ABOVE 20-40/5.");
  const s = await adjSeries(sym, from);
  const o = w[1] === "WHEN" && w[2] ? await adjSeries(normSym(w[2]), from) : null;
  const combos = gridCombos(g);
  const base = [];
  for (let i = 0; i + h < s.length; i++) base.push(s[i + h].value / s[i].value - 1);
  const baseAvg = QA.mean(base), baseUp = base.filter((x) => x > 0).length / base.length;
  const cells = [];
  for (let k = 0; k < combos.length; k++) {
    if (k % 20 === 0) { if (p.stale()) return null; p.loading(`Running ${k + 1} of ${combos.length} event studies…`); await yieldUI(); }
    const cw = cellWords(g, combos[k]);
    const { ev } = evtEvents(sym, s, [w[0], ...cw.slice(1)], o);
    const t = QA.eventStudy(s, ev, [h], 20).table[0];
    cells.push(t.event.n ? { m: { avg: t.event.mean, edge: t.event.mean - baseAvg, up: t.event.positive, n: t.event.n } } : { m: { avg: NaN, edge: NaN, up: NaN, n: 0 } });
  }
  return { d: { label: shortSym(sym), asset: sym }, combos, cells, s, h, baseAvg, baseUp };
}

/* A small line chart of values across the first range (categories on the x axis). */
function lineSvg(xs, lines, f) {
  const W = 760, H = 150, L = 46, B = 18;
  const all = lines.flatMap((l) => l.vals).filter(isFinite);
  if (!all.length) return "";
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi === lo) { hi += 1e-9; lo -= 1e-9; }
  const x = (i) => L + (xs.length > 1 ? (i / (xs.length - 1)) * (W - L - 10) : (W - L) / 2);
  const y = (v) => 6 + (1 - (v - lo) / (hi - lo)) * (H - B - 12);
  const paths = lines.map((l) => {
    const pts = l.vals.map((v, i) => (isFinite(v) ? `${x(i).toFixed(1)},${y(v).toFixed(1)}` : null)).filter(Boolean);
    return `<polyline fill="none" stroke="${l.col}" stroke-width="2" points="${pts.join(" ")}"/>` + l.vals.map((v, i) => (isFinite(v) ? `<circle cx="${x(i)}" cy="${y(v)}" r="2.5" fill="${l.col}"/>` : "")).join("");
  }).join("");
  const xt = xs.map((v, i) => `<text x="${x(i)}" y="${H - 3}" fill="#8a9099" font-size="10" text-anchor="middle">${esc(v)}</text>`).join("");
  const yt = [lo, (lo + hi) / 2, hi].map((v) => `<text x="${L - 6}" y="${y(v) + 3}" fill="#8a9099" font-size="10" text-anchor="end">${esc(f(v))}</text><line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="#12161b"/>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:170px" role="img" aria-label="values across the first range">${yt}${paths}${xt}</svg>`;
}

/* ---------- WF ---------- */
async function wfScreen(p, args) {
  const g = parseGridArgs(args, ["FIT", "TEST", "PICK"]);
  checkGrid(g, ["BT", "SPRD", "ROT"], "WF");
  if (g.base === "ROT" && !g.words.includes("COST")) g.words.push("COST", "5");
  const fit = /^\d+Y$/.test(g.opts.FIT || "") ? Number(g.opts.FIT.slice(0, -1)) : 5;
  const test = /^\d+Y$/.test(g.opts.TEST || "") ? Number(g.opts.TEST.slice(0, -1)) : 1;
  const pick = g.opts.PICK === "CAGR" ? "cagr" : "sharpe";
  p.setTitle(`WF · walk-forward test · ${g.base} · fit on ${fit} year${fit > 1 ? "s" : ""}, test on the next ${test}`);
  p.loading();
  const res = await runStrategyGrid(p, g);
  if (!res) return;
  const live = res.cells.map((c, k) => (c ? k : -1)).filter((k) => k >= 0);
  const cand = live.map((k) => res.cells[k]);
  const bench = res.base ? [0].concat(res.base.eq.slice(1).map((x, j) => x.value / res.base.eq[j].value - 1)) : null;
  const costIdx = g.words.indexOf("COST");
  const cost = costIdx >= 0 ? Number(g.words[costIdx + 1]) || 0 : (g.base === "ROT" ? 0 : 5);
  const wf = QA.walkForward(res.dates, cand.map((c) => c.rets), { fitYears: fit, testYears: test, pick, rf: res.rfDaily, weights: cand.map((c) => c.w), costBps: cost, bench });
  if (!wf.folds.length) throw new Error(`The common period, ${res.dates[0]} to ${res.dates[res.dates.length - 1]}, is shorter than the fitting period of ${fit} years. Use a shorter FIT or a longer period.`);
  const setOf = (f) => settingText(g, res.combos[live[f.cand]]);
  const valsOf = (f) => res.combos[live[f.cand]];
  setMeta(p, { title: `WF ${g.base} ${res.d.label}`, asset: res.d.asset, period: `${wf.folds[0].testStart} to ${wf.folds[wf.folds.length - 1].testEnd}`, unit: "percent; growth of 100" });

  p.body.innerHTML = `<div class="toolbar"><span class="amber">Fit on ${fit} year${fit > 1 ? "s" : ""}, test on the next ${test} · ${esc(wf.folds[0].testStart.slice(0, 4))} to ${esc(wf.folds[wf.folds.length - 1].testEnd.slice(0, 4))} · ${wf.folds.length} folds · ${cand.length} settings tried in each</span>
    <span class="muted" style="margin-left:12px">Pick: best ${pick === "cagr" ? "CAGR" : "Sharpe"} in the grid on each fitting period</span></div>`;
  const cards = [["In-sample Sharpe", F2(wf.isSharpe), "best grid setting on each fitting period, averaged"], ["Out-of-sample Sharpe", F2(wf.oosSharpe), `the ${wf.folds.length} test periods joined together`],
    ["Out-of-sample ÷ in-sample", P(wf.ratio, 0), "share of the fitted Sharpe that held up"], ["Setting changes", `${wf.changes} of ${Math.max(0, wf.folds.length - 1)}`, settingRange(g, wf.folds.map(valsOf))]];
  if (wf.beatBase !== null) cards.push([`Test periods ahead of ${res.base.name.toLowerCase()}`, `${wf.beatBase} of ${wf.folds.length}`, "return in the test period"]);
  p.body.insertAdjacentHTML("beforeend", `<div class="cards">${cards.map(([h, v, s]) => `<div class="card"><div class="ch">${esc(h)}</div><div class="cv">${v}</div><div class="cs">${esc(s)}</div></div>`).join("")}</div>`);

  // Growth of 100 out of sample, with the test periods shaded alternately.
  const c = stackChart(p, 280);
  c.priceScale("right").applyOptions({ mode: 1 });
  const shade = c.addHistogramSeries({ priceScaleId: "band", priceLineVisible: false, lastValueVisible: false });
  const foldOf = (dte) => wf.folds.findIndex((f) => dte >= f.testStart && dte <= f.testEnd);
  shade.setData(wf.equity.map((x) => ({ time: x.date, value: 1, color: foldOf(x.date) % 2 ? "rgba(90,176,255,0.05)" : "rgba(0,0,0,0)" })));
  c.priceScale("band").applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false });
  c.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(wf.equity.map((x) => ({ time: x.date, value: x.value * 100 })));
  if (wf.base) c.addLineSeries({ color: "#5ab0ff", lineWidth: 1.5, priceLineVisible: false }).setData(wf.base.map((x) => ({ time: x.date, value: x.value * 100 })));
  c.timeScale().fitContent();
  legendLine(p, [["#ffa028", "walk-forward: each period runs the setting chosen on the years before it"], ...(wf.base ? [["#5ab0ff", res.base.name.toLowerCase()]] : [])], "growth of 100, log scale; shaded bands mark alternate test periods");

  // How the folds move forward: four of them, drawn on the whole period.
  const t0 = Date.parse(res.dates[0]), t1 = Date.parse(res.dates[res.dates.length - 1]);
  const pos = (dte) => ((Date.parse(dte) - t0) / (t1 - t0)) * 100;
  const pickF = [...new Set([0, Math.floor(wf.folds.length / 3), Math.floor((2 * wf.folds.length) / 3), wf.folds.length - 1])];
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 4px;font-weight:400">HOW THE FOLDS MOVE FORWARD</h4><div class="folds">${pickF.map((i) => {
    const f = wf.folds[i];
    return `<div class="fold"><span class="fl">Fold ${i + 1}</span><div class="ft"><div class="ff" style="left:${pos(f.fitStart)}%;width:${pos(f.fitEnd) - pos(f.fitStart)}%"></div><div class="fx" style="left:${pos(f.testStart)}%;width:${Math.max(0.6, pos(f.testEnd) - pos(f.testStart))}%"></div></div><span class="muted">fit ${esc(f.fitStart.slice(0, 4))}–${esc(f.fitEnd.slice(0, 4))} · test ${esc(f.testStart.slice(0, 7))} to ${esc(f.testEnd.slice(0, 7))}</span></div>`;
  }).join("")}<div class="legend"><span><span class="sw fitc"></span> fitting period: the grid picks the best setting</span><span><span class="sw testc"></span> test period: that setting runs on unseen data</span><span class="muted">${wf.folds.length} folds in all</span></div></div>`);

  const rows = wf.folds.map((f, i) => ({ i: i + 1, test: f.testStart.slice(0, 4) + (f.partial ? " to date" : (test > 1 ? `–${f.testEnd.slice(0, 4)}` : "")), set: setOf(f),
    fitS: f.fitSharpe, fitC: f.fitCagr, ret: f.testReturn, base: f.baseReturn, diff: f.testReturn - f.baseReturn }));
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 4px;font-weight:400">FOLD RESULTS</h4>`);
  p.body.append(table(rows, [{ k: "i", h: "Fold", l: 1 }, { k: "test", h: "Test period", l: 1 }, { k: "set", h: "Chosen setting", l: 1 },
    { k: "fitS", h: "Fit Sharpe", f: (r) => F2(r.fitS) }, { k: "fitC", h: "Fit CAGR", f: (r) => PC(r.fitC) }, { k: "ret", h: "Test return", f: (r) => PC(r.ret) },
    ...(wf.base ? [{ k: "base", h: res.base.name, f: (r) => PC(r.base) }, { k: "diff", h: "Difference, pts", f: (r) => (isFinite(r.diff) ? pct(r.diff * 100, 1).replace("%", "") : "—") }] : [])], { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">On each fitting period WF scores every setting of the grid and keeps the one with the best ${pick === "cagr" ? "CAGR" : "Sharpe"}; only the test periods count toward the out-of-sample line. Same rules as ${esc(g.base)}; when the chosen setting changes, the trade from the old holdings to the new ones is charged at ${cost} basis points per unit traded. Sharpe ratios are over the 3-month T-bill. ⇩ exports the fold table.</div>
    <div class="toolbar" style="margin-top:6px"><button data-cmd="GRID ${esc(g.base)} ${esc(g.words.join(" "))}">Show the grid in GRID</button></div>`);
}
function settingRange(g, list) {
  return g.ranges.map((r, k) => { const v = list.map((x) => x[k]); return `${r.label.replace(/,.*$/, "")} ${Math.min(...v)} to ${Math.max(...v)}`; }).join(" · ");
}

/* ---------- XSEC ---------- */
const XSEC_SIGNALS = {
  MOM: ["Momentum", "12-1 month momentum", "return over the past 12 months, skipping the latest month"],
  LOWVOL: ["Low volatility", "low volatility", "minus the volatility of the last 36 monthly returns"],
  REV: ["Reversal", "1-month reversal", "minus the latest month's return"],
  VALUE: ["Value", "book-to-price", "book equity divided by market value, from the latest quarter filed"],
  QUALITY: ["Quality", "return on equity", "net income of the last four quarters filed divided by book equity"],
};
const XSEC_UNIVERSES = { "GSPC.INDX": "S&P 500", "NDX.INDX": "Nasdaq 100", "DJI.INDX": "Dow Jones Industrial Average" };
async function pool(items, n, fn, onProgress) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i]); } catch { out[i] = null; }
      done++;
      if (onProgress) onProgress(done);
    }
  }));
  return out;
}
async function xsecScreen(p, args) {
  const univ = args[0] && !XSEC_SIGNALS[args[0]] ? normSym(args[0]).replace(/\.US$/, "") : "GSPC.INDX";
  const signal = args.find((a) => XSEC_SIGNALS[a]) || "MOM";
  const groups = Number((args.find((a) => /^Q(3|5|10)$/.test(a)) || "Q5").slice(1));
  const hold = args.includes("Q") ? 3 : 1;
  const fromYear = Number(args.find((a) => /^(19|20)\d\d$/.test(a)) || 2004);
  const [sname, slong, sdef] = XSEC_SIGNALS[signal];
  const uname = XSEC_UNIVERSES[univ] || univ;
  p.setTitle(`XSEC · cross-sectional sort · ${slong} · ${uname}`);
  p.loading("Loading the index members…");
  const comp = await get("fundamentals/" + univ, { filter: "Components" });
  const members = Object.values(comp || {}).filter((r) => r && r.Code).map((r) => `${r.Code}.${r.Exchange || "US"}`);
  if (members.length < groups * 2) throw new Error(`EODHD lists ${members.length} members for ${univ}. XSEC needs an index with members, such as GSPC.INDX, NDX.INDX or DJI.INDX.`);
  const from = `${fromYear - 4}-01-01`; // three years of history before the first sort for the 36-month volatility, and one for momentum
  const need = signal === "VALUE" || signal === "QUALITY";
  const prog = (what) => (k) => { if (!p.stale() && (k % 10 === 0 || k === members.length)) p.loading(`Loading ${what}: ${k} of ${members.length} (cached after the first run)…`); };
  const [px, rfRows] = await Promise.all([
    pool(members, 8, async (m) => {
      const rows = await get("eod/" + m, { from, period: "m" });
      return (Array.isArray(rows) ? rows : []).filter((r) => num(r.adjusted_close) > 0).map((r) => ({ date: r.date, value: r.adjusted_close, close: r.close }));
    }, prog("monthly prices")),
    tbill(from),
  ]);
  if (p.stale()) return;
  let fund = null;
  if (need) {
    const fh = await pool(members, 8, async (m) => { const r = await fetch("api/fund-history/" + encodeURIComponent(m)); return r.ok ? r.json() : null; }, prog("quarterly statements"));
    if (p.stale()) return;
    fund = Object.fromEntries(members.map((m, i) => [m, Array.isArray(fh[i]) ? fh[i] : []]));
  }
  // The current month has no month-end close yet: its last price would be a partial month, so it is left out.
  const thisMonth = today().slice(0, 7);
  const prices = Object.fromEntries(members.map((m, i) => [m, (px[i] || []).filter((r) => r.date.slice(0, 7) < thisMonth)]).filter(([, r]) => r.length));
  const rfMonth = new Map();
  rfRows.forEach((r) => rfMonth.set(r.date.slice(0, 7), r.value));
  const rfKeys = [...rfMonth.keys()].sort();
  const rfAnnual = (mo) => { let v = null; for (const k of rfKeys) { if (k > mo) break; v = rfMonth.get(k); } return v; };
  p.loading("Sorting…");
  await yieldUI();
  const x = QA.crossSection(prices, { signal, groups, hold, from: `${fromYear}-01`, fund, rfAnnual });
  if (!x.periods.length) throw new Error(`No month from ${fromYear} has enough stocks with a ${slong} signal. ${need ? "Value and quality need quarterly statements from EODHD's fundamentals." : ""}`);
  const perLabel = hold === 1 ? "month" : "quarter";
  setMeta(p, { title: `XSEC ${uname}: ${slong}, ${groups} groups`, asset: `${Object.keys(prices).length} members of ${univ}`, period: `${x.start} to ${x.end}`, unit: "percent a year; information coefficient" });

  p.body.innerHTML = "";
  const tabs = document.createElement("div");
  tabs.className = "toolbar";
  tabs.innerHTML = Object.entries(XSEC_SIGNALS).map(([k, [n]]) => `<button data-s="${k}" class="${k === signal ? "on" : ""}">${esc(n)}</button>`).join("") +
    `<span class="muted">${esc(uname)} members · ${hold === 1 ? "monthly" : "quarterly"} rebalance · ${esc(x.start)} to ${esc(x.end)}</span>`;
  tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-s]"); if (b) p.run(`XSEC ${univ} ${b.dataset.s} Q${groups} ${hold === 1 ? "M" : "Q"} ${fromYear}`); });
  p.body.append(tabs);
  p.body.insertAdjacentHTML("beforeend", `<div class="warnbox"><b>Survivorship bias.</b> The universe is today's ${members.length} members of the ${esc(uname)}, so companies that left the index are missing and past returns look better than they were. EODHD's index-history data would give the members on each past date.${Object.keys(prices).length < members.length ? ` ${members.length - Object.keys(prices).length} members had no price history.` : ""}</div>`);
  const ls = x.longShort;
  const cards = [["Mean IC per " + perLabel, x.icMean.toFixed(3), `rank correlation of the signal with the next ${perLabel}'s return`], ["IC t-statistic", F2(x.icT), `${x.icCount} ${perLabel}s; above 2 is the usual bar`],
    [`${hold === 1 ? "Months" : "Quarters"} with IC above 0`, P(x.icPositive, 0), `${Math.round(x.icPositive * x.icCount)} of ${x.icCount}`],
    [`Q${groups} − Q1 a year`, P(ls.annual), `Sharpe ${F2(ls.sharpe)} before costs`]];
  p.body.insertAdjacentHTML("beforeend", `<div class="cards">${cards.map(([h, v, s]) => `<div class="card"><div class="ch">${esc(h)}</div><div class="cv">${v}</div><div class="cs">${esc(s)}</div></div>`).join("")}</div>`);
  // Return a year by group.
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 2px;font-weight:400">RETURN A YEAR BY GROUP, % · Q${groups} HOLDS THE HIGHEST ${Math.round(100 / groups)}% OF THE SIGNAL</h4>` +
    barSvg(x.groupStats.map((s, j) => [`Q${j + 1}`, s.annual]).concat([[`Q${groups}−Q1`, ls.annual]]), (v) => P(v)));
  // Monthly IC, last 10 years.
  const icPts = x.periods.filter((q) => isFinite(q.ic) && q.month >= `${new Date().getFullYear() - 10}-01`);
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 2px;font-weight:400">INFORMATION COEFFICIENT EACH ${perLabel.toUpperCase()}, LAST 10 YEARS</h4>`);
  const c = stackChart(p, 160);
  c.addHistogramSeries({ priceLineVisible: false }).setData(icPts.map((q) => ({ time: `${q.month}-28`, value: q.ic, color: q.ic >= 0 ? "#22d36b" : "#ff4d4d" })));
  c.timeScale().fitContent();
  // IC decay.
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 2px;font-weight:400">HOW FAST THE SIGNAL FADES: MEAN IC WITH THE RETURN OF EACH MONTH AHEAD</h4>` +
    barSvg(x.decay.map((v, k) => [`${k + 1}`, v]), (v) => v.toFixed(3)));
  const rows = x.groupStats.map((s, j) => ({ g: j === 0 ? `Q1 · lowest` : j === groups - 1 ? `Q${groups} · highest` : `Q${j + 1}`, n: s.stocks, ann: s.annual, vol: s.vol, sh: s.sharpe, to: s.turnover }));
  rows.push({ g: `Q${groups} − Q1`, n: null, ann: ls.annual, vol: ls.vol, sh: ls.sharpe, to: ls.turnover });
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 4px;font-weight:400">GROUPS IN DETAIL</h4>`);
  p.body.append(table(rows, [{ k: "g", h: "Group", l: 1 }, { k: "n", h: "Stocks", f: (r) => (r.n === null ? "—" : fmt(r.n, 0)) }, { k: "ann", h: "Return a year", f: (r) => PC(r.ann) },
    { k: "vol", h: "Volatility", f: (r) => P(r.vol) }, { k: "sh", h: "Sharpe", f: (r) => F2(r.sh) }, { k: "to", h: `Turnover a ${perLabel}`, f: (r) => P(r.to, 0) }], { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">Signal: ${esc(sdef)}. Each ${perLabel} end the stocks are ranked and split into ${groups} equal groups, held one ${perLabel}, equal weight, no costs; Q1 holds the lowest signal. Sharpe ratios of the groups are over the 3-month T-bill; Q${groups} − Q1 is self-financing, so its Sharpe uses no T-bill. Turnover is the share of a group's stocks that are new at each rebalance. Prices are month-end closes with dividends. Data: one EODHD monthly price call per member${need ? " and one fundamentals call per member (weight 10)" : ""}, cached after the first run.</div>`);
}
function barSvg(items, f) {
  const W = 760, H = 150, B = 30, T = 14;
  const vals = items.map(([, v]) => v).filter(isFinite);
  if (!vals.length) return "";
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals) || 1e-9;
  const bw = W / items.length;
  const y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - B - T);
  const bars = items.map(([l, v], i) => {
    if (!isFinite(v)) return "";
    const y0 = y(0), y1 = y(v);
    return `<rect x="${i * bw + bw * 0.18}" y="${Math.min(y0, y1)}" width="${bw * 0.64}" height="${Math.max(1, Math.abs(y1 - y0))}" fill="${v >= 0 ? "#ffa028" : "#ff4d4d"}"/>` +
      `<text x="${i * bw + bw / 2}" y="${(v >= 0 ? Math.min(y0, y1) - 3 : Math.min(H - B + 11, Math.max(y0, y1) + 11))}" fill="#e8e8e8" font-size="10" text-anchor="middle">${esc(f(v))}</text>` +
      `<text x="${i * bw + bw / 2}" y="${H - 2}" fill="#8a9099" font-size="10" text-anchor="middle">${esc(l)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:160px" role="img" aria-label="bar chart"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#2a2f36"/>${bars}</svg>`;
}
