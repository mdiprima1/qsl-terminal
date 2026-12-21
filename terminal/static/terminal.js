/* QSL Terminal: a keyboard-driven market terminal over the EODHD API.
 * Every data call goes to api/eodhd/<path> on the terminal's own service, which holds the key and caches answers.
 * Commands: "<SYMBOL> <FUNCTION> [ARGS]" for one security, or "<FUNCTION> [ARGS]" for a market-wide screen. */
"use strict";

const API = "api/eodhd/";
const LS = { layout: "qslterm.layout", panels: "qslterm.panels", wl: "qslterm.watchlist" };
const DEFAULT_WL = ["GSPC.INDX", "IXIC.INDX", "VIX.INDX", "SPY", "QQQ", "TLT", "GLD", "EURUSD.FOREX", "BTC-USD.CC"];
const DEFAULT_PANELS = ["MKT", "IMOV", "FUT", "DAY"];
/* Plug-ins (docs/plugins.md) add commands to SECURITY or GLOBAL and may run code after a DES screen renders. */
const PLUGIN_HOOKS = { des: [] };
function addHeaderLink(href, label, title = "") {
  const a = Object.assign(document.createElement("a"), { href, textContent: label, title });
  $("#status").append(a);
}
const SEC_FUNCS = ["DES", "QR", "GP", "GIP", "STATS", "ROLL", "SEAS", "TECH", "HP", "HMC", "FA", "EE", "ERX", "DVD", "CN", "SENT", "INS", "HDS", "SEC", "CONG", "TCK"];

/* ---------- helpers ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => (v === null || v === undefined || v === "" || v === "NA" || isNaN(Number(v)) ? null : Number(v));
function fmt(v, d = 2) {
  const n = num(v);
  return n === null ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
function big(v) {
  const n = num(v);
  if (n === null) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return n.toFixed(2);
}
function pct(v, d = 2, mult = 1) {
  const n = num(v);
  if (n === null) return '<span class="muted">—</span>';
  const x = Math.abs(n * mult) < 0.5 * 10 ** -d ? 0 : n * mult;
  return `<span class="${x > 0 ? "up" : x < 0 ? "down" : ""}">${x > 0 ? "+" : ""}${x.toFixed(d)}%</span>`;
}
/* A level shown as a percentage (a margin, a yield): no sign, no colour. */
function pctv(v, d = 2, mult = 1) {
  const n = num(v);
  return n === null ? "—" : (n * mult).toFixed(d) + "%";
}
function chg(v, d = 2) {
  const n = num(v);
  if (n === null) return '<span class="muted">—</span>';
  return `<span class="${n > 0 ? "up" : n < 0 ? "down" : ""}">${n > 0 ? "+" : ""}${fmt(n, d)}</span>`;
}
const today = () => new Date().toISOString().slice(0, 10);
function daysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); }
function daysAhead(n) { return daysAgo(-n); }
function normSym(s) {
  s = s.toUpperCase();
  return s.includes(".") ? s : s + ".US";
}
function shortSym(s) { return s.endsWith(".US") ? s.slice(0, -3) : s; }
function tsLocal(unix) { return unix ? new Date(unix * 1000).toLocaleString("en-GB", { hour12: false }) : "—"; }

async function get(path, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
  const r = await fetch(API + path + (qs ? "?" + qs : ""));
  let body;
  try { body = await r.json(); } catch { body = null; }
  if (!r.ok) throw new Error((body && (body.error || body.detail)) || `HTTP ${r.status}`);
  return body;
}

/* A sortable, filterable table. cols: [{k, h, f?(row)->html, l?(left-align), sym?(row)->symbol}] */
function table(rows, cols, { filter = true, onSym, footer = [] } = {}) {
  const wrap = document.createElement("div");
  let sortK = null, sortDir = -1, q = "";
  const input = filter ? Object.assign(document.createElement("input"), { className: "filter", placeholder: "filter rows…" }) : null;
  const t = document.createElement("table");
  const draw = () => {
    let rs = rows;
    if (q) rs = rs.filter((r) => cols.some((c) => String(r[c.k] ?? "").toUpperCase().includes(q)));
    if (sortK) {
      rs = [...rs].sort((a, b) => {
        const x = a[sortK], y = b[sortK];
        const nx = num(x), ny = num(y);
        if (nx !== null && ny !== null) return (nx - ny) * sortDir;
        const ex = x === null || x === undefined || x === "", ey = y === null || y === undefined || y === "";
        if (ex !== ey) return ex ? 1 : -1; // missing values go last in either direction
        return String(x ?? "").localeCompare(String(y ?? "")) * sortDir;
      });
    }
    t.innerHTML = `<thead><tr>${cols.map((c) => `<th class="${c.l ? "l" : ""}" data-k="${c.k}">${esc(c.h)}</th>`).join("")}</tr></thead>` +
      `<tbody>${rs.map((r) => [r, false]).concat(footer.map((r) => [r, true])).map(([r, foot]) => `<tr class="${foot ? "foot" : ""}">${cols.map((c) => {
        const v = c.f ? c.f(r) : esc(r[c.k] ?? "—");
        const s = c.sym ? c.sym(r) : null;
        return `<td class="${c.l ? "l" : ""} ${c.wrap ? "wrap" : ""} ${s ? "sym" : ""}" ${s ? `data-sym="${esc(s)}"` : ""}>${v}</td>`;
      }).join("")}</tr>`).join("")}</tbody>`;
  };
  t.addEventListener("click", (e) => {
    const th = e.target.closest("th");
    if (th) { const k = th.dataset.k; sortDir = sortK === k ? -sortDir : -1; sortK = k; draw(); return; }
    const td = e.target.closest("td[data-sym]");
    if (td && onSym) onSym(td.dataset.sym);
  });
  if (input) { input.addEventListener("input", () => { q = input.value.toUpperCase(); draw(); }); wrap.append(input); }
  draw();
  wrap.append(t);
  return wrap;
}

function kv(pairs) {
  if (pairs.every(([, v]) => v === "—" || v === "— " || v === "" || v === undefined)) return null; // nothing to show
  return `<div class="kv">${pairs.map(([k, v]) => `<span>${esc(k)}</span><span>${v}</span>`).join("")}</div>`;
}
function box(title, inner) { if (inner === null) return ""; return `<div class="box"><h4>${esc(title)}</h4>${inner}</div>`; }

/* ---------- charts ---------- */
const CHART_OPTS = {
  autoSize: true,
  layout: { background: { color: "#05070a" }, textColor: "#b8b8b8", fontFamily: "Menlo, monospace", fontSize: 11 },
  grid: { vertLines: { color: "#12161b" }, horzLines: { color: "#12161b" } },
  rightPriceScale: { borderColor: "#2a2f36" },
  timeScale: { borderColor: "#2a2f36", minBarSpacing: 0.01 }, // lets 30+ years of daily bars fit the width
  crosshair: { mode: 0 },
};
const PALETTE = ["#ffa028", "#5ab0ff", "#22d36b", "#ff4d4d", "#c77dff", "#f0e442", "#56e0d0", "#ff8fc7",
  "#b0b8c4", "#ff7f0e", "#9edae5", "#98df8a", "#ffbb78", "#aec7e8", "#c5b0d5", "#e377c2", "#bcbd22", "#17becf", "#d62728", "#8c564b",
  "#f7b6d2", "#dbdb8d", "#7f7f7f", "#1f77b4", "#2ca02c", "#9467bd", "#e7ba52", "#6b6ecf", "#ce6dbd", "#de9ed6"];

function sma(points, n) {
  const out = []; let s = 0;
  for (let i = 0; i < points.length; i++) {
    s += points[i].value;
    if (i >= n) s -= points[i - n].value;
    if (i >= n - 1) out.push({ time: points[i].time, value: s / n });
  }
  return out;
}

/* ---------- panels ---------- */
class Panel {
  constructor(idx, root) {
    this.idx = idx;
    this.el = $("#panel-tpl").content.firstElementChild.cloneNode(true);
    root.append(this.el);
    $(".pnum", this.el).textContent = idx + 1;
    this.input = $(".cmd", this.el);
    this.title = $(".ptitle", this.el);
    this.body = $(".pbody", this.el);
    this.history = [];
    this.charts = [];
    this.timers = [];
    this.cmd = "";
    this.root = this; // a run works on a view of the panel; root is the panel itself
    this.seq = 0;
    assistPanel(this);
    this.input.addEventListener("keydown", (e) => {
      if (hintsKey(this, e)) return; // Tab, arrows and Escape act on the typing hints while they are open
      if (e.key === "Enter") { this.run(this.input.value); }
      if (e.key === "Escape") { this.input.value = this.cmd; stripRender(this); }
    });
    this.el.addEventListener("mousedown", () => focusPanel(this.idx, false));
    $(".back", this.el).addEventListener("click", () => this.back());
    $(".max", this.el).addEventListener("click", () => toggleMax(this.idx));
    $(".exp", this.el).addEventListener("click", () => exportPanel(this));
    $(".idea", this.el).addEventListener("click", () => ideaForm(this));
    $(".refresh", this.el).addEventListener("click", () => this.run(this.cmd, { noHistory: true }));
  }
  clear() {
    this.meta = null;
    this.el.querySelector(".ideaform")?.remove();
    this.charts.forEach((c) => c.remove());
    this.charts = [];
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.title.innerHTML = "";
  }
  /* A run is stale once a newer command has started in the same panel; a stale run must not touch the screen. */
  stale() { return this.seq !== this.root.seq; }
  every(sec, fn) {
    if (this.stale()) return;
    this.root.timers.push(setInterval(() => { if (!document.hidden && !this.stale()) fn(); }, sec * 1000));
  }
  setTitle(name, sym) {
    if (this.stale()) return;
    let html = `<span class="name">${esc(name)}</span>`;
    if (sym) {
      html += `<span class="tabs">${SEC_FUNCS.map((f) => `<button data-f="${f}" class="${this.func === f ? "on" : ""}">${f}</button>`).join("")}</span>`;
    }
    this.title.innerHTML = html;
    this.title.querySelectorAll("button[data-f]").forEach((b) => b.addEventListener("click", () => this.run(`${shortSym(sym)} ${b.dataset.f}`)));
  }
  loading(msg = "Loading…") { this.body.innerHTML = `<div class="loading">${esc(msg)}</div>`; }
  error(e) { this.body.innerHTML = `<div class="err">${esc(e.message || e)}</div>`; }
  chart(el, opts = {}) {
    const c = LightweightCharts.createChart(el, { ...CHART_OPTS, ...opts });
    this.root.charts.push(c);
    return c;
  }
  back() {
    const P = this.root;
    P.history.pop();
    const prev = P.history.pop();
    if (prev) P.run(prev);
  }
  /* A click on a symbol in a screen opens the symbol menu; Ctrl and click runs the function in the next panel. */
  openSym(sym, func = "DES") {
    const ev = CLICK_EVENT;
    if (ev && ev.target && ev.target.closest && ev.target.closest("#grid [data-sym]")) {
      if (ev.ctrlKey || ev.metaKey) { runIn(this.root, `${shortSym(sym)} ${func}`, ev); return; }
      showSymMenu(this.root, sym, func, ev);
      return;
    }
    this.root.run(`${shortSym(sym)} ${func}`);
  }
  run(raw, opts) { return Panel.prototype._run.call(this.root, raw, opts); }
  async _run(raw, { noHistory = false } = {}) {
    const cmd = String(raw || "").trim().toUpperCase().replace(/\s*<?GO>?$/, "");
    if (!cmd) return;
    this.cmd = cmd;
    this.input.value = cmd;
    hintsHide(this);
    stripRender(this, cmd);
    nextRender(this);
    noteSymbols(cmd);
    if (!noHistory && this.history[this.history.length - 1] !== cmd) this.history.push(cmd);
    savePanels();
    this.clear();
    // Each run draws into its own fresh body, through its own view of the panel, so a slow earlier run
    // that finishes late writes into a detached element instead of over the newer screen.
    const body = document.createElement("div");
    body.className = "pbody";
    this.body.replaceWith(body);
    this.body = body;
    const ctx = Object.create(this);
    ctx.seq = ++this.seq;
    ctx.body = body;
    const toks = cmd.split(/\s+/);
    const g = GLOBAL[toks[0]];
    try {
      if (g) {
        this.func = toks[0];
        await g.fn(ctx, toks.slice(1), raw.trim().split(/\s+/).slice(1));
        return;
      }
      const sym = normSym(toks[0]);
      const func = toks[1] || "DES";
      const f = SECURITY[func];
      if (!f) throw new Error(`Unknown function ${func}. Type HELP.`);
      this.func = func;
      ctx.setTitle(`${shortSym(sym)} ${func} · ${f.name}`, sym);
      ctx.loading();
      await f.fn(ctx, sym, toks.slice(2));
    } catch (e) {
      ctx.error(e);
    }
  }
}

/* ---------- security functions ---------- */
const SECURITY = {
  DES: { name: "Description and key figures", fn: des },
  GP: { name: "Price chart, daily", fn: gp },
  GIP: { name: "Intraday chart", fn: gip },
  HP: { name: "Historical prices", fn: hp },
  FA: { name: "Financial statements", fn: fa },
  EE: { name: "Earnings: reported and estimated", fn: ee },
  DVD: { name: "Dividends and splits", fn: dvd },
  CN: { name: "Company news", fn: cn },
  INS: { name: "Insider transactions", fn: ins },
  HDS: { name: "Institutional and fund holders", fn: hds },
  SENT: { name: "News sentiment and word weights", fn: sent },
  QR: { name: "Extended US quote: bid, ask, sizes", fn: (...a) => qr(...a) },
  ROLL: { name: "Rolling return, volatility, Sharpe and beta", fn: (...a) => roll(...a) },
  TECH: { name: "Technical indicators", fn: (...a) => tech(...a) },
  HMC: { name: "Historical market value", fn: (...a) => hmc(...a) },
  SEC: { name: "SEC filings", fn: (...a) => sec(...a) },
  CONG: { name: "Trades by members of Congress", fn: (...a) => cong(...a) },
  TCK: { name: "Tick data: every trade", fn: (...a) => tck(...a) },
  MEMB: { name: "Index members and weights", fn: (...a) => memb(...a) },
  STATS: { name: "Risk and return statistics", fn: (...a) => statsScreen(...a) },
  SEAS: { name: "Seasonality by month and weekday", fn: (...a) => seas(...a) },
  ERX: { name: "Price reaction to earnings", fn: (p, sym, args) => erxScreen(p, [sym], args) },
};

/* EODHD's live quote for US stocks and ETFs can carry the current day's close as "previousClose" after the session,
   which shows a near-zero day change. The day change is recomputed against the last daily close before the quote's date. */
async function fixDayChange(list) {
  // Also the fallback for a missing or out-of-date live quote: when EODHD has no live price for a symbol (the US dollar
  // index, for example) or its daily history has a newer close than the quote, the latest daily close is shown instead
  // and the row is marked as a close.
  const qs = list.filter((q) => q && q.code);
  const hs = await Promise.all(qs.map((q) => get("eod/" + q.code, { from: daysAgo(12) }).catch(() => [])));
  qs.forEach((q, i) => {
    const h = (Array.isArray(hs[i]) ? hs[i] : []).filter((r) => num(r.close) !== null);
    const live = num(q.close) !== null && num(q.timestamp) !== null;
    const qd = live ? new Date(q.timestamp * 1000).toISOString().slice(0, 10) : null;
    const lastBar = h[h.length - 1];
    if (lastBar && (!live || lastBar.date > qd)) {
      const prevBar = h[h.length - 2];
      q.close = lastBar.close; q.open = lastBar.open; q.high = lastBar.high; q.low = lastBar.low; q.volume = lastBar.volume;
      q.timestamp = Math.floor(Date.parse(lastBar.date + "T21:00:00Z") / 1000);
      q.fromClose = lastBar.date;
      if (prevBar) { q.previousClose = prevBar.close; q.change = lastBar.close - prevBar.close; q.change_p = (lastBar.close / prevBar.close - 1) * 100; }
      return;
    }
    if (!live) return;
    const prev = h.filter((r) => r.date < qd).pop();
    if (prev) { q.previousClose = prev.close; q.change = q.close - prev.close; q.change_p = (q.close / prev.close - 1) * 100; }
  });
  return list;
}
function quoteTime(q) { return q.fromClose ? `close ${q.fromClose}` : tsLocal(q.timestamp); }
async function quote(sym) {
  const q = await get("real-time/" + sym);
  if (!q || typeof q !== "object") return null;
  await fixDayChange([q]);
  return q;
}

async function des(p, sym) {
  const [q, f, ids] = await Promise.all([
    quote(sym).catch(() => null),
    get("fundamentals/" + sym, { filter: "General,Highlights,Valuation,SharesStats,Technicals,SplitsDividends,AnalystRatings,ETF_Data,MutualFund_Data" }).catch(() => ({})),
    get("id-mapping", { "filter[symbol]": sym }).catch(() => ({})),
  ]);
  const G = f.General || {}, H = f.Highlights || {}, V = f.Valuation || {}, S = f.SharesStats || {}, T = f.Technicals || {},
    D = f.SplitsDividends || {}, A = f.AnalystRatings || {}, E = f.ETF_Data && (f.ETF_Data.Company_Name || f.ETF_Data.TotalAssets) ? f.ETF_Data : null;
  const name = G.Name || sym;
  p.setTitle(`${shortSym(sym)} DES · ${name}`, sym);
  const logo = G.LogoURL ? `<img src="https://eodhd.com${esc(G.LogoURL)}" alt="" style="height:28px;background:#fff;border-radius:3px;padding:2px" onerror="this.remove()">` : "";
  let html = `<div class="row">${logo}<span class="big amber">${esc(shortSym(sym))}</span><span class="big">${q ? fmt(q.close) : "—"}</span>
    <span class="big">${q ? chg(q.change) : ""}</span><span class="big">${q ? pct(q.change_p) : ""}</span>
    <span class="muted">${esc(G.CurrencyCode || "")} · ${q ? "as of " + esc(quoteTime(q)) : ""}</span></div>
    <div class="row muted">${esc([G.Type, G.Exchange, G.Sector, G.Industry, G.CountryName].filter(Boolean).join(" · "))}</div>`;
  if (q) html += `<div class="row muted">Open ${fmt(q.open)} · High ${fmt(q.high)} · Low ${fmt(q.low)} · Prev close ${fmt(q.previousClose)} · Volume ${big(q.volume)}</div>`;
  html += `<div class="cols">`;
  if (Object.keys(H).length) {
    html += box("Key figures", kv([
      ["Market cap", big(H.MarketCapitalization)], ["EBITDA", big(H.EBITDA)], ["Revenue (TTM)", big(H.RevenueTTM)],
      ["P/E", fmt(H.PERatio)], ["PEG", fmt(H.PEGRatio)], ["EPS (TTM)", fmt(H.DilutedEpsTTM)],
      ["EPS est. this year", fmt(H.EPSEstimateCurrentYear)], ["EPS est. next year", fmt(H.EPSEstimateNextYear)],
      ["Profit margin", pctv(H.ProfitMargin, 1, 100)], ["Operating margin", pctv(H.OperatingMarginTTM, 1, 100)],
      ["Return on equity", pctv(H.ReturnOnEquityTTM, 1, 100)], ["Revenue growth (q/q y/y)", pct(H.QuarterlyRevenueGrowthYOY, 1, 100)],
      ["Dividend yield", pctv(H.DividendYield, 2, 100)], ["Book value / share", fmt(H.BookValue)],
    ]));
  }
  if (Object.keys(V).length) {
    html += box("Valuation", kv([
      ["Trailing P/E", fmt(V.TrailingPE)], ["Forward P/E", fmt(V.ForwardPE)], ["Price / sales", fmt(V.PriceSalesTTM)],
      ["Price / book", fmt(V.PriceBookMRQ)], ["Enterprise value", big(V.EnterpriseValue)],
      ["EV / revenue", fmt(V.EnterpriseValueRevenue)], ["EV / EBITDA", fmt(V.EnterpriseValueEbitda)],
    ]));
  }
  if (Object.keys(T).length || Object.keys(S).length) {
    html += box("Trading", kv([
      ["Beta", fmt(T.Beta)], ["52-week high", fmt(T["52WeekHigh"])], ["52-week low", fmt(T["52WeekLow"])],
      ["50-day average", fmt(T["50DayMA"])], ["200-day average", fmt(T["200DayMA"])],
      ["Shares outstanding", big(S.SharesOutstanding)], ["Float", big(S.SharesFloat)],
      ["Held by insiders", pctv(S.PercentInsiders, 2)], ["Held by institutions", pctv(S.PercentInstitutions, 2)],
      ["Short % of float", pctv(T.ShortPercent, 2, 100)],
    ]));
  }
  if (Object.keys(A).length) {
    html += box("Analyst ratings", kv([
      ["Average rating (1 sell – 5 buy)", fmt(A.Rating)], ["Target price", fmt(A.TargetPrice)],
      ["Strong buy", A.StrongBuy ?? "—"], ["Buy", A.Buy ?? "—"], ["Hold", A.Hold ?? "—"], ["Sell", A.Sell ?? "—"], ["Strong sell", A.StrongSell ?? "—"],
    ]));
  }
  if (Object.keys(D).length) {
    html += box("Dividends", kv([
      ["Forward rate", fmt(D.ForwardAnnualDividendRate)], ["Forward yield", pctv(D.ForwardAnnualDividendYield, 2, 100)],
      ["Payout ratio", pctv(D.PayoutRatio, 1, 100)], ["Ex-dividend date", esc(D.ExDividendDate || "—")], ["Last split", esc(D.LastSplitDate || "—") + " " + esc(D.LastSplitFactor || "")],
    ]));
  }
  if (E) {
    html += box("Fund", kv([
      ["Issuer", esc(E.Company_Name || "—")], ["Inception", esc(E.Inception_Date || "—")], ["Net expense ratio", pctv(E.NetExpenseRatio, 2, 100)],
      ["Total assets", big(E.TotalAssets)], ["Holdings", esc(E.Holdings_Count ?? "—")], ["Yield", pctv(E.Yield, 2)],
    ]));
  }
  const MF = f.MutualFund_Data && Object.keys(f.MutualFund_Data).length ? f.MutualFund_Data : null;
  if (MF) {
    html += box("Mutual fund", kv([["Fund family", esc(MF.Fund_Family || "—")], ["Category", esc(MF.Fund_Category || "—")], ["Style", esc(MF.Fund_Style || "—")],
      ["Net asset value", fmt(MF.Nav)], ["Previous NAV", fmt(MF.Prev_Close_Price)], ["Expense ratio", esc(MF.Expense_Ratio ?? "—")], ["Yield", esc(MF.Yield ?? "—")],
      ["Net assets", big(MF.Portfolio_Net_Assets ?? MF.Share_Class_Net_Assets)], ["Inception", esc(MF.Inception_Date || "—")]]));
  }
  const id = ((ids && ids.data) || [])[0];
  if (id || G.ISIN) {
    html += box("Identifiers", kv([["ISIN", esc((id && id.isin) || G.ISIN || "—")], ["CUSIP", esc((id && id.cusip) || G.CUSIP || "—")], ["FIGI", esc((id && id.figi) || G.OpenFigi || "—")],
      ["LEI", esc((id && id.lei) || G.LEI || "—")], ["CIK", esc((id && id.cik) || G.CIK || "—")]]));
  }
  html += `</div>`;
  if (G.Description) html += `<div class="desc">${esc(G.Description)}</div>`;
  if (G.WebURL) html += `<div class="muted" style="margin-top:4px">${esc(G.Address || "")} · <a href="${esc(G.WebURL)}" target="_blank" rel="noopener">${esc(G.WebURL)}</a></div>`;
  p.body.innerHTML = html;
  if (E && E.Top_10_Holdings) {
    const rows = Object.values(E.Top_10_Holdings).map((h) => ({ ...h, sym: `${h.Code}.${h.Exchange}` }));
    const h = document.createElement("div");
    h.innerHTML = `<h4 class="amber" style="margin:10px 0 4px;font-weight:400">TOP 10 HOLDINGS</h4>`;
    h.append(table(rows, [
      { k: "Code", h: "Code", l: 1, sym: (r) => r.sym }, { k: "Name", h: "Name", l: 1 }, { k: "Sector", h: "Sector", l: 1 },
      { k: "Assets_%", h: "Weight %", f: (r) => fmt(r["Assets_%"]) },
    ], { filter: false, onSym: (s) => p.openSym(s) }));
    p.body.append(h);
  }
  PLUGIN_HOOKS.des.forEach((fn) => { try { fn(p, sym, f); } catch (e) { console.error("plug-in", e); } });
  if (q) p.every(30, async () => {
    const nq = await quote(sym).catch(() => null);
    const bigs = p.body.querySelectorAll(".row .big");
    if (nq && bigs.length >= 4) { bigs[1].textContent = fmt(nq.close); bigs[2].innerHTML = chg(nq.change); bigs[3].innerHTML = pct(nq.change_p); }
  });
}

const PERIODS = { "1M": 31, "3M": 92, "6M": 183, YTD: null, "1Y": 366, "2Y": 731, "5Y": 1827, "10Y": 3653, MAX: 30000 };
function periodFrom(per) {
  if (per === "YTD") return new Date().getFullYear() + "-01-01";
  return daysAgo(PERIODS[per] || 366);
}
function periodBar(p, current, onPick) {
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.innerHTML = Object.keys(PERIODS).map((k) => `<button class="${k === current ? "on" : ""}" data-p="${k}">${k}</button>`).join("");
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-p]"); if (b) onPick(b.dataset.p); });
  return bar;
}

async function gp(p, sym, args) {
  const per = PERIODS[args[0]] !== undefined ? args[0] : "1Y";
  // Fetch about 300 extra trading days so the 200-day average covers the whole visible period.
  const rows = await get("eod/" + sym, { from: per === "MAX" ? "1900-01-01" : daysAgo((PERIODS[per] || 366) + 440) });
  if (!Array.isArray(rows) || !rows.length) throw new Error("No price history for " + sym);
  // Adjust open, high and low by the same factor as the adjusted close, so splits and dividends do not break the chart.
  const bars = rows.map((r) => {
    const k = r.close ? r.adjusted_close / r.close : 1;
    return { time: r.date, open: r.open * k, high: r.high * k, low: r.low * k, close: r.adjusted_close, volume: r.volume };
  });
  const closes = bars.map((b) => ({ time: b.time, value: b.close }));
  const s50 = sma(closes, 50), s200 = sma(closes, 200);
  const from = periodFrom(per);
  const vis = bars.filter((b) => b.time >= from);
  const first = vis[0], last = vis[vis.length - 1];
  p.body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chartwrap";
  wrap.append(periodBar(p, per, (k) => p.run(`${shortSym(sym)} GP ${k}`)));
  const leg = document.createElement("div");
  leg.className = "legend";
  const ret = first && last ? (last.close / first.close - 1) * 100 : null;
  leg.innerHTML = `<span>Last <b>${fmt(last.close)}</b> (${last.time})</span><span>Period return ${pct(ret)}</span>
    <span>High ${fmt(Math.max(...vis.map((b) => b.high)))}</span><span>Low ${fmt(Math.min(...vis.map((b) => b.low)))}</span>
    <span style="color:#5ab0ff">— 50-day average</span><span style="color:#c77dff">— 200-day average</span>
    <span class="muted">Prices adjusted for splits and dividends</span>`;
  wrap.append(leg);
  const el = document.createElement("div");
  el.className = "chart";
  wrap.append(el);
  p.body.append(wrap);
  const c = p.chart(el);
  const cs = c.addCandlestickSeries({ upColor: "#22d36b", downColor: "#ff4d4d", borderVisible: false, wickUpColor: "#22d36b", wickDownColor: "#ff4d4d" });
  cs.setData(vis);
  c.addLineSeries({ color: "#5ab0ff", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(s50.filter((x) => x.time >= from));
  c.addLineSeries({ color: "#c77dff", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(s200.filter((x) => x.time >= from));
  const vs = c.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "", color: "#3a3f47" });
  vs.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vs.setData(vis.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? "#1d5a36" : "#6b2626" })));
  c.timeScale().fitContent();
}

async function gip(p, sym, args) {
  const interval = ["1M", "5M", "1H"].includes(args[0]) ? args[0] : "5M";
  const sec = { "1M": 60, "5M": 300, "1H": 3600 }[interval];
  // Calendar days of history: EODHD adds each day to its intraday history a few hours after the close, so the window
  // must reach back past weekends and holidays. Today's bars come from the live feed instead.
  const back = { "1M": 6, "5M": 14, "1H": 120 }[interval];
  const from = Math.floor(Date.now() / 1000) - back * 86400;
  const [rows, today] = await Promise.all([get("intraday/" + sym, { interval: interval.toLowerCase(), from }), liveMinutes(sym).catch(() => [])]);
  const hist = (Array.isArray(rows) ? rows : []).filter((r) => r.open !== null);
  const lastHist = hist.length ? hist[hist.length - 1].timestamp : 0;
  const fresh = bucketBars(today.filter((b) => b.timestamp > lastHist + sec - 1), sec);
  const all = [...hist, ...fresh];
  if (!all.length) throw new Error("No intraday data for " + sym);
  const off = -new Date().getTimezoneOffset() * 60; // show bars in the viewer's local time
  // Single bad prints (odd lots, late reports) put wicks tens of percent away and flatten the chart. A wick more than
  // 3% beyond the bar's open-close range is cut back to that limit; the count is shown in the toolbar.
  let trimmed = 0;
  const bars = all.map((r) => {
    const top = Math.max(r.open, r.close), bot = Math.min(r.open, r.close);
    let hi = r.high, lo = r.low;
    if (hi > top * 1.03) { hi = top * 1.03; trimmed++; }
    if (lo < bot * 0.97) { lo = bot * 0.97; trimmed++; }
    return { time: r.timestamp + off, open: r.open, high: hi, low: lo, close: r.close, volume: r.volume || 0 };
  });
  const when = (t) => (t ? new Date(t * 1000).toLocaleString("en-GB", { hour12: false }) : "—");
  p.body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chartwrap";
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.innerHTML = ["1M", "5M", "1H"].map((k) => `<button class="${k === interval ? "on" : ""}" data-i="${k}">${k === "1M" ? "1 min" : k === "5M" ? "5 min" : "1 hour"}</button>`).join("") +
    `<span class="muted">Last ${back} days, local time. Intraday history to ${when(lastHist)}${fresh.length ? `; ${fresh.length} newer bars from the live feed, to ${when(fresh[fresh.length - 1].timestamp)}` : ""}.${trimmed ? ` ${trimmed} wicks from bad prints cut to 3% beyond the bar.` : ""}</span>`;
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) p.run(`${shortSym(sym)} GIP ${b.dataset.i}`); });
  wrap.append(bar);
  const el = document.createElement("div");
  el.className = "chart";
  wrap.append(el);
  p.body.append(wrap);
  const c = p.chart(el, { timeScale: { borderColor: "#2a2f36", timeVisible: true, secondsVisible: false, minBarSpacing: 0.01 } });
  c.addCandlestickSeries({ upColor: "#22d36b", downColor: "#ff4d4d", borderVisible: false, wickUpColor: "#22d36b", wickDownColor: "#ff4d4d" }).setData(bars);
  const vs = c.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "", color: "#3a3f47" });
  vs.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vs.setData(bars.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? "#1d5a36" : "#6b2626" })));
  c.timeScale().fitContent();
  if (fresh.length || !hist.length) p.every(60, () => p.run(`${shortSym(sym)} GIP ${interval}`, { noHistory: true }));
}

