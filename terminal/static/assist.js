/* QSL Terminal 1.3: running functions without memorising commands.

Five aids, all built from the definitions in functions.js:
  1. the function finder (Ctrl K or the FUNCTIONS button),
  2. typing hints under the command line (Tab completes, arrows choose, Escape hides, F1 opens the function's help),
  3. the settings strip under each command line (a field change rewrites the command; RUN or Enter runs it),
  4. next-step buttons at the bottom of each panel,
  5. the symbol menu (click a symbol in a table, chart label or news line; Ctrl and click opens the next panel).
The command line stays the single source of truth: every aid writes a command into it, and the panel runs that command
exactly as if it had been typed. This file uses the page's helpers from terminal.js (panels, esc, get, shortSym). */

let LAST_SYM = "SPY";
const SYM_MENU = ["DES", "GP", "STATS", "CN", "RV", "BT"];

function layoutCount() { const m = /layout-(\d)/.exec($("#grid").className); return m ? Number(m[1]) : 4; }
function nextPanelOf(P) {
  if ($("#grid").classList.contains("maxed") || window.innerWidth <= 820) return P;
  const n = layoutCount();
  return panels[(P.idx + 1) % n];
}
/* Run a command in this panel, or in the next one when Ctrl (Cmd on a Mac) is held. */
function runIn(P, cmd, ev) {
  const T = ev && (ev.ctrlKey || ev.metaKey) ? nextPanelOf(P) : P;
  T.run(cmd);
  focusPanel(T.idx, false);
}
function currentSymbol(P) {
  const r = QF.parse(P ? P.cmd : "");
  const s = r ? QF.symbolsIn(r.def, r.v) : [];
  return s[0] || LAST_SYM;
}
function noteSymbols(cmd) {
  const r = QF.parse(cmd);
  const s = r ? QF.symbolsIn(r.def, r.v) : [];
  if (s[0]) LAST_SYM = s[0];
}

