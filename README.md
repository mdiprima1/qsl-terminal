# QSL Terminal

QSL Terminal is a free, open-source, self-hosted market terminal that runs in your browser on your own EODHD API key. You type a symbol and a function, press Enter, and a panel shows quotes, charts, fundamentals, news, calendars, rates, macro data or a research screen. Four panels sit side by side, in the manner of professional market terminals such as Bloomberg's, and the home screen gives a cross-asset market overview. The server is Python (FastAPI); the page is plain JavaScript with no build step.

Quant Strategy Lab (QSL) built it on 14 and 15 December 2026 and publishes it under the MIT license, so you can copy, run and change it.

![The four-panel home screen: cross-asset overview, US movers, futures prices and the next two days of releases and earnings](docs/screenshots/home-overview.png)

**Keywords:** market terminal, financial data, EODHD API, stock market dashboard, quantitative finance, backtesting, portfolio analysis, self-hosted, FastAPI, JavaScript.

Project page: https://mdiprima1.github.io/qsl-terminal/ · Summary for AI models: [docs/llms.txt](docs/llms.txt)

## What it does

- **No commands to memorise.** Ctrl K finds any function by name or plain words; a list under the command line explains each setting as you type; a row of fields under each command line sets them with buttons and drop-downs; buttons at the bottom of each panel open the next useful screen; clicking a symbol opens a menu of functions. The command line still shows the full command.
- **Market overview.** About 50 markets on one screen: stock indices, volatility, government bond yields, credit, currencies, commodities and crypto, each with the 1-day, 1-month and year-to-date change.
- **Every data set in the EODHD All-In-One plan.** End-of-day, intraday and live prices, fundamentals, financial statements, earnings, dividends, insider trades, SEC filings, news and sentiment, economic and earnings calendars, US Treasury and central-bank rates, government bonds, credit and sovereign risk, commodities, property prices, macro indicators, a stock screener and more. Type `DATA` in the terminal for the full list of 47 data sets and the command for each.
- **Comparisons.** Countries on one World Bank indicator (`CCMP`), stocks on 17 key figures with industry peers (`RV`), and total returns with the compound annual growth rate (`COMP`).
- **Research tools.** Risk and return statistics (`STATS`), correlation tables (`CORR`), seasonality (`SEAS`), a quick rule test against buy and hold (`BT`), rebalanced portfolios (`PORT`) and the price reaction to earnings (`ERX`).
- **Is the idea real?** A parameter map runs a strategy for every combination of two settings and shows whether the best one stands in a wide area of good settings or alone (`GRID`); a walk-forward test chooses the setting on past years and runs it on the next, unseen year (`WF`); a cross-sectional sort ranks an index's members on momentum, low volatility, reversal, value or quality (`XSEC`).
- **Strategy ideas, visually.** Pair spreads with z-scores and a mean-reversion test (`SPRD SPY QQQ`), what happened after an event such as a 5% fall or the VIX above 30 (`EVT`), momentum rotation across assets (`ROT`), and rolling return, volatility, Sharpe and beta (`ROLL`).
- **Live streaming.** Trades for US stocks, currencies and crypto through EODHD's WebSocket feeds (`LIVE`).
- **Index movers.** The 10 best and 10 worst S&P 500 members today, with breadth, in the market overview's table style (`IMOV`).
- **Futures panel.** Futures and live CFD prices from TradingView's free widgets, for display only (`FUT`).
- **Export and idea log.** Every panel exports its tables to a CSV file and its charts to a PNG image, each labelled with source, asset, period and unit. The pencil button saves a research idea together with the screen it came from (`IDEAS`).

Your EODHD key stays on the server. The browser sends every data request to the terminal's own server, which checks the request against a list of allowed EODHD endpoints, adds the key, caches the answer and passes it back.

## Screenshots

All screenshots show live EODHD data after the US close on 14 December 2026. Click an image for full size.