async function hp(p, sym, args) {
  const per = PERIODS[args[0]] !== undefined ? args[0] : "3M";
  const rows = await get("eod/" + sym, { from: periodFrom(per), order: "d" });
  if (!Array.isArray(rows) || !rows.length) throw new Error("No price history for " + sym);
  rows.forEach((r, i) => { const prev = rows[i + 1]; r.chg = prev ? (r.adjusted_close / prev.adjusted_close - 1) * 100 : null; });
  p.body.innerHTML = "";
  p.body.append(periodBar(p, per, (k) => p.run(`${shortSym(sym)} HP ${k}`)));
  p.body.append(table(rows, [
    { k: "date", h: "Date", l: 1 }, { k: "open", h: "Open", f: (r) => fmt(r.open) }, { k: "high", h: "High", f: (r) => fmt(r.high) },
    { k: "low", h: "Low", f: (r) => fmt(r.low) }, { k: "close", h: "Close", f: (r) => fmt(r.close) },
    { k: "adjusted_close", h: "Adj. close", f: (r) => fmt(r.adjusted_close) }, { k: "chg", h: "Change %", f: (r) => pct(r.chg) },
    { k: "volume", h: "Volume", f: (r) => big(r.volume) },
  ]));
}

const FA_ROWS = {
  Income_Statement: ["totalRevenue", "costOfRevenue", "grossProfit", "researchDevelopment", "sellingGeneralAdministrative", "totalOperatingExpenses",
    "operatingIncome", "ebitda", "ebit", "interestExpense", "incomeBeforeTax", "incomeTaxExpense", "netIncome", "netIncomeApplicableToCommonShares"],
  Balance_Sheet: ["cash", "cashAndShortTermInvestments", "netReceivables", "inventory", "totalCurrentAssets", "propertyPlantEquipment", "goodWill",
    "intangibleAssets", "totalAssets", "accountsPayable", "shortTermDebt", "totalCurrentLiabilities", "longTermDebt", "totalLiab",
    "totalStockholderEquity", "retainedEarnings", "netDebt", "commonStockSharesOutstanding"],
  Cash_Flow: ["netIncome", "depreciation", "changeInWorkingCapital", "totalCashFromOperatingActivities", "capitalExpenditures",
    "totalCashflowsFromInvestingActivities", "dividendsPaid", "salePurchaseOfStock", "netBorrowings", "totalCashFromFinancingActivities",
    "changeInCash", "freeCashFlow"],
};
function label(k) { return k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()); }

async function fa(p, sym, args) {
  const stmt = { IS: "Income_Statement", BS: "Balance_Sheet", CF: "Cash_Flow" }[args[0]] || "Income_Statement";
  const freq = args[1] === "Q" ? "quarterly" : "yearly";
  const d = await get("fundamentals/" + sym, { filter: `Financials::${stmt}::${freq}` });
  if (!d || typeof d !== "object" || !Object.keys(d).length) throw new Error("No financial statements for " + sym);
  const periods = Object.keys(d).sort().reverse().slice(0, freq === "yearly" ? 10 : 12);
  const keys = FA_ROWS[stmt].filter((k) => periods.some((pd) => num(d[pd][k]) !== null));
  const extra = Object.keys(d[periods[0]]).filter((k) => !keys.includes(k) && !["date", "filing_date", "currency_symbol"].includes(k) && periods.some((pd) => num(d[pd][k]) !== null));
  const rows = [...keys, ...extra].map((k) => {
    const r = { item: label(k) };
    periods.forEach((pd) => { r[pd] = d[pd][k]; });
    return r;
  });
  p.body.innerHTML = "";
  const bar = document.createElement("div");
  bar.className = "toolbar";
  const a0 = { Income_Statement: "IS", Balance_Sheet: "BS", Cash_Flow: "CF" }[stmt], a1 = freq === "yearly" ? "A" : "Q";
  bar.innerHTML = [["IS", "Income statement"], ["BS", "Balance sheet"], ["CF", "Cash flow"]].map(([k, t]) => `<button data-s="${k}" class="${k === a0 ? "on" : ""}">${t}</button>`).join("") +
    `<span style="width:12px"></span>` + [["A", "Annual"], ["Q", "Quarterly"]].map(([k, t]) => `<button data-q="${k}" class="${k === a1 ? "on" : ""}">${t}</button>`).join("") +
    `<span class="muted">${esc(d[periods[0]].currency_symbol || "")} · first ${keys.length} rows are the main lines; the rest follow</span>`;
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    p.run(`${shortSym(sym)} FA ${b.dataset.s || a0} ${b.dataset.q || a1}`);
  });
  p.body.append(bar);
  p.body.append(table(rows, [{ k: "item", h: "Line item", l: 1 }, ...periods.map((pd) => ({ k: pd, h: pd, f: (r) => big(r[pd]) }))]));
}

async function ee(p, sym) {
  const d = await get("fundamentals/" + sym, { filter: "Earnings" });
  const E = (d && (d.Earnings || d)) || {};
  const hist = Object.values(E.History || {}).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 24);
  const trend = Object.values(E.Trend || {}).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  if (!hist.length && !trend.length) throw new Error("No earnings data for " + sym);
  p.body.innerHTML = `<h4 class="amber" style="margin:0 0 4px;font-weight:400">ESTIMATES BY PERIOD</h4>`;
  p.body.append(table(trend, [
    { k: "date", h: "Period end", l: 1 }, { k: "period", h: "Period", l: 1 },
    { k: "earningsEstimateAvg", h: "EPS est.", f: (r) => fmt(r.earningsEstimateAvg) },
    { k: "earningsEstimateLow", h: "EPS low", f: (r) => fmt(r.earningsEstimateLow) },
    { k: "earningsEstimateHigh", h: "EPS high", f: (r) => fmt(r.earningsEstimateHigh) },
    { k: "earningsEstimateNumberOfAnalysts", h: "Analysts", f: (r) => fmt(r.earningsEstimateNumberOfAnalysts, 0) },
    { k: "revenueEstimateAvg", h: "Revenue est.", f: (r) => big(r.revenueEstimateAvg) },
    { k: "growth", h: "Growth", f: (r) => pct(r.growth, 1, 100) },
  ], { filter: false }));
  const h = document.createElement("h4");
  h.className = "amber"; h.style.cssText = "margin:10px 0 4px;font-weight:400"; h.textContent = "REPORTED EARNINGS PER SHARE";
  p.body.append(h);
  p.body.append(table(hist, [
    { k: "date", h: "Quarter end", l: 1 }, { k: "reportDate", h: "Reported", l: 1 }, { k: "beforeAfterMarket", h: "Timing", l: 1 },
    { k: "epsEstimate", h: "Estimate", f: (r) => fmt(r.epsEstimate) }, { k: "epsActual", h: "Actual", f: (r) => fmt(r.epsActual) },
    { k: "epsDifference", h: "Difference", f: (r) => chg(r.epsDifference) }, { k: "surprisePercent", h: "Surprise", f: (r) => pct(r.surprisePercent, 1) },
  ], { filter: false }));
}

async function dvd(p, sym) {
  const [divs, splits] = await Promise.all([get("div/" + sym, { from: "1990-01-01" }), get("splits/" + sym, { from: "1980-01-01" }).catch(() => [])]);
  p.body.innerHTML = "";
  if (Array.isArray(splits) && splits.length) {
    p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-bottom:6px">Splits: ${splits.map((s) => `${esc(s.date)} (${esc(String(s.split).replace(/\.0+/g, ""))})`).join(", ")}</div>`);
  }
  const rows = (Array.isArray(divs) ? divs : []).slice().reverse();
  if (!rows.length) { p.body.insertAdjacentHTML("beforeend", `<div class="muted">No dividends recorded for ${esc(sym)}.</div>`); return; }
  p.body.append(table(rows, [
    { k: "date", h: "Ex-date", l: 1 }, { k: "declarationDate", h: "Declared", l: 1 }, { k: "recordDate", h: "Record", l: 1 },
    { k: "paymentDate", h: "Paid", l: 1 }, { k: "period", h: "Frequency", l: 1 }, { k: "value", h: "Amount", f: (r) => fmt(r.value, 4) },
    { k: "unadjustedValue", h: "Unadjusted", f: (r) => fmt(r.unadjustedValue, 4) }, { k: "currency", h: "Ccy", l: 1 },
  ]));
}

function newsList(p, items) {
  p.body.innerHTML = "";
  if (!Array.isArray(items) || !items.length) { p.body.innerHTML = `<div class="muted">No news.</div>`; return; }
  const frag = document.createDocumentFragment();
  for (const n of items) {
    const div = document.createElement("div");
    div.className = "news-item";
    const pol = n.sentiment ? n.sentiment.polarity : null;
    const syms = (n.symbols || []).slice(0, 6);
    div.innerHTML = `<div class="t">${esc(n.title)}</div>
      <div class="meta">${esc(new Date(n.date).toLocaleString("en-GB", { hour12: false }))} · sentiment ${pol === null ? "—" : pct(pol * 100, 0)}
      · ${syms.map((s) => `<span class="sym amber" data-sym="${esc(s)}" style="cursor:pointer">${esc(shortSym(s))}</span>`).join(" ")}
      · <a href="${esc(n.link)}" target="_blank" rel="noopener">source</a></div>
      <div class="body">${esc(n.content)}</div>`;
    $(".t", div).addEventListener("click", () => div.classList.toggle("open"));
    div.querySelectorAll("[data-sym]").forEach((s) => s.addEventListener("click", () => p.openSym(s.dataset.sym)));
    frag.append(div);
  }
  p.body.append(frag);
}

async function cn(p, sym) {
  newsList(p, await get("news", { s: sym, limit: 60 }));
  p.every(300, async () => newsList(p, await get("news", { s: sym, limit: 60 })));
}

async function ins(p, sym) {
  const rows = await get("insider-transactions", { code: sym, limit: 200, from: daysAgo(730) });
  if (!Array.isArray(rows) || !rows.length) throw new Error("No insider transactions reported for " + sym);
  rows.forEach((r) => { r.value = (num(r.transactionAmount) || 0) * (num(r.transactionPrice) || 0); });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Code P is a purchase, S a sale, A a grant, M an option exercise. Last two years.</div>`;
  p.body.append(table(rows, [
    { k: "date", h: "Date", l: 1 }, { k: "ownerName", h: "Insider", l: 1 }, { k: "ownerTitle", h: "Title", l: 1 },
    { k: "transactionCode", h: "Code", l: 1 },
    { k: "transactionAcquiredDisposed", h: "A/D", l: 1 }, { k: "transactionAmount", h: "Shares", f: (r) => big(r.transactionAmount) },
    { k: "transactionPrice", h: "Price", f: (r) => fmt(r.transactionPrice) }, { k: "value", h: "Value", f: (r) => big(r.value) },
    { k: "postTransactionAmount", h: "Held after", f: (r) => big(r.postTransactionAmount) },
  ]));
}

async function hds(p, sym) {
  const d = await get("fundamentals/" + sym, { filter: "Holders" });
  const H = (d && (d.Holders || d)) || {};
  if (!H.Institutions && !H.Funds) throw new Error("No holder data for " + sym);
  p.body.innerHTML = "";
  const cols = [
    { k: "name", h: "Holder", l: 1 }, { k: "date", h: "As of", l: 1 }, { k: "totalShares", h: "% of shares", f: (r) => fmt(r.totalShares) },
    { k: "totalAssets", h: "% of holder's assets", f: (r) => fmt(r.totalAssets) }, { k: "currentShares", h: "Shares", f: (r) => big(r.currentShares) },
    { k: "change", h: "Change", f: (r) => chg(r.change, 0) }, { k: "change_p", h: "Change %", f: (r) => pct(r.change_p) },
  ];
  for (const [title, key] of [["INSTITUTIONS", "Institutions"], ["FUNDS", "Funds"]]) {
    if (!H[key]) continue;
    p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:6px 0 4px;font-weight:400">${title}</h4>`);
    p.body.append(table(Object.values(H[key]), cols, { filter: false }));
  }
}

async function sent(p, sym) {
  const d = await get("sentiments", { s: sym, from: daysAgo(180) });
  const rows = ((d && d[sym]) || Object.values(d || {})[0] || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!rows.length) throw new Error("No sentiment data for " + sym);
  p.body.innerHTML = `<div class="legend"><span>Daily news sentiment, last 180 days. 1 is fully positive, −1 fully negative.</span><span style="color:#5ab0ff">bars: number of articles</span></div>
    <div class="legend words"><span class="muted">Loading the most weighted words in the last 30 days' news…</span></div>`;
  // Word weights can take several seconds on a first request, so they fill in after the chart is drawn.
  const wordsEl = p.body.querySelector(".words");
  get("news-word-weights", { s: sym, "filter[date_from]": daysAgo(30), "filter[date_to]": today(), "page[limit]": 30 }).then((ww) => {
    const words = ww && ww.data ? Object.entries(ww.data) : [];
    wordsEl.innerHTML = words.length ? `<span class="amber">Most weighted words in the last 30 days' news${ww.meta ? ` (${fmt(ww.meta.news_processed, 0)} articles read)` : ""}:</span>${words.map(([w, v]) => `<span>${esc(w)} <span class="muted">${(v * 100).toFixed(1)}</span></span>`).join("")}` : `<span class="muted">No word weights for this period.</span>`;
  }).catch(() => { wordsEl.innerHTML = `<span class="muted">Word weights did not load.</span>`; });
  const el = document.createElement("div");
  el.className = "chart"; el.style.height = "calc(100% - 70px)";
  p.body.append(el);
  const c = p.chart(el);
  c.addLineSeries({ color: "#ffa028", lineWidth: 2 }).setData(rows.map((r) => ({ time: r.date, value: r.normalized })));
  const vs = c.addHistogramSeries({ priceScaleId: "", color: "#1e3a5a" });
  vs.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
  vs.setData(rows.map((r) => ({ time: r.date, value: r.count })));
  c.timeScale().fitContent();
}

/* ---------- market-wide functions ---------- */
const MONITORS = {
  WEI: { name: "World equity indices", syms: [
    ["GSPC.INDX", "S&P 500"], ["DJI.INDX", "Dow Jones Industrial"], ["IXIC.INDX", "Nasdaq Composite"], ["NDX.INDX", "Nasdaq 100"],
    ["VIX.INDX", "VIX volatility"], ["IWM", "Russell 2000 (iShares ETF)"], ["GSPTSE.INDX", "S&P/TSX Canada"], ["BVSP.INDX", "Bovespa Brazil"], ["STOXX50E.INDX", "Euro Stoxx 50"],
    ["GDAXI.INDX", "DAX Germany"], ["FCHI.INDX", "CAC 40 France"], ["ISF.LSE", "FTSE 100 (iShares ETF, pence)"], ["SSMI.INDX", "SMI Switzerland"],
    ["N225.INDX", "Nikkei 225"], ["HSI.INDX", "Hang Seng"], ["000001.SHG", "Shanghai Composite"], ["KS11.INDX", "KOSPI Korea"],
    ["AXJO.INDX", "ASX 200 Australia"], ["BSESN.INDX", "Sensex India"]] },
  FX: { name: "Currencies", syms: [
    ["EURUSD.FOREX", "Euro / US dollar"], ["GBPUSD.FOREX", "Pound / US dollar"], ["USDJPY.FOREX", "US dollar / yen"],
    ["USDCHF.FOREX", "US dollar / Swiss franc"], ["AUDUSD.FOREX", "Australian dollar / US dollar"], ["USDCAD.FOREX", "US dollar / Canadian dollar"],
    ["NZDUSD.FOREX", "NZ dollar / US dollar"], ["EURGBP.FOREX", "Euro / pound"], ["EURJPY.FOREX", "Euro / yen"], ["USDCNH.FOREX", "US dollar / offshore yuan"],
    ["USDMXN.FOREX", "US dollar / Mexican peso"], ["USDINR.FOREX", "US dollar / Indian rupee"], ["USDTHB.FOREX", "US dollar / Thai baht"]] },
  CRYPTO: { name: "Crypto", syms: [
    ["BTC-USD.CC", "Bitcoin"], ["ETH-USD.CC", "Ether"], ["SOL-USD.CC", "Solana"], ["XRP-USD.CC", "XRP"], ["BNB-USD.CC", "BNB"],
    ["ADA-USD.CC", "Cardano"], ["DOGE-USD.CC", "Dogecoin"], ["AVAX-USD.CC", "Avalanche"], ["LINK-USD.CC", "Chainlink"]] },
  XA: { name: "Cross-asset ETFs", syms: [
    ["SPY", "US large caps"], ["QQQ", "Nasdaq 100"], ["IWM", "US small caps"], ["EFA", "Developed ex-US"], ["EEM", "Emerging markets"],
    ["SHY", "Treasuries 1–3 yr"], ["IEF", "Treasuries 7–10 yr"], ["TLT", "Treasuries 20+ yr"], ["TIP", "Inflation-linked Treasuries"],
    ["LQD", "Investment-grade credit"], ["HYG", "High-yield credit"], ["GLD", "Gold"], ["SLV", "Silver"], ["USO", "Crude oil"],
    ["UNG", "Natural gas"], ["DBC", "Commodity basket"], ["DXY.INDX", "US dollar index (daily close)"], ["VNQ", "US real estate"]] },
  SECT: { name: "US sectors (SPDR ETFs)", syms: [
    ["XLK", "Technology"], ["XLC", "Communication services"], ["XLY", "Consumer discretionary"], ["XLP", "Consumer staples"],
    ["XLF", "Financials"], ["XLV", "Health care"], ["XLI", "Industrials"], ["XLE", "Energy"], ["XLB", "Materials"],
    ["XLU", "Utilities"], ["XLRE", "Real estate"]] },
};

async function monitor(p, key) {
  const m = MONITORS[key];
  p.setTitle(`${key} · ${m.name}`);
  p.loading();
  const draw = async () => {
    const syms = m.syms.map(([s]) => normSym(s));
    const qs = await get("real-time/" + syms[0], { s: syms.slice(1).join(",") });
    const list = await fixDayChange(Array.isArray(qs) ? qs : [qs]);
    const byCode = Object.fromEntries(list.map((q) => [q.code, q]));
    const rows = m.syms.map(([s, n]) => ({ sym: normSym(s), name: n, ...(byCode[normSym(s)] || {}) })).filter((r) => num(r.close) !== null);
    p.body.innerHTML = "";
    p.body.append(table(rows, [
      { k: "sym", h: "Code", l: 1, f: (r) => esc(shortSym(r.sym)), sym: (r) => r.sym }, { k: "name", h: "Name", l: 1 },
      { k: "close", h: "Last", f: (r) => fmt(r.close, r.close < 10 ? 4 : 2) }, { k: "change", h: "Change", f: (r) => chg(r.change, r.close < 10 ? 4 : 2) },
      { k: "change_p", h: "Change %", f: (r) => pct(r.change_p) }, { k: "high", h: "High", f: (r) => fmt(r.high, r.close < 10 ? 4 : 2) },
      { k: "low", h: "Low", f: (r) => fmt(r.low, r.close < 10 ? 4 : 2) }, { k: "timestamp", h: "Time", f: (r) => esc(quoteTime(r)) },
    ], { filter: false, onSym: (s) => p.openSym(s, "GP") }));
    p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">Refreshes every 30 seconds. Click a code for its chart.</div>`);
  };
  await draw();
  p.every(30, () => draw().catch(() => {}));
}

async function topNews(p, args, rawArgs) {
  const tag = rawArgs.join(" ");
  p.setTitle(tag ? `TOP · news tagged "${tag}"` : "TOP · latest market news");
  p.loading();
  const load = () => get("news", tag ? { t: tag.toLowerCase(), limit: 80 } : { limit: 80 });
  newsList(p, await load());
  p.every(300, async () => newsList(p, await load()));
}

async function eco(p, args) {
  const country = args[0] && args[0].length === 2 ? args[0] : "";
  p.setTitle(`ECO · economic calendar${country ? " · " + country : ""} · yesterday to next 7 days`);
  p.loading();
  const rows = await get("economic-events", { from: daysAgo(1), to: daysAhead(7), country, limit: 1000 });
  rows.sort((a, b) => (a.date < b.date ? -1 : 1));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Times in UTC. Add a two-letter country code to narrow it, for example ECO US.</div>`;
  p.body.append(table(rows, [
    { k: "date", h: "Time (UTC)", l: 1, f: (r) => esc(String(r.date).slice(0, 16)) }, { k: "country", h: "Ctry", l: 1 },
    { k: "type", h: "Event", l: 1 }, { k: "period", h: "Period", l: 1 }, { k: "comparison", h: "Basis", l: 1 },
    { k: "importance", h: "Importance", l: 1, f: (r) => `<span class="${r.importance === "high" ? "amber" : "muted"}">${esc(r.importance || "")}</span>` },
    { k: "actual", h: "Actual", f: (r) => fmt(r.actual) }, { k: "estimate", h: "Estimate", f: (r) => fmt(r.estimate) },
    { k: "previous", h: "Previous", f: (r) => fmt(r.previous) }, { k: "unit", h: "Unit", l: 1 },
  ]));
}

async function ern(p, args) {
  const sym = args[0] ? normSym(args[0]) : "";
  p.setTitle(sym ? `ERN · earnings dates for ${shortSym(sym)}` : "ERN · earnings calendar, US listings, next 14 days");
  p.loading();
  const d = await get("calendar/earnings", sym ? { symbols: sym, from: daysAgo(800), to: daysAhead(200) } : { from: today(), to: daysAhead(14) });
  let rows = d.earnings || [];
  if (!sym) rows = rows.filter((r) => String(r.code).endsWith(".US"));
  rows.sort((a, b) => (a.report_date < b.report_date ? (sym ? 1 : -1) : sym ? -1 : 1));
  p.body.innerHTML = "";
  p.body.append(table(rows, [
    { k: "code", h: "Code", l: 1, f: (r) => esc(shortSym(r.code)), sym: (r) => r.code }, { k: "report_date", h: "Report date", l: 1 },
    { k: "before_after_market", h: "Timing", l: 1 }, { k: "date", h: "Quarter end", l: 1 },
    { k: "estimate", h: "EPS est.", f: (r) => fmt(r.estimate) }, { k: "actual", h: "EPS actual", f: (r) => fmt(r.actual) },
    { k: "percent", h: "Surprise", f: (r) => pct(r.percent, 1) },
  ], { onSym: (s) => p.openSym(s, "EE") }));
}

async function ipo(p) {
  p.setTitle("IPO · listings, last 30 days and next 60 days");
  p.loading();
  const d = await get("calendar/ipos", { from: daysAgo(30), to: daysAhead(60) });
  const rows = (d.ipos || []).sort((a, b) => (a.start_date < b.start_date ? 1 : -1));
  p.body.innerHTML = "";
  p.body.append(table(rows, [
    { k: "code", h: "Code", l: 1, sym: (r) => r.code }, { k: "name", h: "Name", l: 1 }, { k: "exchange", h: "Exchange", l: 1 },
    { k: "start_date", h: "Start", l: 1 }, { k: "filing_date", h: "Filed", l: 1 }, { k: "deal_type", h: "Status", l: 1 },
    { k: "price_from", h: "Price from", f: (r) => fmt(r.price_from) }, { k: "price_to", h: "Price to", f: (r) => fmt(r.price_to) },
    { k: "offer_price", h: "Offer", f: (r) => fmt(r.offer_price) }, { k: "shares", h: "Shares", f: (r) => big(r.shares) },
  ], { onSym: (s) => p.openSym(s) }));
}

const TENORS = ["1M", "1.5M", "2M", "3M", "4M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"];
async function ycrv(p, args) {
  const real = args[0] === "REAL";
  const ep = real ? "ust/real-yield-rates" : "ust/yield-rates";
  p.setTitle(real ? "YCRV REAL · US Treasury real yield curve (inflation-protected, US Treasury via EODHD)" : "YCRV · US Treasury yield curve (par yields, US Treasury via EODHD)");
  p.loading();
  const y = new Date().getFullYear();
  const [cur, prev] = await Promise.all([get(ep, { "filter[year]": y, "page[limit]": 5000 }), get(ep, { "filter[year]": y - 1, "page[limit]": 5000 })]);
  const all = [...(prev.data || []), ...(cur.data || [])];
  const byDate = {};
  all.forEach((r) => { (byDate[r.date] ||= {})[r.tenor] = r.rate; });
  const dates = Object.keys(byDate).sort();
  if (!dates.length) throw new Error("No Treasury yield data returned");
  const last = dates[dates.length - 1];
  const pick = (target) => dates.filter((d) => d <= target).pop() || dates[0];
  const shift = (days) => { const d = new Date(last); d.setDate(d.getDate() - days); return d.toISOString().slice(0, 10); };
  const curves = [["Latest " + last, last], ["1 week earlier", pick(shift(7))], ["1 month earlier", pick(shift(30))], ["1 year earlier", pick(shift(365))]];
  const tenors = TENORS.filter((t) => byDate[last][t] !== undefined);
  // The curve is drawn as an SVG line chart: tenor on the horizontal axis, yield on the vertical axis.
  const W = 760, H = 300, L = 46, R = 12, T = 12, B = 28;
  const vals = curves.flatMap(([, d]) => tenors.map((t) => byDate[d][t]).filter((v) => v !== undefined));
  const lo = Math.floor(Math.min(...vals) * 4) / 4 - 0.25, hi = Math.ceil(Math.max(...vals) * 4) / 4 + 0.25;
  const xs = (i) => L + (i * (W - L - R)) / (tenors.length - 1), ys = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:340px;background:#05070a">`;
  for (let v = Math.ceil(lo * 2) / 2; v <= hi; v += 0.5) svg += `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#12161b"/><text x="${L - 6}" y="${ys(v) + 4}" fill="#8a9099" font-size="10" text-anchor="end">${v.toFixed(1)}%</text>`;
  tenors.forEach((t, i) => { svg += `<text x="${xs(i)}" y="${H - 8}" fill="#8a9099" font-size="10" text-anchor="middle">${t}</text>`; });
  curves.forEach(([, d], ci) => {
    const pts = tenors.map((t, i) => (byDate[d][t] !== undefined ? `${xs(i)},${ys(byDate[d][t])}` : null)).filter(Boolean).join(" ");
    svg += `<polyline points="${pts}" fill="none" stroke="${PALETTE[ci]}" stroke-width="${ci ? 1.2 : 2.2}" ${ci ? 'stroke-dasharray="4 3"' : ""}/>`;
  });
  svg += `</svg>`;
  const legend = `<div class="toolbar"><button data-c="" class="${real ? "" : "on"}">Nominal</button><button data-c="REAL" class="${real ? "on" : ""}">Real</button></div><div class="legend">${curves.map(([n, d], i) => `<span style="color:${PALETTE[i]}">— ${esc(n)} (${d})</span>`).join("")}</div>`;
  const rows = tenors.map((t) => {
    const r = { tenor: t };
    curves.forEach(([, d], i) => { r["c" + i] = byDate[d][t]; });
    r.d1w = num(r.c0) !== null && num(r.c1) !== null ? (r.c0 - r.c1) * 100 : null;
    r.d1m = num(r.c0) !== null && num(r.c2) !== null ? (r.c0 - r.c2) * 100 : null;
    r.d1y = num(r.c0) !== null && num(r.c3) !== null ? (r.c0 - r.c3) * 100 : null;
    return r;
  });
  p.body.innerHTML = legend + svg;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-c]"); if (b) p.run(("YCRV " + b.dataset.c).trim()); });
  p.body.append(table(rows, [
    { k: "tenor", h: "Tenor", l: 1 }, { k: "c0", h: "Yield %", f: (r) => fmt(r.c0) },
    { k: "d1w", h: "1 week, bp", f: (r) => chg(r.d1w, 0) }, { k: "d1m", h: "1 month, bp", f: (r) => chg(r.d1m, 0) }, { k: "d1y", h: "1 year, bp", f: (r) => chg(r.d1y, 0) },
  ], { filter: false }));
  if (real) return;
  const s2 = byDate[last]["10Y"] - byDate[last]["2Y"], s3 = byDate[last]["10Y"] - byDate[last]["3M"];
  p.body.insertAdjacentHTML("beforeend", `<div class="row" style="margin-top:6px"><span>10-year minus 2-year: ${chg(s2 * 100, 0)} bp</span><span>10-year minus 3-month: ${chg(s3 * 100, 0)} bp</span><span class="muted">bp = basis point, one hundredth of a percentage point</span></div>`);
}

