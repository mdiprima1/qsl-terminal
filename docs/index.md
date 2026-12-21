---
title: QSL Terminal — open-source market terminal on the EODHD API
description: A free, self-hosted, keyboard-driven market terminal in the browser. Four panels, cross-asset overview, every EODHD All-In-One data set, research tools, live streaming. MIT license.
---

# QSL Terminal

QSL Terminal is a free, open-source market terminal that runs in your browser on your own [EODHD](https://eodhd.com) API key. You type a symbol and a function, for example `AAPL DES` or `SPY STATS`, and a panel shows the answer. Four panels sit side by side, in the manner of professional market terminals.

![The four-panel home screen](screenshots/home-overview.png)

**Source code, install guide and license:** [github.com/mdiprima1/qsl-terminal](https://github.com/mdiprima1/qsl-terminal)

## Screenshots

**`GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3` — Sharpe ratio for every combination of two settings, with the best setting, its neighbours and the isolated peak**

![Sharpe ratio of a momentum rotation for 36 combinations of lookback and number of assets held](screenshots/parameter-grid.png)

**`WF ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3 FIT 5Y TEST 1Y` — walk-forward test: in-sample and out-of-sample Sharpe, the folds and the setting chosen each year**

![Walk-forward test: the setting chosen on five years, run on the next year, against equal weight](screenshots/walk-forward.png)

**`XSEC GSPC.INDX MOM Q5 M 2004` — S&P 500 members sorted on momentum: information coefficient, returns by group and how fast the signal fades**

![S&P 500 members sorted on 12-1 month momentum into five groups](screenshots/cross-sectional-sort.png)

**Ctrl K — the function finder searches every function by code, name or plain words; under each command line, the settings strip**

![The function finder searching for dividend, over four panels with their settings strips](screenshots/function-finder.png)

**Typing hints — the settings of the function being typed, what each means and its current value; Tab completes**

![Typing hints listing the settings of ROT while the command is typed](screenshots/typing-hints.png)

**Symbol menu — a click on a symbol in any table or news line opens a menu of functions; Ctrl and click opens the next panel**

![The menu of functions that opens on a symbol in the US movers table](screenshots/symbol-menu.png)

**`SPRD SPY QQQ` — price ratio, z-score with entry and exit bands, and a mean-reversion backtest**

![SPY against QQQ spread](screenshots/pair-spread.png)

**`EVT SPY WHEN VIX.INDX ABOVE 30` — SPY's returns after the VIX crossed above 30, against all days**

![Event study](screenshots/event-study.png)

**`ROT SPY EFA EEM TLT GLD LB 6 TOP 2 ABS` — momentum rotation with the ranking at each month end**

![Momentum rotation](screenshots/momentum-rotation.png)

**`SPY ROLL` — rolling 1-year return, volatility and Sharpe ratio**

![Rolling statistics](screenshots/rolling-statistics.png)

**`NVDA DES` — company profile, key figures, valuation, ownership, analyst ratings and identifiers**

![company profile, key figures, valuation, ownership, analyst ratings and identifiers](screenshots/company-description.png)

**`SPY GP 5Y` — daily candles with the 50-day and 200-day averages and volume**

![daily candles with the 50-day and 200-day averages and volume](screenshots/price-chart.png)

**`SPY STATS 20Y` — CAGR, volatility, Sharpe, maximum drawdown, rolling returns, calendar years, price and drawdown chart**

![CAGR, volatility, Sharpe, maximum drawdown, rolling returns, calendar years, price and drawdown chart](screenshots/risk-and-return.png)

**`BT SPY SMA 200` and `BT QQQ MOM 12` — quick rule tests against buy and hold**

![quick rule tests against buy and hold](screenshots/rule-backtest.png)

**`CCMP GROWTH G20 20Y` — the G20 ranked on GDP growth, with 20 years of history**

![the G20 ranked on GDP growth, with 20 years of history](screenshots/country-comparison.png)

**`RV NVDA AMD AVGO QCOM TXN MU ADI INTC` — eight chipmakers on 17 figures, with the group median and revenue history**

![eight chipmakers on 17 figures, with the group median and revenue history](screenshots/peer-comparison.png)

**`YCRV` and `RATES` — the US Treasury curve with its changes, central-bank and overnight rates, funding spreads**

![the US Treasury curve with its changes, central-bank and overnight rates, funding spreads](screenshots/yield-curve-and-rates.png)

**`CORR ... 5Y` and `SPY SEAS MAX` — a correlation table and SPY's average return by month since 1993**

![a correlation table and SPY's average return by month since 1993](screenshots/correlation-and-seasonality.png)

**`ERX AAPL MSFT NVDA` — the price move after each earnings report, for beats and misses**

![the price move after each earnings report, for beats and misses](screenshots/earnings-reaction.png)

**`COMP SPY QQQ GLD TLT 10Y` — total returns rebased to 100, with each one's CAGR**

![total returns rebased to 100, with each one's CAGR](screenshots/total-return-comparison.png)

**`AAPL TECH MACD` — technical indicators computed by EODHD**

![technical indicators computed by EODHD](screenshots/technical-indicator.png)

## Features

- No commands to memorise: a function finder (Ctrl K), hints that explain each setting as you type, a row of fields under each command line, next-step buttons and a menu on every symbol.
- A cross-asset home screen: about 50 markets, the best and worst S&P 500 members today, futures prices and the next two days of releases and earnings.
- All 47 data sets in the EODHD All-In-One plan: prices (end-of-day, intraday, live, tick), fundamentals, financial statements, earnings, dividends, insider trades, SEC filings, news and sentiment, calendars, US Treasury and central-bank rates, government bonds, credit and sovereign risk, commodities, property prices, macro indicators, screener.
- Comparisons: countries on one World Bank indicator, stocks with industry peers, total returns with the compound annual growth rate.
- Robustness tools: parameter maps (`GRID`), walk-forward tests (`WF`) and cross-sectional sorts of index members (`XSEC`).
- Research tools: risk and return statistics, correlation tables, seasonality, quick rule backtests, rebalanced portfolios, price reaction to earnings.
- Live streaming of US trades, currencies and crypto; export of every table to CSV and every chart to PNG; a research-idea log.
- The API key stays on the server. Python (FastAPI) server, plain JavaScript page, no build step.

## Documentation

- [Command reference](commands.md)
- [Running it on a server](deploy.md)
- [Summary for AI models (llms.txt)](llms.txt)

Made by Quant Strategy Lab (QSL). MIT license. An information tool; it gives no investment advice.