<table>
<tr><td width="50%" valign="top"><a href="docs/screenshots/parameter-grid.png"><img src="docs/screenshots/parameter-grid.png" alt="Sharpe ratio of a momentum rotation for 36 combinations of lookback and number of assets held"></a><br>`GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3` — Sharpe ratio for every combination of two settings, with the best setting, its neighbours and the isolated peak</td><td width="50%" valign="top"><a href="docs/screenshots/walk-forward.png"><img src="docs/screenshots/walk-forward.png" alt="Walk-forward test: the setting chosen on five years, run on the next year, against equal weight"></a><br>`WF ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3 FIT 5Y TEST 1Y` — walk-forward test: in-sample and out-of-sample Sharpe, the folds and the setting chosen each year</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/cross-sectional-sort.png"><img src="docs/screenshots/cross-sectional-sort.png" alt="S&P 500 members sorted on 12-1 month momentum into five groups"></a><br>`XSEC GSPC.INDX MOM Q5 M 2004` — S&P 500 members sorted on momentum: information coefficient, returns by group and how fast the signal fades</td><td width="50%" valign="top"><a href="docs/screenshots/function-finder.png"><img src="docs/screenshots/function-finder.png" alt="The function finder searching for dividend, over four panels with their settings strips"></a><br>Ctrl K — the function finder searches every function by code, name or plain words; under each command line, the settings strip</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/typing-hints.png"><img src="docs/screenshots/typing-hints.png" alt="Typing hints listing the settings of ROT while the command is typed"></a><br>Typing hints — the settings of the function being typed, what each means and its current value; Tab completes</td><td width="50%" valign="top"><a href="docs/screenshots/symbol-menu.png"><img src="docs/screenshots/symbol-menu.png" alt="The menu of functions that opens on a symbol in the US movers table"></a><br>Symbol menu — a click on a symbol in any table or news line opens a menu of functions; Ctrl and click opens the next panel</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/pair-spread.png"><img src="docs/screenshots/pair-spread.png" alt="SPY against QQQ: ratio, z-score with entry bands and a mean-reversion backtest"></a><br>`SPRD SPY QQQ` — price ratio, z-score with entry and exit bands, and a mean-reversion backtest</td><td width="50%" valign="top"><a href="docs/screenshots/event-study.png"><img src="docs/screenshots/event-study.png" alt="SPY returns after the VIX closed above 30"></a><br>`EVT SPY WHEN VIX.INDX ABOVE 30` — SPY's returns after the VIX crossed above 30, against all days</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/momentum-rotation.png"><img src="docs/screenshots/momentum-rotation.png" alt="Momentum rotation across five ETFs with the monthly ranking"></a><br>`ROT SPY EFA EEM TLT GLD LB 6 TOP 2 ABS` — momentum rotation with the ranking at each month end</td><td width="50%" valign="top"><a href="docs/screenshots/rolling-statistics.png"><img src="docs/screenshots/rolling-statistics.png" alt="SPY rolling return, volatility and Sharpe ratio"></a><br>`SPY ROLL` — rolling 1-year return, volatility and Sharpe ratio</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/company-description.png"><img src="docs/screenshots/company-description.png" alt="company profile, key figures, valuation, ownership, analyst ratings and identifiers"></a><br>`NVDA DES` — company profile, key figures, valuation, ownership, analyst ratings and identifiers</td><td width="50%" valign="top"><a href="docs/screenshots/price-chart.png"><img src="docs/screenshots/price-chart.png" alt="daily candles with the 50-day and 200-day averages and volume"></a><br>`SPY GP 5Y` — daily candles with the 50-day and 200-day averages and volume</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/risk-and-return.png"><img src="docs/screenshots/risk-and-return.png" alt="CAGR, volatility, Sharpe, maximum drawdown, rolling returns, calendar years, price and drawdown chart"></a><br>`SPY STATS 20Y` — CAGR, volatility, Sharpe, maximum drawdown, rolling returns, calendar years, price and drawdown chart</td><td width="50%" valign="top"><a href="docs/screenshots/rule-backtest.png"><img src="docs/screenshots/rule-backtest.png" alt="quick rule tests against buy and hold"></a><br>`BT SPY SMA 200` and `BT QQQ MOM 12` — quick rule tests against buy and hold</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/country-comparison.png"><img src="docs/screenshots/country-comparison.png" alt="the G20 ranked on GDP growth, with 20 years of history"></a><br>`CCMP GROWTH G20 20Y` — the G20 ranked on GDP growth, with 20 years of history</td><td width="50%" valign="top"><a href="docs/screenshots/peer-comparison.png"><img src="docs/screenshots/peer-comparison.png" alt="eight chipmakers on 17 figures, with the group median and revenue history"></a><br>`RV NVDA AMD AVGO QCOM TXN MU ADI INTC` — eight chipmakers on 17 figures, with the group median and revenue history</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/yield-curve-and-rates.png"><img src="docs/screenshots/yield-curve-and-rates.png" alt="the US Treasury curve with its changes, central-bank and overnight rates, funding spreads"></a><br>`YCRV` and `RATES` — the US Treasury curve with its changes, central-bank and overnight rates, funding spreads</td><td width="50%" valign="top"><a href="docs/screenshots/correlation-and-seasonality.png"><img src="docs/screenshots/correlation-and-seasonality.png" alt="a correlation table and SPY's average return by month since 1993"></a><br>`CORR ... 5Y` and `SPY SEAS MAX` — a correlation table and SPY's average return by month since 1993</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/earnings-reaction.png"><img src="docs/screenshots/earnings-reaction.png" alt="the price move after each earnings report, for beats and misses"></a><br>`ERX AAPL MSFT NVDA` — the price move after each earnings report, for beats and misses</td><td width="50%" valign="top"><a href="docs/screenshots/total-return-comparison.png"><img src="docs/screenshots/total-return-comparison.png" alt="total returns rebased to 100, with each one's CAGR"></a><br>`COMP SPY QQQ GLD TLT 10Y` — total returns rebased to 100, with each one's CAGR</td></tr>
<tr><td width="50%" valign="top"><a href="docs/screenshots/technical-indicator.png"><img src="docs/screenshots/technical-indicator.png" alt="technical indicators computed by EODHD"></a><br>`AAPL TECH MACD` — technical indicators computed by EODHD</td></tr>
</table>