const MACRO_IND = [
  ["gdp_current_usd", "GDP, current US$", big], ["gdp_growth_annual", "GDP growth, annual %", (v) => fmt(v)], ["gdp_per_capita_usd", "GDP per person, US$", (v) => fmt(v, 0)],
  ["inflation_consumer_prices_annual", "Consumer price inflation, %", (v) => fmt(v)], ["unemployment_total_percent", "Unemployment, % of labour force", (v) => fmt(v)],
  ["real_interest_rate", "Real interest rate, %", (v) => fmt(v)], ["debt_percent_gdp", "Government debt, % of GDP", (v) => fmt(v)],
  ["net_trades_goods_services", "Net trade in goods and services, US$", big], ["exports_of_goods_services_percent_gdp", "Exports, % of GDP", (v) => fmt(v)],
  ["population_total", "Population", big], ["market_cap_domestic_companies_percent_gdp", "Stock market value, % of GDP", (v) => fmt(v)],
];
async function macro(p, args) {
  const c = (args[0] || "USA").slice(0, 3);
  p.setTitle(`MACRO · ${c} · annual indicators (World Bank series via EODHD)`);
  p.loading();
  const res = await Promise.all(MACRO_IND.map(([k]) => get("macro-indicator/" + c, { indicator: k }).catch(() => [])));
  const rows = MACRO_IND.map(([k, n, f], i) => {
    const s = (res[i] || []).filter((r) => num(r.Value) !== null).sort((a, b) => (a.Date < b.Date ? 1 : -1));
    const r = { name: n, f };
    for (let j = 0; j < 6; j++) r["y" + j] = s[j] ? s[j].Value : null;
    r.years = s.slice(0, 6).map((x) => x.Date.slice(0, 4));
    return r;
  });
  const years = (rows.find((r) => r.years.length === 6) || rows[0]).years;
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Use a three-letter country code, for example MACRO DEU, MACRO JPN, MACRO THA. Newest year first.</div>`;
  p.body.append(table(rows, [{ k: "name", h: "Indicator", l: 1 }, ...years.map((y, j) => ({ k: "y" + j, h: y, f: (r) => r.f(r["y" + j]) }))], { filter: false }));
}

const SECTORS = ["", "Technology", "Healthcare", "Financial Services", "Consumer Cyclical", "Consumer Defensive", "Industrials", "Energy",
  "Basic Materials", "Communication Services", "Utilities", "Real Estate"];
const SIGNALS = ["", "200d_new_hi", "200d_new_lo", "50d_new_hi", "50d_new_lo", "wallstreet_hi", "wallstreet_lo", "bookvalue_neg"];
async function eqs(p) {
  p.setTitle("EQS · equity screener");
  p.body.innerHTML = `<div class="toolbar">
    Exchange <select name="ex"><option value="us">US</option><option value="">All</option><option value="lse">London</option><option value="xetra">Xetra</option><option value="to">Toronto</option><option value="pa">Paris</option></select>
    Sector <select name="sector">${SECTORS.map((s) => `<option value="${s}">${s || "All"}</option>`).join("")}</select>
    Min market cap ($bn) <input name="mcap" size="5" value="10">
    Min 1-day % <input name="d1" size="4"> Max 1-day % <input name="d1x" size="4">
    Min dividend yield % <input name="dy" size="4">
    Signal <select name="sig">${SIGNALS.map((s) => `<option value="${s}">${s ? s.replace(/_/g, " ") : "None"}</option>`).join("")}</select>
    Sort <select name="sort"><option value="market_capitalization.desc">Market cap</option><option value="refund_1d_p.desc">1-day gain</option>
      <option value="refund_1d_p.asc">1-day loss</option><option value="refund_5d_p.desc">5-day gain</option><option value="refund_5d_p.asc">5-day loss</option>
      <option value="dividend_yield.desc">Dividend yield</option><option value="avgvol_200d.desc">Volume</option></select>
    <button name="go">Run</button></div><div class="res"></div>`;
  const val = (n) => p.body.querySelector(`[name=${n}]`).value.trim();
  const runQ = async () => {
    const f = [];
    if (val("ex")) f.push(["exchange", "=", val("ex")]);
    if (val("sector")) f.push(["sector", "=", val("sector")]);
    if (val("mcap")) f.push(["market_capitalization", ">=", Number(val("mcap")) * 1e9]);
    if (val("d1")) f.push(["refund_1d_p", ">=", Number(val("d1"))]);
    if (val("d1x")) f.push(["refund_1d_p", "<=", Number(val("d1x"))]);
    if (val("dy")) f.push(["dividend_yield", ">=", Number(val("dy")) / 100]);
    const res = p.body.querySelector(".res");
    res.innerHTML = `<div class="loading">Screening…</div>`;
    try {
      const d = await get("screener", { filters: JSON.stringify(f), signals: val("sig"), sort: val("sort"), limit: 100 });
      const rows = (d.data || []).map((r) => ({ ...r, sym: `${r.code}.${r.exchange}` }));
      res.innerHTML = `<div class="muted">${rows.length} results (the screener returns at most 100).</div>`;
      res.append(table(rows, [
        { k: "code", h: "Code", l: 1, sym: (r) => r.sym }, { k: "name", h: "Name", l: 1 }, { k: "sector", h: "Sector", l: 1 }, { k: "industry", h: "Industry", l: 1 },
        { k: "adjusted_close", h: "Price", f: (r) => fmt(r.adjusted_close) }, { k: "refund_1d_p", h: "1 day", f: (r) => pct(r.refund_1d_p) },
        { k: "refund_5d_p", h: "5 days", f: (r) => pct(r.refund_5d_p) }, { k: "market_capitalization", h: "Market cap", f: (r) => big(r.market_capitalization) },
        { k: "earnings_share", h: "EPS", f: (r) => fmt(r.earnings_share) }, { k: "dividend_yield", h: "Div. yield", f: (r) => pctv(r.dividend_yield, 2, 100) },
        { k: "avgvol_200d", h: "Avg volume", f: (r) => big(r.avgvol_200d) },
      ], { onSym: (s) => p.openSym(s) }));
    } catch (e) { res.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
  p.body.querySelector("[name=go]").addEventListener("click", runQ);
  await runQ();
}

async function srch(p, args, rawArgs) {
  const q = rawArgs.join(" ");
  if (!q) throw new Error("Type SRCH and a name or code, for example SRCH NVIDIA");
  p.setTitle(`SRCH · "${q}"`);
  p.loading();
  const rows = await get("search/" + encodeURIComponent(q), { limit: 50 });
  p.body.innerHTML = "";
  p.body.append(table(rows.map((r) => ({ ...r, sym: `${r.Code}.${r.Exchange}` })), [
    { k: "sym", h: "Symbol", l: 1, sym: (r) => r.sym }, { k: "Name", h: "Name", l: 1 }, { k: "Type", h: "Type", l: 1 },
    { k: "Country", h: "Country", l: 1 }, { k: "Currency", h: "Ccy", l: 1 }, { k: "ISIN", h: "ISIN", l: 1 },
    { k: "previousClose", h: "Prev. close", f: (r) => fmt(r.previousClose) },
  ], { onSym: (s) => p.openSym(s) }));
}

async function comp(p, args) {
  const per = PERIODS[args[args.length - 1]] !== undefined ? args.pop() : "1Y";
  const syms = args.map(normSym).slice(0, 8);
  if (syms.length < 2) throw new Error("Type COMP and two to eight symbols, for example COMP SPY QQQ GLD TLT 5Y");
  p.setTitle(`COMP · total return, rebased to 100 · ${per}`);
  p.loading();
  const from = periodFrom(per);
  const data = await Promise.all(syms.map((s) => get("eod/" + s, { from }).catch(() => [])));
  p.body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chartwrap";
  wrap.append(periodBar(p, per, (k) => p.run(`COMP ${syms.map(shortSym).join(" ")} ${k}`)));
  const leg = document.createElement("div");
  leg.className = "legend";
  const el = document.createElement("div");
  el.className = "chart";
  wrap.append(leg, el);
  p.body.append(wrap);
  const c = p.chart(el);
  const parts = [];
  data.forEach((rows, i) => {
    if (!Array.isArray(rows) || !rows.length) { parts.push(`<span class="err">${esc(shortSym(syms[i]))}: no data</span>`); return; }
    const b = rows[0].adjusted_close;
    const pts = rows.map((r) => ({ time: r.date, value: (r.adjusted_close / b) * 100 }));
    c.addLineSeries({ color: PALETTE[i], lineWidth: 2, priceLineVisible: false }).setData(pts);
    // Compound annual growth rate over each asset's own first and last date; not shown for spans under one year.
    const first = rows[0], last = rows[rows.length - 1];
    const years = (Date.parse(last.date) - Date.parse(first.date)) / (365.25 * 86400000);
    const cagr = years >= 1 ? (Math.pow(last.adjusted_close / first.adjusted_close, 1 / years) - 1) * 100 : null;
    parts.push(`<span style="color:${PALETTE[i]}">— <span class="symlink" data-sym="${esc(syms[i])}">${esc(shortSym(syms[i]))}</span> total ${pct(pts[pts.length - 1].value - 100)} · ${cagr === null ? "under one year" : `${pct(cagr)} a year`}${Date.parse(first.date) - Date.parse(from) > 7 * 86400000 ? ` <span class="muted">(data from ${esc(first.date)})</span>` : ""}</span>`);
  });
  leg.innerHTML = parts.join("") + `<span class="muted">Adjusted closes include dividends; from ${esc(data.find((r) => Array.isArray(r) && r.length)?.[0]?.date || from)} to the latest close. "A year" is the compound annual growth rate.</span>`;
  c.timeScale().fitContent();
}

function jsonTree(v, key) {
  if (v === null || typeof v !== "object") return `<div class="jv-leaf"><b>${esc(key)}:</b> ${esc(JSON.stringify(v))}</div>`;
  const entries = Object.entries(v);
  const inner = entries.slice(0, 500).map(([k, x]) => jsonTree(x, k)).join("") + (entries.length > 500 ? `<div class="muted">… ${entries.length - 500} more</div>` : "");
  return `<details ${key === "(root)" ? "open" : ""}><summary>${esc(key)} <span class="muted">${Array.isArray(v) ? `[${v.length}]` : `{${entries.length}}`}</span></summary>${inner}</details>`;
}
async function api(p, args, rawArgs) {
  const path = rawArgs.join(" ");
  if (!path) throw new Error("Type API and an EODHD path, for example API fundamentals/AAPL.US or API eod/MSFT.US?from=2026-01-01");
  p.setTitle(`API · ${path}`);
  p.loading();
  const [pth, qs] = path.split("?");
  const d = await get(pth.replace(/^\/+/, ""), Object.fromEntries(new URLSearchParams(qs || "")));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Raw answer from EODHD. Click a branch to open it.</div>` + jsonTree(d, "(root)");
}

/* HELP lists every function by group; HELP and a code opens that function's page. Both are built from functions.js. */
function help(p, args = []) {
  if (args[0]) return helpOne(p, args[0]);
  return helpAll(p);
}

const GLOBAL = {
  HELP: { fn: help }, WEI: { fn: (p) => monitor(p, "WEI") }, FX: { fn: (p) => monitor(p, "FX") }, CRYPTO: { fn: (p) => monitor(p, "CRYPTO") },
  XA: { fn: (p) => monitor(p, "XA") }, SECT: { fn: (p) => monitor(p, "SECT") }, TOP: { fn: topNews }, N: { fn: topNews }, ECO: { fn: eco },
  ERN: { fn: ern }, IPO: { fn: ipo }, YCRV: { fn: ycrv }, MACRO: { fn: macro }, EQS: { fn: eqs }, SRCH: { fn: srch }, COMP: { fn: comp },
  API: { fn: api },
  GOVT: { fn: (...a) => govt(...a) }, RATES: { fn: (...a) => rates(...a) }, CMDTY: { fn: (...a) => cmdty(...a) }, CREDIT: { fn: (...a) => credit(...a) },
  SOV: { fn: (...a) => sov(...a) }, SANC: { fn: (...a) => sanc(...a) }, REAL: { fn: (...a) => realEstate(...a) }, CBOE: { fn: (...a) => cboe(...a) },
  EXCH: { fn: (...a) => exch(...a) }, RENAME: { fn: (...a) => rename(...a) }, CACT: { fn: (...a) => cact(...a) }, IDM: { fn: (...a) => idmap(...a) },
  LIVE: { fn: (...a) => live(...a) }, DATA: { fn: (p) => dataCoverage(p) }, WS: { fn: (...a) => ws(...a) },
  CCMP: { fn: (...a) => ccmp(...a) }, RV: { fn: (...a) => rv(...a) },
  CORR: { fn: (...a) => corr(...a) }, BT: { fn: (...a) => bt(...a) },
  GRID: { fn: (...a) => gridScreen(...a) }, WF: { fn: (...a) => wfScreen(...a) }, XSEC: { fn: (...a) => xsecScreen(...a) },
  SPRD: { fn: (...a) => sprd(...a) }, EVT: { fn: (...a) => evt(...a) }, ROT: { fn: (...a) => rot(...a) }, PORT: { fn: (...a) => port(...a) }, IDEAS: { fn: (...a) => ideas(...a) },
  ERX: { fn: (p, args) => { const syms = args.filter((a) => !R_PERIODS.includes(a)).map(normSym).slice(0, 12); if (!syms.length) throw new Error("Type ERX and up to 12 symbols, for example ERX AAPL MSFT NVDA, or AAPL ERX for one company."); p.setTitle(`ERX · price reaction to earnings · ${syms.map(shortSym).join(" ")}`); return erxScreen(p, syms, args); } },
  FUT: { fn: (...a) => fut(...a) }, MKT: { fn: (p) => mkt(p) }, MOVERS: { fn: (p) => movers(p) }, IMOV: { fn: (p, args) => imov(p, args) }, DAY: { fn: (p) => dayAhead(p) },
  HOME: { fn: (p) => { p.setTitle("HOME"); p.body.innerHTML = `<div class="muted">Opening the market overview in all four panels…</div>`; setTimeout(goHome, 0); } },
  CONG: { fn: (p) => { p.setTitle("CONG · trades by members of the US Congress"); p.loading(); return congFor(p, null); } },
  WL: { fn: (p, args) => { editWatchlist(args); p.setTitle("WL · watchlist"); p.body.innerHTML = `<div>Watchlist: ${esc(loadWL().join(", "))}</div>`; } },
  LAYOUT: { fn: (p, args) => { setLayout(args[0]); p.setTitle("LAYOUT"); p.body.innerHTML = `<div class="muted">Layout set.</div>`; } },
};

/* ---------- data sets added 14 Dec 2026: full coverage of the EODHD All-In-One plan ---------- */

/* Today's one-minute bars from the live feed (US stocks only); the intraday API adds a day only after the close. */
async function liveMinutes(sym) {
  if (!sym.endsWith(".US")) return [];
  const r = await fetch("api/minutes?market=us&symbol=" + encodeURIComponent(sym.slice(0, -3)));
  if (!r.ok) return [];
  const d = await r.json();
  return Array.isArray(d) ? d.map((b) => ({ timestamp: Math.floor(b.t / 1000), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })) : [];
}
function bucketBars(rows, sec) {
  const out = [];
  for (const r of rows) {
    const t = Math.floor(r.timestamp / sec) * sec;
    const last = out[out.length - 1];
    if (last && last.timestamp === t) {
      last.high = Math.max(last.high, r.high); last.low = Math.min(last.low, r.low); last.close = r.close; last.volume += r.volume || 0;
    } else out.push({ timestamp: t, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume || 0 });
  }
  return out;
}

const TECH_FUNCS = {
  SMA: ["sma", "Simple moving average", 50, "overlay"], EMA: ["ema", "Exponential moving average", 50, "overlay"],
  WMA: ["wma", "Weighted moving average", 50, "overlay"], BBANDS: ["bbands", "Bollinger bands", 20, "overlay"],
  SAR: ["sar", "Parabolic SAR", null, "overlay"], RSI: ["rsi", "Relative strength index", 14, "pane"],
  MACD: ["macd", "MACD", null, "pane"], STOCH: ["stochastic", "Stochastic oscillator", 14, "pane"],
  STOCHRSI: ["stochrsi", "Stochastic RSI", 14, "pane"], ATR: ["atr", "Average true range", 14, "pane"],
  ADX: ["adx", "Average directional index", 14, "pane"], CCI: ["cci", "Commodity channel index", 20, "pane"],
  WILLR: ["williamsr", "Williams %R", 14, "pane"], STDDEV: ["stddev", "Standard deviation", 20, "pane"],
  VOLAT: ["volatility", "Volatility", 20, "pane"], SLOPE: ["slope", "Linear regression slope", 20, "pane"],
  BETA: ["beta", "Beta against the S&P 500", 50, "pane"], AVGVOL: ["avgvol", "Average volume", 20, "pane"],
};
async function tech(p, sym, args) {
  const key = TECH_FUNCS[args[0]] ? args[0] : "RSI";
  const [fn, name, defPeriod, kind] = TECH_FUNCS[key];
  const period = num(args[1]) || defPeriod;
  const per = args.slice(1).find((a) => PERIODS[a] !== undefined) || "1Y";
  const from = periodFrom(per);
  const [ind, eod] = await Promise.all([
    get("technical/" + sym, { function: fn, period: period || undefined, order: "d" }),
    get("eod/" + sym, { from }),
  ]);
  const rows = (Array.isArray(ind) ? ind : []).filter((r) => r.date >= from).reverse();
  p.body.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chartwrap";
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.innerHTML = Object.keys(TECH_FUNCS).map((k) => `<button data-t="${k}" class="${k === key ? "on" : ""}" title="${esc(TECH_FUNCS[k][1])}">${k}</button>`).join("");
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-t]"); if (b) p.run(`${shortSym(sym)} TECH ${b.dataset.t}`); });
  const leg = document.createElement("div");
  leg.className = "legend";
  leg.innerHTML = `<span class="amber">${esc(name)}${period ? ", period " + period : ""}</span><span class="muted">Computed by EODHD on daily prices; period ${esc(per)}. Add a number to change the period, for example ${esc(shortSym(sym))} TECH ${key} 30.</span>`;
  const el = document.createElement("div");
  el.className = "chart";
  wrap.append(bar, leg, el);
  p.body.append(wrap);
  if (!rows.length) { el.outerHTML = `<div class="err">EODHD returned no values for this indicator on ${esc(sym)}.</div>`; return; }
  const c = p.chart(el);
  const px = (Array.isArray(eod) ? eod : []).map((r) => ({ time: r.date, value: r.adjusted_close }));
  const pxs = c.addLineSeries({ color: "#8a9099", lineWidth: 1, priceLineVisible: false });
  pxs.setData(px);
  const fields = Object.keys(rows[0]).filter((k) => k !== "date" && num(rows[0][k]) !== null);
  fields.forEach((f, i) => {
    const opt = { color: PALETTE[i % PALETTE.length], lineWidth: 1.5, priceLineVisible: false };
    if (kind === "pane") Object.assign(opt, { priceScaleId: "ind" });
    const ser = f === "divergence" ? c.addHistogramSeries({ priceScaleId: "ind", color: "#5ab0ff" }) : c.addLineSeries(opt);
    ser.setData(rows.filter((r) => num(r[f]) !== null).map((r) => ({ time: r.date, value: Number(r[f]) })));
    leg.insertAdjacentHTML("beforeend", `<span style="color:${PALETTE[i % PALETTE.length]}">— ${esc(f)} ${fmt(rows[rows.length - 1][f])}</span>`);
  });
  if (kind === "pane") {
    c.priceScale("right").applyOptions({ scaleMargins: { top: 0.05, bottom: 0.45 } });
    c.priceScale("ind").applyOptions({ scaleMargins: { top: 0.6, bottom: 0.02 } });
  }
  c.timeScale().fitContent();
}

async function qr(p, sym) {
  if (!sym.endsWith(".US")) throw new Error("The extended quote covers US stocks only. Use DES for other markets.");
  const d = await get("us-quote-delayed", { s: sym });
  const q = (d.data || {})[sym];
  if (!q) throw new Error("No extended quote for " + sym);
  const t = (ms) => (ms ? new Date(ms).toLocaleString("en-GB", { hour12: false }) : "—");
  p.body.innerHTML = `<div class="row"><span class="big amber">${esc(shortSym(sym))}</span><span class="big">${fmt(q.lastTradePrice)}</span>
    <span class="big">${chg(q.change)}</span><span class="big">${pct(q.changePercent)}</span><span class="muted">${esc(q.companyStandardName || q.name || "")} · ${esc(q.bzExchange || q.exchange || "")}</span></div>
    <div class="cols">${box("Bid and ask", kv([["Bid", fmt(q.bidPrice)], ["Bid size", fmt(q.bidSize, 0)], ["Ask", fmt(q.askPrice)], ["Ask size", fmt(q.askSize, 0)],
      ["Spread", fmt(num(q.askPrice) - num(q.bidPrice), 3)], ["Quote time", esc(t(q.askTime))], ["Last trade size", fmt(q.size, 0)], ["Last trade time", esc(t(q.lastTradeTime))]]))}
    ${box("Session", kv([["Open", fmt(q.open)], ["High", fmt(q.high)], ["Low", fmt(q.low)], ["Previous close", fmt(q.previousClosePrice ?? q.previousClose)],
      ["Volume", big(q.volume)], ["Average volume", big(q.averageVolume)], ["52-week high", fmt(q.fiftyTwoWeekHigh)], ["52-week low", fmt(q.fiftyTwoWeekLow)]]))}
    ${box("Valuation", kv([["Market cap", big(q.marketCap)], ["P/E", fmt(q.pe)], ["Forward P/E", fmt(q.forwardPE)], ["Shares outstanding", big(q.sharesOutstanding)], ["Dividend yield", pctv(q.dividendYield, 2)]]))}</div>
    <h4 class="amber" style="margin:10px 0 4px;font-weight:400">ALL FIELDS</h4>`;
  p.body.insertAdjacentHTML("beforeend", jsonTree(q, sym));
  p.every(15, () => p.run(`${shortSym(sym)} QR`, { noHistory: true }));
}

async function hmc(p, sym) {
  const d = await get("historical-market-cap/" + sym, { from: "2000-01-01" });
  const rows = Object.values(d || {}).filter((r) => r && r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!rows.length) throw new Error("No market value history for " + sym + ". EODHD covers NYSE and Nasdaq stocks (weekly, from July 2021) and crypto.");
  p.body.innerHTML = `<div class="legend"><span>Market value, US dollars. Last ${big(rows[rows.length - 1].value)} on ${esc(rows[rows.length - 1].date)}.</span><span class="muted">From ${esc(rows[0].date)}.</span></div>`;
  const el = document.createElement("div");
  el.className = "chart"; el.style.height = "calc(100% - 24px)";
  p.body.append(el);
  const c = p.chart(el);
  c.addAreaSeries({ lineColor: "#ffa028", topColor: "rgba(255,160,40,0.3)", bottomColor: "rgba(255,160,40,0)", priceFormat: { type: "volume" } })
    .setData(rows.map((r) => ({ time: r.date, value: r.value })));
  c.timeScale().fitContent();
}

async function sec(p, sym, args) {
  const form = { "10K": "10k", "10Q": "10q", "8K": "8k" }[args[0]] || "10q";
  const d = await get(`sec-filings/${sym}/${form}`, { "page[limit]": 40 });
  const rows = d.data || [];
  p.body.innerHTML = "";
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.innerHTML = [["10K", "Annual reports (10-K)"], ["10Q", "Quarterly reports (10-Q)"], ["8K", "Current reports (8-K)"]].map(([k, t]) => `<button data-f="${k}" class="${form === k.toLowerCase() ? "on" : ""}">${t}</button>`).join("") + `<span class="muted">SEC filings, newest first. Click a row to see its full data.</span>`;
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-f]"); if (b) p.run(`${shortSym(sym)} SEC ${b.dataset.f}`); });
  p.body.append(bar);
  if (!rows.length) { p.body.insertAdjacentHTML("beforeend", `<div class="muted">No ${form.toUpperCase()} filings for ${esc(sym)}.</div>`); return; }
  const cols = form === "8k"
    ? [{ k: "filed_at", h: "Filed", l: 1 }, { k: "period_of_report", h: "Event date", l: 1 }, { k: "items", h: "Items", l: 1, f: (r) => esc((r.items || []).join(", ")) },
       { k: "text", h: "First item", l: 1, wrap: 1, f: (r) => esc(((r.item_sections || [])[0] || {}).text || "").slice(0, 220) }]
    : [{ k: "filed_at", h: "Filed", l: 1 }, { k: "period_of_report", h: "Period", l: 1 }, { k: "revenue", h: "Revenue", f: (r) => big(r.revenue) },
       { k: "net_income", h: "Net income", f: (r) => big(r.net_income) }, { k: "total_assets", h: "Total assets", f: (r) => big(r.total_assets) },
       { k: "total_liabilities", h: "Total liabilities", f: (r) => big(r.total_liabilities) }, { k: "eps_diluted", h: "EPS diluted", f: (r) => fmt(r.eps_diluted ?? r.eps) },
       { k: "accession_number", h: "Accession no.", l: 1 }];
  const t = table(rows, cols, { filter: false });
  p.body.append(t);
  t.querySelectorAll("tbody tr").forEach((tr, i) => {
    tr.style.cursor = "pointer";
    tr.addEventListener("click", () => { const det = document.createElement("div"); det.innerHTML = jsonTree(rows[i], rows[i].accession_number || "filing"); tr.after(Object.assign(document.createElement("tr"), { innerHTML: `<td colspan="${cols.length}" class="l wrap"></td>` })); tr.nextSibling.firstChild.append(det); }, { once: true });
  });
}

async function congFor(p, sym) {
  const d = await get("congressional-trades", sym ? { symbol: shortSym(sym), "page[limit]": 100 } : { "page[limit]": 100 });
  const rows = (d.data || []).map((r) => ({
    member: (r.member || {}).full_name, chamber: r.chamber, party: (r.member || {}).party, sym: (r.asset || {}).symbol, asset: (r.asset || {}).description,
    type: (r.transaction || {}).type, tdate: (r.transaction || {}).transaction_date, ddate: (r.transaction || {}).disclosure_date,
    amount: (r.transaction || {}).amount_range, days: (r.transaction || {}).days_to_disclose, url: (r.source || {}).filing_url,
  }));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Trades disclosed by members of the US Congress, newest first. Amounts are the ranges members report.</div>`;
  p.body.append(table(rows, [
    { k: "ddate", h: "Disclosed", l: 1 }, { k: "tdate", h: "Traded", l: 1 }, { k: "member", h: "Member", l: 1 }, { k: "chamber", h: "Chamber", l: 1 },
    { k: "party", h: "Party", l: 1 }, { k: "sym", h: "Symbol", l: 1, sym: (r) => (r.sym ? r.sym + ".US" : null) }, { k: "asset", h: "Asset", l: 1 },
    { k: "type", h: "Type", l: 1 }, { k: "amount", h: "Amount", l: 1 }, { k: "days", h: "Days to disclose" },
    { k: "url", h: "Filing", l: 1, f: (r) => (r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">open</a>` : "—") },
  ], { onSym: (s) => p.openSym(s) }));
}
async function cong(p, sym) { await congFor(p, sym); }

async function tck(p, sym, args) {
  if (!sym.endsWith(".US")) throw new Error("Tick data covers US stocks only.");
  // Default: the first minute after the open of the most recent day with ticks, searched back up to 7 days.
  let rows = null, day = null;
  for (let back = 0; back < 8 && !rows; back++) {
    const d = new Date(); d.setUTCDate(d.getUTCDate() - back);
    const ds = d.toISOString().slice(0, 10);
    const open = Math.floor(Date.parse(ds + "T14:30:00Z") / 1000);
    if (open > Date.now() / 1000) continue;
    const r = await get("ticks/", { s: shortSym(sym), from: open, to: open + 60, limit: 2000 }).catch(() => null); // a day not yet loaded answers 404
    if (r && r.ts && r.ts.length) { rows = r; day = ds; }
  }
  if (!rows) throw new Error("No ticks found for " + sym + " in the last 7 days.");
  const list = rows.ts.map((t, i) => ({ ts: t, time: new Date(t).toISOString().slice(11, 23), price: rows.price[i], shares: rows.shares[i], mkt: rows.mkt[i], sub: rows.sub_mkt[i], cond: rows.sl[i] }));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Every trade in ${esc(shortSym(sym))} in the first minute after the open on ${esc(day)} (14:30 UTC in winter). ${list.length} trades. Times in UTC.</div>`;
  p.body.append(table(list, [{ k: "time", h: "Time (UTC)", l: 1 }, { k: "price", h: "Price", f: (r) => fmt(r.price, 3) }, { k: "shares", h: "Shares", f: (r) => fmt(r.shares, 0) },
    { k: "mkt", h: "Venue", l: 1 }, { k: "sub", h: "Sub-venue", l: 1 }, { k: "cond", h: "Conditions", l: 1 }]));
}

async function memb(p, sym) {
  const d = await get("fundamentals/" + sym, { filter: "Components" });
  const rows = Object.values(d || {}).filter((r) => r && r.Code).map((r) => ({ ...r, sym: `${r.Code}.${r.Exchange}`, w: num(r.Weight) === null ? null : r.Weight * 100 }));
  if (!rows.length) throw new Error("EODHD lists no members for " + sym + ". Members are available for major indices such as GSPC.INDX, NDX.INDX and DJI.INDX.");
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">${rows.length} members.</div>`;
  p.body.append(table(rows, [{ k: "Code", h: "Code", l: 1, sym: (r) => r.sym }, { k: "Name", h: "Name", l: 1 }, { k: "Sector", h: "Sector", l: 1 },
    { k: "Industry", h: "Industry", l: 1 }, { k: "w", h: "Weight %", f: (r) => fmt(r.w, 3) }], { onSym: (s) => p.openSym(s) }));
}