/* ---------- 3. the settings strip ---------- */
let SF_UID = 0;
function stripRender(P, text = P.input.value) {
  const el = P.strip;
  const r = QF.parse(text);
  const fields = r ? QF.fieldsOf(r.def, true).filter((f) => QF.shown(f, r.v) && !f.hidden) : [];
  if (!r || !fields.length) { el.hidden = true; el.innerHTML = ""; P.sdef = null; P.sv = null; return; }
  P.sdef = r.def;
  P.sv = r.v;
  el.hidden = false;
  el.innerHTML = "";
  for (const f of fields) el.append(stripField(P, f, r.v));
  if (r.def.kind === "security" && fields.length === 1) el.insertAdjacentHTML("beforeend", `<span class="sf muted">Nothing else to set</span>`);
  const run = document.createElement("span");
  run.className = "sf sfrun";
  run.innerHTML = `<button type="button" class="run" title="Run the command (same as Enter)">RUN ▶</button>`;
  $("button", run).addEventListener("click", () => P.run(P.input.value));
  el.append(run);
}
/* A field change rewrites the command line, then the strip is drawn again from that line. */
function setField(P, key, val) {
  if (!P.sdef) return;
  const v = { ...P.sv, [key]: val };
  const f = QF.fieldsOf(P.sdef, true).find((x) => x.key === key);
  (f && f.resets || []).forEach((k) => { delete v[k]; });
  P.input.value = QF.build(P.sdef, v);
  stripRender(P);
}
function stripField(P, f, v) {
  const wrap = document.createElement("span");
  wrap.className = "sf";
  wrap.dataset.key = f.key;
  const label = QF.labelOf(f, v);
  wrap.innerHTML = `<span class="sfl" title="${esc(f.help || "")}">${esc(label)}</span>`;
  const val = v[f.key];
  const d = QF.dflt(f, v);
  const cur = val === undefined ? d : val;
  if (f.type === "symbol") {
    wrap.append(symbolBox(P, cur ? shortSym(String(cur)) : "", (s) => setField(P, f.key, s), { runOnEnter: true }));
  } else if (f.type === "code") {
    const inp = Object.assign(document.createElement("input"), { className: "sfin", value: cur || "", placeholder: f.def ? String(d) : "—", size: 6 });
    const opts = f.options ? f.options() : [];
    if (opts.length) {
      const id = "sfdl" + ++SF_UID;
      inp.setAttribute("list", id);
      wrap.insertAdjacentHTML("beforeend", `<datalist id="${id}">${opts.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`);
    }
    inp.addEventListener("change", () => setField(P, f.key, inp.value.trim().toUpperCase()));
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { setField(P, f.key, inp.value.trim().toUpperCase()); P.run(P.input.value); } });
    wrap.append(inp);
  } else if (f.type === "text") {
    const inp = Object.assign(document.createElement("input"), { className: "sfin sftext", value: cur || "", placeholder: f.help || "" });
    inp.addEventListener("change", () => setField(P, f.key, inp.value.trim()));
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { setField(P, f.key, inp.value.trim()); P.run(P.input.value); } });
    wrap.append(inp);
  } else if (f.type === "choice") {
    const ch = QF.choicesOf(f, v);
    const now = cur === undefined || cur === null ? "" : String(cur);
    // A short list becomes buttons; a long one, or one with long labels, becomes a drop-down.
    if (ch.length <= 9 && ch.reduce((n, [, l]) => n + String(l).length, 0) <= 56) {
      ch.forEach(([c, l]) => {
        const b = Object.assign(document.createElement("button"), { type: "button", className: "opt" + (c === now ? " on" : ""), textContent: l, title: c || l });
        b.dataset.v = c;
        b.addEventListener("click", () => setField(P, f.key, c));
        wrap.append(b);
      });
    } else {
      const sel = document.createElement("select");
      sel.className = "sfsel";
      sel.innerHTML = ch.map(([c, l]) => `<option value="${esc(c)}" ${c === now ? "selected" : ""}>${esc(l)}</option>`).join("");
      if (now && !ch.some(([c]) => c === now)) sel.insertAdjacentHTML("afterbegin", `<option value="${esc(now)}" selected>${esc(now)}</option>`);
      sel.addEventListener("change", () => setField(P, f.key, sel.value));
      wrap.append(sel);
    }
  } else if (f.type === "number") {
    const step = f.step || 1;
    const n = Number(cur);
    const dn = Object.assign(document.createElement("button"), { type: "button", className: "step", textContent: "−", title: `${label} down` });
    const up = Object.assign(document.createElement("button"), { type: "button", className: "step", textContent: "+", title: `${label} up` });
    const inp = Object.assign(document.createElement("input"), { className: "sfin sfnum", value: cur === undefined || cur === null ? "" : String(cur), size: 4 });
    const clamp = (x) => { if (f.min !== undefined) x = Math.max(f.min, x); if (f.max !== undefined) x = Math.min(f.max, x); return Math.round(x * 1e6) / 1e6; };
    dn.addEventListener("click", () => setField(P, f.key, clamp((isFinite(n) ? n : 0) - step)));
    up.addEventListener("click", () => setField(P, f.key, clamp((isFinite(n) ? n : 0) + step)));
    const commit = () => { const x = Number(inp.value); if (inp.value.trim() !== "" && isFinite(x)) setField(P, f.key, clamp(x)); };
    inp.addEventListener("change", commit);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { commit(); P.run(P.input.value); } });
    wrap.append(dn, inp, up);
    if (f.unit) wrap.insertAdjacentHTML("beforeend", `<span class="muted">${esc(f.unit)}</span>`);
  } else if (f.type === "range") {
    // A range: from and to, each with − and +, and the step when there is one.
    const rg = QF.splitRange(cur) || { a: 1, b: 1, step: null };
    const step = f.step || 1;
    const clamp = (x) => { if (f.min !== undefined) x = Math.max(f.min, x); if (f.max !== undefined) x = Math.min(f.max, x); return Math.round(x * 1e6) / 1e6; };
    const put = (o) => { const n = { ...rg, ...o }; if (n.b < n.a) n.b = n.a; setField(P, f.key, n.a === n.b && !n.step ? String(n.a) : QF.joinRange(n)); };
    const part = (k, title) => {
      const dn = Object.assign(document.createElement("button"), { type: "button", className: "step", textContent: "−", title: `${label}: ${title} down` });
      const up = Object.assign(document.createElement("button"), { type: "button", className: "step", textContent: "+", title: `${label}: ${title} up` });
      const inp = Object.assign(document.createElement("input"), { className: "sfin sfnum", value: String(rg[k]), size: 4, title: `${label}: ${title}` });
      const by = k === "step" ? 1 : (rg.step || step);
      dn.addEventListener("click", () => put({ [k]: clamp(rg[k] - by) }));
      up.addEventListener("click", () => put({ [k]: clamp(rg[k] + by) }));
      inp.addEventListener("change", () => { const x = Number(inp.value); if (isFinite(x) && inp.value.trim() !== "") put({ [k]: clamp(x) }); });
      return [dn, inp, up];
    };
    wrap.append(...part("a", "from"));
    wrap.insertAdjacentHTML("beforeend", `<span class="muted">to</span>`);
    wrap.append(...part("b", "to"));
    if (rg.step) {
      wrap.insertAdjacentHTML("beforeend", `<span class="muted">by</span>`);
      const sInp = Object.assign(document.createElement("input"), { className: "sfin sfnum", value: String(rg.step), size: 3, title: `${label}: step` });
      sInp.addEventListener("change", () => { const x = Number(sInp.value); if (x > 0) put({ step: x }); });
      wrap.append(sInp);
    }
  } else if (f.type === "flag") {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "opt" + (val ? " on" : ""), textContent: val ? "on" : "off", title: f.help || "" });
    b.addEventListener("click", () => setField(P, f.key, !val));
    wrap.append(b);
  } else if (f.type === "symbols") {
    const items = Array.isArray(val) ? val : [];
    (f.presets || []).forEach(([c, l]) => {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "opt" + (items.length === 1 && items[0] === c || !items.length && (d || [])[0] === c ? " on" : ""), textContent: l });
      b.addEventListener("click", () => setField(P, f.key, [c]));
      wrap.append(b);
    });
    items.filter((s) => !(f.presets || []).some(([c]) => c === s && items.length === 1)).forEach((s) => {
      const chip = Object.assign(document.createElement("button"), { type: "button", className: "chip", title: `Remove ${s}` });
      chip.innerHTML = `${esc(f.keep ? s : shortSym(s))} <span>✕</span>`;
      chip.addEventListener("click", () => setField(P, f.key, items.filter((x) => x !== s)));
      wrap.append(chip);
    });
    if (!f.max || items.length < f.max) {
      const add = (s) => { const x = s.trim().toUpperCase(); if (x) setField(P, f.key, [...items.filter((y) => !(f.presets || []).some(([c]) => c === y)), x]); };
      wrap.append(f.search === false
        ? Object.assign(document.createElement("input"), { className: "sfin", placeholder: "add", size: 5, onchange: (e) => add(e.target.value) })
        : symbolBox(P, "", add, { placeholder: "add" }));
    }
  } else if (f.type === "legs") {
    const legs = Array.isArray(val) ? val : [];
    legs.forEach(([s, w], i) => {
      const chip = document.createElement("span");
      chip.className = "chip leg";
      chip.innerHTML = `${esc(shortSym(s))} <input class="sfnum" size="3" value="${w === null || w === undefined ? "" : esc(w)}" placeholder="1" title="Weight of ${esc(s)}"><button type="button" title="Remove ${esc(s)}">✕</button>`;
      $("input", chip).addEventListener("change", (e) => { const x = e.target.value.trim(); setField(P, f.key, legs.map((l, j) => (j === i ? [l[0], x === "" ? null : Number(x)] : l))); });
      $("button", chip).addEventListener("click", () => setField(P, f.key, legs.filter((l, j) => j !== i)));
      wrap.append(chip);
    });
    wrap.append(symbolBox(P, "", (s) => { const x = s.trim().toUpperCase(); if (x) setField(P, f.key, [...legs, [x, null]]); }, { placeholder: "add" }));
  }
  return wrap;
}

