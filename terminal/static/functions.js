/* QSL Terminal: one definition per function (version 1.3).

Each definition gives a function's name, group, search words, fields and next steps. The function finder, the typing
hints, the settings strip, the next-step buttons and the HELP pages are all built from these definitions, and the
command parser below reads field order and defaults from them. The screens themselves still read their own arguments,
so a command typed by hand runs exactly as before; parse() followed by build() writes a command that runs the same way.

A field is { key, type, label, help, def, choices, kw, flag, loose, at, show, min, max, step, resets, emit }:
  type    symbol (one symbol), symbols (a list), legs (symbol and weight pairs), choice, number, flag (a word that is
          present or not), code (one short code typed or picked from options), text (the rest of the line, case kept)
  def     the default the screen uses, or a function of the other values
  kw      a keyword written before the value, as in WIN 252; flag is the word itself, as in ABS
  loose   a choice found anywhere in the line, as periods are; at: "end" only as the last word
  show    a function of the values: the field exists only when it returns true
Plug-ins add a definition with QF.define({ code, kind, name, ... }); see docs/plugins.md. */
(function (root) {
  "use strict";
  const GROUPS = ["Company", "Charts and statistics", "News and ownership", "Strategy research", "Markets",
    "Rates, credit and economy", "Calendars", "Reference and workspace"];

  const list = (...vals) => vals.map((x) => (Array.isArray(x) ? x : [x, x]));
  const CHART_PER = list("1M", "3M", "6M", "YTD", "1Y", "2Y", "5Y", "10Y", "MAX");
  const R_PER = list("1Y", "3Y", "5Y", "10Y", "20Y", "MAX");
  // Lists and tables that live in terminal.js (declared later, in the page's global scope) are read when needed.
  const g = (name) => { try { return Function(`return typeof ${name} !== "undefined" ? ${name} : null`)(); } catch { return null; } };
  const lazy = (name, fn) => () => { const v = g(name); return v ? fn(v) : []; };

  const per = (def, choices = R_PER, extra = {}) => ({ key: "per", type: "choice", label: "Period", help: "how far back the data goes", def, choices, loose: true, emit: "always", ...extra });
  const chartPer = (def) => per(def, CHART_PER);

  const SEC = (code, short, name, group, words, fields = [], next = [], extra = {}) => ({ code, kind: "security", short, name, group, words, fields, next, ...extra });
  const GLB = (code, short, name, group, words, fields = [], next = [], extra = {}) => ({ code, kind: "global", short, name, group, words, fields, next, ...extra });
  const syms = (max, min = 1, extra = {}) => ({ key: "syms", type: "symbols", label: "Symbols", help: `up to ${max} symbols`, max, min, ...extra });

  const EVT_N1 = { DROP: [5, "Fall, %"], RISE: [5, "Rise, %"], DD: [20, "Below peak, %"], CROSSUP: [200, "Average, days"], CROSSDOWN: [200, "Average, days"], RSI: [30, "RSI below"], RSIUP: [70, "RSI above"] };

  const DEFS = [
    /* ---- Company ---- */
    SEC("DES", "Company profile", "Description and key figures", "Company", "profile overview description valuation key figures analyst ratings identifiers logo etf fund",
      [], [{ code: "GP", label: "Chart" }, { code: "FA", label: "Financials" }, { code: "RV", label: "Peers" }, { code: "CN", label: "News" }]),
    SEC("QR", "Extended quote", "Extended US quote: bid, ask, sizes", "Company", "quote bid ask size last price real time",
      [], ["GIP", "DES", "LIVE"]),
    SEC("FA", "Financial statements", "Financial statements", "Company", "income statement balance sheet cash flow annual quarterly revenue earnings fundamentals accounts",
      [{ key: "stmt", type: "choice", label: "Statement", help: "income statement, balance sheet or cash flow", def: "IS", choices: [["IS", "Income"], ["BS", "Balance sheet"], ["CF", "Cash flow"]] },
        { key: "freq", type: "choice", label: "Periods", help: "annual or quarterly figures", def: "A", choices: [["A", "Annual"], ["Q", "Quarterly"]] }],
      [{ code: "EE", label: "Estimates" }, { code: "ERX", label: "Earnings reaction" }]),
    SEC("EE", "Earnings and estimates", "Earnings: reported and estimated", "Company", "earnings per share eps estimates surprise beat miss trend",
      [], [{ code: "ERX", label: "Earnings reaction" }, { code: "FA", label: "Financials" }]),
    SEC("DVD", "Dividends and splits", "Dividends and splits", "Company", "dividend yield payout split income distribution",
      [], [{ code: "STATS", label: "Return and risk" }, { code: "DES", label: "Profile" }]),
    SEC("HMC", "Market value history", "Historical market value", "Company", "market capitalisation market cap value history size",
      [], [{ code: "DES", label: "Profile" }, { code: "FA", label: "Financials" }]),
    SEC("SEC", "SEC filings", "SEC filings", "Company", "filings 10-k 10-q 8-k annual report quarterly report edgar regulator",
      [{ key: "form", type: "choice", label: "Form", help: "10-K annual, 10-Q quarterly or 8-K current report", def: "10Q", choices: [["10K", "10-K"], ["10Q", "10-Q"], ["8K", "8-K"]] }],
      [{ code: "FA", label: "Financials" }, { code: "DES", label: "Profile" }]),
    SEC("MEMB", "Index members", "Index members and weights", "Company", "index constituents members weights components holdings",
      [], [{ code: "GP", label: "Chart" }, { code: "STATS", label: "Return and risk" }], { example: "GSPC.INDX MEMB" }),
    GLB("RV", "Compare with peers", "Up to 12 stocks side by side on 17 figures with the group median", "Company", "relative value peers comparison valuation multiples competitors industry",
      [syms(12), { key: "hist", type: "choice", label: "History", help: "the figure charted below the table", loose: true,
        def: () => (choicesOf({ choices: rvHist }, {})[0] || [""])[0], choices: () => rvHist() }],
      [{ code: "COMP", label: "Total returns" }, { code: "CORR", label: "Correlation" }], { example: "RV NVDA AMD AVGO" }),

    /* ---- Charts and statistics ---- */
    SEC("GP", "Price chart", "Price chart, daily", "Charts and statistics", "chart candles candlestick price moving average volume graph",
      [{ ...chartPer("1Y"), loose: false }], [{ code: "STATS", label: "Return and risk" }, { code: "TECH", label: "Indicators" }, { code: "BT", label: "Test a rule" }]),
    SEC("GIP", "Intraday chart", "Intraday chart", "Charts and statistics", "intraday minute hourly bars today session live chart",
      [{ key: "iv", type: "choice", label: "Bars", help: "bar length: 1 minute, 5 minutes or 1 hour", def: "5M", choices: [["1M", "1 minute"], ["5M", "5 minutes"], ["1H", "1 hour"]] }],
      [{ code: "GP", label: "Daily chart" }, { code: "LIVE", label: "Live prices" }]),
    SEC("HP", "Price table", "Historical prices", "Charts and statistics", "historical prices daily table open high low close volume download",
      [{ ...chartPer("3M"), loose: false }], [{ code: "GP", label: "Chart" }, { code: "STATS", label: "Return and risk" }]),
    SEC("STATS", "Return and risk", "Risk and return statistics", "Charts and statistics", "statistics cagr volatility sharpe sortino drawdown risk return calendar years",
      [per("10Y")], [{ code: "ROLL", label: "Rolling" }, { code: "SEAS", label: "Seasonality" }, { code: "COMP", label: "Compare" }]),
    SEC("ROLL", "Rolling statistics", "Rolling return, volatility, Sharpe and beta", "Charts and statistics", "rolling window return volatility sharpe beta stability regime",
      [per("20Y"), { key: "win", type: "choice", label: "Window", help: "length of the rolling window", def: "W1Y", loose: true,
        choices: [["W3M", "3 months"], ["W6M", "6 months"], ["W1Y", "1 year"], ["W3Y", "3 years"]] }],
      [{ code: "STATS", label: "Return and risk" }, { code: "CORR", label: "Correlation" }]),
    SEC("SEAS", "Seasonality", "Seasonality by month and weekday", "Charts and statistics", "seasonality month weekday calendar effect pattern",
      [per("20Y")], [{ code: "STATS", label: "Return and risk" }, { code: "EVT", label: "Event study" }]),
    SEC("TECH", "Technical indicators", "Technical indicators", "Charts and statistics", "technical indicator rsi macd bollinger moving average sma ema stochastic atr adx momentum oscillator",
      [{ key: "ind", type: "choice", label: "Indicator", help: "the indicator EODHD computes", def: "RSI", choices: () => techList(), resets: ["len"] },
        { key: "len", type: "number", label: "Length", help: "days in the indicator", def: (v) => techLen(v.ind), min: 1, step: 1, show: (v) => techLen(v.ind) !== null },
        { ...chartPer("1Y") }],
      [{ label: "Study RSI below 30", code: "EVT", cmd: (v) => `EVT ${shortSym(v.sym)} RSI 30` }, { code: "GP", label: "Chart" }]),
    SEC("TCK", "Tick data", "Tick data: every trade", "Charts and statistics", "ticks trades every trade first minute open microstructure",
      [], [{ code: "GIP", label: "Intraday" }, { code: "QR", label: "Quote" }]),
    GLB("COMP", "Compare returns", "Total return of up to 8 symbols, rebased to 100", "Charts and statistics", "compare total return performance rebased growth cagr versus",
      [syms(8, 2), { ...chartPer("1Y"), at: "end" }], [{ code: "CORR", label: "Correlation" }, { code: "PORT", label: "Portfolio" }, { code: "STATS", label: "Return and risk" }],
      { example: "COMP SPY QQQ GLD TLT 5Y" }),
    GLB("CORR", "Correlation", "Correlation table of daily returns", "Charts and statistics", "correlation diversification relationship matrix co-movement",
      [syms(15, 2), per("3Y")], [{ code: "SPRD", label: "Spread of a pair" }, { code: "COMP", label: "Compare" }, { code: "PORT", label: "Portfolio" }],
      { example: "CORR SPY TLT GLD 5Y" }),

    /* ---- News and ownership ---- */
    SEC("CN", "Company news", "Company news", "News and ownership", "news headlines articles sentiment press",
      [], [{ code: "SENT", label: "Sentiment" }, { code: "DES", label: "Profile" }]),
    SEC("SENT", "News sentiment", "News sentiment and word weights", "News and ownership", "sentiment news tone positive negative words",
      [], [{ code: "CN", label: "News" }, { code: "GP", label: "Chart" }]),
    SEC("INS", "Insider trades", "Insider transactions", "News and ownership", "insider transactions directors officers buying selling form 4",
      [], [{ code: "HDS", label: "Holders" }, { code: "CONG", label: "Congress" }]),
    SEC("HDS", "Holders", "Institutional and fund holders", "News and ownership", "holders institutions funds ownership shareholders",
      [], [{ code: "INS", label: "Insiders" }, { code: "DES", label: "Profile" }]),
    SEC("CONG", "Congress trades", "Trades by members of Congress", "News and ownership", "congress senators representatives politicians trades",
      [], [{ code: "INS", label: "Insiders" }, { label: "All Congress trades", code: "CONG", cmd: () => "CONG" }]),
    GLB("TOP", "Market news", "Latest market news, or news with a tag", "News and ownership", "news headlines market top stories tag",
      [{ key: "tag", type: "text", label: "Tag", help: "a news tag, for example EARNINGS; empty for all news" }], ["DAY", "ECO"]),
    GLB("N", "Market news", "Latest market news (short for TOP)", "News and ownership", "news",
      [{ key: "tag", type: "text", label: "Tag", help: "a news tag; empty for all news" }], ["DAY"], { alias: "TOP" }),
    GLB("CONG", "Congress trades", "Latest trades by members of Congress", "News and ownership", "congress senators representatives politicians trades",
      [], ["INS"]),

    /* ---- Strategy research ---- */
    GLB("BT", "Test a rule", "Quick rule test against buy and hold", "Strategy research", "backtest rule test moving average crossover momentum trend following timing",
      [{ key: "sym", type: "symbol", label: "Symbol", help: "the asset the rule trades", def: "SPY" },
        { key: "rule", type: "choice", label: "Rule", help: "SMA: price above its average; SMAX: fast average above slow; MOM: return above zero", def: "SMA",
          choices: [["SMA", "Price above average"], ["SMAX", "Average crossover"], ["MOM", "Momentum"]], resets: ["n1", "n2"] },
        { key: "n1", type: "number", label: (v) => ({ SMAX: "Fast, days", MOM: "Lookback, months" }[v.rule] || "Average, days"),
          help: "days in the average, or months of momentum", def: (v) => ({ SMAX: 50, MOM: 12 }[v.rule] || 200), min: 1, step: 1 },
        { key: "n2", type: "number", label: "Slow, days", help: "days in the slow average", def: 200, min: 1, step: 1, show: (v) => v.rule === "SMAX" },
        per("MAX"), { key: "cost", type: "number", kw: "COST", label: "Cost", unit: "bps", help: "cost of each switch, in basis points", def: 5, min: 0, step: 1 }],
      [{ code: "GRID", label: "Try a range of settings", cmd: (v) => btGrid("GRID", v) }, { code: "WF", label: "Walk-forward", cmd: (v) => btGrid("WF", v) },
        { code: "STATS", label: "Return and risk" }],
      { example: "BT SPY SMA 200" }),
    GLB("PORT", "Portfolio", "Weighted portfolio, rebalanced monthly, quarterly or yearly", "Strategy research", "portfolio allocation weights rebalance 60/40 asset mix",
      [{ key: "legs", type: "legs", label: "Holdings", help: "symbols and their weights", min: 1, max: 15 },
        { key: "freq", type: "choice", label: "Rebalance", help: "how often the weights are restored", def: "M", loose: true, choices: [["M", "Monthly"], ["Q", "Quarterly"], ["A", "Yearly"]] },
        per("MAX")],
      [{ code: "CORR", label: "Correlation" }, { code: "COMP", label: "Compare" }], { example: "PORT SPY 60 TLT 40 Q" }),
    GLB("SPRD", "Pair spread", "Pair spread: ratio, z-score, beta, correlation and a mean-reversion test", "Strategy research", "pairs pair trading spread mean reversion z-score ratio cointegration relative value",
      [{ key: "a", type: "symbol", label: "First", help: "the first asset", required: true }, { key: "b", type: "symbol", label: "Second", help: "the second asset", required: true },
        per("10Y"),
        { key: "win", type: "number", kw: "WIN", label: "Window", unit: "days", help: "days in the rolling average", def: 252, min: 10, step: 21 },
        { key: "entry", type: "number", kw: "ENTRY", label: "Entry", unit: "z", help: "z-score that opens a trade", def: 2, min: 0.25, step: 0.25 },
        { key: "exit", type: "number", kw: "EXIT", label: "Exit", unit: "z", help: "z-score that closes it", def: 0.5, min: 0, step: 0.25 },
        { key: "cost", type: "number", kw: "COST", label: "Cost", unit: "bps", help: "basis points per leg per trade", def: 5, min: 0, step: 1 }],
      [{ code: "GRID", label: "Try a range of settings", cmd: (v) => `GRID SPRD ${shortSym(v.a || "SPY")} ${shortSym(v.b || "QQQ")} WIN 126-504/63 ENTRY 1-3/0.5` },
        { code: "CORR", label: "Correlation" }, { code: "COMP", label: "Compare" }], { example: "SPRD SPY QQQ" }),
    GLB("EVT", "Event study", "Forward returns after a condition", "Strategy research", "event study what happened next after drop crash rally drawdown vix spike condition forward returns",
      [{ key: "sym", type: "symbol", label: "Symbol", help: "the asset whose returns are measured", required: true },
        { key: "cond", type: "choice", label: "When", help: "the condition that starts an episode", def: "DROP", required: true, resets: ["n1", "n2"],
          choices: [["DROP", "it falls"], ["RISE", "it rises"], ["DD", "it is below its peak"], ["CROSSUP", "it crosses above its average"],
            ["CROSSDOWN", "it crosses below its average"], ["RSI", "its RSI falls below"], ["RSIUP", "its RSI rises above"], ["WHEN", "another symbol is above or below"]] },
        { key: "n1", type: "number", label: (v) => (EVT_N1[v.cond] || EVT_N1.DROP)[1], help: "the size of the move, the days in the average or the RSI level",
          def: (v) => (EVT_N1[v.cond] || EVT_N1.DROP)[0], min: 1, step: 1, show: (v) => v.cond !== "WHEN" },
        { key: "n2", type: "number", label: "Within, days", help: "trading days in which the move happens", def: 5, min: 1, step: 1, show: (v) => ["DROP", "RISE"].includes(v.cond) },
        { key: "other", type: "symbol", label: "Other symbol", help: "the series that sets the condition, for example VIX.INDX", def: "VIX.INDX", show: (v) => v.cond === "WHEN" },
        { key: "dir", type: "choice", label: "Is", help: "above or below the level", def: "ABOVE", choices: [["ABOVE", "above"], ["BELOW", "below"]], show: (v) => v.cond === "WHEN" },
        { key: "level", type: "number", label: "Level", help: "the level crossed", def: 30, step: 1, show: (v) => v.cond === "WHEN" },
        per("MAX")],
      [{ code: "GRID", label: "Try a range of levels", cmd: (v) => evtGrid(v) }, { code: "BT", label: "Backtest" }, { code: "SEAS", label: "Seasonality" }],
      { example: "EVT SPY WHEN VIX.INDX ABOVE 30" }),
    GLB("ROT", "Momentum rotation", "Momentum rotation against equal weight", "Strategy research", "rotation momentum relative strength tactical allocation trend switching",
      [syms(12, 2), { key: "lb", type: "number", kw: "LB", label: "Lookback", unit: "months", help: "months of past return used to rank", def: 12, min: 1, max: 12, step: 1 },
        { key: "top", type: "number", kw: "TOP", label: "Assets held", help: "how many top-ranked assets are held", def: 1, min: 1, max: 12, step: 1 },
        { key: "abs", type: "flag", flag: "ABS", label: "Absolute filter", help: "hold cash instead of an asset whose return is below zero" },
        { key: "cost", type: "number", kw: "COST", label: "Cost", unit: "bps", help: "basis points per unit of weight traded", def: 0, min: 0, step: 1 },
        per("MAX")],
      [{ code: "GRID", label: "Try a range of settings", cmd: (v) => rotGrid("GRID", v) }, { code: "WF", label: "Walk-forward", cmd: (v) => rotGrid("WF", v) },
        { code: "CORR", label: "Correlation" }], { example: "ROT SPY EFA EEM TLT GLD LB 12 TOP 1" }),
    SEC("ERX", "Earnings reaction", "Price reaction to earnings", "Strategy research", "earnings reaction surprise beat miss post earnings drift",
      [per("10Y")], [{ code: "EE", label: "Estimates" }, { code: "FA", label: "Financials" }]),
    GLB("ERX", "Earnings reaction", "Price reaction to earnings across up to 12 companies", "Strategy research", "earnings reaction surprise beat miss post earnings drift",
      [syms(12), per("10Y")], [{ code: "RV", label: "Peers" }], { example: "ERX AAPL MSFT NVDA" }),
    GLB("IDEAS", "Research ideas", "Research ideas saved with the pencil button", "Strategy research", "ideas notes log journal saved research to do",
      [{ key: "status", type: "choice", label: "Show", help: "open, done, dropped or all ideas", def: "", choices: [["", "Open"], ["DONE", "Done"], ["DROPPED", "Dropped"], ["ALL", "All"]] }]),

    /* GRID and WF take a base strategy's settings with ranges; XSEC sorts an index's members (version 1.4). */
    GLB("GRID", "Parameter map", "Parameter heatmap: the strategy once for every combination of two settings", "Strategy research",
      "grid heatmap parameters robust robustness sensitivity optimisation overfitting settings range",
      researchFields(["ROT", "BT", "SPRD", "EVT"], true),
      [{ code: "WF", label: "Walk-forward this grid", cmd: (v) => (["ROT", "BT", "SPRD"].includes(v.base || "ROT") ? "WF " + build(BY.global.GRID, { ...v, metric: undefined, h: undefined }).slice(5) : null) }],
      { example: "GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3" }),
    GLB("WF", "Walk-forward test", "Walk-forward test: the best grid setting of each fitting period, run on the next unseen period", "Strategy research",
      "walk forward out of sample validation overfitting robust fit test folds",
      researchFields(["ROT", "BT", "SPRD"], false).concat([
        { key: "fit", type: "choice", kw: "FIT", label: "Fit on", help: "years in each fitting period", def: "5Y", emit: "always", choices: [["2Y", "2 years"], ["3Y", "3 years"], ["5Y", "5 years"], ["10Y", "10 years"]] },
        { key: "test", type: "choice", kw: "TEST", label: "Test on", help: "years in each test period", def: "1Y", emit: "always", choices: [["1Y", "1 year"], ["2Y", "2 years"], ["3Y", "3 years"]] },
        { key: "pick", type: "choice", kw: "PICK", label: "Pick by", help: "the figure that chooses the setting on each fitting period", def: "SHARPE", choices: [["SHARPE", "best Sharpe"], ["CAGR", "best CAGR"]] }]),
      [{ code: "GRID", label: "Show the grid", cmd: (v) => "GRID " + build(BY.global.WF, { ...v, fit: undefined, test: undefined, pick: undefined }).slice(3).replace(/ FIT \S+| TEST \S+/g, "") }],
      { example: "WF ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3 FIT 5Y TEST 1Y" }),
    GLB("XSEC", "Cross-sectional sort", "Cross-sectional sort: an index's members ranked on a signal each month, by group", "Strategy research",
      "cross section factor momentum low volatility reversal value quality quintile ranking information coefficient ic stocks",
      [{ key: "univ", type: "choice", label: "Universe", help: "the index whose members are sorted", def: "GSPC.INDX", choices: [["GSPC.INDX", "S&P 500"], ["NDX.INDX", "Nasdaq 100"], ["DJI.INDX", "Dow Jones 30"]] },
        { key: "signal", type: "choice", label: "Signal", help: "what the stocks are ranked on each month", def: "MOM",
          choices: [["MOM", "12-1 month momentum"], ["LOWVOL", "low volatility"], ["REV", "1-month reversal"], ["VALUE", "book-to-price"], ["QUALITY", "return on equity"]] },
        { key: "groups", type: "choice", label: "Groups", help: "how many equal groups", def: "Q5", loose: true, emit: "always", choices: [["Q3", "3"], ["Q5", "5"], ["Q10", "10"]] },
        { key: "hold", type: "choice", label: "Rebalance", help: "monthly or quarterly", def: "M", loose: true, emit: "always", choices: [["M", "monthly"], ["Q", "quarterly"]] },
        { key: "from", type: "number", label: "From", help: "the first year of the sort", def: 2004, min: 1995, max: 2030, step: 1 },
        { key: "m121", type: "flag", flag: "12-1", label: "12-1", help: "the momentum signal's months, as written in the mockup; the screen reads MOM as 12-1", hidden: true }],
      [{ code: "XSEC", label: "Low volatility", cmd: (v) => build(BY.global.XSEC, { ...v, signal: (v.signal || "MOM") === "LOWVOL" ? "MOM" : "LOWVOL" }) },
        { code: "MEMB", label: "Index members", cmd: (v) => `${v.univ || "GSPC.INDX"} MEMB` }],
      { example: "XSEC GSPC.INDX MOM Q5 M 2004" }),
    /* ---- Markets ---- */
    GLB("HOME", "Home", "The four-panel market overview", "Markets", "home overview start dashboard"),
    GLB("MKT", "Market overview", "About 50 markets across asset classes", "Markets", "markets overview cross asset indices yields currencies commodities crypto",
      [], ["MOVERS", "WEI", "YCRV"]),
    GLB("MOVERS", "Movers", "US stocks over $10 billion: gainers, losers, breadth, sectors", "Markets", "movers gainers losers breadth sectors large caps today",
      [], ["IMOV", "SECT", "TOP"]),
    GLB("IMOV", "Index movers", "The best and worst members of an index today: S&P 500, Nasdaq 100 or Dow Jones", "Markets",
      "index movers best worst top bottom gainers losers s&p 500 today leaders laggards",
      [{ key: "univ", type: "choice", label: "Index", help: "the index whose members are ranked", def: "GSPC.INDX", choices: [["GSPC.INDX", "S&P 500"], ["NDX.INDX", "Nasdaq 100"], ["DJI.INDX", "Dow Jones 30"]] },
        { key: "n", type: "number", label: "How many", help: "lines at each end", def: 10, min: 3, max: 25, step: 1 }],
      ["MOVERS", { code: "MEMB", label: "Index members", cmd: (v) => `${v.univ || "GSPC.INDX"} MEMB` }, { code: "XSEC", label: "Cross-sectional sort", cmd: (v) => `XSEC ${v.univ || "GSPC.INDX"} MOM Q5 M 2004` }],
      { example: "IMOV GSPC.INDX 10" }),
    GLB("DAY", "The next two days", "Key economic releases, large-company earnings and headlines for the next two days", "Markets", "today tomorrow agenda releases earnings headlines what's on",
      [], ["ECO", "ERN"]),
    GLB("FUT", "Futures", "Futures and CFD prices from TradingView's widget", "Markets", "futures cfd oil gold bund treasury index futures tradingview",
      [{ key: "code", type: "choice", label: "Market", help: "one market's chart; empty for the table", def: "", choices: () => [["", "All futures"], ...futList()] }], ["CMDTY", "MKT"]),
    GLB("WEI", "World indices", "World equity indices", "Markets", "world equity indices global stock markets", [], ["MKT", "FX"]),
    GLB("FX", "Currencies", "Currencies", "Markets", "currencies fx forex exchange rates dollar euro yen", [], ["WEI", "CRYPTO"]),
    GLB("CRYPTO", "Crypto", "Crypto", "Markets", "crypto bitcoin ethereum digital assets", [], ["FX", "LIVE"]),
    GLB("XA", "Cross-asset ETFs", "Cross-asset ETFs: bonds, credit, gold, oil, dollar", "Markets", "cross asset etf bonds credit gold oil dollar", [], ["CORR", "MKT"]),
    GLB("SECT", "Sectors", "US sector ETFs", "Markets", "sectors spdr etf technology energy financials", [], ["MOVERS", "CORR"]),
    GLB("LIVE", "Live prices", "Streaming prices for up to 20 US stocks, currencies or crypto", "Markets", "live streaming real time ticks websocket prices",
      [syms(20, 0)], ["QR"]),
    GLB("EQS", "Stock screener", "Stock screener", "Markets", "screener screen filter stocks by sector size signal", [], ["RV"]),
    GLB("CMDTY", "Commodities", "Commodity prices", "Markets", "commodities oil gas copper wheat corn coffee energy metals agriculture",
      [{ key: "code", type: "choice", label: "Commodity", help: "one commodity's history; empty for all", def: "", choices: () => [["", "All commodities"], ...cmdtyList()], resets: ["iv"] },
        { key: "iv", type: "choice", label: "Frequency", help: "daily, weekly or monthly values", def: "MONTHLY", choices: list("DAILY", "WEEKLY", "MONTHLY"), show: (v) => !!v.code }],
      ["FUT", "MACRO"]),
    GLB("REAL", "Property prices", "Residential property prices by country", "Markets", "real estate property house prices housing",
      [{ key: "code", type: "code", label: "Country", help: "a two-letter country code", def: "US" }], ["MACRO"]),

    /* ---- Rates, credit and economy ---- */
    GLB("YCRV", "Yield curve", "US Treasury yield curve", "Rates, credit and economy", "yield curve treasuries rates term structure inversion real yields tips",
      [{ key: "curve", type: "choice", label: "Curve", help: "nominal or inflation-protected yields", def: "", choices: [["", "Nominal"], ["REAL", "Inflation-protected"]] }],
      [{ code: "GOVT", label: "Country yields" }, { code: "RATES", label: "Rates" }, { code: "CREDIT", label: "Credit" }]),
    GLB("GOVT", "Government bonds", "Government bond yields by country", "Rates, credit and economy", "government bonds yields sovereign countries 10 year",
      [{ key: "tenor", type: "choice", label: "Maturity", help: "the bond maturity", def: "10Y", choices: list("2Y", "5Y", "10Y", "30Y") }], ["YCRV", "SOV"]),
    GLB("RATES", "Rates", "Central-bank policy rates, SOFR, funding spreads, money-market rates, Treasury bills", "Rates, credit and economy", "rates policy rate fed ecb sofr libor money market bills funding",
      [], ["YCRV", "CREDIT"]),
    GLB("CREDIT", "Credit", "US corporate credit: distress index, high-grade yields, credit default swaps", "Rates, credit and economy", "credit spreads corporate bonds high yield cds distress",
      [], ["SOV", "RATES"]),
    GLB("SOV", "Sovereign risk", "Sovereign ratings, default spreads and country risk premiums", "Rates, credit and economy", "sovereign ratings country risk default spread",
      [], ["GOVT", "MACRO"]),
    GLB("MACRO", "Country economy", "Annual World Bank indicators for one country", "Rates, credit and economy", "macro economy gdp inflation unemployment country world bank",
      [{ key: "country", type: "code", label: "Country", help: "a three-letter country code, for example DEU", def: "USA", options: () => countryList() }],
      [{ code: "CCMP", label: "Compare countries" }, { code: "GOVT", label: "Yields" }]),
    GLB("CCMP", "Compare countries", "One World Bank indicator across countries", "Rates, credit and economy", "compare countries gdp growth inflation debt indicator g7 g20 brics",
      [{ key: "ind", type: "choice", label: "Indicator", help: "the World Bank indicator", def: "GROWTH", choices: () => wbList() },
        { key: "countries", type: "symbols", label: "Countries", help: "a group or three-letter country codes", search: false,
          presets: [["G7", "G7"], ["G20", "G20"], ["EU", "EU"], ["ASIA", "ASIA"], ["BRICS", "BRICS"], ["LATAM", "LATAM"], ["GULF", "GULF"]], def: ["G7"] },
        { key: "span", type: "choice", label: "Years", help: "years of history charted", def: "20Y", loose: true, emit: "always", choices: list("10Y", "20Y", "40Y", "ALL") }],
      [{ code: "MACRO", label: "One country", cmd: (v) => `MACRO ${(v.countries || []).find((c) => /^[A-Z]{3}$/.test(c)) || "USA"}` }, { code: "GOVT", label: "Yields" }],
      { example: "CCMP GROWTH G7 20Y" }),

    /* ---- Calendars ---- */
    GLB("ECO", "Economic calendar", "Economic calendar", "Calendars", "economic calendar releases data cpi payrolls gdp central bank",
      [{ key: "country", type: "code", label: "Country", help: "a two-letter country code; empty for all", def: "" }], ["DAY", "RATES"]),
    GLB("ERN", "Earnings calendar", "Earnings calendar, or one company's report dates", "Calendars", "earnings calendar report dates reporting season",
      [{ key: "sym", type: "symbol", label: "Symbol", help: "one company; empty for the calendar" }], [{ code: "EE", label: "Estimates" }, { code: "ERX", label: "Reaction" }]),
    GLB("IPO", "IPO calendar", "IPO calendar", "Calendars", "ipo listings new issues offerings", [], ["ERN"]),
    GLB("CACT", "Corporate actions", "Corporate actions: the day's splits and dividends, and the splits calendar", "Calendars", "corporate actions splits dividends calendar ex-date",
      [{ key: "ex", type: "code", label: "Exchange", help: "an exchange code, for example LSE", def: "US" }], ["ERN"]),

    /* ---- Reference and workspace ---- */
    GLB("SRCH", "Find a symbol", "Find a symbol by name, code or ISIN", "Reference and workspace", "search find symbol ticker name isin lookup",
      [{ key: "q", type: "text", label: "Name", help: "a company name, code or ISIN", required: true }], [], { example: "SRCH NVIDIA" }),
    GLB("IDM", "Identifiers", "Identifier lookup: ISIN, CUSIP, FIGI, LEI, CIK", "Reference and workspace", "identifiers isin cusip figi lei cik mapping",
      [{ key: "q", type: "text", label: "Code", help: "an ISIN, CUSIP, FIGI, LEI, CIK or symbol", required: true }], ["SRCH"], { example: "IDM US0378331005" }),
    GLB("EXCH", "Exchanges", "Exchanges, trading hours, holidays, listed and delisted symbols", "Reference and workspace", "exchanges trading hours holidays listed delisted symbols venues",
      [{ key: "code", type: "code", label: "Exchange", help: "an exchange code; empty for the list" },
        { key: "mode", type: "choice", label: "Show", help: "details, listed or delisted symbols", def: "", choices: [["", "Details"], ["SYMBOLS", "Listed"], ["DELISTED", "Delisted"]], show: (v) => !!v.code }],
      ["CACT", "RENAME"]),
    GLB("CBOE", "Cboe Europe indices", "Cboe Europe indices and their members", "Reference and workspace", "cboe europe indices members",
      [{ key: "code", type: "code", label: "Index", help: "an index code; empty for the list" }], ["WEI"]),
    GLB("RENAME", "Ticker changes", "US ticker changes", "Reference and workspace", "ticker changes renamed symbols", [], ["SRCH"]),
    GLB("SANC", "Sanctions", "US Treasury sanctions lists", "Reference and workspace", "sanctions ofac treasury lists",
      [{ key: "q", type: "text", label: "Name", help: "a name to search; empty for the lists" }]),
    GLB("API", "Raw data", "Any allowed EODHD endpoint, shown as raw data", "Reference and workspace", "api raw json endpoint eodhd data",
      [{ key: "q", type: "text", label: "Path", help: "an EODHD path, for example fundamentals/MSFT.US", required: true }], ["DATA"], { example: "API fundamentals/MSFT.US" }),
    GLB("DATA", "Data sets", "Every data set and the command that shows it", "Reference and workspace", "data sets coverage sources what data", [], ["HELP"]),
    GLB("WL", "Watchlist", "Edit the watchlist at the top", "Reference and workspace", "watchlist add remove symbols top strip",
      [{ key: "op", type: "choice", label: "Action", help: "add, remove or restore the default list", def: "ADD", choices: [["ADD", "Add"], ["DEL", "Remove"], ["RESET", "Reset"]] },
        { ...syms(20, 1), keep: true, show: (v) => v.op !== "RESET" }], [], { example: "WL ADD NVDA" }),
    GLB("LAYOUT", "Layout", "Number of panels", "Reference and workspace", "layout panels one two four screen",
      [{ key: "n", type: "choice", label: "Panels", help: "one, two or four panels", def: "4", choices: list("1", "2", "4") }]),
    GLB("WS", "Workspaces", "Save the four panels and the layout under a name, or reopen them", "Reference and workspace", "workspace save layout desk restore",
      [{ key: "op", type: "choice", label: "Action", help: "open, save or delete a workspace", def: "", choices: [["", "Open"], ["SAVE", "Save"], ["DEL", "Delete"]] },
        { key: "name", type: "text", label: "Name", help: "the workspace's name" }], [], { example: "WS SAVE Morning" }),
    GLB("HELP", "Help", "Every function; HELP and a code for one function's page", "Reference and workspace", "help manual commands functions list",
      [{ key: "code", type: "code", label: "Function", help: "one function's code; empty for all", options: () => FUNCS.filter((d) => !d.alias).map((d) => d.code) }], ["DATA"]),
  ];

  /* Settings of GRID and WF: the base strategy's own settings, with ranges in place of the numbers to vary. The keys
   * are the base screens' keys, so values carry over between ROT and GRID ROT. */
  const BT_N1 = { SMA: "50-250/25", SMAX: "20-100/20", MOM: "1-12" };
  const EVT_R1 = { DROP: "3-10", RISE: "3-10", DD: "10-30/5", CROSSUP: "50-250/50", CROSSDOWN: "50-250/50", RSI: "20-40/5", RSIUP: "60-80/5" };
  function researchFields(bases, isGrid) {
    const on = (...b) => (v) => b.includes(v.base || bases[0]);
    const evtN1 = (v) => (EVT_N1[v.cond] || EVT_N1.DROP)[1];
    return [
      { key: "base", type: "choice", label: "Strategy", help: "the screen whose settings are varied", def: bases[0], required: true,
        choices: [["ROT", "ROT · rotation"], ["BT", "BT · rule"], ["SPRD", "SPRD · pair"], ["EVT", "EVT · event"]].filter(([c]) => bases.includes(c)),
        resets: ["syms", "sym", "a", "b", "rule", "cond", "n1", "n2", "other", "dir", "level", "lb", "top", "win", "entry", "exit", "cost", "per", "metric"] },
      { key: "syms", type: "symbols", label: "Assets", help: "2 to 12 assets to rotate among", max: 12, min: 2, show: on("ROT"), def: ["SPY", "EFA", "EEM", "TLT", "GLD"] },
      { key: "sym", type: "symbol", label: "Symbol", help: "the asset", def: "SPY", show: on("BT", "EVT") },
      { key: "a", type: "symbol", label: "First", help: "the first asset", def: "SPY", show: on("SPRD") },
      { key: "b", type: "symbol", label: "Second", help: "the second asset", def: "QQQ", show: on("SPRD") },
      { key: "rule", type: "choice", label: "Rule", help: "SMA: price above its average; SMAX: fast average above slow; MOM: return above zero", def: "SMA", show: on("BT"),
        choices: [["SMA", "Price above average"], ["SMAX", "Average crossover"], ["MOM", "Momentum"]], resets: ["n1", "n2"] },
      { key: "cond", type: "choice", label: "When", help: "the condition that starts an episode", def: "DROP", show: on("EVT"), resets: ["n1", "n2", "level"],
        choices: [["DROP", "it falls"], ["RISE", "it rises"], ["DD", "it is below its peak"], ["CROSSUP", "it crosses above its average"], ["CROSSDOWN", "it crosses below its average"],
          ["RSI", "its RSI falls below"], ["RSIUP", "its RSI rises above"], ["WHEN", "another symbol is above or below"]] },
      { key: "n1", type: "range", label: (v) => ((v.base || bases[0]) === "EVT" ? evtN1(v) : ({ SMAX: "Fast, days", MOM: "Lookback, months" }[v.rule] || "Average, days")),
        help: "from-to or from-to/step", def: (v) => ((v.base || bases[0]) === "EVT" ? EVT_R1[v.cond || "DROP"] : BT_N1[v.rule || "SMA"]), step: 1,
        show: (v) => on("BT")(v) || (on("EVT")(v) && v.cond !== "WHEN") },
      { key: "n2", type: "range", label: (v) => ((v.base || bases[0]) === "EVT" ? "Within, days" : "Slow, days"), help: "from-to or from-to/step",
        def: (v) => ((v.base || bases[0]) === "EVT" ? "5-20/5" : "100-300/50"), step: 1,
        show: (v) => (on("BT")(v) && v.rule === "SMAX") || (on("EVT")(v) && ["DROP", "RISE"].includes(v.cond || "DROP")) },
      { key: "other", type: "symbol", label: "Other symbol", help: "the series that sets the condition", def: "VIX.INDX", show: (v) => on("EVT")(v) && v.cond === "WHEN" },
      { key: "dir", type: "choice", label: "Is", help: "above or below the level", def: "ABOVE", choices: [["ABOVE", "above"], ["BELOW", "below"]], show: (v) => on("EVT")(v) && v.cond === "WHEN" },
      { key: "level", type: "range", label: "Level", help: "from-to or from-to/step", def: "20-40/5", step: 1, show: (v) => on("EVT")(v) && v.cond === "WHEN" },
      per("MAX", R_PER, { def: (v) => ((v.base || bases[0]) === "SPRD" ? "10Y" : "MAX") }),
      { key: "lb", type: "range", kw: "LB", label: "Lookback, months", help: "months of past return used to rank, from-to", def: "1-12", emit: "always", min: 1, max: 12, step: 1, show: on("ROT") },
      { key: "top", type: "range", kw: "TOP", label: "Assets held", help: "how many top-ranked assets are held, from-to", def: "1-3", emit: "always", min: 1, max: 11, step: 1, show: on("ROT") },
      { key: "abs", type: "flag", flag: "ABS", label: "Absolute filter", help: "hold cash instead of an asset whose return is below the T-bill's", show: on("ROT") },
      { key: "win", type: "range", kw: "WIN", label: "Window, days", help: "days in the rolling average, from-to/step", def: "126-504/63", emit: "always", min: 10, step: 21, show: on("SPRD") },
      { key: "entry", type: "range", kw: "ENTRY", label: "Entry z", help: "z-score that opens a trade, from-to/step", def: "1-3/0.5", emit: "always", min: 0.25, step: 0.25, show: on("SPRD") },
      { key: "exit", type: "number", kw: "EXIT", label: "Exit z", help: "z-score that closes a trade", def: 0.5, min: 0, step: 0.25, show: on("SPRD") },
      { key: "cost", type: "number", kw: "COST", label: "Cost", unit: "bps", help: "basis points per unit of weight traded", def: 5, emit: "always", min: 0, step: 1, show: (v) => !on("EVT")(v) },
      ...(isGrid ? [
        { key: "h", type: "number", kw: "H", label: "Horizon, days", help: "trading days of forward return after each episode", def: 20, min: 1, step: 5, show: on("EVT") },
        { key: "metric", type: "choice", kw: "METRIC", label: "Map", help: "the figure each cell shows", def: (v) => (on("EVT")(v) ? "EDGE" : "SHARPE"),
          choices: (v) => (on("EVT")(v) ? [["EDGE", "Edge"], ["AVG", "Average"], ["UP", "Share up"], ["N", "Episodes"]] : [["SHARPE", "Sharpe"], ["CAGR", "CAGR"], ["MAXDD", "MaxDD"], ["TURNOVER", "Turnover"]]) }] : []),
    ];
  }

  /* Next-step commands that open GRID or WF on the current screen's settings, with ranges around them. */
  function btGrid(code, v) {
    const rule = v.rule || "SMA";
    const r = rule === "SMAX" ? "SMAX 20-100/20 100-300/50" : rule === "MOM" ? "MOM 1-12" : "SMA 50-250/25";
    return `${code} BT ${shortSym(v.sym || "SPY")} ${r}${v.cost !== undefined && v.cost !== 5 ? " COST " + v.cost : ""}`;
  }
  function rotGrid(code, v) {
    const syms = (v.syms || []).map(shortSym);
    if (syms.length < 2) return null;
    return `${code} ROT ${syms.join(" ")} LB 1-12 TOP 1-${Math.min(3, syms.length - 1)}${v.abs ? " ABS" : ""}`;
  }
  function evtGrid(v) {
    const c = v.cond || "DROP", s = shortSym(v.sym || "SPY");
    if (c === "WHEN") { const l = Number(v.level ?? 30); return `GRID EVT ${s} WHEN ${v.other || "VIX.INDX"} ${v.dir || "ABOVE"} ${Math.max(0, l - 10)}-${l + 10}/${l >= 20 ? 5 : 1}`; }
    return `GRID EVT ${s} ${c} ${EVT_R1[c]}${["DROP", "RISE"].includes(c) ? " 5-20/5" : ""}`;
  }

  /* Lists read from terminal.js when the strip or the hints need them. */
  function techList() { return lazy("TECH_FUNCS", (T) => Object.entries(T).map(([k, x]) => [k, `${k} · ${x[1].toLowerCase()}`]))(); }
  function techLen(ind) { const T = g("TECH_FUNCS"); if (!T) return 14; return (T[ind] || T.RSI)[2]; }
  function cmdtyList() { return lazy("CMDTY_CODES", (C) => C.map(([c, n]) => [c, n]))(); }
  function futList() { return lazy("FUT_TABS", (T) => T.flatMap(([, rows]) => rows.map(([, n, k]) => [k, n])))(); }
  function wbList() { return lazy("WB_IND", (W) => W.map(([, n, s]) => [s, n]))(); }
  function rvHist() { return lazy("RV_HIST", (R) => R.map(([k, n]) => [k.toUpperCase(), n]))(); }
  function countryList() { return lazy("COUNTRY_GROUPS", (G) => [...new Set(Object.values(G).flat())].sort())(); }

  /* ---------- registry ---------- */
  const FUNCS = [];
  const BY = { security: {}, global: {} };
  function define(d) {
    if (!d || !d.code) throw new Error("A definition needs a code");
    const def = { kind: "global", group: "Reference and workspace", words: "", fields: [], next: [], name: d.code, ...d };
    def.code = String(def.code).toUpperCase();
    if (!def.short) def.short = def.name;
    if (!GROUPS.includes(def.group)) GROUPS.push(def.group); // a plug-in may bring its own group
    const old = BY[def.kind][def.code];
    if (old) FUNCS.splice(FUNCS.indexOf(old), 1, def); else FUNCS.push(def);
    BY[def.kind][def.code] = def;
    return def;
  }
  DEFS.forEach(define);

  /* Commands a plug-in registered without a definition still get a minimal one, so they appear in the finder and HELP. */
  function fillMissing(SECURITY, GLOBAL) {
    Object.entries(SECURITY || {}).forEach(([k, f]) => { if (!BY.security[k]) define({ code: k, kind: "security", name: f.name || k, group: f.group || "Company", plugin: true }); });
    Object.entries(GLOBAL || {}).forEach(([k, f]) => { if (!BY.global[k]) define({ code: k, kind: "global", name: f.name || k, group: f.group || "Reference and workspace", plugin: true }); });
  }

  /* ---------- fields ---------- */
  const SYM_FIELD = { key: "sym", type: "symbol", label: "Symbol", help: "the security", pre: true, required: true };
  function fieldsOf(def, withPre = false) { return (withPre && def.kind === "security" ? [SYM_FIELD] : []).concat(def.fields || []); }
  function shown(f, v) { return !f.show || !!f.show(v || {}); }
  function dflt(f, v) { return typeof f.def === "function" ? f.def(v || {}) : f.def; }
  function labelOf(f, v) { return typeof f.label === "function" ? f.label(v || {}) : (f.label || f.key); }
  function choicesOf(f, v) { const c = typeof f.choices === "function" ? f.choices(v || {}) : (f.choices || []); return c.map((x) => (Array.isArray(x) ? x : [x, x])); }
  function valueOf(f, v) { const x = v[f.key]; return x === undefined ? dflt(f, v) : x; }
  const isNum = (t) => /^-?\d+(\.\d+)?$/.test(String(t));
  const isRange = (t) => /^-?\d+(\.\d+)?-\d+(\.\d+)?(\/\d+(\.\d+)?)?$/.test(String(t));
  /* A range written from-to or from-to/step, as GRID and WF take it. */
  function splitRange(t) {
    const m = /^(-?\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(?:\/(\d+(?:\.\d+)?))?$/.exec(String(t || ""));
    return m ? { a: Number(m[1]), b: m[2] === undefined ? Number(m[1]) : Number(m[2]), step: m[3] === undefined ? null : Number(m[3]) } : null;
  }
  function joinRange({ a, b, step }) { return `${a}-${b}${step ? "/" + step : ""}`; }
  function shortSym(s) { s = String(s || ""); return s.endsWith(".US") ? s.slice(0, -3) : s; }

  /* Which definition a command line names: the same rule as the terminal's own run (a market screen's code first). */
  function defFor(input) {
    const toks = Array.isArray(input) ? input : String(input || "").trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (!toks.length) return null;
    const G = g("GLOBAL");
    const isGlobal = G ? !!G[toks[0]] : !!BY.global[toks[0]];
    if (isGlobal) return BY.global[toks[0]] || null;
    return BY.security[toks[1] || "DES"] || null;
  }

  /* Read a command line into its definition and field values. Words no field claims are kept in v._extra. */
  function parse(input) {
    const raw = String(input || "").trim().replace(/\s*<?GO>?$/i, "").split(/\s+/).filter(Boolean);
    const up = raw.map((t) => t.toUpperCase());
    const def = defFor(up);
    if (!def) return null;
    const v = {};
    let start = 1;
    if (def.kind === "security") { v.sym = up[0]; start = up.length > 1 ? 2 : 1; }
    const toks = up.slice(start).map((t, i) => ({ t, r: raw[start + i], used: false }));
    const F = fieldsOf(def);
    for (const f of F.filter((x) => x.kw)) {
      const i = toks.findIndex((x) => !x.used && x.t === f.kw);
      if (i < 0) continue;
      toks[i].used = true;
      const nx = toks[i + 1];
      const fits = f.type === "number" ? isNum(nx && nx.t) : f.type === "range" ? isNum(nx && nx.t) || isRange(nx && nx.t) : true;
      if (nx && !nx.used && fits) { v[f.key] = f.type === "number" ? Number(nx.t) : nx.t; nx.used = true; }
    }
    for (const f of F.filter((x) => x.type === "flag")) {
      const i = toks.findIndex((x) => !x.used && x.t === f.flag);
      if (i >= 0) { toks[i].used = true; v[f.key] = true; }
    }
    for (const f of F.filter((x) => x.loose && !x.kw)) {
      const vals = choicesOf(f, v).map(([c]) => c).filter(Boolean);
      if (f.at === "end") {
        const last = toks[toks.length - 1];
        if (last && !last.used && vals.includes(last.t)) { last.used = true; v[f.key] = last.t; }
      } else {
        const hit = toks.find((x) => !x.used && vals.includes(x.t));
        if (hit) { hit.used = true; v[f.key] = hit.t; }
      }
    }
    let i = 0;
    const nextTok = () => { while (i < toks.length && toks[i].used) i++; return toks[i]; };
    for (const f of F.filter((x) => !x.kw && !x.loose && x.type !== "flag")) {
      if (!shown(f, v)) continue;
      const tok = nextTok();
      if (!tok) break;
      if (f.type === "symbol" || f.type === "code") { v[f.key] = tok.t; tok.used = true; }
      else if (f.type === "number") { if (isNum(tok.t)) { v[f.key] = Number(tok.t); tok.used = true; } }
      else if (f.type === "range") { if (isNum(tok.t) || isRange(tok.t)) { v[f.key] = tok.t; tok.used = true; } }
      else if (f.type === "choice") { if (choicesOf(f, v).some(([c]) => c === tok.t)) { v[f.key] = tok.t; tok.used = true; } }
      else if (f.type === "symbols") { v[f.key] = toks.filter((x) => !x.used).map((x) => { x.used = true; return x.t; }); }
      else if (f.type === "legs") {
        const legs = [];
        toks.filter((x) => !x.used).forEach((x) => {
          x.used = true;
          if (isNum(x.t) && legs.length && legs[legs.length - 1][1] === null) legs[legs.length - 1][1] = Number(x.t);
          else if (!isNum(x.t)) legs.push([x.t, null]);
        });
        v[f.key] = legs;
      } else if (f.type === "text") { v[f.key] = toks.filter((x) => !x.used).map((x) => { x.used = true; return x.r; }).join(" "); }
    }
    const extra = toks.filter((x) => !x.used).map((x) => x.r);
    if (extra.length) v._extra = extra;
    return { def, v };
  }

  /* Write a command line from a definition and field values: the inverse of parse. */
  function build(def, v) {
    v = v || {};
    const out = def.kind === "security" ? [shortSym(v.sym || ""), def.code] : [def.code];
    const tail = [];
    for (const f of fieldsOf(def)) {
      if (!shown(f, v)) continue;
      const set = v[f.key] !== undefined && v[f.key] !== null && v[f.key] !== "";
      const d = dflt(f, v);
      if (f.kw) {
        if (set && String(v[f.key]) !== String(d)) tail.push(f.kw, String(v[f.key]));
        else if (f.emit === "always" && (set || (d !== undefined && d !== null && d !== ""))) tail.push(f.kw, String(set ? v[f.key] : d));
      } else if (f.type === "flag") {
        if (v[f.key]) tail.push(f.flag);
      } else if (f.loose) {
        const x = set ? v[f.key] : (f.emit === "always" ? d : "");
        if (x && (f.emit === "always" || String(x) !== String(d))) out.push(String(x));
      } else if (f.type === "symbols") {
        (set ? v[f.key] : (Array.isArray(d) ? d : [])).forEach((s) => out.push(f.keep ? s : shortSym(s)));
      } else if (f.type === "legs") {
        (set ? v[f.key] : []).forEach(([s, w]) => { out.push(shortSym(s)); if (w !== null && w !== undefined && w !== "") out.push(String(w)); });
      } else if (f.type === "symbol" || f.type === "code" || f.type === "text") {
        const x = set ? v[f.key] : d;
        if (x !== undefined && x !== null && x !== "") out.push(f.type === "symbol" ? shortSym(x) : String(x));
      } else {
        const x = set ? v[f.key] : d;
        if (x !== undefined && x !== null && x !== "") out.push(String(x));
      }
    }
    // Keywords and switches go after the positional words; the period words a screen reads from the end stay last.
    const endF = fieldsOf(def).find((f) => f.at === "end" && shown(f, v));
    let endWord = null;
    if (endF) { const x = v[endF.key] !== undefined && v[endF.key] !== "" ? v[endF.key] : (endF.emit === "always" ? dflt(endF, v) : ""); if (x && out[out.length - 1] === String(x)) endWord = out.pop(); }
    const all = out.concat(tail, v._extra || []);
    if (endWord) all.push(endWord);
    return all.filter((x) => x !== "" && x !== null && x !== undefined).join(" ");
  }

  /* True when every required field has a value, so the command can run without more input. */
  function complete(def, v) {
    return fieldsOf(def, true).every((f) => {
      if (!shown(f, v)) return true;
      const x = v[f.key];
      if (f.type === "symbols" || f.type === "legs") return (x || dflt(f, v) || []).length >= (f.min || 0);
      if (!f.required) return true;
      return x !== undefined && x !== null && x !== "" || (dflt(f, v) !== undefined && dflt(f, v) !== "");
    });
  }

  /* The symbols named in a set of values, in order: used to carry a screen's symbols to the next one. */
  function symbolsIn(def, v) {
    const out = [];
    fieldsOf(def, true).forEach((f) => {
      if (!shown(f, v) || f.search === false) return;
      if (f.type === "symbol" && v[f.key]) out.push(v[f.key]);
      if (f.type === "symbols") (v[f.key] || []).forEach((s) => out.push(s));
      if (f.type === "legs") (v[f.key] || []).forEach(([s]) => out.push(s));
    });
    return [...new Set(out)];
  }

  /* A command for `to` that carries over the symbols and the period of the current values. */
  function carry(to, fromV, syms) {
    const v = {};
    let si = 0;
    if (to.kind === "security") v.sym = syms[si++] || "SPY";
    for (const f of fieldsOf(to)) {
      if (f.type === "symbol" && f.key !== "other") { if (syms[si]) v[f.key] = syms[si++]; else if (f.required && f.key === "b") v[f.key] = syms[0] === "SPY" ? "QQQ" : "SPY"; }
      else if (f.type === "symbols" && f.search !== false) {
        const got = syms.slice(si, si + (f.max || 20));
        // A screen that needs two or more symbols gets broad benchmarks added, so the button opens a working screen.
        for (const b of ["SPY", "TLT", "GLD", "QQQ"]) if (got.length < (f.min || 0) && !got.includes(b)) got.push(b);
        v[f.key] = got; si = syms.length;
      }
      else if (f.type === "legs") { v[f.key] = syms.slice(si).map((s) => [s, null]); si = syms.length; }
      else if (f.key === "per" && fromV.per && choicesOf(f, v).some(([c]) => c === fromV.per)) v.per = fromV.per;
    }
    return v;
  }
  function lookup(code, kindHint) {
    return (kindHint && BY[kindHint][code]) || BY.global[code] || BY.security[code] || null;
  }
  /* Next-step commands: [{ label, code, cmd }]. */
  function nextSteps(def, v) {
    const syms = symbolsIn(def, v);
    return (def.next || []).map((n) => {
      const spec = typeof n === "string" ? { code: n } : n;
      const kindHint = syms.length === 1 && BY.security[spec.code] ? "security" : (syms.length > 1 && BY.global[spec.code] ? "global" : null);
      const to = lookup(spec.code, kindHint);
      if (!to) return null;
      const cmd = spec.cmd ? spec.cmd(v) : build(to, carry(to, v, syms));
      return { label: spec.label || to.short, code: spec.code, cmd };
    }).filter((x) => x && x.cmd);
  }

  /* The command that runs a function on one symbol, and whether it can run as it stands. */
  function forSymbol(def, sym) {
    if (def.kind === "security") return { cmd: build(def, { sym }), ready: true };
    const v = carry(def, {}, sym ? [sym] : []);
    const ok = complete(def, v);
    return { cmd: build(def, v), ready: ok };
  }
  function takesSymbol(def) {
    return def.kind === "security" || fieldsOf(def).some((f) => (f.type === "symbol" || f.type === "symbols" || f.type === "legs") && f.search !== false);
  }

  /* Short syntax line: SYMBOL GP [period], SPRD first second [period] [WIN days]. */
  function syntax(def) {
    const parts = def.kind === "security" ? ["SYMBOL", def.code] : [def.code];
    fieldsOf(def).forEach((f) => {
      const opt = !(f.required || (f.type === "symbols" || f.type === "legs") && f.min);
      let w;
      if (f.kw) w = `${f.kw} ${(f.unit || "n")}`;
      else if (f.type === "flag") w = f.flag;
      else if (f.type === "range") w = `${labelOf(f, {}).toLowerCase().replace(/,.*$/, "")} from-to`;
      else if (f.type === "symbols") w = f.search === false ? "codes…" : "symbols…";
      else if (f.type === "legs") w = "symbol weight …";
      else if (f.type === "choice") { const c = choicesOf(f, {}).map(([x]) => x).filter(Boolean); w = c.length && c.length <= 6 ? c.join("|") : labelOf(f, {}).toLowerCase(); }
      else w = labelOf(f, {}).toLowerCase().replace(/,.*$/, "");
      if (f.show && !f.kw) w += "*";
      parts.push(opt ? `[${w}]` : w);
    });
    return parts.join(" ");
  }

  /* Finder search: every word of the query must match the code, the name, the group or the search words. */
  function search(q) {
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    const pool = FUNCS.filter((d) => !d.alias);
    if (!words.length) return pool.slice();
    const hits = [];
    for (const d of pool) {
      const code = d.code.toLowerCase(), hay = `${d.name} ${d.short} ${d.words} ${d.group}`.toLowerCase(), short = d.short.toLowerCase();
      let score = 0, ok = true;
      for (const w of words) {
        if (code === w) score += 100;
        else if (code.startsWith(w)) score += 40;
        else if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay)) score += 12;
        if (short.includes(w)) score += 8; // a match in the short name ranks first: "dividend" finds DVD before CACT
        else if (hay.includes(w)) score += 4;
        else { ok = false; break; }
      }
      if (ok) hits.push([score, d]);
    }
    return hits.sort((a, b) => b[0] - a[0] || FUNCS.indexOf(a[1]) - FUNCS.indexOf(b[1])).map(([, d]) => d);
  }

  root.QF = { GROUPS, FUNCS, BY, define, fillMissing, fieldsOf, shown, dflt, labelOf, choicesOf, valueOf, isNum, shortSym,
    defFor, parse, build, complete, isRange, splitRange, joinRange, symbolsIn, nextSteps, forSymbol, takesSymbol, syntax, search, CHART_PER, R_PER };
  if (typeof module !== "undefined" && module.exports) module.exports = root.QF;
})(typeof window !== "undefined" ? window : globalThis);