/* ---- market-wide screens ---- */
const GOVT_SYMS = [["US", "United States"], ["DE", "Germany"], ["UK", "United Kingdom"], ["FR", "France"], ["IT", "Italy"], ["ES", "Spain"],
  ["JP", "Japan"], ["CA", "Canada"], ["AU", "Australia"], ["CH", "Switzerland"], ["CN", "China"], ["IN", "India"], ["BR", "Brazil"], ["MX", "Mexico"], ["ZA", "South Africa"]];
async function govt(p, args) {
  const tenor = /^\d+[YM]$/.test(args[0] || "") ? args[0] : "10Y";
  p.setTitle(`GOVT · government bond yields, ${tenor}`);
  p.loading();
  const syms = GOVT_SYMS.map(([c, n]) => [`${c}${tenor}.GBOND`, n]);
  const res = await Promise.all(syms.map(([s]) => get("eod/" + s, { from: daysAgo(400) }).catch(() => [])));
  const rows = syms.map(([s, n], i) => {
    const r = res[i]; if (!Array.isArray(r) || !r.length) return null;
    const last = r[r.length - 1], at = (days) => { const t = daysAgo(days); return (r.filter((x) => x.date <= t).pop() || {}).close; };
    return { sym: s, name: n, date: last.date, y: last.close, d1: (last.close - (r[r.length - 2] || last).close) * 100, w1: (last.close - at(7)) * 100, m1: (last.close - at(30)) * 100, y1: (last.close - at(365)) * 100 };
  }).filter(Boolean);
  p.body.innerHTML = `<div class="toolbar">${["2Y", "5Y", "10Y", "30Y"].map((t) => `<button data-t="${t}" class="${t === tenor ? "on" : ""}">${t}</button>`).join("")}<span class="muted">Daily closes. Changes in basis points (hundredths of a percentage point). Click a code for its chart.</span></div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-t]"); if (b) p.run("GOVT " + b.dataset.t); });
  p.body.append(table(rows, [{ k: "sym", h: "Code", l: 1, sym: (r) => r.sym }, { k: "name", h: "Country", l: 1 }, { k: "date", h: "Date", l: 1 },
    { k: "y", h: "Yield %", f: (r) => fmt(r.y, 3) }, { k: "d1", h: "1 day", f: (r) => chg(r.d1, 1) }, { k: "w1", h: "1 week", f: (r) => chg(r.w1, 1) },
    { k: "m1", h: "1 month", f: (r) => chg(r.m1, 1) }, { k: "y1", h: "1 year", f: (r) => chg(r.y1, 1) }], { filter: false, onSym: (s) => p.openSym(s, "GP") }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">EODHD carries 154 government bond series for 34 countries. Type EXCH GBOND for the full list.</div>`);
}