/* A symbol field: type a code, or part of a name to see EODHD's matches. */
function symbolBox(P, value, onPick, { placeholder = "symbol", runOnEnter = false } = {}) {
  const box = document.createElement("span");
  box.className = "sfsym";
  box.innerHTML = `<input class="sfin" size="9" spellcheck="false" autocomplete="off" placeholder="⌕ ${esc(placeholder)}" value="${esc(value)}"><div class="sfdrop" hidden></div>`;
  const inp = $("input", box), drop = $(".sfdrop", box);
  let timer = null, seq = 0, sel = -1, rows = [];
  const close = () => { drop.hidden = true; sel = -1; };
  const pick = (code) => { close(); inp.value = code; onPick(code); };
  const draw = () => {
    drop.innerHTML = rows.map((r, i) => `<div class="sfopt ${i === sel ? "on" : ""}" data-c="${esc(r.code)}"><b>${esc(r.code)}</b> ${esc(r.name)}</div>`).join("");
    drop.hidden = !rows.length;
  };
  inp.addEventListener("input", () => {
    clearTimeout(timer);
    const q = inp.value.trim();
    if (q.length < 2) { rows = []; close(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await get("search/" + encodeURIComponent(q), { limit: 8 });
        if (my !== seq) return;
        rows = (Array.isArray(res) ? res : []).map((r) => ({ code: shortSym(`${r.Code}.${r.Exchange === "US" ? "US" : r.Exchange}`), name: `${r.Name || ""} · ${r.Exchange || ""}` }));
        sel = -1;
        draw();
      } catch { rows = []; close(); }
    }, 300);
  });
  drop.addEventListener("mousedown", (e) => { const o = e.target.closest("[data-c]"); if (o) { e.preventDefault(); pick(o.dataset.c); } });
  inp.addEventListener("keydown", (e) => {
    if (!drop.hidden && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length; draw(); return; }
    if (e.key === "Escape") { close(); return; }
    if (e.key === "Enter") {
      e.preventDefault();
      const code = !drop.hidden && sel >= 0 ? rows[sel].code : inp.value.trim().toUpperCase();
      if (!code) return;
      pick(code);
      if (runOnEnter) P.run(P.input.value);
    }
  });
  inp.addEventListener("change", () => { if (drop.hidden && inp.value.trim().toUpperCase() !== value) pick(inp.value.trim().toUpperCase()); });
  inp.addEventListener("blur", () => setTimeout(close, 150));
  return box;
}

