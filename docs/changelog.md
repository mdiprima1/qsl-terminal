# Changelog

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