async function rates(p) {
  p.setTitle("RATES · policy rates, money market and US Treasury bills");
  p.loading();
  const y = new Date().getFullYear();
  const [pol, ref, spr, bills, ltr, ...mm] = await Promise.all([
    get("rates/policy-rates", { "page[limit]": 100, "filter[from]": daysAgo(20) }), get("rates/reference-rates", { "page[limit]": 100, "filter[from]": daysAgo(10) }),
    get("spreads/funding-stress", { "filter[from]": daysAgo(10) }), get("ust/bill-rates", { "filter[year]": y, "page[limit]": 5000 }),
    get("ust/long-term-rates", { "filter[year]": y, "page[limit]": 5000 }),
    ...["EURIBOR1M", "EURIBOR3M", "EURIBOR6M", "EURIBOR12M", "EURIRS10Y", "CAPRIMERATE"].map((c) => get(`eod/${c}.MONEY`, { from: daysAgo(30) }).catch(() => [])),
  ]);
  const latest = (rows, key) => { const m = {}; (rows || []).forEach((r) => { if (!m[r[key]] || m[r[key]].date < r.date) m[r[key]] = r; }); return Object.values(m); };
  p.body.innerHTML = `<div class="cols wide"></div>`;
  const cols = p.body.querySelector(".cols");
  const sect = (title, el) => { const b = document.createElement("div"); b.className = "box"; b.innerHTML = `<h4>${esc(title)}</h4>`; b.append(el); cols.append(b); };
  sect("Central bank policy rates", table(latest(pol.data, "code"), [{ k: "code", h: "Rate", l: 1, f: (r) => esc(String(r.code).replace(/_/g, " ")) }, { k: "central_bank", h: "Bank", l: 1 }, { k: "rate", h: "%", f: (r) => fmt(r.rate, 2) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
  sect("Overnight reference rates", table(latest(ref.data, "code"), [{ k: "code", h: "Rate", l: 1 }, { k: "currency", h: "Ccy", l: 1 }, { k: "rate", h: "%", f: (r) => fmt(r.rate, 3) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
  sect("Funding spreads, basis points", table(latest(spr.data, "code"), [{ k: "code", h: "Spread", l: 1, f: (r) => esc(String(r.code).replace(/_/g, " ")) }, { k: "formula", h: "Formula", l: 1 }, { k: "value_bps", h: "bp", f: (r) => chg(r.value_bps, 0) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
  const mmRows = ["EURIBOR 1 month", "EURIBOR 3 months", "EURIBOR 6 months", "EURIBOR 12 months", "Euro swap 10 years", "Canada prime rate"].map((n, i) => {
    const r = mm[i]; const last = Array.isArray(r) && r.length ? r[r.length - 1] : null; return { name: n, rate: last && last.close, date: last && last.date };
  });
  sect("Money market", table(mmRows, [{ k: "name", h: "Rate", l: 1 }, { k: "rate", h: "%", f: (r) => fmt(r.rate, 3) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
  sect("US Treasury bills (latest auction day)", table(latest(bills.data, "tenor"), [{ k: "tenor", h: "Tenor", l: 1 }, { k: "discount", h: "Discount %", f: (r) => fmt(r.discount) }, { k: "coupon", h: "Coupon-equivalent %", f: (r) => fmt(r.coupon) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
  sect("US Treasury long-term rates", table(latest(ltr.data, "rate_type"), [{ k: "rate_type", h: "Series", l: 1, f: (r) => esc(String(r.rate_type).replace(/_/g, " ")) }, { k: "rate", h: "%", f: (r) => fmt(r.rate) }, { k: "date", h: "Date", l: 1 }], { filter: false }));
}

const CMDTY_CODES = [["WTI", "Crude oil, WTI"], ["BRENT", "Crude oil, Brent"], ["NATURAL_GAS", "Natural gas, US"], ["NATGAS_EU", "Natural gas, Europe"], ["LNG_ASIA", "LNG, Asia"],
  ["GASOLINE_US", "Gasoline, US"], ["DIESEL_USGULF", "Diesel, US Gulf"], ["HEATING_OIL_NYH", "Heating oil, New York"], ["JET_FUEL_USGULF", "Jet fuel, US Gulf"],
  ["PROPANE_MBTX", "Propane, Mont Belvieu"], ["COAL_AU", "Coal, Australia"], ["URANIUM", "Uranium"], ["ALUMINUM", "Aluminium"], ["COPPER", "Copper"],
  ["WHEAT", "Wheat"], ["CORN", "Corn"], ["SUGAR", "Sugar"], ["COTTON", "Cotton"], ["COFFEE_MILD_ARABICA", "Coffee, arabica"], ["COFFEE_ROBUSTAS", "Coffee, robusta"],
  ["ALL_COMMODITIES", "All commodities index"], ["ALL_COMMODITIES_PRODUCER", "All commodities, producer index"], ["ENERGY_INDEX", "Energy index"]];
async function cmdty(p, args) {
  const code = (args[0] || "").toUpperCase();
  if (code && CMDTY_CODES.some(([c]) => c === code)) {
    p.setTitle(`CMDTY ${code}`);
    p.loading();
    const iv = ["DAILY", "WEEKLY", "MONTHLY"].includes(args[1]) ? args[1].toLowerCase() : "monthly";
    const d = await get("commodities/historical/" + code, { interval: iv });
    const rows = (d.data || []).filter((r) => num(r.value) !== null).sort((a, b) => (a.date < b.date ? -1 : 1));
    p.body.innerHTML = `<div class="toolbar">${["DAILY", "WEEKLY", "MONTHLY"].map((k) => `<button data-i="${k}" class="${k.toLowerCase() === iv ? "on" : ""}">${k.toLowerCase()}</button>`).join("")}
      <span>${esc((d.meta || {}).name || code)} · ${esc((d.meta || {}).unit || "")} · last ${fmt(rows.length ? rows[rows.length - 1].value : null)} (${esc(rows.length ? rows[rows.length - 1].date : "")})</span><span class="muted">Source: FRED, via EODHD</span></div>`;
    p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) p.run(`CMDTY ${code} ${b.dataset.i}`); });
    const el = document.createElement("div"); el.className = "chart"; el.style.height = "calc(100% - 34px)"; p.body.append(el);
    const c = p.chart(el);
    c.addLineSeries({ color: "#ffa028", lineWidth: 2 }).setData(rows.map((r) => ({ time: r.date, value: Number(r.value) })));
    c.timeScale().fitContent();
    return;
  }
  p.setTitle("CMDTY · commodity prices (FRED series via EODHD)");
  p.loading();
  const res = await Promise.all(CMDTY_CODES.map(([c]) => get("commodities/historical/" + c, { interval: "monthly" }).catch(() => ({}))));
  const rows = CMDTY_CODES.map(([c, n], i) => {
    const d = (res[i].data || []).filter((r) => num(r.value) !== null).sort((a, b) => (a.date < b.date ? 1 : -1));
    const v = (k) => (d[k] ? Number(d[k].value) : null);
    return { code: c, name: n, unit: (res[i].meta || {}).unit, date: d[0] && d[0].date, last: v(0), m1: v(0) && v(1) ? (v(0) / v(1) - 1) * 100 : null, y1: v(0) && v(12) ? (v(0) / v(12) - 1) * 100 : null };
  });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Monthly averages; the newest month can lag by several weeks. Click a code for daily, weekly or monthly history.</div>`;
  p.body.append(table(rows, [{ k: "code", h: "Code", l: 1, sym: (r) => r.code }, { k: "name", h: "Commodity", l: 1 }, { k: "date", h: "Month", l: 1, f: (r) => esc((r.date || "").slice(0, 7)) },
    { k: "last", h: "Price", f: (r) => fmt(r.last) }, { k: "unit", h: "Unit", l: 1 }, { k: "m1", h: "1 month", f: (r) => pct(r.m1) }, { k: "y1", h: "1 year", f: (r) => pct(r.y1) }],
  { filter: false, onSym: (s) => p.run("CMDTY " + s) }));
}

async function credit(p) {
  p.setTitle("CREDIT · US corporate credit conditions");
  p.loading();
  const [cmdi, hqm, cds] = await Promise.all([get("credit-risk/corporate/cmdi", { "page[limit]": 30 }), get("credit-risk/corporate/hqm-yields", { "page[limit]": 100, "filter[type]": "par" }), get("credit-risk/cds-market/aggregates", { "page[limit]": 40 })]);
  p.body.innerHTML = `<div class="cols wide"></div>`;
  const cols = p.body.querySelector(".cols");
  const sect = (title, el, note) => { const b = document.createElement("div"); b.className = "box"; b.innerHTML = `<h4>${esc(title)}</h4>${note ? `<div class="muted">${esc(note)}</div>` : ""}`; b.append(el); cols.append(b); };
  sect("Corporate bond market distress index (NY Fed)", table(cmdi.data || [], [{ k: "as_of_date", h: "Week", l: 1, f: (r) => esc(String(r.as_of_date).slice(0, 10)) }, { k: "market_cmdi", h: "All", f: (r) => fmt(r.market_cmdi) }, { k: "ig_cmdi", h: "Inv. grade", f: (r) => fmt(r.ig_cmdi) }, { k: "hy_cmdi", h: "High yield", f: (r) => fmt(r.hy_cmdi) }], { filter: false }), "0 is calm, 1 is the most stressed on record.");
  const hq = {}; (hqm.data || []).forEach((r) => { const k = r.tenor_years; if (!hq[k] || hq[k].as_of_date < r.as_of_date) hq[k] = r; });
  sect("High-quality corporate bond yields (US Treasury HQM)", table(Object.values(hq).sort((a, b) => a.tenor_years - b.tenor_years), [{ k: "tenor_years", h: "Years", l: 1 }, { k: "yield_value", h: "Par yield %", f: (r) => fmt(r.yield_value) }, { k: "as_of_date", h: "Month", l: 1, f: (r) => esc(String(r.as_of_date).slice(0, 7)) }], { filter: false }));
  sect("Credit default swap market (DTCC)", table(cds.data || [], [{ k: "as_of_date", h: "Week", l: 1, f: (r) => esc(String(r.as_of_date).slice(0, 10)) }, { k: "metric", h: "Measure", l: 1 }, { k: "breakdown_dimension", h: "Split", l: 1 }, { k: "breakdown_value", h: "Group", l: 1 }, { k: "value", h: "Value", f: (r) => big(r.value) }], { filter: false }), "About 17 days behind.");
}

async function sov(p) {
  p.setTitle("SOV · sovereign ratings, default spreads and country risk premiums");
  p.loading();
  const [rat, prem, cds] = await Promise.all([get("credit-risk/sovereign/credit-ratings", { "page[limit]": 100 }), get("credit-risk/sovereign/risk-premium", { "page[limit]": 100 }), get("credit-risk/sovereign/cds-spreads", { "page[limit]": 100 })]);
  const all = async (first, path) => { let rows = first.data || []; let off = rows.length; while (first.meta && first.meta.total > off && off < 400) { const n = await get(path, { "page[limit]": 100, "page[offset]": off }); rows = rows.concat(n.data || []); off += 100; if (!(n.data || []).length) break; } return rows; };
  const [R, P, C] = await Promise.all([all(rat, "credit-risk/sovereign/credit-ratings"), all(prem, "credit-risk/sovereign/risk-premium"), all(cds, "credit-risk/sovereign/cds-spreads")]);
  const by = {};
  R.forEach((r) => { by[r.country_iso3] = { ...(by[r.country_iso3] || {}), iso: r.country_iso3, name: r.country_name, moodys: r.moodys_rating, sp: r.sp_rating, fitch: r.fitch_rating, asof: String(r.as_of_date).slice(0, 10) }; });
  P.forEach((r) => { Object.assign(by[r.country_iso3] ||= { iso: r.country_iso3, name: r.country_name }, { ds: r.adj_default_spread, crp: r.country_risk_premium, erp: r.equity_risk_premium ?? r.total_equity_risk_premium }); });
  C.forEach((r) => { Object.assign(by[r.country_iso3] ||= { iso: r.country_iso3, name: r.country_name }, { cds: r.cds_spread }); });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Ratings from the three agencies; spreads and premiums from Damodaran's country-risk data, via EODHD. Spreads in percent.</div>`;
  p.body.append(table(Object.values(by), [{ k: "name", h: "Country", l: 1 }, { k: "moodys", h: "Moody's", l: 1 }, { k: "sp", h: "S&P", l: 1 }, { k: "fitch", h: "Fitch", l: 1 },
    { k: "ds", h: "Default spread", f: (r) => pctv(r.ds, 2, 100) }, { k: "cds", h: "CDS spread", f: (r) => pctv(r.cds, 2, 100) }, { k: "crp", h: "Country risk premium", f: (r) => pctv(r.crp, 2, 100) },
    { k: "erp", h: "Equity risk premium", f: (r) => pctv(r.erp, 2, 100) }, { k: "asof", h: "As of", l: 1 }]));
}

async function sanc(p, args, rawArgs) {
  const q = rawArgs.join(" ");
  p.setTitle(q ? `SANC · sanctions search "${q}"` : "SANC · US sanctions programmes (OFAC)");
  p.loading();
  if (!q) {
    const d = await get("sanctions/programs");
    p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Type SANC and a name to search people, companies, vessels and aircraft on the OFAC lists, for example SANC ROSNEFT.</div>`;
    p.body.append(table(d.data || [], [{ k: "program", h: "Programme", l: 1 }, { k: "count", h: "Listed entries", f: (r) => fmt(r.count, 0) }]));
    return;
  }
  const d = await get("sanctions/entities", { q, "page[limit]": 100 });
  const rows = (d.data || []).map((r) => ({ ...r, prog: (r.programs || []).join(", "), alias: (r.aliases || []).slice(0, 4).join("; ") }));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">${rows.length} matches on the OFAC lists. Click a row for every field.</div>`;
  const cols = [{ k: "name", h: "Name", l: 1, wrap: 1 }, { k: "entity_type", h: "Type", l: 1 }, { k: "prog", h: "Programmes", l: 1, wrap: 1 }, { k: "alias", h: "Also known as", l: 1, wrap: 1 }, { k: "is_active", h: "Active", l: 1 }];
  const t = table(rows, cols);
  p.body.append(t);
  t.querySelectorAll("tbody tr").forEach((tr, i) => tr.addEventListener("click", () => { const x = document.createElement("tr"); x.innerHTML = `<td colspan="${cols.length}" class="l wrap">${jsonTree(rows[i], rows[i].name)}</td>`; tr.after(x); }, { once: true }));
}

async function realEstate(p, args) {
  const code = (args[0] || "US").toUpperCase();
  p.setTitle(`REAL · residential property prices, ${code} (BIS via EODHD)`);
  p.loading();
  const [d, list] = await Promise.all([get("real-estate/" + code, { "filter[metric]": "index", "page[limit]": 500 }), get("real-estate/countries")]);
  const rows = d.data || [];
  const series = (type) => rows.filter((r) => r.type === type).map((r) => { const [y, q] = r.period.split("-Q"); return { time: `${y}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`, value: r.value }; }).sort((a, b) => (a.time < b.time ? -1 : 1));
  p.body.innerHTML = `<div class="toolbar">Country <select>${(list.data || []).map((c) => `<option value="${esc(c.code)}" ${c.code === code ? "selected" : ""}>${esc(c.name)} (${esc(c.code)})</option>`).join("")}</select>
    <span style="color:#ffa028">— nominal index</span><span style="color:#5ab0ff">— real index (after inflation)</span><span class="muted">Quarterly.</span></div>`;
  p.body.querySelector("select").addEventListener("change", (e) => p.run("REAL " + e.target.value));
  if (!rows.length) { p.body.insertAdjacentHTML("beforeend", `<div class="err">No price index for ${esc(code)}.</div>`); return; }
  const el = document.createElement("div"); el.className = "chart"; el.style.height = "calc(100% - 34px)"; p.body.append(el);
  const c = p.chart(el);
  c.addLineSeries({ color: "#ffa028", lineWidth: 2 }).setData(series("nominal"));
  c.addLineSeries({ color: "#5ab0ff", lineWidth: 2 }).setData(series("real"));
  c.timeScale().fitContent();
}

async function cboe(p, args) {
  const code = (args[0] || "").toUpperCase();
  let list = [], next = "cboe/indices", guard = 0;
  while (next && guard++ < 5) { const d = await get(next.replace(/^.*\/api\//, "")); list = list.concat(d.data || []); next = d.links && d.links.next; }
  if (!code) {
    p.setTitle("CBOE · Cboe Europe indices");
    p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">${list.length} indices. Click a code for its members and weights.</div>`;
    p.body.append(table(list.map((x) => ({ code: x.id, ...x.attributes })), [{ k: "code", h: "Code", l: 1, sym: (r) => r.code }, { k: "region", h: "Region", l: 1 },
      { k: "index_close", h: "Level", f: (r) => fmt(r.index_close) }, { k: "date", h: "Date", l: 1 }, { k: "feed_type", h: "Snapshot", l: 1 }], { onSym: (s) => p.run("CBOE " + s) }));
    return;
  }
  const meta = (list.find((x) => x.id === code) || {}).attributes;
  if (!meta) throw new Error("Unknown Cboe index " + code + ". Type CBOE for the list.");
  p.setTitle(`CBOE ${code} · ${meta.region} · members on ${meta.date}`);
  const d = await get("cboe/index", { "filter[index_code]": code, "filter[feed_type]": meta.feed_type, "filter[date]": meta.date });
  const comps = ((((d.data || [])[0] || {}).attributes || {}).components) || ((d.data || [])[0] || {}).components || [];
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Level ${fmt(meta.index_close)} on ${esc(meta.date)}. ${comps.length} members.</div>`;
  if (!comps.length) { p.body.insertAdjacentHTML("beforeend", jsonTree(d, "(root)")); return; }
  const cols = Object.keys(comps[0]).filter((k) => typeof comps[0][k] !== "object").map((k) => ({ k, h: label(k), l: isNaN(Number(comps[0][k])) ? 1 : 0, f: isNaN(Number(comps[0][k])) ? undefined : (r) => fmt(r[k], 4) }));
  p.body.append(table(comps, cols));
}

async function exch(p, args) {
  const code = args[0];
  if (!code) {
    p.setTitle("EXCH · exchanges covered by EODHD");
    p.loading();
    const rows = await get("exchanges-list/");
    p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">${rows.length} exchanges. Click a code for trading hours, holidays and its list of symbols.</div>`;
    p.body.append(table(rows, [{ k: "Code", h: "Code", l: 1, sym: (r) => r.Code }, { k: "Name", h: "Name", l: 1 }, { k: "Country", h: "Country", l: 1 },
      { k: "Currency", h: "Ccy", l: 1 }, { k: "OperatingMIC", h: "MIC", l: 1 }], { onSym: (s) => p.run("EXCH " + s) }));
    return;
  }
  const mode = args[1];
  if (mode === "SYMBOLS" || mode === "DELISTED") {
    p.setTitle(`EXCH ${code} · ${mode === "DELISTED" ? "delisted symbols" : "listed symbols"}`);
    p.loading("Loading the symbol list; large exchanges hold tens of thousands of symbols…");
    const rows = await get("exchange-symbol-list/" + code, mode === "DELISTED" ? { delisted: 1 } : {});
    p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">${rows.length.toLocaleString()} symbols. The first 3,000 are shown; use the filter to find others.</div>`;
    let shown = rows;
    const holder = document.createElement("div");
    const draw = (q) => { shown = q ? rows.filter((r) => (r.Code + " " + r.Name + " " + (r.Isin || "")).toUpperCase().includes(q)) : rows; holder.innerHTML = "";
      holder.append(table(shown.slice(0, 3000).map((r) => ({ ...r, sym: `${r.Code}.${code === "US" || r.Exchange === code ? code : r.Exchange}` })), [{ k: "Code", h: "Code", l: 1, sym: (r) => r.sym }, { k: "Name", h: "Name", l: 1 },
        { k: "Type", h: "Type", l: 1 }, { k: "Exchange", h: "Venue", l: 1 }, { k: "Currency", h: "Ccy", l: 1 }, { k: "Isin", h: "ISIN", l: 1 }], { filter: false, onSym: (s) => p.openSym(s) })); };
    const inp = Object.assign(document.createElement("input"), { className: "filter", placeholder: "search code, name or ISIN…" });
    inp.addEventListener("change", () => draw(inp.value.toUpperCase()));
    p.body.append(inp, holder);
    draw("");
    return;
  }
  p.setTitle(`EXCH ${code} · trading hours and holidays`);
  p.loading();
  const [v2, v1] = await Promise.all([get("v2/exchange-details/" + code).catch(() => ({})), get("exchange-details/" + code).catch(() => ({}))]);
  const d = v2.data || {}, h = d.TradingHours || v1.TradingHours || {};
  const hol = Object.values(v1.ExchangeHolidays || d.ExchangeHolidays || {}).sort((a, b) => (a.Date < b.Date ? -1 : 1));
  p.body.innerHTML = `<div class="toolbar"><button data-m="SYMBOLS">Listed symbols</button><button data-m="DELISTED">Delisted symbols</button><span class="muted">Delisted companies keep their price history: open one with its code.</span></div>
    <div class="cols">${box("Exchange", kv([["Name", esc(d.Name || v1.Name || code)], ["Time zone", esc(d.Timezone || v1.Timezone || "—")], ["Open now", v1.isOpen === undefined ? "—" : v1.isOpen ? '<span class="up">yes</span>' : '<span class="down">no</span>'],
      ["Active symbols", fmt(v1.ActiveTickers, 0)], ["Updated today", fmt(v1.UpdatedTickers, 0)], ["Opens", esc(h.Open || h.OpenUTC || "—")], ["Closes", esc(h.Close || h.CloseUTC || "—")], ["Trading days", esc(h.WorkingDays || "—")]]))}
    ${box("Other sessions (version 2 data)", `<div style="max-height:220px;overflow:auto">${jsonTree(d, "details")}</div>`)}</div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-m]"); if (b) p.run(`EXCH ${code} ${b.dataset.m}`); });
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:10px 0 4px;font-weight:400">HOLIDAYS</h4>`);
  p.body.append(table(hol, [{ k: "Date", h: "Date", l: 1 }, { k: "Holiday", h: "Holiday", l: 1 }, { k: "Type", h: "Type", l: 1 }], { filter: false }));
}

async function rename(p) {
  p.setTitle("RENAME · US ticker changes, last 180 days");
  p.loading();
  const rows = await get("symbol-change-history", { from: daysAgo(180) });
  rows.sort((a, b) => (a.effective < b.effective ? 1 : -1));
  p.body.innerHTML = "";
  p.body.append(table(rows, [{ k: "effective", h: "Effective", l: 1 }, { k: "old_symbol", h: "Old", l: 1 }, { k: "new_symbol", h: "New", l: 1, sym: (r) => r.new_symbol + ".US" },
    { k: "company_name", h: "Company", l: 1 }], { onSym: (s) => p.openSym(s) }));
}

async function cact(p, args) {
  const ex = args[0] || "US";
  p.setTitle(`CACT · corporate actions: ${ex} splits and dividends today, splits calendar`);
  p.loading();
  const [spl, dvs, cal] = await Promise.all([get("eod-bulk-last-day/" + ex, { type: "splits" }), get("eod-bulk-last-day/" + ex, { type: "dividends" }), get("calendar/splits", { from: daysAgo(7), to: daysAhead(60) })]);
  p.body.innerHTML = `<div class="muted">Today's actions come from the exchange's bulk file for the latest trading day. Add an exchange code to change it, for example CACT LSE.</div>`;
  const h = (t) => p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:10px 0 4px;font-weight:400">${t}</h4>`);
  h(`SPLITS EFFECTIVE ON THE LATEST TRADING DAY (${(spl || []).length})`);
  p.body.append(table(spl || [], [{ k: "code", h: "Code", l: 1, sym: (r) => `${r.code}.${r.exchange}` }, { k: "date", h: "Date", l: 1 }, { k: "split", h: "New / old", l: 1, f: (r) => esc(String(r.split).replace(/\.0+/g, "")) }], { filter: false, onSym: (s) => p.openSym(s, "DVD") }));
  h(`DIVIDENDS GOING EX ON THE LATEST TRADING DAY (${(dvs || []).length})`);
  p.body.append(table(dvs || [], [{ k: "code", h: "Code", l: 1, sym: (r) => `${r.code}.${r.exchange}` }, { k: "date", h: "Ex-date", l: 1 }, { k: "dividend", h: "Amount", f: (r) => fmt(r.dividend, 4) },
    { k: "currency", h: "Ccy", l: 1 }, { k: "period", h: "Frequency", l: 1 }, { k: "paymentDate", h: "Paid", l: 1 }], { onSym: (s) => p.openSym(s, "DVD") }));
  h("SPLITS CALENDAR, ALL EXCHANGES, LAST 7 AND NEXT 60 DAYS");
  p.body.append(table(cal.splits || [], [{ k: "code", h: "Code", l: 1, sym: (r) => r.code }, { k: "split_date", h: "Date", l: 1 }, { k: "old_shares", h: "Old", f: (r) => fmt(r.old_shares, 0) },
    { k: "new_shares", h: "New", f: (r) => fmt(r.new_shares, 0) }, { k: "optionable", h: "Optionable", l: 1 }], { onSym: (s) => p.openSym(s, "DVD") }));
}

async function idmap(p, args, rawArgs) {
  const q = (rawArgs[0] || "").trim();
  if (!q) throw new Error("Type IDM and a symbol, ISIN, CUSIP, FIGI, LEI or CIK, for example IDM US0378331005");
  p.setTitle(`IDM · identifiers for ${q}`);
  p.loading();
  const key = /^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(q) ? "isin" : /^BBG[A-Z0-9]{9}$/i.test(q) ? "figi" : /^[A-Z0-9]{18}\d{2}$/i.test(q) ? "lei" : /^\d{6,10}$/.test(q) ? "cik" : /^[A-Z0-9]{9}$/i.test(q) && /\d/.test(q) ? "cusip" : "symbol";
  const d = await get("id-mapping", { [`filter[${key}]`]: key === "symbol" ? normSym(q) : q.toUpperCase(), "page[limit]": 100 });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Searched by ${key.toUpperCase()}.</div>`;
  p.body.append(table(d.data || [], [{ k: "symbol", h: "Symbol", l: 1, sym: (r) => r.symbol }, { k: "isin", h: "ISIN", l: 1 }, { k: "cusip", h: "CUSIP", l: 1 }, { k: "figi", h: "FIGI", l: 1 },
    { k: "lei", h: "LEI", l: 1 }, { k: "cik", h: "CIK", l: 1 }], { filter: false, onSym: (s) => p.openSym(s) }));
}

/* LIVE: streaming prices through the terminal's relay of EODHD's WebSocket feeds. */
function feedOf(sym) {
  if (sym.endsWith(".FOREX")) return ["forex", sym.slice(0, -6)];
  if (sym.endsWith(".CC")) return ["crypto", sym.slice(0, -3)];
  if (sym.endsWith(".US")) return ["us", sym.slice(0, -3)];
  return [null, sym];
}
async function live(p, args) {
  const syms = (args.length ? args : ["AAPL", "MSFT", "NVDA", "SPY", "QQQ", "EURUSD.FOREX", "USDJPY.FOREX", "BTC-USD.CC", "ETH-USD.CC"]).map(normSym).slice(0, 20);
  p.setTitle(`LIVE · streaming prices · ${syms.length} symbols`);
  const groups = {};
  const rows = {};
  syms.forEach((s) => { const [f, code] = feedOf(s); if (!f) return; (groups[f] ||= []).push(code); rows[`${f}:${code}`] = { sym: s, last: null, bid: null, ask: null, size: null, t: null, n: 0 }; });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Prices stream from EODHD's live feeds: US stocks (trades on Cboe EDGX), currencies and crypto. US stock trades arrive only while the US market trades. Type LIVE and up to 20 symbols, for example LIVE TSLA EURUSD.FOREX BTC-USD.CC.</div><div class="live"></div><div class="muted lstat"></div>`;
  const holder = p.body.querySelector(".live"), stat = p.body.querySelector(".lstat");
  const draw = () => {
    holder.innerHTML = "";
    holder.append(table(Object.values(rows), [{ k: "sym", h: "Symbol", l: 1, sym: (r) => r.sym }, { k: "last", h: "Last", f: (r) => fmt(r.last, r.last < 10 ? 5 : 2) },
      { k: "bid", h: "Bid", f: (r) => fmt(r.bid, r.bid < 10 ? 5 : 2) }, { k: "ask", h: "Ask", f: (r) => fmt(r.ask, r.ask < 10 ? 5 : 2) }, { k: "size", h: "Size", f: (r) => fmt(r.size, r.size < 1 ? 4 : 0) },
      { k: "t", h: "Time", f: (r) => (r.t ? new Date(r.t).toLocaleTimeString("en-GB", { hour12: false }) : "—") }, { k: "n", h: "Updates", f: (r) => fmt(r.n, 0) }], { filter: false, onSym: (s) => p.openSym(s, "GP") }));
  };
  draw();
  const sources = [];
  for (const [feed, codes] of Object.entries(groups)) {
    const es = new EventSource(`api/stream?feed=${feed}&s=${encodeURIComponent(codes.join(","))}`);
    sources.push(es);
    es.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      const r = rows[`${feed}:${m.s}`]; if (!r) return;
      if (feed === "forex") { r.bid = m.b; r.ask = m.a; r.last = (m.a + m.b) / 2; }
      else if (feed === "crypto") { r.last = Number(m.p); r.size = Number(m.q); }
      else { r.last = m.p; r.size = m.v; }
      r.t = m.t; r.n++;
    };
    es.addEventListener("fail", () => { stat.textContent = `The ${feed} feed closed; it reconnects in a few seconds.`; });
  }
  const timer = setInterval(() => { if (p.stale()) { sources.forEach((s) => s.close()); clearInterval(timer); return; } draw(); }, 1000);
  p.root.timers.push(timer);
  const unsupported = syms.filter((s) => !feedOf(s)[0]);
  if (unsupported.length) stat.textContent = `No live feed for ${unsupported.join(", ")}: the feeds cover US stocks, currencies and crypto.`;
}

/* DATA: every data set in the EODHD All-In-One plan and the command that shows it. */
const COVERAGE = [
  ["Prices", "End-of-day prices, 30+ years, 70 exchanges", "AAPL GP · AAPL HP"],
  ["Prices", "Live prices, delayed about 15 minutes", "AAPL DES · WEI · FX · CRYPTO"],
  ["Prices", "Extended US quotes with bid, ask and sizes", "AAPL QR"],
  ["Prices", "Intraday bars (1 minute, 5 minutes, 1 hour)", "AAPL GIP"],
  ["Prices", "Real-time streaming: US trades, currencies, crypto", "LIVE"],
  ["Prices", "US tick data: every trade", "AAPL TCK"],
  ["Prices", "Futures (Eurex, Osaka) and live CFD prices for US markets (TradingView widgets, not EODHD; display only)", "FUT · FUT WTI"],
  ["Prices", "Bulk last-day prices, splits and dividends per exchange", "CACT"],
  ["Prices", "Historical market value", "AAPL HMC"],
  ["Prices", "Technical indicators computed by EODHD", "AAPL TECH"],
  ["Company", "Fundamentals: profile, figures, valuation, ownership", "AAPL DES"],
  ["Company", "Financial statements, annual and quarterly", "AAPL FA"],
  ["Company", "Earnings history, estimates and estimate trends", "AAPL EE"],
  ["Company", "Dividends and splits history", "AAPL DVD"],
  ["Company", "Institutional and fund holders", "AAPL HDS"],
  ["Company", "Insider transactions (SEC Form 4)", "AAPL INS"],
  ["Company", "SEC filings: 10-K, 10-Q, 8-K", "AAPL SEC"],
  ["Company", "Trades by members of the US Congress", "AAPL CONG · CONG"],
  ["Company", "Identifier mapping: ISIN, CUSIP, FIGI, LEI, CIK", "IDM"],
  ["Company", "Company logos", "AAPL DES"],
  ["Funds and indices", "ETF data: holdings, sectors, costs", "SPY DES"],
  ["Funds and indices", "Mutual fund data", "SWPPX DES"],
  ["Funds and indices", "Index members and weights", "GSPC.INDX MEMB"],
  ["Funds and indices", "Cboe Europe indices and their members", "CBOE"],
  ["News", "Financial news with sentiment per article", "AAPL CN · TOP"],
  ["News", "Daily sentiment and news word weights", "AAPL SENT"],
  ["Calendars", "Earnings calendar", "ERN"],
  ["Calendars", "IPO calendar", "IPO"],
  ["Calendars", "Splits calendar and daily corporate actions", "CACT"],
  ["Calendars", "Economic events calendar", "ECO"],
  ["Rates and credit", "US Treasury par yield curve and real yield curve", "YCRV · YCRV REAL"],
  ["Rates and credit", "US Treasury bill and long-term rates", "RATES"],
  ["Rates and credit", "Central bank policy rates, SOFR, SONIA, €STR, funding spreads", "RATES"],
  ["Rates and credit", "Money market: EURIBOR, swap and prime rates", "RATES"],
  ["Rates and credit", "Government bond yields, 34 countries", "GOVT"],
  ["Rates and credit", "Corporate credit: distress index, HQM yields, CDS market", "CREDIT"],
  ["Rates and credit", "Sovereign ratings, CDS and default spreads, country risk premiums", "SOV"],
  ["Economy", "Macro indicators by country (World Bank)", "MACRO · CCMP GROWTH G20"],
  ["Screening", "Stock comparison: valuation, growth, margins, history", "RV AAPL MSFT GOOGL META · RV NVDA"],
  ["Economy", "Commodity prices: energy, metals, agriculture", "CMDTY"],
  ["Economy", "Residential property prices (BIS)", "REAL"],
  ["Screening", "Stock screener", "EQS"],
  ["Screening", "Symbol search", "SRCH"],
  ["Reference", "Exchanges, trading hours and holidays", "EXCH"],
  ["Reference", "Listed and delisted symbols per exchange", "EXCH US SYMBOLS · EXCH US DELISTED"],
  ["Reference", "US ticker changes", "RENAME"],
  ["Reference", "OFAC sanctions lists", "SANC"],
  ["Reference", "Any other endpoint, as raw data", "API"],
];
function dataCoverage(p) {
  p.setTitle("DATA · every data set in the EODHD All-In-One plan");
  const rows = COVERAGE.map(([g, d, c]) => ({ g, d, c }));
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">All ${rows.length} data sets below are available in this terminal; one, futures, comes from TradingView. Click a command to run it. Not in the plan: US options and S&P / Dow Jones index data (separate EODHD products).</div>`;
  const t = table(rows, [{ k: "g", h: "Group", l: 1 }, { k: "d", h: "Data set", l: 1 }, { k: "c", h: "Command", l: 1, f: (r) => r.c.split(" · ").map((c) => `<span class="cmdlink" data-cmd="${esc(c)}">${esc(c)}</span>`).join(" · ") }], { filter: true });
  p.body.append(t);
}

/* ---------- comparisons (15 Dec 2026): one indicator across countries, key figures across stocks ---------- */
const WB_IND = [
  ["gdp_growth_annual", "GDP growth, annual %", "GROWTH"], ["gdp_current_usd", "GDP, current US$", "GDP"], ["gdp_per_capita_usd", "GDP per person, US$", "GDPPC"],
  ["gni_per_capita_ppp_usd", "Income per person at local prices (PPP), US$", "GNIPPP"], ["inflation_consumer_prices_annual", "Consumer price inflation, %", "CPI"],
  ["inflation_gdp_deflator_annual", "Inflation, GDP deflator, %", "DEFL"], ["unemployment_total_percent", "Unemployment, % of labour force", "UNEMP"],
  ["debt_percent_gdp", "Central government debt, % of GDP (sparse)", "DEBT"], ["revenue_excluding_grants_percent_gdp", "Government revenue, % of GDP", "REV"],
  ["real_interest_rate", "Real interest rate, %", "REALRATE"], ["exports_of_goods_services_percent_gdp", "Exports, % of GDP", "EXP"],
  ["imports_of_goods_services_percent_gdp", "Imports, % of GDP", "IMP"], ["net_trades_goods_services", "Net trade in goods and services, US$", "TRADE"],
  ["merchandise_trade_percent_gdp", "Merchandise trade, % of GDP", "MERCH"], ["gross_capital_formation_percent_gdp", "Investment, % of GDP", "INV"],
  ["market_cap_domestic_companies_percent_gdp", "Stock market value, % of GDP", "MKTCAP"], ["high_technology_exports_percent_total", "High-tech exports, % of manufactured exports", "HITECH"],
  ["industry_value_added_percent_gdp", "Industry, % of GDP", "IND"], ["services_value_added_percent_gdp", "Services, % of GDP", "SERV"],
  ["agriculture_value_added_percent_gdp", "Agriculture, % of GDP", "AGRI"], ["population_total", "Population", "POP"], ["population_growth_annual", "Population growth, %", "POPG"],
  ["net_migration", "Net migration", "MIGR"], ["life_expectancy", "Life expectancy, years", "LIFE"], ["fertility_rate", "Births per woman", "FERT"],
  ["income_share_lowest_twenty", "Income share of the poorest 20%, %", "POOR20"], ["co2_emissions_tons_per_capita", "CO2 per person, tonnes", "CO2"],
  ["internet_users_per_hundred", "Internet users per 100 people", "NET"], ["total_debt_service_percent_gni", "External debt service, % of GNI (sparse)", "DEBTSVC"],
  ["consumer_price_index", "Consumer price index (2010 = 100)", "CPIX"], ["gni_per_capita_usd", "Income per person, US$", "GNIPC"],
];
const COUNTRY_GROUPS = {
  G7: ["USA", "JPN", "DEU", "GBR", "FRA", "ITA", "CAN"],
  G20: ["USA", "CHN", "JPN", "DEU", "IND", "GBR", "FRA", "ITA", "BRA", "CAN", "RUS", "KOR", "AUS", "MEX", "IDN", "TUR", "SAU", "ARG", "ZAF"],
  EU: ["DEU", "FRA", "ITA", "ESP", "NLD", "BEL", "AUT", "IRL", "PRT", "GRC", "FIN", "SWE", "DNK", "POL", "CZE", "HUN", "ROU"],
  ASIA: ["CHN", "JPN", "IND", "KOR", "IDN", "THA", "MYS", "SGP", "PHL", "VNM", "TWN", "HKG"],
  BRICS: ["BRA", "RUS", "IND", "CHN", "ZAF"],
  LATAM: ["BRA", "MEX", "ARG", "CHL", "COL", "PER"],
  GULF: ["SAU", "ARE", "QAT", "KWT", "OMN", "BHR"],
};
async function ccmp(p, args) {
  // CCMP [indicator] [group or ISO3 country codes]   e.g. CCMP GROWTH G7, CCMP CPI USA JPN DEU THA
  const ind = WB_IND.find(([k, , s]) => s === args[0] || k.toUpperCase() === args[0]) || WB_IND[0];
  let rest = args.slice(WB_IND.some(([k, , s]) => s === args[0] || k.toUpperCase() === args[0]) ? 1 : 0);
  const span = rest.find((a) => /^(10Y|20Y|40Y|ALL)$/.test(a)) || "20Y";
  rest = rest.filter((a) => a !== span);
  let countries = [];
  rest.forEach((a) => { countries = countries.concat(COUNTRY_GROUPS[a] || (/^[A-Z]{3}$/.test(a) ? [a] : [])); });
  if (!countries.length) countries = COUNTRY_GROUPS.G7;
  countries = [...new Set(countries)].slice(0, 30);
  const groupName = rest.length === 1 && COUNTRY_GROUPS[rest[0]] ? rest[0] : countries.join(" ");
  p.setTitle(`CCMP · ${ind[1]} · ${groupName}`);
  p.loading(`Loading ${countries.length} countries…`);
  const res = await Promise.all(countries.map((c) => get("macro-indicator/" + c, { indicator: ind[0] }).catch(() => [])));
  const series = countries.map((c, i) => {
    const d = (Array.isArray(res[i]) ? res[i] : []).filter((r) => num(r.Value) !== null).sort((a, b) => (a.Date < b.Date ? -1 : 1));
    const last = d[d.length - 1], at = (n) => d[d.length - 1 - n];
    return { c, name: (d[0] && d[0].CountryName) || c, pts: d.map((r) => ({ time: r.Date.slice(0, 10), value: Number(r.Value) })),
      year: last ? last.Date.slice(0, 4) : null, last: last ? last.Value : null, prev: at(1) ? at(1).Value : null, y5: at(5) ? at(5).Value : null };
  });
  const isLevel = /US\$|Population|migration|index/i.test(ind[1]);
  const fv = (v) => (isLevel ? big(v) : fmt(v));
  // Toolbar: indicator, group shortcuts, own country list.
  p.body.innerHTML = `<div class="toolbar">Indicator <select class="ind">${WB_IND.map(([k, n, s]) => `<option value="${s}" ${s === ind[2] ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
    ${Object.keys(COUNTRY_GROUPS).map((g) => `<button data-g="${g}" class="${groupName === g ? "on" : ""}">${g}</button>`).join("")}
    <input class="own" size="28" placeholder="or type codes: USA JPN THA" value="${COUNTRY_GROUPS[groupName] ? "" : esc(countries.join(" "))}">
    <span style="width:10px"></span>${["10Y", "20Y", "40Y", "ALL"].map((k) => `<button data-s="${k}" class="${k === span ? "on" : ""}">${k === "ALL" ? "All years" : k.replace("Y", " years")}</button>`).join("")}</div>
    <div class="muted" style="margin-bottom:4px">World Bank annual data via EODHD; the latest year differs by country. Three-letter country codes (ISO), for example USA, GBR, THA.</div>`;
  const tb = p.body.querySelector(".toolbar");
  const sel = tb.querySelector(".ind"), own = tb.querySelector(".own");
  const go = (g, sp = span) => p.run(`CCMP ${sel.value} ${g || own.value.toUpperCase() || groupName} ${sp}`);
  sel.addEventListener("change", () => go(COUNTRY_GROUPS[groupName] ? groupName : countries.join(" ")));
  tb.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.g) go(b.dataset.g); else if (b.dataset.s) go(COUNTRY_GROUPS[groupName] ? groupName : countries.join(" "), b.dataset.s);
  });
  own.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  const have = series.filter((s) => s.last !== null).sort((a, b) => b.last - a.last);
  const missing = series.filter((s) => s.last === null).map((s) => s.c);
  const split = document.createElement("div");
  split.style.cssText = "display:grid;grid-template-columns:minmax(380px,2fr) 3fr;gap:10px;height:calc(100% - 60px)";
  const left = document.createElement("div"); left.style.overflow = "auto";
  left.append(table(have.map((s, i) => ({ ...s, rank: i + 1, d1: s.prev !== null ? s.last - s.prev : null, d5: s.y5 !== null ? s.last - s.y5 : null })), [
    { k: "rank", h: "#", l: 1 }, { k: "name", h: "Country", l: 1 }, { k: "year", h: "Year", l: 1 }, { k: "last", h: "Latest", f: (r) => fv(r.last) },
    { k: "d1", h: "vs year before", f: (r) => (isLevel ? big(r.d1) : chg(r.d1)) }, { k: "d5", h: "vs 5 years before", f: (r) => (isLevel ? big(r.d5) : chg(r.d5)) },
  ], { filter: false }));
  if (missing.length) left.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:6px">No data from EODHD for: ${esc(missing.join(", "))}.</div>`);
  const el = document.createElement("div"); el.className = "chart";
  split.append(left, el);
  p.body.append(split);
  const c = p.chart(el, { localization: { priceFormatter: (v) => (isLevel ? big(v) : v.toFixed(1)) } });
  const startYear = span === "ALL" ? 0 : new Date().getFullYear() - Number(span.replace("Y", ""));
  const legEl = document.createElement("div");
  legEl.className = "legend";
  legEl.innerHTML = `<span class="muted">Click a country to hide or show its line:</span>`;
  have.forEach((s, i) => {
    const color = PALETTE[i % PALETTE.length];
    const ser = c.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    ser.setData(s.pts.filter((pt) => Number(pt.time.slice(0, 4)) >= startYear));
    const tag = document.createElement("span");
    tag.style.cssText = `color:${color};cursor:pointer`;
    tag.textContent = "— " + s.c;
    tag.addEventListener("click", () => { const on = tag.style.opacity !== "0.3"; ser.applyOptions({ visible: !on }); tag.style.opacity = on ? "0.3" : "1"; });
    legEl.append(tag);
  });
  c.timeScale().fitContent();
  tb.after(legEl);
}

/* RV: key figures side by side for up to 12 stocks; with one symbol, its largest industry peers are added. */
const RV_COLS = [
  ["mcap", "Market cap", (f) => f.Highlights.MarketCapitalization, big], ["pe", "P/E", (f) => f.Valuation.TrailingPE, fmt], ["fpe", "Forward P/E", (f) => f.Valuation.ForwardPE, fmt],
  ["ps", "Price / sales", (f) => f.Valuation.PriceSalesTTM, fmt], ["pb", "Price / book", (f) => f.Valuation.PriceBookMRQ, fmt], ["evebitda", "EV / EBITDA", (f) => f.Valuation.EnterpriseValueEbitda, fmt],
  ["rev", "Revenue (TTM)", (f) => f.Highlights.RevenueTTM, big], ["revg", "Revenue growth y/y %", (f) => num(f.Highlights.QuarterlyRevenueGrowthYOY) * 100, fmt],
  ["epsg", "Earnings growth y/y %", (f) => num(f.Highlights.QuarterlyEarningsGrowthYOY) * 100, fmt], ["opm", "Operating margin %", (f) => num(f.Highlights.OperatingMarginTTM) * 100, fmt],
  ["npm", "Profit margin %", (f) => num(f.Highlights.ProfitMargin) * 100, fmt], ["roe", "Return on equity %", (f) => num(f.Highlights.ReturnOnEquityTTM) * 100, fmt],
  ["dy", "Dividend yield %", (f) => num(f.Highlights.DividendYield) * 100, fmt], ["beta", "Beta", (f) => f.Technicals.Beta, fmt],
  ["hi52", "% below 52-week high", (f) => (num(f.Technicals["52WeekHigh"]) && f._px ? (1 - f._px / f.Technicals["52WeekHigh"]) * 100 : null), fmt],
  ["short", "Short % of float", (f) => num(f.Technicals.ShortPercent) * 100, fmt], ["tgt", "Analyst target vs price %", (f) => (num(f.AnalystRatings.TargetPrice) && f._px ? (f.AnalystRatings.TargetPrice / f._px - 1) * 100 : null), fmt],
];
const RV_HIST = [["totalRevenue", "Revenue", "Income_Statement"], ["netIncome", "Net income", "Income_Statement"], ["operatingIncome", "Operating income", "Income_Statement"],
  ["ebitda", "EBITDA", "Income_Statement"], ["freeCashFlow", "Free cash flow", "Cash_Flow"], ["totalCashFromOperatingActivities", "Operating cash flow", "Cash_Flow"],
  ["capitalExpenditures", "Capital spending", "Cash_Flow"], ["dividendsPaid", "Dividends paid", "Cash_Flow"]];
async function rv(p, args) {
  let syms = args.filter((a) => !RV_HIST.some(([k]) => k.toUpperCase() === a)).map(normSym).slice(0, 12);
  const histKey = (RV_HIST.find(([k]) => args.includes(k.toUpperCase())) || RV_HIST[0]);
  if (!syms.length) throw new Error("Type RV and up to 12 symbols, for example RV AAPL MSFT GOOGL META, or RV and one symbol to add its largest industry peers.");
  p.setTitle(`RV · ${syms.map(shortSym).join(" ")} · key figures side by side`);
  p.loading();
  const load = (s) => get("fundamentals/" + s, { filter: "General,Highlights,Valuation,Technicals,AnalystRatings" }).catch(() => ({}));
  if (syms.length === 1) {
    const f = await load(syms[0]);
    const g = f.General || {};
    if (g.Industry) {
      const d = await get("screener", { filters: JSON.stringify([["industry", "=", g.Industry], ["exchange", "=", (g.Exchange && /NYSE|NASDAQ|BATS|AMEX|US/.test(g.Exchange)) ? "us" : syms[0].split(".")[1].toLowerCase()]]), sort: "market_capitalization.desc", limit: 40 }).catch(() => ({}));
      // One line per company: skip preferred shares (codes with a dash) and second listings of a name already shown.
      const seen = new Set([String(g.Name || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).join(" ")]);
      const peers = [];
      for (const r of d.data || []) {
        // Same company, different listing: compare the first two words of the name without punctuation.
        const key = String(r.name || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
        if (r.code.includes("-") || seen.has(key) || `${r.code}.${r.exchange}` === syms[0]) continue;
        seen.add(key); peers.push(`${r.code}.${r.exchange}`);
        if (peers.length === 7) break;
      }
      syms = syms.concat(peers);
      p.setTitle(`RV · ${shortSym(syms[0])} and its largest peers in ${g.Industry}`);
    }
  }
  const [funds, quotes] = await Promise.all([Promise.all(syms.map(load)), get("real-time/" + syms[0], { s: syms.slice(1).join(",") }).catch(() => [])]);
  const qs = Object.fromEntries((Array.isArray(quotes) ? quotes : [quotes]).map((q) => [q.code, q]));
  const safe = (fn, f) => { try { const v = fn(f); return num(v); } catch { return null; } };
  const rows = syms.map((s, i) => {
    const f = { Highlights: {}, Valuation: {}, Technicals: {}, AnalystRatings: {}, General: {}, ...funds[i] };
    f._px = num((qs[s] || {}).close);
    const r = { sym: s, name: f.General.Name || s, px: f._px, chg: (qs[s] || {}).change_p };
    RV_COLS.forEach(([k, , fn]) => { r[k] = safe(fn, f); });
    // EODHD reports a ratio it cannot compute as 0; show those as missing.
    ["pe", "fpe", "ps", "pb", "evebitda"].forEach((k) => { if (r[k] === 0) r[k] = null; });
    return r;
  });
  // The median of each column, so above and below the group are visible at a glance.
  const med = { sym: "", name: "Median of the group" };
  RV_COLS.forEach(([k]) => { const v = rows.map((r) => r[k]).filter((x) => x !== null).sort((a, b) => a - b); med[k] = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; });
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">Fundamentals from EODHD; prices delayed about 15 minutes. Click a column heading to sort, a code to open the company. Add or remove symbols by typing RV and the list.</div>`;
  p.body.append(table(rows, [{ k: "sym", h: "Code", l: 1, f: (r) => esc(shortSym(r.sym)), sym: (r) => r.sym || null }, { k: "name", h: "Name", l: 1 },
    { k: "px", h: "Price", f: (r) => fmt(r.px) }, { k: "chg", h: "Day %", f: (r) => pct(r.chg) },
    ...RV_COLS.map(([k, h, , f]) => ({ k, h, f: (r) => f(r[k]) }))], { filter: false, onSym: (s) => p.openSym(s), footer: [med] })); // the median stays last whatever the sort
  // Chart one financial line, annual, for every company in the group.
  const bar = document.createElement("div");
  bar.className = "toolbar"; bar.style.marginTop = "10px";
  bar.innerHTML = `<span class="amber">Annual history:</span>` + RV_HIST.map(([k, n]) => `<button data-h="${k}" class="${k === histKey[0] ? "on" : ""}">${n}</button>`).join("") +
    `<button data-c="1">Price return, 5 years</button>`;
  p.body.append(bar);
  const leg = document.createElement("div"); leg.className = "legend";
  const el = document.createElement("div"); el.className = "chart"; el.style.height = "340px";
  p.body.append(leg, el);
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.c) p.run(`COMP ${syms.map(shortSym).join(" ")} 5Y`); else p.run(`RV ${syms.map(shortSym).join(" ")} ${b.dataset.h.toUpperCase()}`);
  });
  const hist = await Promise.all(syms.map((s) => get("fundamentals/" + s, { filter: `Financials::${histKey[2]}::yearly` }).catch(() => ({}))));
  if (p.stale()) return;
  const c = p.chart(el, { localization: { priceFormatter: big } });
  syms.forEach((s, i) => {
    const d = hist[i] || {};
    const pts = Object.keys(d).filter((k) => num((d[k] || {})[histKey[0]]) !== null).sort().slice(-12).map((k) => ({ time: k, value: Number(d[k][histKey[0]]) }));
    if (!pts.length) return;
    const color = PALETTE[i % PALETTE.length];
    c.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false }).setData(pts);
    leg.insertAdjacentHTML("beforeend", `<span style="color:${color}">— ${esc(shortSym(s))} ${big(pts[pts.length - 1].value)}</span>`);
  });
  leg.insertAdjacentHTML("afterbegin", `<span class="amber">${esc(histKey[1])}, fiscal years, reporting currency</span>`);
  c.timeScale().fitContent();
}

/* ---------- market overview (15 Dec 2026): the home screen of four panels ---------- */
// Kind "rt": live quote (delayed about 15 minutes for stocks). Kind "gb": government bond yield from daily closes.
const MKT_SECTIONS = [
  ["US equities", [["GSPC.INDX", "S&P 500"], ["NDX.INDX", "Nasdaq 100"], ["DJI.INDX", "Dow Jones"], ["IWM", "Russell 2000 (ETF)"], ["RSP", "S&P 500 equal weight (ETF)"]]],
  ["World equities", [["STOXX50E.INDX", "Euro Stoxx 50"], ["GDAXI.INDX", "DAX"], ["ISF.LSE", "FTSE 100 (ETF, pence)"], ["FCHI.INDX", "CAC 40"], ["N225.INDX", "Nikkei 225"],
    ["HSI.INDX", "Hang Seng"], ["000001.SHG", "Shanghai Composite"], ["KS11.INDX", "KOSPI"], ["BSESN.INDX", "Sensex"], ["BVSP.INDX", "Bovespa"], ["EEM", "Emerging markets (ETF)"]]],
  ["Volatility", [["VIX.INDX", "VIX, S&P 500 options"], ["MOVE.INDX", "MOVE, Treasury options"]]],
  ["Government bond yields, %", [["US2Y.GBOND", "US 2-year", "gb"], ["US10Y.GBOND", "US 10-year", "gb"], ["US30Y.GBOND", "US 30-year", "gb"], ["DE10Y.GBOND", "Germany 10-year", "gb"],
    ["UK10Y.GBOND", "UK 10-year", "gb"], ["JP10Y.GBOND", "Japan 10-year", "gb"], ["IT10Y.GBOND", "Italy 10-year", "gb"]]],
  ["Bonds and credit (ETFs)", [["TLT", "Treasuries 20+ years"], ["IEF", "Treasuries 7-10 years"], ["LQD", "Investment-grade credit"], ["HYG", "High-yield credit"], ["EMB", "Emerging-market debt"]]],
  ["Currencies", [["DXY.INDX", "US dollar index (daily close)"], ["EURUSD.FOREX", "EUR / USD"], ["USDJPY.FOREX", "USD / JPY"], ["GBPUSD.FOREX", "GBP / USD"], ["USDCHF.FOREX", "USD / CHF"],
    ["AUDUSD.FOREX", "AUD / USD"], ["USDCNH.FOREX", "USD / CNH"], ["USDTHB.FOREX", "USD / THB"]]],
  ["Commodities (ETFs)", [["GLD", "Gold"], ["SLV", "Silver"], ["USO", "Crude oil, WTI"], ["BNO", "Crude oil, Brent"], ["UNG", "Natural gas"], ["CPER", "Copper"], ["DBA", "Agriculture"]]],
  ["Crypto", [["BTC-USD.CC", "Bitcoin"], ["ETH-USD.CC", "Ether"], ["SOL-USD.CC", "Solana"]]],
];
function spark(vals, w = 70, h = 14) {
  const v = vals.filter((x) => num(x) !== null);
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${((i * w) / (v.length - 1)).toFixed(1)},${(h - ((x - lo) * h) / span).toFixed(1)}`).join(" ");
  return `<svg width="${w}" height="${h}" style="vertical-align:middle"><polyline points="${pts}" fill="none" stroke="${v[v.length - 1] >= v[0] ? "#22d36b" : "#ff4d4d"}" stroke-width="1.2"/></svg>`;
}
async function mkt(p) {
  p.setTitle("MKT · cross-asset market overview · click a line for its chart");
  p.loading("Loading about 50 markets…");
  const all = MKT_SECTIONS.flatMap(([, rows]) => rows.map(([s, n, k]) => ({ sym: normSym(s), name: n, kind: k || "rt" })));
  const y = new Date().getFullYear();
  const histFrom = [`${y - 1}-12-15`, daysAgo(45)].sort()[0];
  const hist = await Promise.all(all.map((r) => get("eod/" + r.sym, { from: histFrom }).catch(() => [])));
  const H = Object.fromEntries(all.map((r, i) => [r.sym, Array.isArray(hist[i]) ? hist[i] : []]));
  const draw = async () => {
    const live = all.filter((r) => r.kind === "rt").map((r) => r.sym);
    const qs = await get("real-time/" + live[0], { s: live.slice(1).join(",") }).catch(() => []);
    const Q = Object.fromEntries((await fixDayChange(Array.isArray(qs) ? qs : [qs])).filter((q) => q && q.code).map((q) => [q.code, q]));
    let html = `<table class="mkt"><thead><tr><th class="l">Market</th><th>Last</th><th>1 day</th><th>1 month</th><th>Year to date</th><th>1 month</th></tr></thead><tbody>`;
    for (const [title, rows] of MKT_SECTIONS) {
      html += `<tr class="sect"><td class="l" colspan="6">${esc(title)}</td></tr>`;
      for (const [s0, name, kind] of rows) {
        const s = normSym(s0), h = H[s] || [], gb = kind === "gb";
        const q = Q[s] || {};
        const closes = h.map((r) => r.close);
        let last = gb ? closes[closes.length - 1] : num(q.close);
        if (last === null || last === undefined) last = closes[closes.length - 1];
        const prev = gb ? closes[closes.length - 2] : num(q.previousClose) ?? closes[closes.length - 2];
        const at = (d) => { const r = h.filter((x) => x.date <= d).pop(); return r ? r.close : null; };
        const m1 = at(daysAgo(30)), ytd = at(`${y - 1}-12-31`);
        const chgCell = (base) => (num(base) === null || num(last) === null ? '<span class="muted">—</span>' : gb ? `${chg((last - base) * 100, 0)}<span class="muted"> bp</span>` : pct((last / base - 1) * 100));
        const dp = last < 10 ? 4 : 2;
        html += `<tr class="cmdrow" data-cmd="${esc(shortSym(s))} GP"><td class="l">${esc(name)}</td><td>${fmt(last, gb ? 3 : dp)}</td><td>${chgCell(prev)}</td><td>${chgCell(m1)}</td><td>${chgCell(ytd)}</td>
          <td>${spark(h.filter((r) => r.date >= daysAgo(31)).map((r) => r.close).concat(gb || num(q.close) === null ? [] : [q.close]))}</td></tr>`;
      }
    }
    html += `</tbody></table><div class="muted" style="margin-top:4px">Prices delayed about 15 minutes; bond yields and changes in basis points (hundredths of a percentage point) are from daily closes. EODHD has no live spot gold, oil or dollar index, so those markets use ETFs. Updated ${new Date().toLocaleTimeString("en-GB", { hour12: false })}; refreshes every 30 seconds.</div>`;
    if (!p.stale()) p.body.innerHTML = html;
  };
  await draw();
  p.every(30, () => draw().catch(() => {}));
}

async function movers(p) {
  p.setTitle("MOVERS · US stocks over $10 billion: biggest moves, breadth and sectors · click a line to open it");
  p.loading();
  const base = [["exchange", "=", "us"], ["market_capitalization", ">=", 10e9]];
  const q = (extra, sort, signals) => get("screener", { filters: JSON.stringify(base.concat(extra || [])), sort, signals, limit: 100 }).catch(() => ({ data: [] }));
  const SECT = MONITORS.SECT.syms.map(([s]) => normSym(s));
  let [up, down, hi, lo, sq] = await Promise.all([q([], "refund_1d_p.desc"), q([], "refund_1d_p.asc"), q([], "market_capitalization.desc", "200d_new_hi"),
    q([], "market_capitalization.desc", "200d_new_lo"), get("real-time/" + SECT[0], { s: SECT.slice(1).join(",") }).catch(() => [])]);
  // Keep companies listed on a US exchange: five-letter codes ending in F or Y are foreign shares traded over the counter.
  const listed = (d) => ({ data: (d.data || []).filter((r) => !/^[A-Z]{4}[FY]$/.test(r.code)) });
  [up, down, hi, lo] = [up, down, hi, lo].map(listed);
  const asOf = ((up.data || [])[0] || {}).last_day_data_date || "";
  const row = (r) => `<tr class="cmdrow" data-cmd="${esc(r.code)}.${esc(r.exchange)} DES"><td class="l sym">${esc(r.code)}</td><td class="l">${esc(String(r.name).slice(0, 26))}</td><td>${pct(r.refund_1d_p)}</td><td>${pct(r.refund_5d_p)}</td><td>${big(r.market_capitalization)}</td></tr>`;
  const list = (title, rows) => `<div class="box"><h4>${esc(title)}</h4><table><thead><tr><th class="l">Code</th><th class="l">Name</th><th>1 day</th><th>5 days</th><th>Mkt cap</th></tr></thead><tbody>${rows.slice(0, 12).map(row).join("")}</tbody></table></div>`;
  await fixDayChange(Array.isArray(sq) ? sq : [sq]);
  const sectors = (Array.isArray(sq) ? sq : [sq]).filter((x) => x && num(x.change_p) !== null).sort((a, b) => b.change_p - a.change_p);
  const names = Object.fromEntries(MONITORS.SECT.syms.map(([s, n]) => [normSym(s), n]));
  const maxAbs = Math.max(0.5, ...sectors.map((x) => Math.abs(x.change_p)));
  const bars = sectors.map((x) => `<tr class="cmdrow" data-cmd="${esc(shortSym(x.code))} GP"><td class="l">${esc(names[x.code] || x.code)}</td><td style="width:50%"><div style="display:flex;justify-content:${x.change_p >= 0 ? "flex-start" : "flex-end"};width:50%;margin-left:${x.change_p >= 0 ? "50%" : "0"}"><div style="height:9px;width:${(Math.abs(x.change_p) / maxAbs) * 100}%;background:${x.change_p >= 0 ? "#22d36b" : "#ff4d4d"}"></div></div></td><td>${pct(x.change_p)}</td></tr>`).join("");
  const nHi = (hi.data || []).length, nLo = (lo.data || []).length;
  p.body.innerHTML = `<div class="row" style="margin-bottom:6px"><span>Breadth: <b class="up">${nHi}${nHi === 100 ? "+" : ""}</b> large caps at a 200-day high, <b class="down">${nLo}${nLo === 100 ? "+" : ""}</b> at a 200-day low</span><span class="muted">Screener data as of ${esc(asOf)}</span></div>
    <div class="cols wide">${list("Biggest gainers, 1 day", up.data || [])}${list("Biggest losers, 1 day", down.data || [])}
    <div class="box"><h4>US sectors today (SPDR ETFs)</h4><table><tbody>${bars}</tbody></table></div>
    ${list("Largest companies at a 200-day high", hi.data || [])}${list("Largest companies at a 200-day low", lo.data || [])}</div>`;
}

/* ---------- index movers (21 Dec 2026): the best and worst members of an index today, in the MKT table style ---------- */
// One live quote per member (about 503 for the S&P 500), ranked on today's change. EODHD counts each symbol in a quote
// request as one call, so the list refreshes every 10 minutes and only while quotes are still arriving.
async function imov(p, args) {
  const univ = Object.keys(XSEC_UNIVERSES).find((u) => args.includes(u) || args.includes(u.replace(".INDX", ""))) || "GSPC.INDX";
  const n = Math.min(25, Math.max(3, Number(args.find((a) => /^\d+$/.test(a))) || 10));
  const uname = XSEC_UNIVERSES[univ];
  p.setTitle(`IMOV · ${uname}: the ${n} best and ${n} worst members today · click a line for its chart`);
  p.loading("Loading the index members…");
  const comp = await get("fundamentals/" + univ, { filter: "Components" });
  const names = {};
  Object.values(comp || {}).filter((r) => r && r.Code).forEach((r) => { names[`${r.Code}.${r.Exchange || "US"}`] = r.Name || r.Code; });
  const members = Object.keys(names).sort();
  if (members.length < 2 * n) throw new Error(`EODHD lists ${members.length} members for ${univ}.`);
  const y = new Date().getFullYear();
  const histFrom = [`${y - 1}-12-15`, daysAgo(45)].sort()[0];
  const batches = [];
  for (let i = 0; i < members.length; i += 20) batches.push(members.slice(i, i + 20));
  let newest = 0;
  const draw = async () => {
    const res = await pool(batches, 8, (b) => get("real-time/" + b[0], { s: b.slice(1).join(",") }));
    const quotes = res.flatMap((r) => (Array.isArray(r) ? r : r ? [r] : [])).filter((q) => q && q.code && num(q.change_p) !== null && num(q.close) !== null);
    if (p.stale()) return;
    if (quotes.length < 2 * n) throw new Error("EODHD returned too few live quotes to rank the members.");
    quotes.sort((a, b) => b.change_p - a.change_p);
    newest = Math.max(...quotes.map((q) => num(q.timestamp) || 0));
    const best = quotes.slice(0, n), worst = quotes.slice(-n).reverse();
    const hist = await Promise.all([...best, ...worst].map((q) => get("eod/" + q.code, { from: histFrom }).catch(() => [])));
    if (p.stale()) return;
    const H = Object.fromEntries([...best, ...worst].map((q, i) => [q.code, Array.isArray(hist[i]) ? hist[i] : []]));
    const up = quotes.filter((q) => q.change_p > 0).length, down = quotes.filter((q) => q.change_p < 0).length;
    const line = (q) => {
      const h = H[q.code] || [], last = num(q.close);
      // Adjusted closes: a stock split would otherwise show as a fall. They are on the scale of the latest close.
      const at = (d) => { const r = h.filter((x) => x.date <= d).pop(); return r ? num(r.adjusted_close) ?? r.close : null; };
      const cell = (base) => (num(base) === null ? '<span class="muted">—</span>' : pct((last / base - 1) * 100));
      const qd = new Date(q.timestamp * 1000).toISOString().slice(0, 10);
      const path = h.filter((r) => r.date >= daysAgo(31) && r.date < qd).map((r) => num(r.adjusted_close) ?? r.close).concat([last]);
      return `<tr class="cmdrow" data-cmd="${esc(shortSym(q.code))} GP"><td class="l sym">${esc(shortSym(q.code))}</td><td class="l">${esc(String(names[q.code] || "").slice(0, 28))}</td>
        <td>${fmt(last, 2)}</td><td>${pct(q.change_p)}</td><td>${cell(at(daysAgo(30)))}</td><td>${cell(at(`${y - 1}-12-31`))}</td><td>${spark(path)}</td></tr>`;
    };
    let html = `<div class="row" style="margin-bottom:4px"><span>Breadth: <b class="up">${up}</b> of ${quotes.length} members up today, <b class="down">${down}</b> down</span></div>
      <table class="mkt"><thead><tr><th class="l">Code</th><th class="l">Company</th><th>Last</th><th>1 day</th><th>1 month</th><th>Year to date</th><th>1 month</th></tr></thead><tbody>`;
    html += `<tr class="sect"><td class="l" colspan="7">Best ${n} today</td></tr>` + best.map(line).join("");
    html += `<tr class="sect"><td class="l" colspan="7">Worst ${n} today</td></tr>` + worst.map(line).join("");
    html += `</tbody></table><div class="muted" style="margin-top:4px">Ranked on today's change from ${quotes.length} live quotes, delayed about 15 minutes; members are the index's current members; 1-month and year-to-date changes use closes adjusted for splits and dividends. Prices as of ${esc(new Date(newest * 1000).toLocaleString("en-GB", { hour12: false, weekday: "short", hour: "2-digit", minute: "2-digit" }))}, your local time. Refreshes every 10 minutes while the market trades.</div>`;
    if (!p.stale()) p.body.innerHTML = html;
  };
  await draw();
  // Refresh only while quotes are less than 20 minutes old, that is while the market trades; each refresh costs one call per member.
  p.every(600, () => { if (Date.now() / 1000 - newest < 1200) draw().catch(() => {}); });
}

const DAY_COUNTRIES = new Set(["US", "EU", "EA", "DE", "UK", "GB", "FR", "IT", "JP", "CN", "CA", "CH", "AU"]);
async function dayAhead(p) {
  p.setTitle("DAY · the next two days: key economic releases, large-company earnings, headlines");
  p.loading();
  const now = new Date();
  const [ev, ern, top1, top2, news] = await Promise.all([
    get("economic-events", { from: today(), to: daysAhead(2), limit: 1000 }).catch(() => []),
    get("calendar/earnings", { from: today(), to: daysAhead(2) }).catch(() => ({})),
    get("screener", { filters: JSON.stringify([["exchange", "=", "us"]]), sort: "market_capitalization.desc", limit: 100 }).catch(() => ({})),
    get("screener", { filters: JSON.stringify([["exchange", "=", "us"]]), sort: "market_capitalization.desc", limit: 100, offset: 100 }).catch(() => ({})),
    get("news", { limit: 40 }).catch(() => []),
  ]);
  const big300 = new Map([...(top1.data || []), ...(top2.data || [])].map((r) => [`${r.code}.US`, r]));
  const events = (Array.isArray(ev) ? ev : []).filter((e) => DAY_COUNTRIES.has(e.country) && (e.importance === "high" || e.importance === "medium") && Date.parse(e.date.replace(" ", "T") + "Z") >= now.getTime() - 3 * 3600000)
    .sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 40);
  const earn = ((ern && ern.earnings) || []).filter((e) => big300.has(e.code)).sort((a, b) => (a.report_date < b.report_date ? -1 : 1));
  const local = (d) => new Date(d.replace(" ", "T") + "Z").toLocaleString("en-GB", { hour12: false, weekday: "short", hour: "2-digit", minute: "2-digit" });
  p.body.innerHTML = `<div class="cols wide">
    <div class="box"><h4>Economic releases, high and medium importance (your local time)</h4><table><thead><tr><th class="l">When</th><th class="l">Ctry</th><th class="l">Release</th><th>Estimate</th><th>Previous</th><th>Actual</th></tr></thead><tbody>
      ${events.map((e) => `<tr class="cmdrow" data-cmd="ECO ${esc(e.country === "UK" ? "UK" : e.country)}"><td class="l">${esc(local(e.date))}</td><td class="l">${esc(e.country)}</td><td class="l ${e.importance === "high" ? "amber" : ""}">${esc(e.type)}${e.period ? ` <span class="muted">${esc(e.period)}</span>` : ""}</td><td>${fmt(e.estimate)}</td><td>${fmt(e.previous)}</td><td>${fmt(e.actual)}</td></tr>`).join("") || `<tr><td class="l muted" colspan="6">No high or medium releases in the next two days.</td></tr>`}</tbody></table></div>
    <div class="box"><h4>Earnings from the 200 largest US companies</h4><table><thead><tr><th class="l">Date</th><th class="l">Code</th><th class="l">Name</th><th class="l">Timing</th><th>EPS est.</th><th>Mkt cap</th></tr></thead><tbody>
      ${earn.map((e) => { const r = big300.get(e.code); return `<tr class="cmdrow" data-cmd="${esc(shortSym(e.code))} EE"><td class="l">${esc(e.report_date)}</td><td class="l sym">${esc(shortSym(e.code))}</td><td class="l">${esc(String(r.name).slice(0, 24))}</td><td class="l">${esc(e.before_after_market === "BeforeMarket" ? "before open" : e.before_after_market === "AfterMarket" ? "after close" : "—")}</td><td>${fmt(e.estimate)}</td><td>${big(r.market_capitalization)}</td></tr>`; }).join("") || `<tr><td class="l muted" colspan="6">None of the 200 largest US companies reports in the next two days.</td></tr>`}</tbody></table></div>
  </div><h4 class="amber" style="margin:8px 0 4px;font-weight:400">LATEST HEADLINES</h4><div class="news"></div>`;
  const holder = p.body.querySelector(".news");
  const sub = Object.create(p); sub.body = holder; // reuse the news list inside this screen
  newsList(sub, news);
}

/* Workspaces: named sets of four panel commands and a layout, saved on the server for the current user. */
async function ws(p, args, rawArgs) {
  const op = args[0] || "";
  const name = rawArgs.slice(["SAVE", "DEL"].includes(op) ? 1 : 0).join(" ").trim();
  if (op === "SAVE") {
    if (!name) throw new Error("Type WS SAVE and a name, for example WS SAVE Morning");
    const layout = localStorage.getItem(LS.layout) || "4";
    const r = await fetch("api/workspaces/" + encodeURIComponent(name), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layout, panels: panels.map((x, i) => (i === p.root.idx ? (x.history[x.history.length - 2] || x.cmd) : x.cmd)) }) });
    if (!r.ok) throw new Error("The workspace was not saved (" + r.status + ")");
    return p.run("WS", { noHistory: true });
  }
  if (op === "DEL") {
    await fetch("api/workspaces/" + encodeURIComponent(name), { method: "DELETE" });
    return p.run("WS", { noHistory: true });
  }
  const list = await (await fetch("api/workspaces")).json();
  if (name) {
    const w = list.find((x) => x.name.toUpperCase() === name.toUpperCase());
    if (!w) throw new Error(`No workspace called "${name}". Type WS for the list.`);
    setLayout(w.layout);
    w.panels.forEach((c, i) => panels[i].run(c));
    return;
  }
  p.setTitle("WS · workspaces: named sets of four panels, saved for your login");
  p.body.innerHTML = `<div class="muted" style="margin-bottom:4px">WS SAVE name saves the four panels as they are (this panel keeps the screen it showed before you typed WS). Click a name to open it; WS DEL name deletes it.</div>`;
  p.body.append(table(list, [{ k: "name", h: "Workspace", l: 1, f: (x) => `<span class="cmdlink" data-cmd="WS ${esc(x.name)}">${esc(x.name)}</span>` },
    { k: "layout", h: "Panels", f: (x) => esc(x.layout) }, { k: "panels", h: "Screens", l: 1, f: (x) => esc(x.panels.join("  ·  ")) },
    { k: "updated_at", h: "Saved (UTC)", l: 1, f: (x) => esc(String(x.updated_at).slice(0, 16).replace("T", " ")) }], { filter: false }));
  if (!list.length) p.body.insertAdjacentHTML("beforeend", `<div class="muted">No workspaces yet.</div>`);
}
const HOME_PANELS = ["MKT", "IMOV", "FUT", "DAY"];
function goHome() {
  setLayout("4");
  panels.forEach((p, i) => p.run(HOME_PANELS[i]));
  focusPanel(0);
}

/* ---------- futures (15 Dec 2026): TradingView's free embeddable widgets. Display only: EODHD has no futures, and the
   widget's numbers stay inside TradingView's frame, so nothing else in the terminal can calculate with them. ---------- */
// TradingView's free widgets block US exchange futures (CME, CBOT, NYMEX, COMEX, ICE): tested 15 Dec 2026. Eurex and Osaka
// futures are shown; US markets use broker CFD prices (OANDA, Capital.com, Pepperstone), which track the futures closely.
const FUT_TABS = [
  ["Equity indices", [["EUREX:FESX1!", "Euro Stoxx 50, future", "SX5E"], ["EUREX:FDAX1!", "DAX, future", "DAX"], ["OSE:NK2251!", "Nikkei 225, future", "NKY"],
    ["OANDA:SPX500USD", "S&P 500, CFD", "SPX"], ["OANDA:NAS100USD", "Nasdaq 100, CFD", "NDX"], ["OANDA:US30USD", "Dow Jones, CFD", "DOW"], ["OANDA:US2000USD", "Russell 2000, CFD", "RTY"],
    ["OANDA:UK100GBP", "FTSE 100, CFD", "FTSE"], ["OANDA:HK33HKD", "Hang Seng, CFD", "HSI"], ["OANDA:CN50USD", "China A50, CFD", "CN50"]]],
  ["Rates", [["EUREX:FGBL1!", "German Bund 10y, future", "BUND"], ["EUREX:FGBM1!", "German Bobl 5y, future", "BOBL"], ["EUREX:FGBS1!", "German Schatz 2y, future", "SCHATZ"],
    ["EUREX:FBTP1!", "Italian BTP, future", "BTP"], ["EUREX:FOAT1!", "French OAT, future", "OAT"], ["OANDA:USB02YUSD", "US 2y note, CFD", "UST2"], ["OANDA:USB05YUSD", "US 5y note, CFD", "UST5"],
    ["OANDA:USB10YUSD", "US 10y note, CFD", "UST10"], ["OANDA:USB30YUSD", "US 30y bond, CFD", "UST30"], ["OANDA:UK10YBGBP", "UK gilt 10y, CFD", "GILT"]]],
  ["Energy", [["OANDA:WTICOUSD", "Crude oil WTI, CFD", "WTI"], ["OANDA:BCOUSD", "Crude oil Brent, CFD", "BRENT"], ["OANDA:NATGASUSD", "Natural gas, CFD", "NATGAS"],
    ["CAPITALCOM:GASOLINE", "Gasoline, CFD", "GASOLINE"], ["CAPITALCOM:HEATINGOIL", "Heating oil, CFD", "HEATOIL"]]],
  ["Metals", [["OANDA:XAUUSD", "Gold, spot", "GOLD"], ["OANDA:XAGUSD", "Silver, spot", "SILVER"], ["OANDA:XCUUSD", "Copper, CFD", "COPPER"],
    ["OANDA:XPTUSD", "Platinum, spot", "PLAT"], ["OANDA:XPDUSD", "Palladium, spot", "PALL"]]],
  ["Agriculture", [["OANDA:CORNUSD", "Corn, CFD", "CORN"], ["OANDA:WHEATUSD", "Wheat, CFD", "WHEAT"], ["OANDA:SOYBNUSD", "Soybeans, CFD", "SOY"], ["OANDA:SUGARUSD", "Sugar, CFD", "SUGAR"],
    ["CAPITALCOM:COFFEE", "Coffee, CFD", "COFFEE"], ["PEPPERSTONE:COCOA", "Cocoa, CFD", "COCOA"], ["CAPITALCOM:COTTON", "Cotton, CFD", "COTTON"], ["CAPITALCOM:LUMBER", "Lumber, CFD", "LUMBER"]]],
  ["Dollar and volatility", [["CAPITALCOM:DXY", "US dollar index, CFD", "DXY"], ["CAPITALCOM:VIX", "VIX, CFD", "VIX"], ["OANDA:EURUSD", "EUR / USD", "EURUSD"],
    ["OANDA:USDJPY", "USD / JPY", "USDJPY"], ["BITSTAMP:BTCUSD", "Bitcoin", "BTC"]]],
];
function tvWidget(holder, script, config) {
  holder.innerHTML = "";
  const box = document.createElement("div");
  box.className = "tradingview-widget-container";
  box.style.cssText = "width:100%;height:100%";
  const inner = document.createElement("div");
  inner.className = "tradingview-widget-container__widget";
  inner.style.cssText = "width:100%;height:100%";
  const s = document.createElement("script");
  s.src = `https://s3.tradingview.com/external-embedding/${script}.js`;
  s.async = true;
  s.textContent = JSON.stringify(config);
  box.append(inner, s);
  holder.append(box);
}
async function fut(p, args, rawArgs) {
  const all = FUT_TABS.flatMap(([, rows]) => rows);
  const want = (rawArgs[0] || "").toUpperCase();
  const one = want ? all.find(([s, , k]) => k === want || s.toUpperCase() === want) : null;
  if (one) {
    p.setTitle(`FUT ${want} · ${one[1]} · TradingView chart`);
    p.body.innerHTML = `<div class="toolbar"><button data-b="1">◀ All futures</button></div><div class="tv" style="height:calc(100% - 30px)"></div>`;
    p.body.querySelector("[data-b]").addEventListener("click", () => p.run("FUT"));
    tvWidget(p.body.querySelector(".tv"), "embed-widget-advanced-chart", {
      autosize: true, symbol: one[0], interval: "60", timezone: "Etc/UTC", theme: "dark", style: "1", locale: "en",
      backgroundColor: "#05070a", gridColor: "rgba(42,47,54,0.6)", allow_symbol_change: true, hide_side_toolbar: false, calendar: false, support_host: "https://www.tradingview.com",
    });
    return;
  }
  p.setTitle("FUT · futures (Eurex, Osaka) and CFD prices for US markets · TradingView, display only · FUT WTI for a chart");
  p.body.innerHTML = `<div class="tvwrap"><div class="tv tvsmall"></div></div>`;
  // A plain quotes table: one section per group, price and move only, no charts.
  tvWidget(p.body.querySelector(".tv"), "embed-widget-market-quotes", {
    width: "100%", height: "100%", colorTheme: "dark", isTransparent: true, locale: "en", showSymbolLogo: false, backgroundColor: "#05070a",
    symbolsGroups: FUT_TABS.map(([name, rows]) => ({ name, symbols: rows.map(([s, d]) => ({ name: s, displayName: d })) })),
  });
}

/* ---------- research tools: STATS, CORR, SEAS, BT, PORT, ERX, IDEAS, export ---------- */
// All calculations live in analytics.js (window.QA) and are checked against Python in tests/test_terminal_analytics.py.
const R_PERIODS = ["1Y", "3Y", "5Y", "10Y", "20Y", "MAX"];
function rPeriod(args, def = "10Y") { const a = args.find((x) => R_PERIODS.includes(x)); return a || def; }
function rFrom(per) { return per === "MAX" ? "1900-01-01" : daysAgo(Number(per.replace("Y", "")) * 365.25 + 2); }
async function adjSeries(sym, from) {
  const rows = await get("eod/" + sym, { from });
  if (!Array.isArray(rows) || rows.length < 3) throw new Error("Not enough price history for " + sym);
  return rows.filter((r) => num(r.adjusted_close) !== null && r.adjusted_close > 0).map((r) => ({ date: r.date, value: r.adjusted_close }));
}
async function tbill(from) { // 13-week US Treasury bill yield, annual percent, for Sharpe and for cash in BT
  const rows = await get("eod/IRX.INDX", { from }).catch(() => []);
  return (Array.isArray(rows) ? rows : []).filter((r) => num(r.close) !== null).map((r) => ({ date: r.date, value: r.close }));
}
const P = (x, d = 1) => (num(x) === null || !isFinite(x) ? "—" : (x * 100).toFixed(d) + "%");
const PC = (x, d = 1) => (num(x) === null || !isFinite(x) ? '<span class="muted">—</span>' : pct(x * 100, d));
const F2 = (x) => (num(x) === null || !isFinite(x) ? "—" : x.toFixed(2));
function perBar(p, per, cmdFor) {
  const bar = document.createElement("div");
  bar.className = "toolbar";
  bar.innerHTML = R_PERIODS.map((k) => `<button data-p="${k}" class="${k === per ? "on" : ""}">${k === "MAX" ? "All" : k}</button>`).join("");
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-p]"); if (b) p.run(cmdFor(b.dataset.p)); });
  return bar;
}
function setMeta(p, m) { p.root.meta = { source: "EODHD, via QSL Terminal", ...m }; }
function statsRows(list) { // list of [name, stats]
  return list.map(([name, s]) => ({ name, cagr: s.cagr, total: s.total, vol: s.vol, sharpe: s.sharpe, sortino: s.sortino, maxDd: s.maxDd, calmar: s.calmar, posm: s.positiveMonths }));
}
const STATS_COLS = [{ k: "name", h: "", l: 1 }, { k: "cagr", h: "CAGR", f: (r) => PC(r.cagr) }, { k: "total", h: "Total", f: (r) => PC(r.total, 0) },
  { k: "vol", h: "Volatility", f: (r) => P(r.vol) }, { k: "sharpe", h: "Sharpe", f: (r) => F2(r.sharpe) }, { k: "sortino", h: "Sortino", f: (r) => F2(r.sortino) },
  { k: "maxDd", h: "MaxDD", f: (r) => PC(r.maxDd) }, { k: "calmar", h: "CAGR / MaxDD", f: (r) => F2(r.calmar) }, { k: "posm", h: "Months up", f: (r) => P(r.posm, 0) }];
const STATS_NOTE = "CAGR is the compound annual growth rate. Volatility is annualised from daily returns. Sharpe and Sortino use returns above the 3-month US Treasury bill. MaxDD is the maximum drawdown, the largest fall from a previous peak. Prices include dividends.";

async function statsScreen(p, sym, args) {
  const per = rPeriod(args);
  const from = rFrom(per);
  const [s, bench, rf] = await Promise.all([adjSeries(sym, from), sym === "SPY.US" ? null : adjSeries("SPY.US", from).catch(() => null), tbill(from)]);
  const st = QA.stats(s, { rf, bench });
  setMeta(p, { title: `${shortSym(sym)} risk and return`, asset: sym, period: `${st.start} to ${st.end}`, unit: "percent, daily total-return prices" });
  const yrs = st.years_.slice().reverse();
  const roll = [1, 3, 5, 10].map((y) => { const r = QA.rolling(s, y).map((x) => x.r).sort((a, b) => a - b); return { y, n: r.length, min: r[0], med: r[Math.floor(r.length / 2)], max: r[r.length - 1], pos: r.length ? r.filter((x) => x > 0).length / r.length : NaN }; }).filter((x) => x.n);
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => `${shortSym(sym)} STATS ${k}`));
  p.body.insertAdjacentHTML("beforeend", `<div class="cols">
    ${box("Return", kv([["Period", `${esc(st.start)} to ${esc(st.end)}`], ["Compound annual growth rate", PC(st.cagr)], ["Total return", PC(st.total, 0)],
      ["Best calendar year", st.bestYear ? `${esc(st.bestYear.key)} ${PC(st.bestYear.r)}` : "—"], ["Worst calendar year", st.worstYear ? `${esc(st.worstYear.key)} ${PC(st.worstYear.r)}` : "—"], ["Months with a gain", P(st.positiveMonths, 0)]]))}
    ${box("Risk", kv([["Volatility, annual", P(st.vol)], ["Maximum drawdown (MaxDD)", PC(st.maxDd)], ["MaxDD from peak to low", `${esc(st.maxDdStart || "—")} → ${esc(st.maxDdTrough || "—")}`],
      ["Longest time below a peak", `${fmt(st.longestDdDays, 0)} days`], ["Below its peak now", PC(st.currentDd)]]))}
    ${box("Risk-adjusted", kv([["Sharpe ratio", F2(st.sharpe)], ["Sortino ratio", F2(st.sortino)], ["CAGR / MaxDD (Calmar)", F2(st.calmar)],
      ["Beta to the S&P 500 (SPY)", F2(st.beta)], ["Correlation with the S&P 500", F2(st.corrBench)], ["Risk-free rate", st.rfUsed ? "3-month T-bill" : "zero (T-bill data missing)"]]))}
    ${box("Rolling returns, a year (CAGR over every window)", `<table><thead><tr><th class="l">Window</th><th>Worst</th><th>Median</th><th>Best</th><th>Share positive</th></tr></thead><tbody>${roll.map((r) => `<tr><td class="l">${r.y} year${r.y > 1 ? "s" : ""}</td><td>${PC(r.min)}</td><td>${PC(r.med)}</td><td>${PC(r.max)}</td><td>${P(r.pos, 0)}</td></tr>`).join("")}</tbody></table>`)}
  </div><div class="muted" style="margin:4px 0">${esc(STATS_NOTE)}</div>`);
  const el = document.createElement("div"); el.className = "chart"; el.style.height = "360px";
  p.body.append(el);
  const c = p.chart(el);
  c.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(s.map((x) => ({ time: x.date, value: x.value })));
  c.priceScale("right").applyOptions({ mode: 1, scaleMargins: { top: 0.05, bottom: 0.38 } });
  const dd = c.addAreaSeries({ priceScaleId: "dd", lineColor: "#ff4d4d", topColor: "rgba(255,77,77,0.05)", bottomColor: "rgba(255,77,77,0.35)", priceFormat: { type: "percent" }, lineWidth: 1 });
  dd.setData(st.drawdownPath.map((x) => ({ time: x.date, value: x.value * 100 })));
  c.priceScale("dd").applyOptions({ scaleMargins: { top: 0.66, bottom: 0 } });
  c.timeScale().fitContent();
  p.body.insertAdjacentHTML("beforeend", `<div class="legend"><span style="color:#ffa028">— price with dividends, log scale</span><span style="color:#ff4d4d">— drawdown, % below the previous peak</span></div><h4 class="amber" style="margin:8px 0 4px;font-weight:400">CALENDAR-YEAR RETURNS</h4>`);
  p.body.append(table(yrs.map((y) => ({ year: y.key + (y.partial ? " (part)" : ""), r: y.r })), [{ k: "year", h: "Year", l: 1 }, { k: "r", h: "Return", f: (r) => PC(r.r) }], { filter: false }));
}

async function corr(p, args) {
  const per = rPeriod(args, "3Y");
  const syms = args.filter((a) => !R_PERIODS.includes(a)).map(normSym).slice(0, 15);
  if (syms.length < 2) throw new Error("Type CORR and 2 to 15 symbols, for example CORR SPY TLT GLD BTC-USD.CC EFA 5Y");
  p.setTitle(`CORR · correlation of daily returns · ${per === "MAX" ? "all common history" : "last " + per}`);
  p.loading();
  const ss = await Promise.all(syms.map((s) => adjSeries(s, rFrom(per)).catch(() => null)));
  const ok = syms.map((s, i) => [s, ss[i]]).filter(([, x]) => x);
  const al = QA.align(ok.map(([, x]) => x));
  const rets = al.map((x) => QA.returns(x).map((y) => y.r));
  const m = rets.map((a) => rets.map((b) => QA.correlation(a, b)));
  setMeta(p, { title: "Correlation of daily returns", asset: ok.map(([s]) => s).join(", "), period: `${al[0][0].date} to ${al[0][al[0].length - 1].date}`, unit: "correlation coefficient, -1 to 1" });
  const color = (v) => { const a = Math.min(1, Math.abs(v)); return v >= 0 ? `rgba(34,211,107,${a * 0.55})` : `rgba(255,77,77,${a * 0.55})`; };
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => `CORR ${syms.map(shortSym).join(" ")} ${k}`));
  p.body.insertAdjacentHTML("beforeend", `<table><thead><tr><th class="l"></th>${ok.map(([s]) => `<th>${esc(shortSym(s))}</th>`).join("")}</tr></thead><tbody>
    ${ok.map(([s], i) => `<tr><td class="l sym cmdrow" data-cmd="${esc(shortSym(s))} STATS">${esc(shortSym(s))}</td>${m[i].map((v, j) => `<td style="background:${i === j ? "transparent" : color(v)}">${i === j ? "1" : v.toFixed(2)}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <div class="muted" style="margin-top:6px">${al[0].length.toLocaleString()} common trading days, ${esc(al[0][0].date)} to ${esc(al[0][al[0].length - 1].date)}. 1 means the two move together, 0 unrelated, −1 opposite. Daily returns of prices with dividends. ${ok.length < syms.length ? "No data for: " + esc(syms.filter((s) => !ok.some(([o]) => o === s)).join(", ")) + "." : ""}</div>`);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
async function seas(p, sym, args) {
  const per = rPeriod(args, "20Y");
  const s = await adjSeries(sym, rFrom(per));
  const se = QA.seasonality(s);
  setMeta(p, { title: `${shortSym(sym)} seasonality`, asset: sym, period: `${s[0].date} to ${s[s.length - 1].date}`, unit: "percent, calendar-month and daily total returns" });
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => `${shortSym(sym)} SEAS ${k}`));
  const maxAbs = Math.max(0.005, ...se.months.map((m) => Math.abs(m.mean || 0)));
  const W = 720, H = 180, bw = W / 12;
  const svg = `<svg viewBox="0 0 ${W} ${H + 20}" style="width:100%;max-height:220px">${se.months.map((m, i) => {
    const h = (Math.abs(m.mean) / maxAbs) * (H / 2 - 10), y = m.mean >= 0 ? H / 2 - h : H / 2;
    return `<rect x="${i * bw + 8}" y="${y}" width="${bw - 16}" height="${h}" fill="${m.mean >= 0 ? "#22d36b" : "#ff4d4d"}"/><text x="${i * bw + bw / 2}" y="${H + 14}" fill="#8a9099" font-size="11" text-anchor="middle">${MONTHS[i]}</text><text x="${i * bw + bw / 2}" y="${m.mean >= 0 ? y - 3 : y + h + 11}" fill="#e8e8e8" font-size="10" text-anchor="middle">${(m.mean * 100).toFixed(1)}%</text>`;
  }).join("")}<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#2a2f36"/></svg>`;
  p.body.insertAdjacentHTML("beforeend", `<div class="muted">Average return in each calendar month, ${esc(s[0].date)} to ${esc(s[s.length - 1].date)}; prices with dividends. Averages over few years are easily driven by one event: check the count and the share of years up.</div>${svg}`);
  p.body.append(table(se.months.map((m, i) => ({ month: MONTHS[i], ...m })), [{ k: "month", h: "Month", l: 1 }, { k: "mean", h: "Average", f: (r) => PC(r.mean, 2) },
    { k: "median", h: "Median", f: (r) => PC(r.median, 2) }, { k: "positive", h: "Years up", f: (r) => P(r.positive, 0) }, { k: "best", h: "Best", f: (r) => PC(r.best) },
    { k: "worst", h: "Worst", f: (r) => PC(r.worst) }, { k: "n", h: "Years", f: (r) => fmt(r.n, 0) }], { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 4px;font-weight:400">DAY OF THE WEEK (DAILY RETURNS)</h4>`);
  p.body.append(table(se.weekdays.map((m, i) => ({ day: WEEKDAYS[i], ...m })).filter((r) => r.n > 0), [{ k: "day", h: "Day", l: 1 }, { k: "mean", h: "Average", f: (r) => PC(r.mean, 3) },
    { k: "positive", h: "Days up", f: (r) => P(r.positive, 0) }, { k: "n", h: "Days", f: (r) => fmt(r.n, 0) }], { filter: false }));
}

function parseRule(args) {
  const i = args.findIndex((a) => ["SMA", "SMAX", "MOM"].includes(a));
  const t = i >= 0 ? args[i] : "SMA";
  const n1 = num(args[i + 1]), n2 = num(args[i + 2]);
  if (t === "SMAX") return { type: t, fast: n1 || 50, slow: n2 || 200, label: `${n1 || 50}-day average above the ${n2 || 200}-day average` };
  if (t === "MOM") return { type: t, n: n1 || 12, label: `${n1 || 12}-month return above zero, checked each month end` };
  return { type: "SMA", n: n1 || 200, label: `price above its ${n1 || 200}-day average` };
}
async function bt(p, args) {
  const sym = normSym(args[0] || "SPY");
  const rule = parseRule(args.slice(1));
  const ci = args.indexOf("COST");
  const cost = ci >= 0 && num(args[ci + 1]) !== null ? Number(args[ci + 1]) : 5;
  const per = rPeriod(args, "MAX");
  const ruleCmd = rule.type === "SMAX" ? `SMAX ${rule.fast} ${rule.slow}` : `${rule.type} ${rule.type === "MOM" ? rule.n : rule.n}`;
  p.setTitle(`BT ${shortSym(sym)} · rule: ${rule.label} · quick check, not a full backtest`);
  p.loading();
  const from = rFrom(per);
  const [s, rf] = await Promise.all([adjSeries(sym, from), tbill(from)]);
  const res = QA.backtest(s, rule, { rf, costBps: cost });
  const warm = rule.type === "SMAX" ? rule.slow : rule.type === "SMA" ? rule.n : Math.ceil(rule.n * 21);
  const start = s[Math.min(warm, s.length - 2)].date; // compare from the first day the rule can act
  const eq = res.equity.filter((x) => x.date >= start), bh = s.filter((x) => x.date >= start);
  const sr = QA.stats(eq, { rf }), sb = QA.stats(bh, { rf });
  setMeta(p, { title: `${shortSym(sym)}: ${rule.label} vs buy and hold`, asset: sym, period: `${sr.start} to ${sr.end}`, unit: "percent; growth of 1 unit" });
  p.body.innerHTML = `<div class="toolbar">${[["SMA 200", "200-day average"], ["SMA 100", "100-day average"], ["SMAX 50 200", "50 / 200 cross"], ["MOM 12", "12-month momentum"], ["MOM 6", "6-month momentum"]]
    .map(([c, t]) => `<button data-r="${c}" class="${c === ruleCmd ? "on" : ""}">${t}</button>`).join("")}<span style="width:10px"></span>${R_PERIODS.map((k) => `<button data-p="${k}" class="${k === per ? "on" : ""}">${k === "MAX" ? "All" : k}</button>`).join("")}</div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    p.run(`BT ${shortSym(sym)} ${b.dataset.r || ruleCmd} ${b.dataset.p || per}${cost !== 5 ? " COST " + cost : ""}`);
  });
  p.body.append(table(statsRows([["Rule", sr], ["Buy and hold", sb]]), STATS_COLS, { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="row muted" style="margin:4px 0"><span>Time in the market ${P(res.timeInMarket, 0)}</span><span>${res.trades} switches</span><span>Cost ${cost} basis points a switch (COST 10 to change)</span>
    <span>Signal at the close, position from the next day; cash earns the 3-month T-bill.</span></div>
    <div class="muted">A quick check on EODHD daily data with simplified costs. It does not replace a full backtest with realistic execution, costs and validation.</div>`);
  const el = document.createElement("div"); el.className = "chart"; el.style.height = "380px";
  p.body.append(el);
  const c = p.chart(el);
  c.priceScale("right").applyOptions({ mode: 1 });
  c.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(eq.map((x) => ({ time: x.date, value: x.value / eq[0].value })));
  c.addLineSeries({ color: "#5ab0ff", lineWidth: 1.5, priceLineVisible: false }).setData(bh.map((x) => ({ time: x.date, value: x.value / bh[0].value })));
  c.timeScale().fitContent();
  p.body.insertAdjacentHTML("beforeend", `<div class="legend"><span style="color:#ffa028">— rule</span><span style="color:#5ab0ff">— buy and hold</span><span class="muted">growth of 1, log scale, from ${esc(start)}</span></div>`);
}

async function port(p, args) {
  // PORT SPY 60 TLT 40 [M|Q|A] [period]
  const freq = ["M", "Q", "A"].find((f) => args.includes(f)) || "M";
  const per = rPeriod(args, "MAX");
  const legs = [];
  for (let i = 0; i < args.length; i++) {
    if (["M", "Q", "A", ...R_PERIODS].includes(args[i]) || num(args[i]) !== null) continue;
    const w = num(args[i + 1]);
    legs.push([normSym(args[i]), w === null ? 1 : w]);
  }
  if (legs.length < 1) throw new Error("Type PORT and symbols with weights, for example PORT SPY 60 TLT 40, then M, Q or A for monthly, quarterly or annual rebalancing.");
  const label = legs.map(([s, w]) => `${shortSym(s)} ${w}`).join(" ");
  p.setTitle(`PORT · ${label} · rebalanced ${{ M: "monthly", Q: "quarterly", A: "yearly" }[freq]}`);
  p.loading();
  const from = rFrom(per);
  const [ss, rf, spy] = await Promise.all([Promise.all(legs.map(([s]) => adjSeries(s, from))), tbill(from), adjSeries("SPY.US", from).catch(() => null)]);
  const res = QA.portfolio(ss, legs.map(([, w]) => w), freq);
  const al = res.aligned;
  const rows = [["Portfolio", QA.stats(res.equity, { rf, bench: spy })], ...legs.map(([s], i) => [shortSym(s), QA.stats(al[i], { rf })])];
  if (spy && !legs.some(([s]) => s === "SPY.US")) rows.push(["S&P 500 (SPY)", QA.stats(spy.filter((x) => x.date >= al[0][0].date), { rf })]);
  setMeta(p, { title: `Portfolio ${label}, rebalanced ${freq}`, asset: legs.map(([s]) => s).join(", "), period: `${al[0][0].date} to ${al[0][al[0].length - 1].date}`, unit: "percent; growth of 1 unit" });
  p.body.innerHTML = `<div class="toolbar">${["M", "Q", "A"].map((f) => `<button data-f="${f}" class="${f === freq ? "on" : ""}">${{ M: "Monthly", Q: "Quarterly", A: "Yearly" }[f]} rebalance</button>`).join("")}<span style="width:10px"></span>${R_PERIODS.map((k) => `<button data-p="${k}" class="${k === per ? "on" : ""}">${k === "MAX" ? "All" : k}</button>`).join("")}</div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) p.run(`PORT ${label} ${b.dataset.f || freq} ${b.dataset.p || per}`); });
  p.body.append(table(statsRows(rows), STATS_COLS, { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin:4px 0">From ${esc(al[0][0].date)}, the first day every holding has prices. Weights reset at each ${{ M: "month", Q: "quarter", A: "year" }[freq]} end and drift in between; no costs or taxes. Beta of the portfolio to the S&P 500: ${F2(rows[0][1].beta)}.</div>`);
  const el = document.createElement("div"); el.className = "chart"; el.style.height = "360px";
  p.body.append(el);
  const c = p.chart(el);
  c.priceScale("right").applyOptions({ mode: 1 });
  const leg = [`<span style="color:#ffa028">— portfolio</span>`];
  c.addLineSeries({ color: "#ffa028", lineWidth: 2.5, priceLineVisible: false }).setData(res.equity.map((x) => ({ time: x.date, value: x.value })));
  al.forEach((x, i) => {
    const col = PALETTE[(i + 1) % PALETTE.length];
    c.addLineSeries({ color: col, lineWidth: 1, priceLineVisible: false }).setData(x.map((y) => ({ time: y.date, value: y.value / x[0].value })));
    leg.push(`<span style="color:${col}">— ${esc(shortSym(legs[i][0]))}</span>`);
  });
  c.timeScale().fitContent();
  p.body.insertAdjacentHTML("beforeend", `<div class="legend">${leg.join("")}<span class="muted">growth of 1, log scale</span></div>`);
}

async function erxFor(sym, from) {
  const [f, s] = await Promise.all([get("fundamentals/" + sym, { filter: "Earnings::History" }), adjSeries(sym, from)]);
  const ev = Object.values(f || {}).filter((e) => e && e.reportDate && num(e.epsActual) !== null)
    .map((e) => ({ sym, reportDate: e.reportDate, timing: e.beforeAfterMarket, quarter: e.date, actual: e.epsActual, estimate: e.epsEstimate, surprise: e.surprisePercent }));
  return { ev, s };
}
async function erxScreen(p, syms, args) {
  const per = rPeriod(args, "10Y");
  const from = rFrom(per);
  p.loading();
  const [bench, ...data] = await Promise.all([adjSeries("SPY.US", from).catch(() => null), ...syms.map((s) => erxFor(s, from).catch(() => null))]);
  let rows = [];
  data.forEach((d) => { if (d) rows = rows.concat(QA.earningsReaction(d.s, d.ev.filter((e) => e.reportDate >= d.s[0].date), bench)); });
  rows.sort((a, b) => (a.reportDate < b.reportDate ? 1 : -1));
  if (!rows.length) throw new Error("No reported earnings with prices for " + syms.join(", "));
  const grp = (f) => { const g = rows.filter(f); const avg = (k) => QA.mean(g.map((r) => r[k]).filter((x) => isFinite(x))); return { n: g.length, react: avg("reaction"), abs: QA.mean(g.map((r) => Math.abs(r.reaction)).filter(isFinite)), up: g.length ? g.filter((r) => r.reaction > 0).length / g.length : NaN, excess: avg("excess"), d20: avg("drift20"), x20: avg("excess20") }; };
  const summary = [["All reports", grp(() => true)], ["Beat the estimate", grp((r) => num(r.surprise) > 0)], ["Missed the estimate", grp((r) => num(r.surprise) < 0)], ["In line or no estimate", grp((r) => !(num(r.surprise) > 0) && !(num(r.surprise) < 0))]];
  setMeta(p, { title: `Price reaction to earnings: ${syms.map(shortSym).join(", ")}`, asset: syms.join(", "), period: `${rows[rows.length - 1].reportDate} to ${rows[0].reportDate}`, unit: "percent price change" });
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => (syms.length === 1 ? `${shortSym(syms[0])} ERX ${k}` : `ERX ${syms.map(shortSym).join(" ")} ${k}`)));
  p.body.append(table(summary.map(([name, g]) => ({ name, ...g })), [{ k: "name", h: "", l: 1 }, { k: "n", h: "Reports", f: (r) => fmt(r.n, 0) },
    { k: "react", h: "Average move", f: (r) => PC(r.react, 2) }, { k: "abs", h: "Average size of move", f: (r) => P(r.abs, 2) }, { k: "up", h: "Share up", f: (r) => P(r.up, 0) },
    { k: "excess", h: "Move vs S&P 500", f: (r) => PC(r.excess, 2) }, { k: "d20", h: "Next 20 days", f: (r) => PC(r.d20, 2) }, { k: "x20", h: "Next 20 days vs S&P 500", f: (r) => PC(r.x20, 2) }], { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin:4px 0">Move: report before the open, previous close to that day's close; after the close, that day's close to the next close; timing unknown, the two days around it. "Next 20 days" runs from the end of the move. Prices with dividends; S&P 500 via SPY.</div>`);
  p.body.append(table(rows, [...(syms.length > 1 ? [{ k: "sym", h: "Code", l: 1, sym: (r) => r.sym, f: (r) => esc(shortSym(r.sym)) }] : []),
    { k: "reportDate", h: "Reported", l: 1 }, { k: "timing", h: "Timing", l: 1, f: (r) => esc(r.timing === "BeforeMarket" ? "before open" : r.timing === "AfterMarket" ? "after close" : "—") },
    { k: "estimate", h: "EPS est.", f: (r) => fmt(r.estimate) }, { k: "actual", h: "EPS", f: (r) => fmt(r.actual) }, { k: "surprise", h: "Surprise", f: (r) => pct(r.surprise, 1) },
    { k: "reaction", h: "Move", f: (r) => PC(r.reaction, 2) }, { k: "excess", h: "vs S&P", f: (r) => PC(r.excess, 2) }, { k: "drift20", h: "Next 20 days", f: (r) => PC(r.drift20, 2) }],
  { onSym: (s) => p.openSym(s, "ERX") }));
}

/* Idea log: saved on the terminal's server; IDEAS lists them. */
function ideaForm(p) {
  const P0 = p.root;
  const old = P0.el.querySelector(".ideaform");
  if (old) { old.remove(); return; }
  const f = document.createElement("div");
  f.className = "ideaform";
  f.innerHTML = `<textarea rows="3" placeholder="Research idea about this screen (${esc(P0.cmd)})…"></textarea><div class="toolbar"><button data-s="1">Save idea</button><button data-c="1">Cancel</button><span class="muted">Saved with the command, so the idea reopens this screen. IDEAS lists all ideas.</span></div>`;
  P0.el.querySelector(".cmdbar").after(f);
  const ta = f.querySelector("textarea");
  ta.focus();
  f.addEventListener("click", async (e) => {
    if (e.target.closest("[data-c]")) { f.remove(); return; }
    if (!e.target.closest("[data-s]")) return;
    const note = ta.value.trim();
    if (!note) { ta.focus(); return; }
    const first = P0.cmd.split(/\s+/)[0];
    const r = await fetch("api/ideas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note, command: P0.cmd, symbol: GLOBAL[first] ? "" : normSym(first) }) });
    f.innerHTML = r.ok ? `<div class="up" style="padding:4px">Idea saved. Type IDEAS to see the list.</div>` : `<div class="err" style="padding:4px">The idea was not saved (${r.status}).</div>`;
    setTimeout(() => f.remove(), 2500);
  });
}
async function ideas(p, args) {
  const status = ["DONE", "DROPPED", "ALL"].includes(args[0]) ? args[0].toLowerCase() : "open";
  p.setTitle(`IDEAS · research ideas saved from the terminal · ${status}`);
  p.loading();
  const r = await fetch("api/ideas?status=" + status);
  const rows = await r.json();
  p.body.innerHTML = `<div class="toolbar">${["OPEN", "DONE", "DROPPED", "ALL"].map((s) => `<button data-v="${s}" class="${s.toLowerCase() === status ? "on" : ""}">${s.toLowerCase()}</button>`).join("")}<span class="muted">Save an idea from any screen with the ✎ button. Click a command to reopen its screen.</span></div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) p.run("IDEAS " + b.dataset.v); });
  const t = table(rows, [{ k: "created_at", h: "Saved (UTC)", l: 1, f: (x) => esc(x.created_at.slice(0, 16).replace("T", " ")) }, { k: "author", h: "By", l: 1 },
    { k: "command", h: "Screen", l: 1, f: (x) => `<span class="cmdlink" data-cmd="${esc(x.command)}">${esc(x.command)}</span>` }, { k: "note", h: "Idea", l: 1, wrap: 1 },
    { k: "status", h: "Status", l: 1, f: (x) => `${esc(x.status)} ${["done", "dropped", "open"].filter((s) => s !== x.status).map((s) => `<button class="ist" data-id="${x.id}" data-s="${s}">${s === "open" ? "reopen" : s}</button>`).join("")}` }]);
  t.addEventListener("click", async (e) => {
    const b = e.target.closest("button.ist"); if (!b) return;
    await fetch(`api/ideas/${b.dataset.id}/status`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: b.dataset.s }) });
    p.run("IDEAS " + status.toUpperCase(), { noHistory: true });
  });
  p.body.append(t);
}

/* Export: tables to a spreadsheet file (CSV), charts to an image, each with source, asset, period and unit. */
function exportPanel(P0) {
  const body = P0.body;
  const meta = { source: "EODHD, via QSL Terminal", title: P0.title.textContent.trim(), asset: P0.cmd, period: "as shown on screen", unit: "as shown on screen", ...(P0.meta || {}) };
  if (body.querySelector(".tradingview-widget-container")) { alert("This screen shows TradingView's own widget, which cannot be exported."); return; }
  const stamp = new Date().toISOString().slice(0, 10);
  const head = [`QSL Terminal export`, `Screen: ${P0.cmd}`, `Title: ${meta.title}`, `Source: ${meta.source}`, `Asset: ${meta.asset}`, `Period: ${meta.period}`, `Unit: ${meta.unit}`, `Exported: ${stamp}`];
  const base = `qsl-${P0.cmd.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${stamp}`;
  const save = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const tables = [...body.querySelectorAll("table")].filter((t) => t.offsetParent);
  let saved = 0;
  if (tables.length) {
    const q = (s) => `"${String(s).replace(/\s+/g, " ").trim().replace(/"/g, '""')}"`;
    const lines = head.map((h) => q(h));
    tables.forEach((t) => { lines.push(""); t.querySelectorAll("tr").forEach((tr) => lines.push([...tr.children].map((c) => q(c.textContent)).join(","))); });
    save(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" }), base + ".csv");
    saved++;
  }
  const charts = P0.charts.filter((c) => { try { return c.chartElement().isConnected; } catch { return false; } });
  if (charts.length) {
    const shots = charts.map((c) => c.takeScreenshot());
    const w = Math.max(...shots.map((s) => s.width)), lineH = 18, foot = 12 + lineH * (head.length - 1);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = shots.reduce((a, s) => a + s.height, 0) + foot;
    const g = cv.getContext("2d");
    g.fillStyle = "#05070a"; g.fillRect(0, 0, cv.width, cv.height);
    let y = 0;
    shots.forEach((s) => { g.drawImage(s, 0, y); y += s.height; });
    g.fillStyle = "#ffa028"; g.font = "13px Menlo, monospace";
    head.slice(1).forEach((h, i) => { g.fillStyle = i === 1 ? "#ffa028" : "#b8b8b8"; g.fillText(h, 10, y + 18 + i * lineH); });
    cv.toBlob((b) => save(b, base + ".png"));
    saved++;
  }
  if (!saved) alert("This screen has no table or chart to export.");
}

/* ---------- strategy-idea tools (version 1.2): SPRD, EVT, ROT, ROLL ---------- */
function stackChart(p, height, opts = {}) {
  const el = document.createElement("div");
  el.className = "chart"; el.style.height = height + "px"; el.style.minHeight = height + "px";
  p.body.append(el);
  return p.chart(el, opts);
}
function legendLine(p, items, note = "") {
  p.body.insertAdjacentHTML("beforeend", `<div class="legend">${items.map(([c, t]) => `<span style="color:${c}">— ${esc(t)}</span>`).join("")}${note ? `<span class="muted">${esc(note)}</span>` : ""}</div>`);
}
const pts = (dates, vals) => dates.map((d, i) => ({ time: d, value: vals[i] })).filter((x) => isFinite(x.value));

async function sprd(p, args) {
  // SPRD A B [period] [WIN n] [ENTRY z] [EXIT z]
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && num(args[i + 1]) !== null ? Number(args[i + 1]) : d; };
  const per = rPeriod(args, "10Y");
  const syms = args.filter((a, i) => !R_PERIODS.includes(a) && !["WIN", "ENTRY", "EXIT", "COST"].includes(a) && !["WIN", "ENTRY", "EXIT", "COST"].includes(args[i - 1])).map(normSym);
  if (syms.length !== 2) throw new Error("Type SPRD and two symbols, for example SPRD SPY QQQ, GLD SLV or KO PEP. Options: a period (5Y), WIN 252, ENTRY 2, EXIT 0.5, COST 5.");
  const [A, B] = syms, win = opt("WIN", 252), entry = opt("ENTRY", 2), exit = opt("EXIT", 0.5), cost = opt("COST", 5);
  p.setTitle(`SPRD ${shortSym(A)} vs ${shortSym(B)} · spread, z-score and a mean-reversion test`);
  p.loading();
  const from = rFrom(per === "MAX" ? "MAX" : `${Number(per.replace("Y", "")) + 1}Y`); // one extra year warms up the rolling window
  const [a, b] = await Promise.all([adjSeries(A, from), adjSeries(B, from)]);
  const sp = QA.spread(a, b, { window: win, entry, exit, costBps: cost });
  const keepFrom = per === "MAX" ? sp.dates[Math.min(win, sp.dates.length - 1)] : rFrom(per);
  const idx = sp.dates.findIndex((d) => d >= keepFrom);
  const cut = (arr) => arr.slice(idx);
  const D = cut(sp.dates);
  const eq = sp.equity.slice(idx).map((x, i, all) => ({ date: x.date, value: x.value / all[0].value }));
  const rs = QA.stats(eq), last = sp.z[sp.z.length - 1];
  const zHist = cut(sp.z).filter(isFinite).sort((x, y) => x - y);
  const pctile = zHist.length ? zHist.filter((x) => x <= last).length / zHist.length : NaN;
  setMeta(p, { title: `${shortSym(A)} / ${shortSym(B)} spread`, asset: `${A}, ${B}`, period: `${D[0]} to ${D[D.length - 1]}`, unit: "ratio, z-score, percent" });
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => `SPRD ${shortSym(A)} ${shortSym(B)} ${k}${win !== 252 ? " WIN " + win : ""}${entry !== 2 ? " ENTRY " + entry : ""}${exit !== 0.5 ? " EXIT " + exit : ""}`));
  p.body.insertAdjacentHTML("beforeend", `<div class="row" style="margin:2px 0 6px">
    <span>Ratio now <b>${fmt(sp.ratio[sp.ratio.length - 1], 4)}</b></span><span>z-score now <b class="${Math.abs(last) >= entry ? "amber" : ""}">${F2(last)}</b> (${P(pctile, 0)} of days lower)</span>
    <span>${esc(shortSym(A))} vs ${esc(shortSym(B))} over the period ${PC((1 + sp.rel[sp.rel.length - 1]) / (1 + sp.rel[idx]) - 1, 1)}</span>
    <span>Beta of ${esc(shortSym(A))} on ${esc(shortSym(B))} ${F2(sp.beta)}</span><span>60-day correlation now ${F2(sp.corr[sp.corr.length - 1])}</span></div>`);
  // 1. ratio and its rolling mean
  const c1 = stackChart(p, 220);
  c1.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(pts(D, cut(sp.ratio)));
  c1.addLineSeries({ color: "#8a9099", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(pts(D, cut(sp.mean).map(Math.exp)));
  c1.timeScale().fitContent();
  legendLine(p, [["#ffa028", `price ratio ${shortSym(A)} ÷ ${shortSym(B)}`], ["#8a9099", `${win}-day average`]]);
  // 2. z-score with entry bands and positions
  const c2 = stackChart(p, 170);
  const zs = c2.addLineSeries({ color: "#5ab0ff", lineWidth: 1.5, priceLineVisible: false });
  zs.setData(pts(D, cut(sp.z)));
  [entry, -entry].forEach((v) => zs.createPriceLine({ price: v, color: "#ff4d4d", lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: v > 0 ? "short spread" : "long spread" }));
  [exit, -exit].forEach((v) => zs.createPriceLine({ price: v, color: "#22d36b", lineWidth: 1, lineStyle: 3, axisLabelVisible: false }));
  const posS = c2.addHistogramSeries({ priceScaleId: "pos", color: "rgba(255,160,40,0.25)", priceLineVisible: false, lastValueVisible: false });
  posS.setData(pts(D, cut(sp.position)).map((x) => ({ ...x, color: x.value > 0 ? "rgba(34,211,107,0.25)" : x.value < 0 ? "rgba(255,77,77,0.25)" : "rgba(0,0,0,0)" })));
  c2.priceScale("pos").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 }, visible: false });
  c2.timeScale().fitContent();
  legendLine(p, [["#5ab0ff", `z-score of log(${shortSym(A)}/${shortSym(B)}) over ${win} days`], ["#ff4d4d", `entry at ±${entry}`], ["#22d36b", `exit at ±${exit}`]], "shading: green long the spread, red short");
  // 3. rule equity and relative total return
  const c3 = stackChart(p, 200);
  c3.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(eq.map((x) => ({ time: x.date, value: x.value })));
  c3.addLineSeries({ color: "#c77dff", lineWidth: 1, priceLineVisible: false }).setData(pts(D, cut(sp.rel).map((x) => (1 + x) / (1 + sp.rel[idx]))));
  c3.timeScale().fitContent();
  legendLine(p, [["#ffa028", "mean-reversion rule, growth of 1"], ["#c77dff", `${shortSym(A)} relative to ${shortSym(B)}, total return, growth of 1`]]);
  p.body.append(table(statsRows([["Mean-reversion rule", rs]]), STATS_COLS, { filter: false }));
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:4px">Rule: short ${esc(shortSym(A))} and buy ${esc(shortSym(B))} in equal amounts when the z-score rises above +${entry}; the reverse below −${entry}; close when it is back inside ±${exit}. Signal at the close, position from the next day, ${cost} basis points per leg per change, no financing or borrowing costs. ${sp.trades} trades; in a position ${P(sp.timeInMarket, 0)} of days. This is a quick backtest on daily data, not a validated result. The beta is fitted on the whole period and is descriptive only; the rule does not use it.</div>`);
}

const EVT_HELP = "Type EVT, a symbol and a condition: DROP pct days, RISE pct days, DD pct, CROSSUP n, CROSSDOWN n, RSI below, RSIUP above, or WHEN symbol ABOVE|BELOW level. Examples: EVT SPY DROP 5 10, EVT SPY DD 20, EVT SPY CROSSUP 200, EVT SPY RSI 30, EVT SPY WHEN VIX.INDX ABOVE 30.";
async function evt(p, args) {
  const sym = normSym(args[0] || "");
  const kind = args[1];
  const per = rPeriod(args, "MAX");
  if (!args[0] || !kind) throw new Error(EVT_HELP);
  p.setTitle(`EVT ${shortSym(sym)} · what happened after the condition`);
  p.loading();
  const from = rFrom(per);
  const s = await adjSeries(sym, from);
  const o = kind === "WHEN" && args[2] ? await adjSeries(normSym(args[2]), from) : null;
  const { ev, label } = evtEvents(sym, s, args, o);
  const res = QA.eventStudy(s, ev, [1, 5, 20, 60, 120, 250], 20);
  setMeta(p, { title: `${shortSym(sym)} after: ${label}`, asset: sym, period: `${s[0].date} to ${s[s.length - 1].date}`, unit: "percent forward return" });
  return evtDraw(p, args, per, sym, s, label, res);
}
/* The events of an EVT condition on series s (args as typed after EVT; o: the other series for WHEN). GRID uses it too. */
function evtEvents(sym, s, args, o) {
  const kind = args[1];
  let ev, label;
  const n1 = num(args[2]), n2 = num(args[3]);
  if (kind === "DROP") { ev = QA.conditions.drop(s, n2 || 5, n1 || 5); label = `${shortSym(sym)} fell ${n1 || 5}% or more within ${n2 || 5} trading days`; }
  else if (kind === "RISE") { ev = QA.conditions.rise(s, n2 || 5, n1 || 5); label = `${shortSym(sym)} rose ${n1 || 5}% or more within ${n2 || 5} trading days`; }
  else if (kind === "DD") { ev = QA.conditions.drawdown(s, n1 || 20); label = `${shortSym(sym)} first closed ${n1 || 20}% or more below its previous peak`; }
  else if (kind === "CROSSUP") { ev = QA.conditions.crossAbove(s, n1 || 200); label = `${shortSym(sym)} closed above its ${n1 || 200}-day average after closing below it`; }
  else if (kind === "CROSSDOWN") { ev = QA.conditions.crossBelow(s, n1 || 200); label = `${shortSym(sym)} closed below its ${n1 || 200}-day average after closing above it`; }
  else if (kind === "RSI") { ev = QA.conditions.rsiBelow(s, n1 || 30); label = `${shortSym(sym)}'s 14-day RSI fell below ${n1 || 30}`; }
  else if (kind === "RSIUP") { ev = QA.conditions.rsiAbove(s, n1 || 70); label = `${shortSym(sym)}'s 14-day RSI rose above ${n1 || 70}`; }
  else if (kind === "WHEN") {
    const other = normSym(args[2] || ""), dir = args[3], lvl = num(args[4]);
    if (!args[2] || !["ABOVE", "BELOW"].includes(dir) || lvl === null || !o) throw new Error(EVT_HELP);
    ev = dir === "ABOVE" ? QA.conditions.otherAbove(s, o, lvl) : QA.conditions.otherBelow(s, o, lvl);
    label = `${shortSym(other)} closed ${dir === "ABOVE" ? "above" : "below"} ${lvl} after closing ${dir === "ABOVE" ? "at or below" : "at or above"} it`;
  } else throw new Error(EVT_HELP);
  return { ev, label };
}
function evtDraw(p, args, per, sym, s, label, res) {
  p.body.innerHTML = "";
  p.body.append(perBar(p, per, (k) => `EVT ${args.filter((a) => !R_PERIODS.includes(a)).join(" ")} ${k}`));
  p.body.insertAdjacentHTML("beforeend", `<div class="row" style="margin:2px 0 6px"><span class="amber">Condition: ${esc(label)}.</span><span>${res.events.length} episodes, ${esc(s[0].date)} to ${esc(s[s.length - 1].date)}</span><span class="muted">A new episode needs 20 trading days since the last one.</span></div>`);
  if (!res.events.length) { p.body.insertAdjacentHTML("beforeend", `<div class="muted">The condition never occurred in this period.</div>`); return; }
  const rows = res.table.map((t) => ({ h: t.h, en: t.event.n, em: t.event.mean, emed: t.event.median, ep: t.event.positive, ew: t.event.worst, eb: t.event.best, bm: t.base.mean, bp: t.base.positive, diff: t.event.mean - t.base.mean }));
  p.body.append(table(rows, [{ k: "h", h: "Days after", l: 1, f: (r) => `${r.h} day${r.h > 1 ? "s" : ""}` }, { k: "en", h: "Episodes", f: (r) => fmt(r.en, 0) },
    { k: "em", h: "Average", f: (r) => PC(r.em, 2) }, { k: "emed", h: "Median", f: (r) => PC(r.emed, 2) }, { k: "ep", h: "Share up", f: (r) => P(r.ep, 0) },
    { k: "ew", h: "Worst", f: (r) => PC(r.ew) }, { k: "eb", h: "Best", f: (r) => PC(r.eb) }, { k: "bm", h: "All days: average", f: (r) => PC(r.bm, 2) },
    { k: "bp", h: "All days: share up", f: (r) => P(r.bp, 0) }, { k: "diff", h: "Difference in average", f: (r) => PC(r.diff, 2) }], { filter: false }));
  // price chart with the episodes marked
  const c = stackChart(p, 300);
  c.priceScale("right").applyOptions({ mode: 1 });
  const ps = c.addLineSeries({ color: "#b8b8b8", lineWidth: 1.5, priceLineVisible: false });
  ps.setData(s.map((x) => ({ time: x.date, value: x.value })));
  ps.setMarkers(res.events.map((i) => ({ time: s[i].date, position: "belowBar", color: "#ffa028", shape: "arrowUp", size: 0.6 })));
  c.timeScale().fitContent();
  legendLine(p, [["#b8b8b8", `${shortSym(sym)}, prices with dividends, log scale`], ["#ffa028", "episodes"]]);
  // distribution of 20-day forward returns: episodes against all days
  const t20 = res.table.find((t) => t.h === 20), all20 = [];
  for (let i = 0; i + 20 < s.length; i++) all20.push(s[i + 20].value / s[i].value - 1);
  const lo = -0.25, hi = 0.25, nb = 20, bw = (hi - lo) / nb;
  const hist = (arr) => { const h = new Array(nb).fill(0); arr.forEach((x) => { const k = Math.min(nb - 1, Math.max(0, Math.floor((x - lo) / bw))); h[k]++; }); return h.map((c) => c / Math.max(1, arr.length)); };
  const he = hist(t20.values), hb = hist(all20), mx = Math.max(...he, ...hb, 0.01);
  const W = 760, H = 150, cw = W / nb;
  const bars = he.map((v, k) => `<rect x="${k * cw + 2}" y="${H - (v / mx) * H}" width="${cw / 2 - 2}" height="${(v / mx) * H}" fill="#ffa028"/><rect x="${k * cw + cw / 2}" y="${H - (hb[k] / mx) * H}" width="${cw / 2 - 2}" height="${(hb[k] / mx) * H}" fill="#3a5a7a"/>`).join("");
  const ticks = [-0.25, -0.15, -0.05, 0.05, 0.15, 0.25].map((x) => `<text x="${((x - lo) / (hi - lo)) * W}" y="${H + 14}" fill="#8a9099" font-size="10" text-anchor="middle">${(x * 100).toFixed(0)}%</text>`).join("");
  p.body.insertAdjacentHTML("beforeend", `<h4 class="amber" style="margin:8px 0 4px;font-weight:400">RETURN OVER THE NEXT 20 TRADING DAYS: EPISODES (ORANGE) AGAINST ALL DAYS (BLUE), SHARE OF CASES</h4>
    <svg viewBox="0 0 ${W} ${H + 18}" style="width:100%;max-height:190px">${bars}<line x1="${W / 2}" x2="${W / 2}" y1="0" y2="${H}" stroke="#2a2f36"/>${ticks}</svg>
    <div class="muted">Returns beyond ±25% are counted in the end bars. Few episodes make averages fragile: check the count and the share up before drawing a conclusion.</div>`);
}

async function rot(p, args) {
  // ROT sym sym ... [LB months] [TOP n] [ABS] [COST bps] [period]
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && num(args[i + 1]) !== null ? Number(args[i + 1]) : d; };
  const lb = opt("LB", 12), topN = opt("TOP", 1), abs = args.includes("ABS"), cost = opt("COST", 0);
  const per = rPeriod(args, "MAX");
  const syms = args.filter((a, i) => !R_PERIODS.includes(a) && !["LB", "TOP", "ABS", "COST"].includes(a) && !["LB", "TOP", "COST"].includes(args[i - 1])).map(normSym).slice(0, 12);
  if (syms.length < 2) throw new Error("Type ROT and 2 to 12 symbols, for example ROT SPY EFA EEM TLT GLD. Options: LB 12 (months to rank on), TOP 1 (how many to hold), ABS (hold cash when a pick's return is below the T-bill's), a period.");
  p.setTitle(`ROT · momentum rotation: hold the top ${topN} by ${lb}-month return, monthly${abs ? ", with an absolute filter" : ""}`);
  p.loading();
  const from = rFrom(per);
  const [ss, rf] = await Promise.all([Promise.all(syms.map((s) => adjSeries(s, from))), tbill(from)]);
  const names = syms.map(shortSym);
  const res = QA.rotation(ss, names, { lookback: lb, top: topN, absolute: abs, rf, costBps: cost });
  if (res.equity.length < 3) throw new Error("Not enough common history for these symbols and this lookback.");
  const sr = QA.stats(res.equity, { rf }), sb = QA.stats(res.benchmark, { rf });
  setMeta(p, { title: `Momentum rotation over ${names.join(", ")}`, asset: syms.join(", "), period: `${res.equity[0].date} to ${res.equity[res.equity.length - 1].date}`, unit: "percent; growth of 1" });
  const base = `ROT ${names.join(" ")}`;
  p.body.innerHTML = `<div class="toolbar">Rank on ${[1, 3, 6, 12].map((m) => `<button data-c="LB ${m}" class="${m === lb ? "on" : ""}">${m} month${m > 1 ? "s" : ""}</button>`).join("")}
    <span style="width:8px"></span>Hold ${[1, 2, 3].filter((n) => n < syms.length).map((n) => `<button data-c="TOP ${n}" class="${n === topN ? "on" : ""}">top ${n}</button>`).join("")}
    <span style="width:8px"></span><button data-c="ABS" class="${abs ? "on" : ""}">absolute filter</button></div>`;
  p.body.querySelector(".toolbar").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-c]"); if (!b) return;
    const c = b.dataset.c;
    const nlb = c.startsWith("LB") ? c : `LB ${lb}`, ntop = c.startsWith("TOP") ? c : `TOP ${topN}`, nabs = c === "ABS" ? !abs : abs;
    p.run(`${base} ${nlb} ${ntop}${nabs ? " ABS" : ""}${cost ? " COST " + cost : ""} ${per}`);
  });
  p.body.append(table(statsRows([["Rotation", sr], ["Equal weight in all", sb]]), STATS_COLS, { filter: false }));
  const c = stackChart(p, 300);
  c.priceScale("right").applyOptions({ mode: 1 });
  c.addLineSeries({ color: "#ffa028", lineWidth: 2, priceLineVisible: false }).setData(res.equity.map((x) => ({ time: x.date, value: x.value })));
  c.addLineSeries({ color: "#5ab0ff", lineWidth: 1.5, priceLineVisible: false }).setData(res.benchmark.map((x) => ({ time: x.date, value: x.value })));
  c.timeScale().fitContent();
  legendLine(p, [["#ffa028", "rotation"], ["#5ab0ff", "equal weight in all, rebalanced monthly"]], `growth of 1, log scale, from ${res.start}`);
  const lastPick = res.picks[res.picks.length - 1];
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin:4px 0">Each month end ranks the assets on their return since the month end ${lb} month${lb > 1 ? "s" : ""} earlier (prices with dividends) and holds the top ${topN} in equal weight for the next month. ${cost ? `Each change of holdings costs ${cost} basis points per unit of weight traded; no taxes.` : "No costs or taxes (COST 5 adds 5 basis points per unit of weight traded)."} A quick backtest on daily data, not a validated result. Holding now: <b class="amber">${esc(lastPick.held)}</b> (decided ${esc(lastPick.date)}).</div>
    <h4 class="amber" style="margin:8px 0 4px;font-weight:400">RANKING AT EACH MONTH END, LAST 24 MONTHS (${lb}-MONTH RETURN)</h4>`);
  const recent = res.picks.slice(-24).reverse();
  const color = (x) => `rgba(${x >= 0 ? "34,211,107" : "255,77,77"},${Math.min(0.6, Math.abs(x) * 1.5)})`;
  p.body.insertAdjacentHTML("beforeend", `<table><thead><tr><th class="l">Month end</th><th class="l">Held next month</th>${names.map((n) => `<th>${esc(n)}</th>`).join("")}</tr></thead><tbody>
    ${recent.map((r) => `<tr><td class="l">${esc(r.date)}</td><td class="l amber">${esc(r.held)}</td>${r.returns.map((x) => `<td style="background:${color(x)}">${(x * 100).toFixed(1)}%</td>`).join("")}</tr>`).join("")}</tbody></table>`);
}

async function roll(p, sym, args) {
  const per = rPeriod(args, "20Y");
  // The window is written W3M, W6M, W1Y or W3Y, so it cannot be confused with the period (1Y, 3Y, 5Y ...).
  const w = { W3M: 63, W6M: 126, W1Y: 252, W3Y: 756 }[args.find((a) => /^W(3M|6M|1Y|3Y)$/.test(a))] || 252;
  const from = rFrom(per === "MAX" ? "MAX" : `${Number(per.replace("Y", "")) + Math.ceil(w / 252)}Y`);
  const [s, bench, rf] = await Promise.all([adjSeries(sym, from), sym === "SPY.US" ? null : adjSeries("SPY.US", from).catch(() => null), tbill(from)]);
  const rs = QA.rollingStats(s, w, { rf, bench }).filter((r) => per === "MAX" || r.date >= rFrom(per));
  if (!rs.length) throw new Error("Not enough history for this window.");
  setMeta(p, { title: `${shortSym(sym)} rolling ${w}-day statistics`, asset: sym, period: `${rs[0].date} to ${rs[rs.length - 1].date}`, unit: "percent, ratio" });
  p.body.innerHTML = "";
  const wName = { 63: "W3M", 126: "W6M", 252: "W1Y", 756: "W3Y" }[w];
  const bar = perBar(p, per, (k) => `${shortSym(sym)} ROLL ${k} ${wName}`);
  bar.insertAdjacentHTML("beforeend", `<span style="width:10px"></span>${[["W3M", 63, "3-month"], ["W6M", 126, "6-month"], ["W1Y", 252, "1-year"], ["W3Y", 756, "3-year"]].map(([k, n, t]) => `<button data-w="${k}" class="${n === w ? "on" : ""}">${t} window</button>`).join("")}`);
  bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-w]"); if (b) p.run(`${shortSym(sym)} ROLL ${per} ${b.dataset.w}`); });
  p.body.append(bar);
  const panels4 = [["ret", "Return, annualised", "#ffa028", (x) => x * 100, "%"], ["vol", "Volatility, annualised", "#ff4d4d", (x) => x * 100, "%"],
    ["sharpe", "Sharpe ratio (over the 3-month T-bill)", "#22d36b", (x) => x, ""], ["beta", "Beta to the S&P 500 (SPY)", "#5ab0ff", (x) => x, ""]];
  for (const [k, t, col, f] of panels4) {
    if (k === "beta" && !bench) continue;
    const now = rs[rs.length - 1][k];
    p.body.insertAdjacentHTML("beforeend", `<div class="legend"><span style="color:${col}">— ${esc(t)}, ${w}-day window</span><span>now ${k === "ret" || k === "vol" ? P(now) : F2(now)}</span></div>`);
    const c = stackChart(p, 130);
    const ser = c.addLineSeries({ color: col, lineWidth: 1.5, priceLineVisible: false });
    ser.setData(rs.filter((r) => isFinite(r[k])).map((r) => ({ time: r.date, value: f(r[k]) })));
    if (k !== "vol") ser.createPriceLine({ price: k === "beta" ? 1 : 0, color: "#3a3f47", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    c.timeScale().fitContent();
  }
  p.body.insertAdjacentHTML("beforeend", `<div class="muted" style="margin-top:4px">Each point uses the ${w} trading days that end on that date. Prices with dividends. Rolling figures show how a market's behaviour changes over time; a single full-period figure hides that.</div>`);
}