/* ---------- 4. next-step buttons ---------- */
function nextRender(P) {
  const el = P.nextbar;
  const r = QF.parse(P.cmd);
  const steps = r ? QF.nextSteps(r.def, r.v) : [];
  if (!steps.length) { el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.innerHTML = `<span class="nl">Next</span>` + steps.map((s) => `<button type="button" data-cmd-next="${esc(s.cmd)}" title="${esc(s.cmd)} · Ctrl and click opens it in the next panel">${esc(s.label)} <b>${esc(s.code)}</b></button>`).join("");
  el.querySelectorAll("button").forEach((b) => b.addEventListener("click", (e) => runIn(P, b.dataset.cmdNext, e)));
}

/* ---------- 2. typing hints ---------- */
function hintsHide(P) { P.hints.hidden = true; P.ghost.textContent = ""; P.hintItems = []; }
function hintsUpdate(P) {
  const val = P.input.value;
  if (P.hintsOff || document.activeElement !== P.input || val.trim().toUpperCase() === P.cmd) { hintsHide(P); return; }
  const up = val.toUpperCase();
  const endsSpace = /\s$/.test(up);
  const toks = up.trim().split(/\s+/).filter(Boolean);
  const partial = endsSpace ? "" : (toks[toks.length - 1] || "");
  const done = endsSpace ? toks : toks.slice(0, -1);
  let head = "", items = [], def = null;
  const fn = (d) => ({ ins: d.code, code: d.code, desc: d.name, def: d });
  if (!done.length) {
    const hits = QF.FUNCS.filter((d) => d.kind === "global" && !d.alias && partial && d.code.startsWith(partial));
    items = hits.slice(0, 12).map(fn);
    head = partial ? (hits.length ? "Market screens. A symbol and a function also work, for example AAPL GP." : `${partial}: a symbol? Type a function after it, for example ${partial} DES. Ctrl K finds any function.`) : "";
  } else if (done.length === 1 && !QF.BY.global[done[0]] && !(typeof GLOBAL !== "undefined" && GLOBAL[done[0]])) {
    const hits = QF.FUNCS.filter((d) => d.kind === "security" && d.code.startsWith(partial));
    items = hits.map(fn);
    head = `${done[0]} and a function. F1 opens the function's help.`;
  } else {
    def = QF.defFor(done.concat(partial ? [partial] : [])) || QF.defFor(done);
    if (def) {
      const r = QF.parse(val) || { v: {} };
      // A word still being typed at the end of a list of symbols is not a symbol yet (it may become LB, TOP…).
      if (partial && r.v) for (const k of Object.keys(r.v)) if (Array.isArray(r.v[k]) && r.v[k][r.v[k].length - 1] === partial) r.v = { ...r.v, [k]: r.v[k].slice(0, -1) };
      const v = r.def === def ? r.v : {};
      head = `${QF.syntax(def)} · ${def.name}`;
      const fields = QF.fieldsOf(def).filter((f) => QF.shown(f, v));
      if (partial) {
        for (const f of fields) {
          if (f.kw && f.kw.startsWith(partial) && f.kw !== partial) items.push({ ins: f.kw, code: f.kw, desc: f.help || "", now: nowText(f, v) });
          if (f.type === "flag" && f.flag.startsWith(partial) && f.flag !== partial) items.push({ ins: f.flag, code: f.flag, desc: f.help || "" });
          if (f.type === "choice" && !f.kw) QF.choicesOf(f, v).forEach(([c, l]) => { if (c && c.startsWith(partial) && c !== partial) items.push({ ins: c, code: c, desc: `${QF.labelOf(f, v)}: ${l}` }); });
        }
      }
      for (const f of fields) {
        items.push({ ins: f.kw ? f.kw : (f.type === "flag" ? f.flag : null), code: f.kw || (f.type === "flag" ? f.flag : QF.labelOf(f, v)), desc: f.help || "", now: nowText(f, v), info: true });
      }
    } else head = "Unknown function. Ctrl K finds functions by name or purpose.";
  }
  P.hintDef = def;
  P.hintItems = items;
  P.hintPartial = partial;
  const pickable = items.filter((x) => x.ins && (!partial || x.ins.startsWith(partial)));
  if (!pickable.includes(items[P.hintSel])) P.hintSel = items.indexOf(pickable[0]);
  if (!items.length && !head) { hintsHide(P); return; }
  P.hints.hidden = false;
  P.hints.innerHTML = (head ? `<div class="hh">${esc(head)}</div>` : "") +
    items.map((x, i) => `<div class="hi ${i === P.hintSel ? "on" : ""} ${x.info ? "info" : ""} ${x.ins ? "pick" : ""}" data-i="${i}"><span class="ar">▸</span><span class="hc">${esc(x.code)}</span><span class="hd">${esc(x.desc)}</span><span class="hn">${x.now ? esc(x.now) : ""}</span></div>`).join("") +
    `<div class="hk"><span><b>Tab</b> completes</span><span><b>↑ ↓</b> choose</span><span><b>Esc</b> hides hints</span><span><b>F1</b> help${def ? " for " + esc(def.code) : ""}</span><span><b>Ctrl K</b> all functions</span></div>`;
  const sel = items[P.hintSel];
  const ghost = sel && sel.ins && sel.ins.startsWith(partial) ? sel.ins.slice(partial.length) : "";
  P.ghost.innerHTML = ghost && P.input.scrollLeft === 0 ? `<span class="gm">${esc(up)}</span><span class="gs">${esc(ghost)}</span>` : "";
}
function nowText(f, v) {
  const x = v[f.key];
  if (f.type === "flag") return x ? "now on" : "now off";
  if (Array.isArray(x)) return x.length ? "now " + x.map((y) => (Array.isArray(y) ? y.filter((z) => z !== null).join(" ") : y)).join(" ") : "";
  const cur = x === undefined ? QF.dflt(f, v) : x;
  if (cur === undefined || cur === null || cur === "" || Array.isArray(cur)) return "";
  return `now ${cur}`;
}
function hintsAccept(P, item) {
  if (!item || !item.ins) return false;
  const val = P.input.value;
  const cut = /\s$/.test(val) ? val : val.slice(0, val.length - P.hintPartial.length);
  P.input.value = (cut + item.ins + " ").toUpperCase();
  P.hintSel = -1;
  hintsUpdate(P);
  stripRender(P);
  return true;
}
function hintsKey(P, e) {
  if (P.hints.hidden) return false;
  const pick = P.hintItems.map((x, i) => (x.ins ? i : -1)).filter((i) => i >= 0);
  if (e.key === "Tab") {
    const item = P.hintItems[P.hintSel] || P.hintItems[pick[0]];
    if (hintsAccept(P, item)) { e.preventDefault(); return true; }
    return false;
  }
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && pick.length) {
    e.preventDefault();
    const k = pick.indexOf(P.hintSel);
    P.hintSel = pick[(k + (e.key === "ArrowDown" ? 1 : -1) + pick.length) % pick.length];
    hintsUpdate(P);
    return true;
  }
  if (e.key === "Escape") { P.hintsOff = true; hintsHide(P); e.preventDefault(); return true; }
  return false;
}

