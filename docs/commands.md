# QSL Terminal commands

A command is typed into a panel's command line and runs when you press Enter. Since version 1.3 every command can also be built without typing it:

- **Function finder.** Ctrl K, or the FUNCTIONS button at the top, searches every function by code, name or plain words such as "dividend" or "mean reversion". Enter runs the function on the panel's current symbol; Ctrl+Enter runs it in the next panel.
- **Typing hints.** While you type, a list under the command line shows the settings the function takes, what each one means and its current value. Tab completes the word, the up and down arrows choose, Escape hides the list, F1 opens the function's help page.
- **Settings strip.** A row of fields under each command line. Changing a field rewrites the command line, and typing in the command line moves the fields. RUN does the same as Enter.
- **Next-step buttons.** At the bottom of each panel, two to four buttons open the next useful function with the symbols and period carried over.
- **Symbol menu.** Clicking a symbol in a table, chart legend or news line opens a short menu of functions to run on it. Ctrl and click (Cmd and click on a Mac) opens the result in the next panel.

The command line always shows the full command, so it can be copied, edited, saved to IDEAS or typed again. A command written by the strip runs exactly as the same command typed by hand. All five aids, and the HELP pages, are built from one definition per function in `terminal/static/functions.js`.

There are two kinds of command:

- **Security functions** take a symbol first: `AAPL DES`, `MSFT GP 5Y`.
- **Market screens** stand alone or take a list: `WEI`, `CORR SPY TLT GLD`.

Symbols follow EODHD's codes. US stocks and ETFs need no suffix (`AAPL`, `SPY`). Other markets take an exchange code: `VOD.LSE`, `SAP.XETRA`, `GSPC.INDX` (indices), `EURUSD.FOREX`, `BTC-USD.CC` (crypto), `US10Y.GBOND` (government bonds), `EURIBOR3M.MONEY` (money market). `SRCH` finds a code by name, and `EXCH` lists the exchanges.

Where a command takes a period, use `1M 3M 6M YTD 1Y 2Y 5Y 10Y MAX` for charts and `1Y 3Y 5Y 10Y 20Y MAX` for the research tools.

## Security functions

| Command | What it shows |
|---|---|
| `AAPL DES` | Profile, key figures, valuation, trading data, analyst ratings, dividends, identifiers, logo; ETF and mutual-fund data where they apply |
| `AAPL QR` | Extended US quote: bid, ask, sizes and every field EODHD supplies |
| `AAPL GP [period]` | Daily candlestick chart with the 50-day and 200-day averages and volume |
| `AAPL GIP [1M\|5M\|1H]` | Intraday chart. Recent history plus the current session's minute bars from the live feed |
| `AAPL STATS [period]` | Return, risk and risk-adjusted figures, rolling returns, calendar years, price and drawdown chart |
| `AAPL ROLL [period] [W3M\|W6M\|W1Y\|W3Y]` | Rolling return, volatility, Sharpe ratio and beta to the S&P 500 over the chosen window |
| `AAPL SEAS [period]` | Average return by calendar month and by weekday |
| `AAPL TECH [indicator] [length] [period]` | Technical indicators computed by EODHD: SMA, EMA, WMA, BBANDS, SAR, RSI, MACD, STOCH, STOCHRSI, ATR, ADX, CCI, WILLR, STDDEV, VOLAT, SLOPE, BETA, AVGVOL; chart periods as for `GP`, default 1Y |
| `AAPL HP [period]` | Table of daily prices |
| `AAPL HMC` | History of the company's total market value |
| `AAPL FA [IS\|BS\|CF] [A\|Q]` | Income statement, balance sheet or cash flow, annual or quarterly |
| `AAPL EE` | Reported earnings per share, estimates and estimate trends |
| `AAPL ERX [period]` | Price reaction to each earnings report, overall and for beats and misses |
| `AAPL DVD` | Dividends and splits |
| `AAPL CN` | Company news with a sentiment score per article |
| `AAPL SENT` | Daily news sentiment and the most weighted words in recent news |
| `AAPL INS` | Insider transactions |
| `AAPL HDS` | Institutional and fund holders |
| `AAPL SEC [10K\|10Q\|8K]` | SEC filings |
| `AAPL CONG` | Trades in the stock by members of the US Congress |
| `AAPL TCK` | Every trade in the first minute after the open on the latest day with tick data |
| `GSPC.INDX MEMB` | Index members and weights |

