# Changelog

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
