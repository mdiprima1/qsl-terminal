# AGENTS.md: instructions for AI coding agents

This file tells an AI agent (Codex, Claude Code, Cursor, Copilot and similar tools) how to work on QSL Terminal.

## What this project is

QSL Terminal is an open-source, self-hosted market terminal that runs in a web browser. A small Python server
(FastAPI) proxies the EODHD financial data API, keeps the API key on the server, caches answers, relays EODHD's
WebSocket price feeds and stores research ideas in SQLite. The page is plain HTML, CSS and JavaScript with no build
step. Charts use TradingView Lightweight Charts 4.2.3, bundled in `terminal/static/vendor/`.

## Layout

| Path | Contents |
|---|---|
| `terminal/app.py` | FastAPI server: `/api/eodhd/<path>` proxy with an endpoint allow-list (`ALLOWED`) and per-endpoint cache times, `/api/minutes`, `/api/stream` (server-sent events from EODHD WebSockets), `/api/ideas`, `/api/usage`, `/api/health` |
| `terminal/static/terminal.js` | Every screen. `SECURITY` maps security functions (`AAPL DES`), `GLOBAL` maps market screens (`WEI`), `HELP` and `COVERAGE` list them |
| `terminal/static/analytics.js` | Pure calculation functions (`window.QA`): returns, CAGR, volatility, Sharpe, Sortino, drawdowns, rolling returns, correlation, seasonality, rule backtest, portfolio, earnings reaction |
| `tests/test_proxy.py` | Server tests against a fake EODHD (`httpx.MockTransport`) |
| `tests/test_analytics.py` | Runs `analytics.js` under Node and compares each function with an independent Python calculation |
| `docs/commands.md` | Every command, button and shortcut |
| `docs/deploy.md`, `deploy/` | systemd unit and nginx configuration |
| `docs/index.md`, `docs/llms.txt` | Project page (GitHub Pages) and its summary for AI models |

## Run and test

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
cp .env.example .env            # EODHD_API_KEY=...
.venv/bin/uvicorn terminal.app:app --port 8210
.venv/bin/python -m pytest -q   # 32 tests; the analytics tests need Node.js
```

## Rules for changes

- Keep the EODHD key on the server. The browser must never receive it, and error messages must not echo it.
- A new EODHD endpoint needs an entry in `ALLOWED` in `terminal/app.py` with a cache time.
- Put calculations in `analytics.js` as pure functions, and add a test in `tests/test_analytics.py` that compares
  them with an independent Python calculation.
- A new command goes in `SECURITY` or `GLOBAL`, in `HELP` and in `docs/commands.md`; a new data set also goes in
  `COVERAGE` (the `DATA` screen).
- Rule tests (`BT`) act on a signal at the next day's close. Keep that rule: no look-ahead.
- No build step and no framework on the page: plain JavaScript in the browser's global scope.
- Every figure the page shows names its source, asset, period and unit; exports carry the same labels.
