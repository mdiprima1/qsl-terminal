# Plug-ins

A plug-in adds routes to the server and commands to the page without changing the terminal's own files. QSL uses one to link each company to its own research database; you can use the same mechanism for your own data.

## Server side

Name one or more importable Python modules in `TERMINAL_PLUGINS`, separated by commas. The module must be on Python's path, for example through `PYTHONPATH`.

```bash
PYTHONPATH=/opt/my-plugins TERMINAL_PLUGINS=my_plugin uvicorn terminal.app:app --port 8210
```

The terminal imports each module at start-up and calls `register(app, terminal)` if the module defines it. `app` is the FastAPI application; `terminal` is the terminal's own module, which gives access to its cache (`terminal.cache`), its EODHD client (`terminal.client`) and its database (`terminal.db()`). Routes a plug-in adds sit behind the same login as everything else.

If the module defines `JS_FILE`, the path of a JavaScript file, the page loads that file before its own code.

## Page side

The JavaScript file registers a function that receives the terminal's command tables and `define`:

```javascript
(window.TERMINAL_PLUGINS ||= []).push(function (T) {
  // A security function: typed as "AAPL NOTES"
  T.SECURITY.NOTES = {
    name: "My notes on this company",
    fn: async (p, sym) => {
      const d = await (await fetch("api/my-notes/" + encodeURIComponent(sym))).json();
      p.body.innerHTML = `<div>${esc(d.text)}</div>`;
    },
  };
  T.SEC_FUNCS.push("NOTES");                       // adds a tab under every security screen
  T.GLOBAL.MYSCREEN = { fn: (p, args) => { p.setTitle("MYSCREEN"); p.body.textContent = "Hello"; } };
  T.PLUGIN_HOOKS.des.push((p, sym, fundamentals) => { /* runs after each DES screen */ });
  T.addHeaderLink("/my-site/", "MY SITE", "Back to my site");
});
```

Inside a command, `p` is the panel: `p.body` is its content area, `p.setTitle()` sets the title line, `p.chart(element)` creates a chart that the panel removes when the next command runs, and `p.every(seconds, fn)` refreshes while the screen stays open. The page's helper functions (`get`, `table`, `esc`, `fmt`, `pct`, `big`) are available by name.

## Function definitions

Give each command a definition with `T.define()`. The terminal builds the function finder entry, the typing hints, the settings strip, the next-step buttons and the `HELP` page from it, so a plug-in command gets all five without further code:

```javascript
(window.TERMINAL_PLUGINS ||= []).push(function (T) {
  T.GLOBAL.VOLX = { fn: async (p, args) => { /* reads args as typed: VOLX SPY 30 */ } };
  T.define({
    code: "VOLX", kind: "global",              // "security" for a function typed after a symbol
    name: "Realised volatility against implied", short: "Vol gap",
    group: "Strategy research",                // one of the eight groups, or a new one
    words: "volatility implied realised vix gap",
    fields: [
      { key: "sym", type: "symbol", label: "Symbol", help: "the asset", def: "SPY" },
      { key: "win", type: "number", label: "Window", help: "days in the realised volatility", def: 30, min: 5, step: 5 },
      { key: "per", type: "choice", label: "Period", help: "how far back", def: "5Y", loose: true, choices: ["1Y", "5Y", "MAX"] },
    ],
    next: ["CORR", { code: "EVT", label: "Event study" }],
    example: "VOLX SPY 30",
  });
});
```

Field types are `symbol`, `symbols`, `legs` (symbol and weight pairs), `choice`, `number`, `flag`, `code` and `text`. Positional fields are written in the order listed; a field with `kw: "WIN"` is written as `WIN 252`; a `flag` field is a word that is present or not; a `loose` choice may sit anywhere in the line. `show: (v) => ...` makes a field depend on the others. The definitions in `terminal/static/functions.js` cover every built-in command and serve as examples.

A command registered without a definition still appears in the finder and in `HELP` under its name, with no settings strip. Add a market screen to `docs/commands.md` yourself.