/* ---------- 5. the symbol menu ---------- */
function symMenuClose() { const m = $("#symmenu"); if (m) m.remove(); }
function showSymMenu(P, sym, func, ev) {
  symMenuClose();
  const codes = [...new Set([func, ...SYM_MENU])];
  const rows = codes.map((c) => {
    const def = QF.BY.security[c] || QF.BY.global[c];
    return def ? { code: c, label: def.short, cmd: QF.forSymbol(def, sym).cmd } : null;
  }).filter(Boolean);
  const m = document.createElement("div");
  m.id = "symmenu";
  m.innerHTML = `<div class="mh">${esc(shortSym(sym))}</div>` +
    rows.map((r) => `<div class="mi" data-cmd-run="${esc(r.cmd)}"><span class="ar">▸</span><b>${esc(r.code)}</b><span>${esc(r.label)}</span></div>`).join("") +
    `<div class="mi mf" data-finder="1">All functions… <span class="muted">Ctrl K</span></div><div class="mk muted">Ctrl and click opens the next panel</div>`;
  document.body.append(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(ev.clientX + 2, window.innerWidth - w - 4) + "px";
  m.style.top = Math.min(ev.clientY + 2, window.innerHeight - h - 4) + "px";
  m.addEventListener("click", (e) => {
    const it = e.target.closest(".mi");
    if (!it) return;
    symMenuClose();
    if (it.dataset.finder) openFinder(P, sym);
    else runIn(P, it.dataset.cmdRun, e);
  });
}

/* ---------- 1. the function finder ---------- */
let FINDER = null;
function openFinder(P = panels[focused], sym = null) {
  symMenuClose();
  if (!FINDER) {
    FINDER = document.createElement("div");
    FINDER.id = "finder";
    FINDER.innerHTML = `<div class="fbox" role="dialog" aria-label="Function finder"><div class="fhead"><span class="amber">⌕</span><input spellcheck="false" autocomplete="off" placeholder="Search functions: a code, a name or plain words such as dividend or mean reversion"><span class="fctx"></span></div>
      <div class="flist"></div><div class="ffoot"><span><b>↑ ↓</b> choose</span><span><b>Enter</b> runs</span><span><b>Ctrl+Enter</b> runs in the next panel</span><span><b>Esc</b> closes</span></div></div>`;
    document.body.append(FINDER);
    FINDER.addEventListener("mousedown", (e) => { if (e.target === FINDER) closeFinder(); });
    const inp = $("input", FINDER);
    inp.addEventListener("input", () => { FINDER.sel = 0; finderDraw(); });
    inp.addEventListener("keydown", (e) => {
      const n = FINDER.rows.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) { FINDER.sel = (FINDER.sel + (e.key === "ArrowDown" ? 1 : -1) + n) % n; finderDraw(false); } }
      else if (e.key === "Enter") { e.preventDefault(); if (n) finderChoose(FINDER.rows[FINDER.sel], e); }
      else if (e.key === "Escape") { e.preventDefault(); closeFinder(); }
    });
    $(".flist", FINDER).addEventListener("click", (e) => { const r = e.target.closest("[data-i]"); if (r) finderChoose(FINDER.rows[Number(r.dataset.i)], e); });
  }
  FINDER.panel = P;
  FINDER.sym = sym || currentSymbol(P);
  FINDER.sel = 0;
  FINDER.hidden = false;
  $(".fctx", FINDER).textContent = `panel ${P.idx + 1} · symbol ${shortSym(FINDER.sym)}`;
  const inp = $("input", FINDER);
  inp.value = "";
  finderDraw();
  inp.focus();
}
function closeFinder() { if (FINDER) { FINDER.hidden = true; focusPanel(FINDER.panel ? FINDER.panel.idx : focused); } }
function finderDraw(rebuild = true) {
  const q = $("input", FINDER).value;
  if (rebuild) FINDER.rows = QF.search(q);
  const rows = FINDER.rows;
  const line = (d, i) => `<div class="fi ${i === FINDER.sel ? "on" : ""}" data-i="${i}"><span class="ar">▸</span><span class="fc">${esc(d.code)}</span><span class="fn">${esc(d.name)}</span><span class="fg">${esc(q ? d.group : "")}${QF.takesSymbol(d) ? ` · ${esc(d.kind === "security" ? shortSym(FINDER.sym) + " " + d.code : "with " + shortSym(FINDER.sym))}` : ""}</span></div>`;
  let html;
  if (!q.trim()) {
    // Grouped view: the rows list keeps the same order as shown.
    const ordered = [];
    html = QF.GROUPS.map((gname) => {
      const ds = rows.filter((d) => d.group === gname);
      if (!ds.length) return "";
      return `<div class="fgh">${esc(gname)}</div>` + ds.map((d) => { ordered.push(d); return line(d, ordered.length - 1); }).join("");
    }).join("");
    FINDER.rows = ordered;
  } else html = rows.length ? rows.map(line).join("") : `<div class="muted" style="padding:6px">No function matches. Try a plainer word, or type HELP.</div>`;
  const list = $(".flist", FINDER);
  list.innerHTML = html;
  const on = $(".fi.on", list);
  if (on) on.scrollIntoView({ block: "nearest" });
}
function finderChoose(def, ev) {
  if (!def) return;
  const P = FINDER.panel || panels[focused];
  FINDER.hidden = true;
  const { cmd, ready } = QF.forSymbol(def, QF.takesSymbol(def) ? FINDER.sym : null);
  const T = ev && (ev.ctrlKey || ev.metaKey) ? nextPanelOf(P) : P;
  focusPanel(T.idx, false);
  if (ready) { T.run(cmd); return; }
  // The function needs more input: the command waits in the line, with its hints and settings strip open.
  T.input.value = cmd + " ";
  T.input.focus();
  T.hintsOff = false;
  stripRender(T);
  hintsUpdate(T);
}

