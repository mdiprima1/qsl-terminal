# Changelog

## 1.5.1 — 21 December 2026

- **Home screen.** `IMOV` (the 10 best and 10 worst S&P 500 members today) moves to the second panel, in place of `MOVERS`, and futures (`FUT`) return to the third. `MOVERS` still runs from the command line and from `IMOV`'s next steps. A browser that remembers the old home panels moves to the new ones once; a panel chosen by hand later is kept.
- The page loads its scripts at an address that carries the version, so a browser runs the new code after each release instead of a stored copy.

## 1.5.0 — 21 December 2026

- **`IMOV`: index movers.** The 10 best and 10 worst members of the S&P 500 today, in the market overview's table style: code, company, last price, 1-day, 1-month and year-to-date change, and a 1-month line. A line at the top counts the members up and down. `IMOV NDX.INDX` and `IMOV DJI.INDX` rank the Nasdaq 100 and the Dow Jones; a number from 3 to 25 sets the lines at each end. The ranking uses one live quote per member, which EODHD counts as one call each (about 503 for the S&P 500), so the screen refreshes every 10 minutes and only while quotes are still arriving.
- **Home screen.** The third panel opens `IMOV` instead of `FUT` (changed in 1.5.1).

## 1.4.0 — 15 December 2026

Three screens that test whether a strategy idea holds up beyond its best backtest. Their calculations are in `analytics.js` and are checked against an independent Python calculation (`tests/test_research.py`).

- **`GRID`: parameter map.** Runs `BT`, `SPRD`, `ROT` or `EVT` once for every combination of one or two settings written as ranges (`LB 1-12`, `SMA 50-250/25`), on prices loaded once. Each cell is one run with the base screen's own rules, measured over one common period; a browser test checks that a cell equals the base screen's figure. Shows Sharpe, CAGR, maximum drawdown or turnover, the best setting and the median of its eight neighbours, the isolated peak (the setting that beats its own neighbours by the most), and how many settings beat the baseline (buy and hold, equal weight or zero). Clicking a cell opens that run.
- **`WF`: walk-forward test.** On each fitting period of 2 to 10 years, the grid's best setting by Sharpe or CAGR is chosen and run on the next calendar year or years. The trade between two chosen settings is charged at the strategy's cost. Shows the out-of-sample line against the baseline, the folds, in-sample and out-of-sample Sharpe, their ratio and the setting changes.
- **`XSEC`: cross-sectional sort.** Ranks the current members of the S&P 500, Nasdaq 100 or Dow Jones each month or quarter on 12-1 momentum, low volatility, 1-month reversal, book-to-price or return on equity, in 3, 5 or 10 groups. Shows the information coefficient (mean, t-statistic, share positive, decay over 12 months), returns by group, the top group less the bottom, turnover, and a warning that today's members leave out companies that left the index. Value and quality use only quarterly statements already filed at each date, through the new server route `/api/fund-history/<symbol>`, which passes four fields instead of the full fundamentals answer.
- **`ROT` costs.** `COST bps` charges each change of holdings per unit of weight traded; the default stays 0. `GRID` and `WF` charge 5.
- Definitions, settings strips with from–to controls for ranges, and next steps for the three screens; `BT`, `ROT`, `SPRD` and `EVT` offer `GRID` and `WF` as next steps.

## 1.3.0 — 15 December 2026

Every function can now be found and run without knowing its command. The command line works as before.

- **One definition per function.** `terminal/static/functions.js` gives each function (72 definitions) its name, group, search words, settings (with their order, defaults and help) and next steps. The aids below and the `HELP` pages are built from these definitions, so help cannot go out of date. Plug-ins add their own definitions with `define` ([plugins.md](plugins.md)).
- **Function finder.** Ctrl K or the FUNCTIONS button searches by code, name or plain words, in eight groups: Company; Charts and statistics; News and ownership; Strategy research; Markets; Rates, credit and economy; Calendars; Reference and workspace. A function that takes a symbol runs on the panel's current symbol.
- **Typing hints.** A list under the command line shows the settings of the function being typed and their current values. Tab completes, the arrows choose, Escape hides, F1 opens the function's help page.
- **Settings strip.** Fields under each command line: symbol search boxes, buttons for short lists, drop-downs for long ones, − and + for numbers, and RUN. A field change rewrites the command line; typing in the command line moves the fields.
- **Next-step buttons.** Each panel offers two to four follow-on functions with the symbols and period carried over, for example `CORR` → `SPRD`, `COMP`, `PORT`.
- **Symbol menu.** A symbol in a table, a `COMP` legend or a news line opens a menu of functions; Ctrl and click opens the next panel.
- **`HELP code`.** One function's page: settings, defaults, example, next steps.
- **`TECH` periods.** `AAPL TECH RSI 14 5Y` charts the indicator over a chart period; the default stays one year.
- Tests: every command in `commands.md` has a definition, and 20 commands draw the same screen typed by hand and written back from their settings.

## 1.2.0 — 15 December 2026

Four screens for developing strategy ideas visually. Their calculations are in `analytics.js` and are checked against an independent Python calculation.

- **`SPRD A B`: pair spread.** Price ratio with its rolling average, relative total return, z-score of the log ratio against its rolling mean (past data only), beta, rolling 60-day correlation, and a mean-reversion backtest on the z-score with entry, exit and cost settings.
- **`EVT symbol condition`: what happened next.** Forward returns 1 to 250 trading days after a condition (a fall or rise of a given size, a drawdown, a cross of a moving average, an RSI level, or another series such as the VIX crossing a level), against all days, with the episodes marked on the price chart and the distribution of 20-day returns.
- **`ROT symbols`: momentum rotation.** Each month end holds the top N assets by their return over the last 1 to 12 months, with an optional absolute filter that holds cash instead, against equal weight; shows the ranking at each month end.
- **`symbol ROLL`: rolling statistics.** Return, volatility, Sharpe ratio and beta to the S&P 500 over 3-month to 3-year windows.

## 1.1.0 — 15 December 2026

- **Plug-ins.** `TERMINAL_PLUGINS` loads Python modules that add server routes and page commands ([plugins.md](plugins.md)).
- **Built-in login.** `TERMINAL_USERS` or `TERMINAL_PASSWORD` turns on HTTP basic authentication without a separate web server. `/api/health` stays open for monitoring.
- **Daily call limit.** `TERMINAL_DAILY_CALL_LIMIT` caps the estimated EODHD calls per UTC day. Each endpoint counts by EODHD's published weight, for example 10 for fundamentals.
- **Workspaces.** `WS SAVE name` keeps the four panels and the layout on the server for your login; `WS name` reopens them.
- **Watchlist on the server.** The watchlist at the top follows your login between browsers.
- **Daily-close fallback.** When EODHD has no live quote, or an older one than its latest daily close, the terminal shows the daily close and marks it. The overview now shows the US dollar index (DXY) instead of an ETF.
- **Narrow screens.** On phones and small tablets the terminal shows one panel at a time, chosen with P1 to P4.
- **Docker.** `deploy/Dockerfile` builds a container image.
- **Browser tests.** Every change now runs the page in Chromium and in WebKit, Safari's engine, with recorded test data.
- **Storage.** The terminal keeps all its data in `terminal.db`; a version 1.0 `ideas.db` is carried over on first start.

## 1.0.0 — 15 December 2026

First public release.