/* ---------- shell: layout, focus, watchlist, clock ---------- */
const panels = [];
let focused = 0;
function focusPanel(i, moveCaret = true) {
  focused = i;
  panels.forEach((p, j) => p.el.classList.toggle("focus", j === i));
  document.querySelectorAll("#pswitch button").forEach((b) => b.classList.toggle("on", Number(b.dataset.p) === i));
  if (moveCaret) { panels[i].input.focus(); panels[i].input.select(); }
}
function setLayout(n) {
  n = ["1", "2", "4"].includes(String(n)) ? String(n) : "4";
  $("#grid").className = "layout-" + n;
  localStorage.setItem(LS.layout, n);
  document.querySelectorAll("[data-layout]").forEach((b) => b.classList.toggle("on", b.dataset.layout === n));
  panels.forEach((p) => p.el.classList.remove("maxed"));
  $("#grid").classList.remove("maxed");
  if (focused >= Number(n)) focusPanel(0);
}
/* Enlarge one panel to the whole grid, or restore the layout. Charts resize themselves (autoSize). */
function toggleMax(i) {
  const grid = $("#grid");
  const already = panels[i].el.classList.contains("maxed");
  panels.forEach((p) => p.el.classList.remove("maxed"));
  grid.classList.toggle("maxed", !already);
  if (!already) panels[i].el.classList.add("maxed");
  focusPanel(i);
}
/* Browser full screen for the whole terminal; Safari still uses the webkit-prefixed calls. */
function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement; }
function toggleFullscreen() {
  const el = document.documentElement;
  if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
}
let CLICK_EVENT = null;
/* F1: the help page of the function in the selected panel's command line (or of its current screen). */
function helpForFocused() {
  const P = panels[focused];
  const hint = P.hints.hidden ? null : (P.hintItems[P.hintSel] || {}).def; // a function code being typed, as the hints read it
  const d = QF.defFor(P.input.value) || hint || QF.defFor(P.cmd);
  P.run(d ? `HELP ${d.code}` : "HELP");
}
function savePanels() { localStorage.setItem(LS.panels, JSON.stringify(panels.map((p) => p.cmd))); }
// The watchlist is kept on the server per user (so it follows the user between browsers), with this browser's copy as
// a fallback when the server cannot be reached.
let WL_CACHE = null;
function loadWL() {
  if (WL_CACHE) return WL_CACHE;
  try { return JSON.parse(localStorage.getItem(LS.wl)) || DEFAULT_WL; } catch { return DEFAULT_WL; }
}
async function syncWatchlist() {
  try {
    const r = await fetch("api/settings/watchlist");
    const d = await r.json();
    if (Array.isArray(d.value)) WL_CACHE = d.value;
    else { WL_CACHE = loadWL(); await saveWL(WL_CACHE); } // first visit: move this browser's list to the server
  } catch { /* the local list stays */ }
}
async function saveWL(wl) {
  WL_CACHE = wl;
  localStorage.setItem(LS.wl, JSON.stringify(wl));
  try { await fetch("api/settings/watchlist", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: wl }) }); } catch { /* kept locally */ }
}
function editWatchlist(args) {
  let wl = loadWL();
  const [op, ...syms] = args;
  if (op === "ADD") wl = [...new Set([...wl, ...syms])];
  else if (op === "DEL") wl = wl.filter((s) => !syms.includes(s));
  else if (op === "RESET") wl = DEFAULT_WL;
  saveWL(wl).then(drawStrip);
}
async function drawStrip() {
  const wl = loadWL().map(normSym);
  if (!wl.length) { $("#strip").innerHTML = ""; return; }
  try {
    const qs = await get("real-time/" + wl[0], { s: wl.slice(1).join(",") });
    const list = await fixDayChange(Array.isArray(qs) ? qs : [qs]);
    $("#strip").innerHTML = list.map((q) => `<span class="q" data-sym="${esc(q.code)}"><b>${esc(shortSym(q.code).replace(/\.(INDX|FOREX|CC)$/, ""))}</b>${fmt(q.close, num(q.close) !== null && q.close < 10 ? 4 : 2)} ${pct(q.change_p)}</span>`).join("");
  } catch { /* the strip keeps its last values */ }
}
async function drawUsage() {
  try {
    const r = await fetch("api/usage");
    const u = await r.json();
    $("#usage").textContent = u.dailyRateLimit ? `API ${Number(u.apiRequests).toLocaleString()} / ${Number(u.dailyRateLimit).toLocaleString()}` : "";
    if (u.terminalLimit) $("#usage").title = `This terminal: about ${Number(u.terminalEstimate).toLocaleString()} of its ${Number(u.terminalLimit).toLocaleString()} daily calls used (UTC day)`;
  } catch { /* optional */ }
}
function tick() {
  const n = new Date();
  const ny = n.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour12: false, hour: "2-digit", minute: "2-digit" });
  const ldn = n.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour12: false, hour: "2-digit", minute: "2-digit" });
  const loc = n.toLocaleTimeString("en-GB", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("#clock").textContent = `NY ${ny} · LDN ${ldn} · ${loc}`;
}