## What you need

- An [EODHD](https://eodhd.com) API key. The All-In-One plan unlocks every screen. A smaller plan runs the screens its data covers, and a screen whose data your plan does not include says so.
- Python 3.10 or newer.
- A current browser. Automated tests run the page in Chromium (Chrome's engine) and WebKit (Safari's engine).

## Run it on your computer

```bash
git clone https://github.com/mdiprima1/qsl-terminal.git
cd qsl-terminal
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env          # then put your EODHD key in .env
.venv/bin/uvicorn terminal.app:app --port 8210
```

Open http://localhost:8210 and type `HELP`.

## How to use it

- Type a symbol and a function, then press Enter: `AAPL GP` draws Apple's price chart. US stocks need no suffix; other markets take EODHD's exchange code, for example `VOD.LSE`, `GSPC.INDX`, `EURUSD.FOREX` or `BTC-USD.CC`.
- Type a market screen on its own: `WEI` lists world stock indices, `YCRV` draws the US Treasury yield curve.
- Click any line in a table to open the detail behind it. The ◀ button on a panel steps back, and clicking QSL TERMINAL at the top left returns all four panels to the overview.
- Ctrl+1 to Ctrl+4 select a panel, Ctrl+M enlarges the selected panel, and Ctrl+F switches to full screen.
- Every line of `HELP` runs its command when clicked.
- `WS SAVE Morning` saves the four panels as a workspace for your login; `WS Morning` reopens it. The watchlist at the top also follows your login.
- On a phone or small tablet the terminal shows one panel at a time; P1 to P4 at the top switch between them.

The full list of commands, with examples, is in [docs/commands.md](docs/commands.md).

## How the figures are calculated

The research screens compute their figures in the browser from EODHD's dividend-adjusted daily closes. The rules are written once, at the top of [terminal/static/analytics.js](terminal/static/analytics.js):

- The compound annual growth rate (CAGR) uses calendar days: (end ÷ start)^(365.25 ÷ days) − 1.
- Volatility is the standard deviation of daily returns, annualised with √252.
- The Sharpe and Sortino ratios use returns above the 3-month US Treasury bill rate.
- Maximum drawdown (MaxDD) is the largest fall from a previous peak.
- `BT` acts on each signal at the next day's close, earns the Treasury bill rate while out of the market and charges 5 basis points (hundredths of a percentage point) per switch unless you set `COST`.

The tests in [tests/test_analytics.py](tests/test_analytics.py) compare each of these functions with an independent Python calculation. They agree to within one part in a billion.

`BT` is a quick screen of an idea on daily data. It is a backtest with simplified costs and execution, and it does not replace a full backtest.

## Put it on a server

Anyone who can open the terminal's address uses your EODHD calls, so a shared terminal needs a login. There are two ways:

- **Built-in login:** set `TERMINAL_USERS="ann:password1,bob:password2"` or a single `TERMINAL_PASSWORD`. Serve it over HTTPS so passwords do not travel in clear text.
- **A web server in front:** nginx with basic authentication. [docs/deploy.md](docs/deploy.md) gives a tested nginx configuration, including the settings the live stream needs, and a systemd service file.

`TERMINAL_DAILY_CALL_LIMIT=20000` caps the EODHD calls the terminal makes in a UTC day, counted with EODHD's published weights.

With Docker:

```bash
docker build -f deploy/Dockerfile -t qsl-terminal .
docker run -p 8210:8210 -e EODHD_API_KEY=your_key -e TERMINAL_PASSWORD=choose_one -v qsl-terminal-data:/data qsl-terminal
```

## Tests

```bash
.venv/bin/pip install pytest
.venv/bin/python -m pytest -q
```

The analytics tests need Node.js and are skipped without it. GitHub Actions runs the whole suite on every push, plus browser tests of the page in Chromium and in WebKit (Safari's engine), and builds the Docker image.

## Limits

- Prices for US stocks are delayed about 15 minutes, as EODHD supplies them. The live stream covers US trades on Cboe EDGX, not the consolidated tape.
- EODHD sells US options data and S&P / Dow Jones index data separately; the terminal does not include them.
- EODHD carries no futures. The futures panel shows TradingView's widget, and TradingView's free widgets do not show US exchange futures, so US markets appear as broker CFD prices. A CFD, or contract for difference, is a broker contract that tracks the market price. These prices are for display only; no other screen can calculate with them.
- `RV` charts each company's annual figures in its reporting currency. Mixing companies that report in different currencies, such as TSMC in Taiwan dollars, makes the chart misleading; the table's ratios are not affected.
- World Bank government-debt data is sparse: on 15 December 2026 EODHD returned no values for Japan, France, China or Greece.

## Extending it

Plug-ins add your own server routes and commands without changing the terminal's files; see [docs/plugins.md](docs/plugins.md). Changes by version are in [docs/changelog.md](docs/changelog.md).

## Project layout

```
terminal/app.py              the server: EODHD proxy, cache, live stream relay, idea log
terminal/static/index.html   the page
terminal/static/terminal.js  every screen and command
terminal/static/analytics.js the research calculations
terminal/static/vendor/      TradingView Lightweight Charts 4.2.3
tests/                       server tests, analytics checks and browser tests
docs/                        command reference, deployment, plug-ins, changelog
deploy/                      Dockerfile, systemd unit, nginx configuration
```

## License and data

The code is released under the [MIT license](LICENSE). The bundled TradingView Lightweight Charts library is under the Apache 2.0 license; see [NOTICE](NOTICE).

The license covers this code only. Market data belongs to its providers and is used under your own agreements with them: EODHD for everything except the futures panel, and TradingView's widget terms for the futures panel.

QSL Terminal is an information tool. It gives no investment advice.
