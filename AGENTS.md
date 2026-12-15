# AGENTS.md: instructions for AI coding agents

This file tells an AI agent (Codex, Claude Code, Cursor, Copilot and similar tools) how to work on QSL Terminal.

## What this project is

QSL Terminal is an open-source, self-hosted market terminal that runs in a web browser. A small Python server
(FastAPI) proxies the EODHD financial data API, keeps the API key on the server, caches answers, relays EODHD's
WebSocket price feeds and stores ideas, workspaces, watchlists and call counts in SQLite (`terminal.db`). It has an optional built-in login, a daily call limit and plug-ins (`docs/plugins.md`). The page is plain HTML, CSS and JavaScript with no build
step. Charts use TradingView Lightweight Charts 4.2.3, bundled in `terminal/static/vendor/`.

## Layout

| Path | Contents |
|---|---|
| `terminal/app.py` | FastAPI server: `/api/eodhd/<path>` proxy with an endpoint allow-list (`ALLOWED`) and per-endpoint cache times, `/api/minutes`, `/api/fund-history` (quarterly equity, net income and shares for XSEC), `/api/stream` (server-sent events from EODHD WebSockets), `/api/ideas`, `/api/usage`, `/api/health` |
| `terminal/static/terminal.js` | Every screen. `SECURITY` maps security functions (`AAPL DES`), `GLOBAL` maps market screens (`WEI`), `COVERAGE` lists the data sets |
| `terminal/static/functions.js` | One definition per function (`window.QF`): name, group, search words, fields, next steps; the parser `parse()` and writer `build()` of command lines |
| `terminal/static/assist.js` | Function finder, typing hints, settings strip, next-step buttons, symbol menu and the `HELP` pages, all built from `functions.js` |
| `terminal/static/research.js` | `GRID`, `WF` and `XSEC`: grids of base-strategy runs on prices loaded once, walk-forward folds, cross-sectional sorts |
| `terminal/static/analytics.js` | Pure calculation functions (`window.QA`): returns, CAGR, volatility, Sharpe, Sortino, drawdowns, rolling returns, correlation, seasonality, rule backtest, portfolio, earnings reaction |
| `tests/test_proxy.py` | Server tests against a fake EODHD (`httpx.MockTransport`) |
| `tests/test_research.py` | Checks the grid summary, walk-forward and cross-sectional calculations against Python |
| `tests/test_analytics.py` | Runs `analytics.js` under Node and compares each function with an independent Python calculation |
| `tests/test_browser.py` | Runs the page in Chromium and WebKit with Playwright against a simulated EODHD; fails on any JavaScript error |
| `docs/commands.md` | Every command, button and shortcut |
| `docs/deploy.md`, `deploy/` | Dockerfile, systemd unit and nginx configuration |
| `docs/plugins.md`, `docs/changelog.md` | Plug-in interface and changes by version |
| `docs/index.md`, `docs/llms.txt` | Project page (GitHub Pages) and its summary for AI models |

## Run and test

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
cp .env.example .env            # EODHD_API_KEY=...
.venv/bin/uvicorn terminal.app:app --port 8210
.venv/bin/pip install playwright && .venv/bin/python -m playwright install chromium webkit
.venv/bin/python -m pytest -q   # the analytics tests need Node.js; the browser tests need Playwright
```

## Rules for changes

- Keep the EODHD key on the server. The browser must never receive it, and error messages must not echo it.
- A new EODHD endpoint needs an entry in `ALLOWED` in `terminal/app.py` with a cache time.
- Put calculations in `analytics.js` as pure functions, and add a test in `tests/test_analytics.py` that compares
  them with an independent Python calculation.
- A new command goes in `SECURITY` or `GLOBAL`, gets a definition in `functions.js` (which also puts it in `HELP`) and a
  line in `docs/commands.md`; a new data set also goes in `COVERAGE` (the `DATA` screen). A test checks that every
  command in `docs/commands.md` has a definition.
- A screen keeps reading its own arguments. A definition's fields must describe them so that `build(parse(cmd))` draws
  the same screen as `cmd`; add the command to `SAME_SCREEN` in `tests/test_browser.py`.
- Rule tests (`BT`) act on a signal at the next day's close. Keep that rule: no look-ahead.
- No build step and no framework on the page: plain JavaScript in the browser's global scope.
- A fixed screen bug gets a browser test in `tests/test_browser.py` that fails when the bug is put back.
- Extensions specific to one organisation belong in a plug-in, not in the terminal's own files.
- Every figure the page shows names its source, asset, period and unit; exports carry the same labels.