/* ---------- HELP pages, built from the definitions ---------- */
function exampleOf(d) {
  if (d.example) return d.example;
  if (d.kind === "security") return `AAPL ${d.code}`;
  const { cmd, ready } = QF.forSymbol(d, QF.takesSymbol(d) ? "SPY" : null);
  return ready ? cmd : d.code + " ";
}
function helpAll(p) {
  p.setTitle("HELP · every function, by group (click a line to run it; ? opens its page)");
  const row = (d) => { const ex = exampleOf(d); return `<tr class="cmdrow" data-cmd="${esc(ex)}"><td>${esc(ex.trim())}${ex.endsWith(" ") ? "…" : ""}</td><td class="l">${esc(d.name)} <span class="cmdlink hq" data-cmd="HELP ${esc(d.code)}" title="${esc(d.code)}: settings and examples">?</span></td></tr>`; };
  const groups = QF.GROUPS.map((gname) => {
    const ds = QF.FUNCS.filter((d) => d.group === gname && !d.alias);
    return ds.length ? box(gname, `<table class="help">${ds.map(row).join("")}</table>`) : "";
  }).join("");
  const ex = [["AAPL", "US stocks need no suffix"], ["VOD.LSE DES", "Other exchanges take a suffix"], ["GSPC.INDX GP", "Indices"], ["US10Y.GBOND GP", "Government bonds"],
    ["EURUSD.FOREX GP", "Currencies"], ["BTC-USD.CC GP", "Crypto"], ["EURIBOR3M.MONEY GP", "Money market rates"], ["AAPL GP 5Y", "Chart periods: 1M 3M 6M YTD 1Y 2Y 5Y 10Y MAX"],
    ["AAPL FA BS Q", "Balance sheet, quarterly"], ["AAPL TECH MACD", "One technical indicator"]];
  const t = (rows) => `<table class="help">${rows.map(([a, b]) => `<tr class="cmdrow" data-cmd="${esc(a)}"><td>${esc(a)}</td><td class="l">${esc(b)}</td></tr>`).join("")}</table>`;
  p.body.innerHTML = `<div class="cols">${groups}${box("Symbols and options", t(ex))}</div>
    <div class="muted" style="margin-top:8px">Click a line to run it; a line ending in … puts the command in the box for you to finish. Ctrl K finds a function by name or purpose. While you type, the list under the command line shows each setting; F1 opens the page of the function being typed. Enter runs a command; Escape restores the current one. Ctrl+1 to Ctrl+4 select a panel.</div>`;
}
function helpOne(p, code) {
  const defs = [QF.BY.global[code], QF.BY.security[code]].filter(Boolean);
  if (!defs.length) throw new Error(`No function ${code}. Type HELP for the list, or press Ctrl K to search.`);
  p.setTitle(`HELP ${code} · ${defs[0].name}`);
  p.body.innerHTML = defs.map((d) => {
    const fields = QF.fieldsOf(d, true);
    const rows = fields.map((f) => {
      const ch = f.type === "choice" ? QF.choicesOf(f, {}).map(([c, l]) => (c ? (c === l ? c : `${c} ${l.toLowerCase()}`) : l.toLowerCase())).join(", ") : (f.presets ? f.presets.map(([c]) => c).join(", ") + ", or codes" : "");
      const dv = typeof f.def === "function" ? "depends on the other settings" : (Array.isArray(f.def) ? f.def.join(" ") : (f.def === undefined || f.def === "" ? "—" : String(f.def)));
      const how = f.kw ? `${f.kw} n` : (f.type === "flag" ? f.flag : (f.loose ? "anywhere" : "in order"));
      return `<tr><td>${esc(QF.labelOf(f, {}))}</td><td class="l">${esc(f.help || "")}${ch ? `<br><span class="muted">${esc(ch.length > 400 ? ch.slice(0, 400) + "…" : ch)}</span>` : ""}</td><td class="l">${esc(dv)}</td><td class="l muted">${esc(how)}</td></tr>`;
    }).join("");
    const ex = exampleOf(d);
    const nexts = QF.nextSteps(d, (QF.parse(ex) || { v: {} }).v);
    return box(`${d.kind === "security" ? "One security" : "Market screen"} · ${d.group}`,
      `<div class="kv"><span>Command</span><span class="amber">${esc(QF.syntax(d))}</span><span>Example</span><span><span class="cmdlink" data-cmd="${esc(ex)}">${esc(ex.trim())}</span></span><span>Search words</span><span>${esc(d.words || "—")}</span></div>` +
      (rows ? `<table class="help" style="margin-top:6px"><tr><th class="l">Setting</th><th class="l">What it means</th><th class="l">Default</th><th class="l">Written</th></tr>${rows}</table>` : `<div class="muted" style="margin-top:6px">No settings.</div>`) +
      (nexts.length ? `<div style="margin-top:6px">Next steps: ${nexts.map((n) => `<span class="cmdlink" data-cmd="${esc(n.cmd)}">${esc(n.label)} ${esc(n.code)}</span>`).join(" · ")}</div>` : "") +
      (d.plugin ? `<div class="muted" style="margin-top:6px">Added by a plug-in without a definition; see docs/plugins.md.</div>` : ""));
  }).join("") + `<div class="muted" style="margin-top:8px">A * marks a setting that appears only with some choices. "Anywhere" settings can sit at any place after the code; "in order" settings follow the order of the command line above.</div>`;
}

/* Wire one panel: called from the Panel constructor. */
function assistPanel(P) {
  P.strip = $(".pstrip", P.el);
  P.nextbar = $(".pnext", P.el);
  P.hints = $(".phints", P.el);
  P.ghost = $(".ghost", P.el);
  P.hintSel = -1;
  P.hintItems = [];
  P.input.addEventListener("input", () => { P.hintsOff = false; hintsUpdate(P); stripRender(P); });
  P.input.addEventListener("focus", () => hintsUpdate(P));
  P.input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== P.input) hintsHide(P); }, 150));
  P.hints.addEventListener("mousedown", (e) => {
    const r = e.target.closest(".hi.pick");
    if (!r) return;
    e.preventDefault();
    hintsAccept(P, P.hintItems[Number(r.dataset.i)]);
  });
}