## Market screens

| Command | What it shows |
|---|---|
| `HOME` | The four-panel overview; clicking QSL TERMINAL at the top left does the same |
| `MKT` | About 50 markets across asset classes with 1-day, 1-month and year-to-date change |
| `MOVERS` | US stocks over $10 billion: biggest gainers and losers, breadth, sectors |
| `IMOV [index] [n]` | The 10 best and 10 worst members of the S&P 500 today (or the Nasdaq 100 or Dow Jones), with 1-day, 1-month and year-to-date change |
| `DAY` | The next two days: key economic releases, earnings from the 200 largest US companies, headlines |
| `FUT [code]` | Futures and CFD prices from TradingView's widget; `FUT WTI` opens one chart |
| `WEI`, `FX`, `CRYPTO`, `XA`, `SECT` | Monitors: world indices, currencies, crypto, cross-asset ETFs, US sector ETFs |
| `LIVE [symbols]` | Streaming prices for up to 20 US stocks, currencies or crypto |
| `YCRV [REAL]` | US Treasury yield curve, nominal or inflation-protected, with 1-week, 1-month and 1-year changes |
| `GOVT [2Y\|5Y\|10Y\|30Y]` | Government bond yields by country |
| `RATES` | Central-bank policy rates, SOFR and other overnight rates, funding spreads, money-market rates, Treasury bills |
| `CREDIT` | US corporate credit: distress index, high-grade bond yields, credit default swap market |
| `SOV` | Sovereign credit ratings, default spreads and country risk premiums |
| `CMDTY [code] [DAILY\|WEEKLY\|MONTHLY]` | Commodity prices |
| `MACRO [ISO3]` | Annual World Bank indicators for one country, for example `MACRO DEU` |
| `CCMP [indicator] [group or codes] [10Y\|20Y\|40Y\|ALL]` | One indicator across countries. Groups: G7, G20, EU, ASIA, BRICS, LATAM, GULF |
| `REAL [code]` | Residential property prices by country |
| `ECO [country]` | Economic calendar |
| `ERN [symbol]` | Earnings calendar, or one company's report dates |
| `IPO` | IPO calendar |
| `CACT [exchange]` | Corporate actions: the day's splits and dividends, and the splits calendar |
| `TOP [tag]` (also `N`) | Latest market news, or news with a tag |
| `CONG` | Latest trades by members of Congress |
| `EQS` | Stock screener |
| `RV symbols` | Up to 12 stocks side by side on 17 figures with the group median; `RV NVDA` adds its largest industry peers |
| `COMP symbols [period]` | Total return of up to 8 symbols, rebased to 100, with each one's compound annual growth rate |
| `CORR symbols [period]` | Correlation table of daily returns, up to 15 symbols |
| `BT symbol rule [period] [COST bps]` | Quick rule test against buy and hold. Rules: `SMA n`, `SMAX fast slow`, `MOM months` |
| `PORT symbol weight ... [M\|Q\|A] [period]` | Weighted portfolio rebalanced monthly, quarterly or yearly |
| `SPRD A B [period] [WIN n] [ENTRY z] [EXIT z] [COST bps]` | Pair spread: ratio, z-score, beta, rolling correlation and a mean-reversion backtest. Defaults: WIN 252 days, ENTRY 2, EXIT 0.5, COST 5 per leg |
| `EVT symbol condition [period]` | Forward returns after a condition. Conditions: `DROP pct days`, `RISE pct days`, `DD pct`, `CROSSUP n`, `CROSSDOWN n`, `RSI level`, `RSIUP level`, `WHEN symbol ABOVE\|BELOW level`. Example: `EVT SPY WHEN VIX.INDX ABOVE 30` |
| `ROT symbols [LB months] [TOP n] [ABS] [COST bps] [period]` | Momentum rotation against equal weight. Defaults: LB 12, TOP 1, COST 0 (basis points per unit of weight traded) |
| `GRID base settings…` | Parameter map: the base screen (`BT`, `SPRD`, `ROT` or `EVT`) once for every combination of one or two settings written as ranges, `from-to` or `from-to/step`, at most 400 runs. Shows Sharpe, CAGR, MaxDD or turnover (`METRIC`; for EVT: edge, average, share up, episodes and `H` days ahead), the best setting and the median of its neighbours, the isolated peak, and the settings better than the baseline. Click a cell to open that run. Examples: `GRID ROT SPY EFA EEM TLT GLD LB 1-12 TOP 1-3`, `GRID BT SPY SMAX 20-100/20 100-300/50`, `GRID EVT SPY WHEN VIX.INDX ABOVE 20-40/5` |
| `WF base settings… [FIT 5Y] [TEST 1Y] [PICK SHARPE\|CAGR]` | Walk-forward test over the same grid (`BT`, `SPRD` or `ROT`): on each fitting period the setting with the best Sharpe is chosen, then run on the next, unseen calendar year. Shows the out-of-sample line against the baseline, the folds, in-sample and out-of-sample Sharpe and the setting changes |
| `XSEC index signal [Q3\|Q5\|Q10] [M\|Q] [year]` | Cross-sectional sort of an index's current members (`GSPC.INDX`, `NDX.INDX`, `DJI.INDX`) on `MOM` (12-1 month momentum), `LOWVOL`, `REV` (1-month reversal), `VALUE` (book-to-price) or `QUALITY` (return on equity): returns by group, top minus bottom group, information coefficient and its decay, turnover. Example: `XSEC GSPC.INDX MOM Q5 M 2004`. About 500 monthly price calls the first time; value and quality add a fundamentals call per member |
| `ERX symbols [period]` | Price reaction to earnings across up to 12 companies |
| `CBOE [code]` | Cboe Europe indices and their members |
| `EXCH [code] [SYMBOLS\|DELISTED]` | Exchanges, trading hours, holidays, listed and delisted symbols |
| `RENAME` | US ticker changes |
| `IDM code` | Identifier lookup: ISIN, CUSIP, FIGI, LEI, CIK |
| `SANC [name]` | US Treasury sanctions lists |
| `SRCH name` | Find a symbol by name, code or ISIN |
| `API path` | Any allowed EODHD endpoint, shown as raw data, for example `API fundamentals/MSFT.US` |
| `DATA` | Every data set and the command that shows it |
| `IDEAS [DONE\|DROPPED\|ALL]` | Research ideas saved with the pencil button |
| `WL ADD symbols`, `WL DEL symbols`, `WL RESET` | Edit the watchlist at the top |
| `LAYOUT 1\|2\|4` | Number of panels |
| `HELP [code]` | Every function by group; click a line to run it. `HELP SPRD` opens one function's page: its settings, defaults, example and next steps |

## Panel buttons

| Button | Action |
|---|---|
| ✎ | Save a research idea with the current command |
| ⇩ | Export the panel: tables to CSV, charts to PNG, labelled with source, asset, period and unit |
| ⤢ | Enlarge the panel to the whole window, or restore the layout (Ctrl+M) |
| ◀ | Return to the panel's previous screen |
| ↻ | Reload the screen |
| RUN ▶ | Run the command the settings strip wrote (same as Enter) |
| Next | Open the next useful function with the current settings; Ctrl and click opens it in the next panel |

## Keyboard

| Key | Action |
|---|---|
| Enter | Run the command |
| Ctrl+K (Cmd+K on a Mac) | Open or close the function finder |
| F1 | Help page of the function in the selected panel's command line |
| Tab | Complete the word the typing hints suggest |
| ↑ ↓ | Choose among the typing hints |
| Escape | Hide the typing hints; pressed again, restore the current command in the command line |
| Ctrl+1 to Ctrl+4 | Select a panel |
| Ctrl+M | Enlarge or restore the selected panel |
| Ctrl+F | Full screen |
| Any letter | Start typing a command in the selected panel |