async function init() {
  // Plug-ins registered themselves in window.TERMINAL_PLUGINS (loaded before this file); each gets the command tables.
  (window.TERMINAL_PLUGINS || []).forEach((plug) => {
    try { plug({ SECURITY, GLOBAL, SEC_FUNCS, PLUGIN_HOOKS, addHeaderLink, define: QF.define, QF }); } catch (e) { console.error("plug-in failed", e); }
  });
  QF.fillMissing(SECURITY, GLOBAL); // a plug-in command without a definition still gets a finder entry and a HELP line
  await syncWatchlist();
  const grid = $("#grid");
  for (let i = 0; i < 4; i++) panels.push(new Panel(i, grid));
  let saved;
  try { saved = JSON.parse(localStorage.getItem(LS.panels)); } catch { saved = null; }
  // Version 1.5.1 puts IMOV in the second home panel, in place of MOVERS, and futures back in the third. A browser that
  // still remembers the old home panels moves once; a panel chosen by hand later is kept.
  if (Array.isArray(saved) && saved.length === 4 && !localStorage.getItem("qslterm.home151")) {
    if (saved[1] === "MOVERS") saved[1] = "IMOV";
    if (saved[2] === "IMOV") saved[2] = "FUT";
    localStorage.setItem(LS.panels, JSON.stringify(saved));
  }
  localStorage.setItem("qslterm.home151", "1");
  const cmds = Array.isArray(saved) && saved.length === 4 ? saved.map((c, i) => c || DEFAULT_PANELS[i]) : DEFAULT_PANELS;
  setLayout(localStorage.getItem(LS.layout) || "4");
  panels.forEach((p, i) => p.run(cmds[i], { noHistory: false }));
  focusPanel(0);
  document.querySelectorAll("[data-layout]").forEach((b) => b.addEventListener("click", () => setLayout(b.dataset.layout)));
  $("#strip").addEventListener("click", (e) => { const q = e.target.closest("[data-sym]"); if (q) panels[focused].openSym(q.dataset.sym, "GP"); });
  // HELP lines and DATA commands run in the panel that holds them; a command ending in a space waits for its argument.
  $("#grid").addEventListener("click", (e) => {
    const el = e.target.closest("[data-cmd]");
    if (!el) return;
    const pi = [...document.querySelectorAll(".panel")].indexOf(el.closest(".panel"));
    const P = panels[pi >= 0 ? pi : focused];
    const cmd = el.dataset.cmd;
    if (cmd.endsWith(" ")) { P.input.value = cmd; P.input.focus(); return; }
    // The symbol cell of a clickable row (MOVERS, DAY, CORR) opens the symbol menu; the rest of the row runs as before.
    const cell = e.target.closest("td.sym");
    const r = cell && el.contains(cell) ? QF.parse(cmd) : null;
    if (r && r.def.kind === "security") {
      if (e.ctrlKey || e.metaKey) runIn(P, cmd, e); else showSymMenu(P, r.v.sym, r.def.code, e);
      return;
    }
    P.run(cmd);
  });
  $("#pswitch").addEventListener("click", (e) => { const b = e.target.closest("button[data-p]"); if (b) focusPanel(Number(b.dataset.p)); });
  $("#fs").addEventListener("click", toggleFullscreen);
  $("#finderbtn").addEventListener("click", () => openFinder(panels[focused]));
  $("#f1btn").addEventListener("click", () => helpForFocused());
  // The symbol menu needs the click that asked for it (position, Ctrl key); screens call openSym from their own handlers.
  document.addEventListener("click", (e) => { CLICK_EVENT = e; setTimeout(() => { if (CLICK_EVENT === e) CLICK_EVENT = null; }, 0); }, true);
  document.addEventListener("mousedown", (e) => { if (!e.target.closest("#symmenu")) symMenuClose(); });
  // On a Mac, Ctrl and click arrives as a right click: pass it on as a Ctrl click to the aids that open the next panel.
  document.addEventListener("contextmenu", (e) => {
    const t = e.ctrlKey && e.target.closest(".pnext button, #symmenu .mi, #grid [data-sym], #grid td.sym, #finder .fi");
    if (!t) return;
    e.preventDefault();
    t.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true, clientX: e.clientX, clientY: e.clientY }));
  });
  $("#grid").addEventListener("scroll", symMenuClose, true);
  $("#grid").addEventListener("click", (e) => {
    const s = e.target.closest(".symlink[data-sym]");
    if (!s) return;
    const pi = [...document.querySelectorAll(".panel")].indexOf(s.closest(".panel"));
    if (pi >= 0) panels[pi].openSym(s.dataset.sym, s.dataset.f || "GP");
  });
  $("#brand").addEventListener("click", goHome);
  const fsSync = () => $("#fs").classList.toggle("on", !!fsElement());
  document.addEventListener("fullscreenchange", fsSync);
  document.addEventListener("webkitfullscreenchange", fsSync);
  if (!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) $("#fs").style.display = "none";
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); if (FINDER && !FINDER.hidden) closeFinder(); else openFinder(panels[focused]); return; }
    if (e.key === "F1") { e.preventDefault(); helpForFocused(); return; }
    if (e.key === "Escape" && $("#symmenu")) { symMenuClose(); return; }
    if (FINDER && !FINDER.hidden) return; // the finder has the keyboard while it is open
    if (e.ctrlKey && ["1", "2", "3", "4"].includes(e.key)) { e.preventDefault(); focusPanel(Number(e.key) - 1); }
    else if (e.ctrlKey && (e.key === "f" || e.key === "F")) { e.preventDefault(); toggleFullscreen(); }
    else if (e.ctrlKey && (e.key === "m" || e.key === "M")) { e.preventDefault(); toggleMax(focused); }
    else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      panels[focused].input.value = ""; panels[focused].input.focus();
    }
  });
  drawStrip(); setInterval(() => { if (!document.hidden) drawStrip(); }, 30000);
  drawUsage(); setInterval(drawUsage, 300000);
  tick(); setInterval(tick, 1000);
}
init();
