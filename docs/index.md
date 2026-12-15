---
title: QSL Terminal — open-source market terminal on the EODHD API
description: A free, self-hosted, keyboard-driven market terminal in the browser. Four panels, cross-asset overview, every EODHD All-In-One data set, research tools, live streaming. MIT licence.
---

# QSL Terminal

QSL Terminal is a free, open-source market terminal that runs in your browser on your own [EODHD](https://eodhd.com) API key. You type a symbol and a function, for example `AAPL DES` or `SPY STATS`, and a panel shows the answer. Four panels sit side by side, in the manner of professional market terminals.

![The four-panel home screen](screenshot.png)

**Source code, install guide and licence:** [github.com/mdiprima1/qsl-terminal](https://github.com/mdiprima1/qsl-terminal)

## Features

- A cross-asset home screen: about 50 markets, US movers, futures prices and the next two days of releases and earnings.
- All 47 data sets in the EODHD All-In-One plan: prices (end-of-day, intraday, live, tick), fundamentals, financial statements, earnings, dividends, insider trades, SEC filings, news and sentiment, calendars, US Treasury and central-bank rates, government bonds, credit and sovereign risk, commodities, property prices, macro indicators, screener.
- Comparisons: countries on one World Bank indicator, stocks with industry peers, total returns with the compound annual growth rate.
- Research tools: risk and return statistics, correlation tables, seasonality, quick rule backtests, rebalanced portfolios, price reaction to earnings.
- Live streaming of US trades, currencies and crypto; export of every table to CSV and every chart to PNG; a research-idea log.
- The API key stays on the server. Python (FastAPI) server, plain JavaScript page, no build step.

## Documentation

- [Command reference](commands.md)
- [Running it on a server](deploy.md)
- [Summary for AI models (llms.txt)](llms.txt)

Made by Quant Strategy Lab (QSL). MIT licence. An information tool; it gives no investment advice.
