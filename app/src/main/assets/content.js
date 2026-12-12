/* e-Sushrut Report Collector — runs inside your logged-in e-Sushrut tab.
   It follows the same steps you do by hand: Investigation -> Result Report Printing New -> CRN -> Go -> every row ->
   print icon -> Report Preview pop-up (the PDF is inside it) -> close. Slow on purpose. You log in; it never sees a password. */
(function () {
  "use strict";
  if (window.__cultureCollector) return;
  window.__cultureCollector = true;

  /* ───────── selectors (same as the Python bot) ───────── */
  const SEL = {
    leftToggle: ["#sidebarId .navbtn_bar", "span.navbtn_bar", ".sidebarClose .navbtn_bar", "[aria-label*='menu' i]", "button.navbar-toggler"],
    investigation: ["li[title='Investigation']", "#menu4"],
    crn: ["input[placeholder*='CR' i]", "input[name*='crn' i]", "input[id*='crn' i]", "input[name*='crno' i]", "input[id*='crno' i]"],
    rows: "tbody.ant-table-tbody tr.ant-table-row",
    printBtn: "span.cursor-pointer svg[data-icon='print']",
    next: "li.ant-pagination-next:not(.ant-pagination-disabled) button",
    modal: "div.modal.show",
    iframe: "div.modal.show iframe[title='PDF Viewer'], div.modal.show iframe[src^='data:application/pdf']",
    close: "div.modal.show button.btn-close, div.modal.show [aria-label='Close']",
    entryStatus: "select[name='entryStatus']"
  };
  const PICU_MARGIN_DAYS = 5;

  const S = { stop: false, running: false, log: [], marks: {}, auto: false };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const visible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || (el.getClientRects && el.getClientRects().length)));
  const pause = async (k) => { await sleep(Math.round((S.fast ? 1000 : 2000) * (k == null ? 1 : k))); await ensureVisible(); };
  async function ensureVisible() {          // timers and rendering crawl in a background tab: wait until it is in front again
    if (!document.hidden) return;
    const was = R("st").textContent;
    R("st").textContent = "⚠ Paused — bring this e-Sushrut tab to the front to continue";
    log("Paused: the tab is in the background.");
    let tries = 0;
    while (document.hidden) { if (S.stop) throw new Error("stopped"); if (tries++ % 4 === 0) bg({ type: "focusMe" }); await sleep(500); }
    R("st").textContent = was; log("Resumed.");
  }
  const loggedOut = () => /\/(login|signin)\b/i.test(location.pathname) || $$("input[type=password]").some(visible);

  async function waitFor(fn, timeout, step) {
    const end = Date.now() + (timeout || 20000);
    while (Date.now() < end) {
      if (S.stop) throw new Error("stopped");
      const v = fn();
      if (v) return v;
      await sleep(step || 300);
    }
    return null;
  }
  const firstVisible = (sels) => {
    for (const s of [].concat(sels)) for (const el of $$(s)) if (visible(el)) return el;
    return null;
  };
  function findByText(re, tags) {
    const all = $$(tags || "li,a,span,div,button,p,label,td").filter((el) => visible(el) && re.test((el.textContent || "").trim()));
    const deepest = all.filter((el) => !all.some((o) => o !== el && el.contains(o)));
    return deepest[0] || null;
  }
  const clickEl = (el) => { el.scrollIntoView({ block: "center" }); el.click(); };
  function setInput(el, v) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /* ───────── dates ───────── */
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function parseDay(t) {                         // -> "YYYYMMDD" number or null
    t = String(t || "");
    let m = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
    if (m) return +m[1] * 10000 + +m[2] * 100 + +m[3];
    m = /(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{4})/.exec(t);
    if (m && MONTHS[m[2].toLowerCase()]) return +m[3] * 10000 + MONTHS[m[2].toLowerCase()] * 100 + +m[1];
    return null;
  }
  function addDays(day, n) {
    const d = new Date(Date.UTC(Math.floor(day / 10000), Math.floor(day / 100) % 100 - 1, day % 100));
    d.setUTCDate(d.getUTCDate() + n);
    return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }
  const fmtDay = (d) => (d ? `${String(d % 100).padStart(2, "0")}-${Object.keys(MONTHS)[Math.floor(d / 100) % 100 - 1]}-${Math.floor(d / 10000)}` : "");

  /* ───────── crs.txt ───────── */
  function parseCrs(text) {
    const direct = {}, crs = [], from = {}, names = {};
    String(text || "").replace(/^﻿/, "").split(/\r?\n/).forEach((raw) => {
      let m = /^\s*#!\s*(\w+)\s*=\s*(\S+)/.exec(raw);
      if (m) { direct[m[1].toLowerCase()] = m[2].trim(); return; }
      const d = /from\s*=\s*(\d{4}-\d{2}-\d{2})/.exec(raw);
      const hash = raw.indexOf("#"), note = hash >= 0 ? raw.slice(hash + 1).trim() : "";
      const body = (hash >= 0 ? raw.slice(0, hash) : raw).replace(/from\s*=\s*\S+/gi, "");
      (body.match(/(?<!\d)\d{9,16}(?!\d)/g) || []).forEach((cr) => {   // one or many CR numbers per line, separated by commas, spaces or tabs
        if (!crs.includes(cr)) { crs.push(cr); if (d) from[cr] = parseDay(d[1]); if (note) names[cr] = note; }
      });
    });
    return { direct, crs, from, names };
  }

  /* ───────── panel ───────── */
  const host = document.createElement("div");
  host.id = "culture-collector-host";
  host.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:2147483000;font:13px/1.35 system-ui,Segoe UI,Arial,sans-serif";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
  <style>
    *{box-sizing:border-box}
    :host{all:initial}
    .tab{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;border:0;border-radius:999px;padding:11px 18px;font-weight:800;font-size:14px;cursor:pointer;box-shadow:0 8px 24px #1d4ed855;display:flex;align-items:center;gap:6px}
    .tabp{display:flex;flex-direction:column;gap:3px;min-width:96px;font-size:11.5px;font-weight:700;border-left:1px solid #ffffff55;padding-left:8px;text-align:left} .tabp i{display:block;height:5px;background:#ffffff40;border-radius:9px;overflow:hidden} .tabp b{display:block;height:100%;width:0;background:#fff;border-radius:9px;transition:width .4s}
    .card{width:372px;max-height:88vh;overflow:auto;background:#f8fafc;color:#1e293b;border:1px solid #e2e8f0;border-radius:22px;box-shadow:0 18px 50px #0f172a40;padding:0;font-family:Inter,system-ui,Segoe UI,Roboto,Arial,sans-serif}
    .hd{position:sticky;top:0;z-index:3;background:#fff;border-bottom:1px solid #e2e8f0;padding:13px 14px;display:flex;align-items:center;gap:8px;border-radius:22px 22px 0 0}
    .hd h3{margin:0;font-size:17px;font-weight:800;flex:1;display:flex;align-items:center} .hd .sub{display:block;font-size:11.5px;font-weight:500;color:#64748b}
    .body{padding:12px 14px 16px}
    h3{margin:0;font-size:16px} p.s{margin:0 0 8px;color:#64748b;font-size:12px}
    label{display:block;font-weight:700;margin:8px 0 4px;font-size:12px;color:#334155}
    textarea,select,input[type=date],input[type=text],input[type=number]{width:100%;border:1px solid #cbd5e1;border-radius:12px;padding:10px 11px;font:inherit;font-size:14px;background:#fff;color:#1e293b;outline:none}
    textarea:focus,select:focus,input:focus{border-color:#2563eb;box-shadow:0 0 0 3px #2563eb30}
    .box{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:12px;margin:0 0 10px;box-shadow:0 1px 2px #0f172a0d}
    .arch{display:flex;align-items:center;gap:10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;padding:9px 12px;margin:0 0 10px;font-size:12.5px;color:#1e40af;font-weight:600}
    .arch b{font-size:16px}
    .plist{max-height:230px;overflow:auto;padding:2px;display:flex;flex-direction:column;gap:6px;margin:6px 0}
    .prow{display:flex!important;align-items:center;gap:9px;margin:0!important;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:13px;background:#fff;cursor:pointer;font-weight:500!important}
    .prow.on{background:#eff6ff;border-color:#2563eb}
    .prow input{position:absolute;opacity:0;pointer-events:none}
    .tick{flex:0 0 22px;width:22px;height:22px;border-radius:50%;border:2px solid #cbd5e1;color:transparent;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;background:#fff}
    .prow.on .tick{background:#2563eb;border-color:#2563eb;color:#fff}
    .bed{flex:0 0 auto;min-width:32px;text-align:center;background:#dbeafe;color:#1d4ed8;border-radius:9px;padding:3px 7px;font-size:12.5px;font-weight:800}
    .ptxt{display:flex;flex-direction:column;min-width:0;flex:1} .pn{font-size:13.5px;font-weight:700;color:#1e293b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ps{font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis} .mk{flex:0 0 20px;text-align:center;font-weight:800}
    textarea{height:70px;font-family:ui-monospace,Consolas,monospace;font-size:12px;resize:vertical}
    .row{display:flex;gap:8px;align-items:center} .row>*{flex:1}
    button.b{border:0;border-radius:13px;padding:11px 14px;font:inherit;font-weight:800;font-size:14px;cursor:pointer;color:#fff;background:#2563eb;box-shadow:0 1px 2px #0f172a22}
    button.b:active{transform:scale(.98)} button.b.red{background:#dc2626} button.b.gray{background:#fff;color:#334155;border:1px solid #cbd5e1;box-shadow:none} button.b:disabled{opacity:.45;cursor:default}
    button.b.grn{background:#059669}
    button.ghost{background:#eef2f7;color:#334155;box-shadow:none} button.sm{padding:6px 11px;font-size:12px;border-radius:10px} button.big{padding:13px 14px;font-size:15px}
    .log{margin:10px 0 0;height:180px;overflow:auto;background:#0f172a;color:#e2e8f0;border-radius:12px;padding:10px;font:11px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap}
    .chk{display:flex;gap:8px;align-items:center;font-weight:500;margin:8px 0;font-size:13px} .chk input{margin:0;width:16px;height:16px}
    .st{margin:10px 0 0;font-weight:700;color:#1d4ed8;min-height:1em;font-size:13px} .hide{display:none!important}
    .ic{width:22px;height:22px;vertical-align:-6px;margin-right:7px;background:#fff;border-radius:50%}
    .probs{margin-top:6px;font-size:12px;font-weight:600;color:#b45309}
    .sec{margin:16px 0 8px;font-weight:800;font-size:12px;letter-spacing:.5px;text-transform:uppercase;color:#64748b;display:flex;align-items:center;gap:8px}
    .n{background:#2563eb;color:#fff;border-radius:50%;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-size:11px}
    details>summary{cursor:pointer;color:#475569;font-size:13px;margin:8px 0;font-weight:600}
    .seg{gap:8px} .opt{display:flex!important;align-items:center;justify-content:center;gap:6px;border:1.5px solid #cbd5e1;border-radius:13px;padding:11px 9px;margin:0!important;font-weight:700!important;font-size:13.5px;cursor:pointer;background:#fff;text-align:center}
    .opt input{position:absolute;opacity:0;pointer-events:none}
    .opt:has(input:checked){background:#2563eb;border-color:#2563eb;color:#fff}
    .s{color:#64748b;font-size:12px;margin:5px 0;line-height:1.4}
    .pbar2{height:8px;background:#dbeafe;border-radius:99px;overflow:hidden;margin:10px 0 2px} .pbar2 i{display:block;height:100%;width:0;background:linear-gradient(90deg,#3b82f6,#2563eb);border-radius:99px;transition:width .3s}
    .sumc{margin:10px 0 0;border-radius:16px;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-weight:700;font-size:14px;line-height:1.5}
    .sumc.warn{background:#fffbeb;border-color:#fde68a;color:#92400e} .sumc small{display:block;font-weight:500;font-size:12px;opacity:.85}
    .dbox{border:1px solid #cbd5e1;border-radius:12px;padding:8px;background:#fff}
  </style>
  <button class="tab" id="tab"><img class="ic" src="data:image/png;base64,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" alt="">Update reports<span class="tabp hide" id="tabp"><span id="tabt"></span><i><b id="tabf"></b></i></span></button>
  <div class="card hide" id="card">
    <div class="hd"><h3><img class="ic" src="data:image/png;base64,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" alt=""><span>e-Sushrut reports<span class="sub">Update lab reports from e-Sushrut</span></span></h3><button class="b gray sm" id="min" style="flex:0 0 auto">–</button></div><div class="body"><div class="arch"><span style="font-size:22px">📦</span><div style="flex:1"><b id="archN">–</b> <span id="archT">reports saved in the app</span><div style="font-weight:500;font-size:11.5px;color:#3b82f6">Every report you update is kept for good.</div></div><button class="b ghost sm" id="archX" style="flex:0 0 auto">Export…</button></div>

    <div class="row"><button class="b big grn" id="daily" style="flex:1">⚡ Update now</button><button class="b red big" id="stop" disabled style="flex:0 0 auto">■ Stop</button></div>
    <div class="s" style="margin:3px 0 0">Checks the patients in the ward and adds only the reports you do not have yet.</div>
    <div class="pbar2 hide" id="pbar2"><i id="pfill"></i></div><div class="st" id="st"></div><div id="sumc"></div>

    <details id="adv" style="margin-top:10px"><summary>Advanced</summary>
    <div class="s">These settings are used only by “Run with these settings”. “Update now” always uses the standard ones.</div>
    <div class="sec"><span class="n">1</span> Patients</div>
    <select id="dwho"><option value="active">Currently admitted patients</option><option value="p7">Everyone in PICU in the last 7 days</option><option value="p14">Everyone in PICU in the last 14 days</option><option value="p30">Everyone in PICU in the last 30 days</option><option value="pc">Everyone in PICU during a custom period…</option></select>
    <div class="row hide" id="dper"><div><label>From</label><input type="date" id="dp1"></div><div><label>To</label><input type="date" id="dp2"></div></div>
    <div class="row" style="margin-top:6px"><button class="b" id="dload">⬇ Load from dashboard</button></div>
    <div id="dstat" class="s"></div>
    <div class="row hide" id="pbar" style="gap:6px"><span id="pCount" class="s" style="margin:0"></span><button class="b ghost sm" id="pAll" style="flex:0 0 auto">All</button><button class="b ghost sm" id="pNone" style="flex:0 0 auto">None</button></div>
    <div id="plist" class="plist hide"></div>
    <details><summary>Or paste CR numbers</summary>
      <textarea id="crs" placeholder="One per line or separated by commas"></textarea>
      <div id="info" class="s"></div>
    </details>

    <div class="sec"><span class="n">2</span> Dates</div>
    <select id="dat"><option value="all">All dates</option><option value="range">From – to</option><option value="last">Last few days</option><option value="picu">From 5 days before PICU admission</option></select>
    <div class="row hide" id="rng"><div><label>From</label><input type="date" id="d1"></div><div><label>To</label><input type="date" id="d2"></div></div>
    <div class="row hide" id="lastRow"><div><label>Days back from today</label><input type="number" id="dn" min="1" max="3650" value="14"></div></div>

    <div class="sec"><span class="n">3</span> Report types</div>
    <div class="row seg">
      <label class="opt"><input type="radio" name="rt" id="tAll" checked><span>All reports</span></label>
      <label class="opt"><input type="radio" name="rt" id="tCul"><span>Cultures only</span></label>
    </div>

    <div class="sec"><span class="n">4</span> What to update</div><div class="row seg"><label class="opt"><input type="radio" name="md" id="mNew" checked><span>⚡ New reports only</span></label><label class="opt"><input type="radio" name="md" id="mAll"><span>🔁 Re-check all reports</span></label></div><div class="s" id="mHint"></div>
    <div class="row" style="margin-top:12px"><button class="b big" id="go">▶ Run with these settings</button></div>
    <div class="sec">Export &amp; send</div>
    <div class="row" style="flex-wrap:wrap"><button class="b big" id="xapp" style="display:none">📤 Export &amp; send…</button><button class="b big" id="push">➡ Send to dashboard</button><button class="b gray big" id="xl">📊 Excel</button><button class="b gray big" id="pdf">📄 PDF</button></div>
    <div class="sec">Log</div>
      <label class="chk"><input type="checkbox" id="showlog"> Show the live log</label>
      <label class="chk"><input type="checkbox" id="savelog"> Save the log (collector_log.txt) in Downloads when an update ends</label>
      <label class="chk"><input type="checkbox" id="dl"> Also save a copy of each PDF in Downloads</label>
    </details>
    <div class="log hide" id="log"></div>
  </div></div>`;
  document.body.appendChild(host); if (window.__mobileFit) window.__mobileFit(host, root);
  const R = (id) => root.getElementById(id);
  R("tab").onclick = () => { R("card").classList.toggle("hide"); R("tab").classList.toggle("hide"); };
  R("min").onclick = R("tab").onclick;
  R("dat").onchange = () => { R("rng").classList.toggle("hide", R("dat").value !== "range"); R("lastRow").classList.toggle("hide", R("dat").value !== "last"); };

  function log(msg) {
    const line = new Date().toLocaleTimeString("en-GB") + "  " + msg;
    S.log.push(line);
    if (S.log.length > 4000) S.log.shift();
    const el = R("log");
    el.textContent += line + "\n";
    el.scrollTop = el.scrollHeight;
  }
  const status = (t) => { R("st").textContent = t; };
  let keepCtx = null;
  function keepAwake(on) {                           // a silent sound stops the phone from pausing this page when the app is in the background
    try {
      if (on && !keepCtx) { const C = window.AudioContext || window.webkitAudioContext; if (C) { keepCtx = new C(); const o = keepCtx.createOscillator(), g = keepCtx.createGain(); g.gain.value = 0.0005; o.frequency.value = 30; o.connect(g); g.connect(keepCtx.destination); o.start(); } }
      else if (!on && keepCtx) { keepCtx.close(); keepCtx = null; }
    } catch (e) {}
  }
  function setProg(pct, text) {                      // also shown next to the icon when the panel is minimised, and in the phone notification
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    R("pfill").style.width = pct + "%"; R("tabf").style.width = pct + "%"; R("tabt").textContent = text || (pct + "%"); R("tabp").classList.remove("hide");
    try { window.Native && window.Native.runProgress && window.Native.runProgress(pct, text || ""); } catch (e) {}
  }
  const store = {
    get: (k) => new Promise((r) => chrome.storage.local.get(k, (v) => r(v[k]))),
    set: (k, v) => new Promise((r) => chrome.storage.local.set({ [k]: v }, r))
  };
  chrome.runtime.onMessage.addListener((m) => { if (m && m.type === "strayTab") log("      a report tried to open in a new tab — closed it and came back to this tab"); });
  const bgDone = (o) => { if (window.__bgAuto && !S.bgSent && window.Native && window.Native.autoDone) { S.bgSent = true; try { window.Native.autoDone(JSON.stringify(o)); } catch (e) {} } };
  const bg = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message })));

  const unticked = new Set();
  const saveUnticked = () => store.set("unticked", Array.from(unticked));
  function refreshInfo() {
    const p = parseCrs(R("crs").value);
    const d = p.direct;
    R("info").textContent = p.crs.length
      ? `${p.crs.length} patient(s) found` + (d.reports || d.dates ? ` · list file says: reports=${d.reports || "-"}, dates=${d.dates || "-"}${d.since ? ", from " + d.since : ""}${d.until ? " to " + d.until : ""} (only used if you pick “As in the list file”)` : "")
      : "";
    const box = R("plist"); box.textContent = "";
    box.classList.toggle("hide", !p.crs.length); R("pbar").classList.toggle("hide", !p.crs.length);
    p.crs.forEach((cr) => {
      const note = p.names[cr] || "";
      let bed = "", status = "", name = note;
      let m = /^Bed\s+(\S+)\s*/i.exec(name); if (m) { bed = m[1]; name = name.slice(m[0].length); }
      m = /\(([^()]*)\)\s*$/.exec(name); if (m) { status = m[1]; name = name.slice(0, m.index).trim(); }
      const row = document.createElement("label"), c = document.createElement("input");
      row.className = "prow" + (unticked.has(cr) ? "" : " on");
      c.type = "checkbox"; c.checked = !unticked.has(cr); c.dataset.cr = cr;
      c.onchange = () => { if (c.checked) unticked.delete(cr); else unticked.add(cr); row.classList.toggle("on", c.checked); saveUnticked(); countTicked(); };
      const mk = document.createElement("span"); mk.className = "mk"; mk.dataset.cr = cr; mk.textContent = S.marks[cr] || "";
      const tick = document.createElement("span"); tick.className = "tick"; tick.textContent = "✓";
      const badge = document.createElement("span"); badge.className = "bed"; badge.textContent = bed ? bed : "–";
      const txt = document.createElement("span"); txt.className = "ptxt";
      const nm = document.createElement("span"); nm.className = "pn"; nm.textContent = name || cr;
      const sub = document.createElement("span"); sub.className = "ps";
      sub.textContent = [name ? cr : "", /^in picu$/i.test(status) ? "" : status, p.from[cr] ? "since " + fmtDay(p.from[cr]).replace(/-(\d{4})$/, "") : ""].filter(Boolean).join(" · ");
      txt.appendChild(nm); txt.appendChild(sub);
      row.appendChild(c); row.appendChild(tick); row.appendChild(badge); row.appendChild(txt); row.appendChild(mk);
      box.appendChild(row);
    });
    countTicked();
  }
  function setMark(cr, sym) { S.marks[cr] = sym; root.querySelectorAll(".mk").forEach((m) => { if (m.dataset.cr === cr) { m.textContent = sym; if (sym === "…") m.scrollIntoView({ block: "nearest" }); } }); }
  const ticked = () => parseCrs(R("crs").value).crs.filter((cr) => !unticked.has(cr));
  function countTicked() { const all = parseCrs(R("crs").value).crs.length; R("pCount").textContent = all ? `${ticked().length} of ${all} ticked` : ""; }
  R("pAll").onclick = () => { unticked.clear(); saveUnticked(); refreshInfo(); };
  R("pNone").onclick = () => { parseCrs(R("crs").value).crs.forEach((c) => unticked.add(c)); saveUnticked(); refreshInfo(); };
  R("crs").addEventListener("input", () => { refreshInfo(); store.set("crsText", R("crs").value); });
  const OPTS = ["dat", "d1", "d2", "dn"], CHK = ["tAll", "tCul", "mNew", "mAll", "dl", "savelog", "showlog"];
  const saveOpts = () => { const o = {}; OPTS.forEach((k) => (o[k] = R(k).value)); CHK.forEach((k) => (o[k] = R(k).checked)); store.set("opts", o); };
  OPTS.concat(CHK).forEach((k) => R(k).addEventListener("change", saveOpts));
  (async () => {
    const t = await store.get("crsText");
    if (t) R("crs").value = t;
    ((await store.get("unticked")) || []).forEach((c) => unticked.add(c));
    const o = (await store.get("opts")) || {};
    OPTS.forEach((k) => { if (o[k] != null && o[k] !== "") R(k).value = o[k]; });
    CHK.forEach((k) => { if (k in o) R(k).checked = !!o[k]; });
    if (!R("tAll").checked && !R("tCul").checked) R("tAll").checked = true;
    if (!R("mNew").checked && !R("mAll").checked) R("mNew").checked = true;
    modeHint(); archStats();
    applyLog();
    if (R("dat").value === "file") R("dat").value = "all";
    R("dat").onchange();
    refreshInfo();
  })();


  /* ───────── patients straight from the dashboard ───────── */
  let dash = null;
  const ymdLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymdLocal(d); };
  function dashStatus() {
    const el = R("dstat");
    if (!dash) { el.textContent = "No list yet — open your dashboard (picujipmerdashboard.netlify.app) in another Chrome tab, then click Load."; return; }
    const hrs = Math.round((Date.now() - dash.t) / 36e5), age = hrs < 1 ? "just now" : hrs < 48 ? hrs + " h ago" : Math.round(hrs / 24) + " days ago";
    el.textContent = `Dashboard list from ${age} (${dash.act.length} current, ${dash.dis.length} discharged).` + (hrs >= 12 ? " It is old — open or refresh the dashboard tab for a fresh list." : "");
  }
  chrome.storage.local.get("dashPatients", (v) => { dash = v.dashPatients || null; dashStatus(); });
  chrome.storage.onChanged.addListener((ch) => { if (ch.dashPatients) { dash = ch.dashPatients.newValue || null; dashStatus(); } });
  R("dwho").onchange = () => R("dper").classList.toggle("hide", R("dwho").value !== "pc");
  R("dp1").value = daysAgo(7); R("dp2").value = ymdLocal(new Date());
  R("dload").onclick = () => {
    if (!dash) { status("Open your dashboard in another Chrome tab first, then click Load again."); log("No patient list from the dashboard yet — open the dashboard in another tab."); return; }
    const who = R("dwho").value, today = ymdLocal(new Date());
    let from = "", to = today;
    if (who === "p7") from = daysAgo(7); else if (who === "p14") from = daysAgo(14); else if (who === "p30") from = daysAgo(30);
    else if (who === "pc") { from = R("dp1").value; to = R("dp2").value; if (!from || !to || from > to) { status("Check the custom period dates."); return; } }
    const seen = new Set(), L = [];
    const add = (p, st) => { if (!p.c || p.c.length < 9 || seen.has(p.c)) return; seen.add(p.c); L.push(p.c + (p.adm ? "  from=" + p.adm : "") + "  # " + [p.bed ? "Bed " + p.bed : "", p.name || "", "(" + st + ")"].filter(Boolean).join(" ")); };
    dash.act.forEach((p) => { if (who === "active" || !p.adm || p.adm <= to) add(p, "in PICU"); });
    if (who !== "active") dash.dis.forEach((p) => { if ((!p.out || p.out >= from) && (!p.adm || p.adm <= to)) add(p, (p.reason || "discharged") + (p.out ? " " + p.out : "")); });
    R("crs").value = L.join("\n"); store.set("crsText", R("crs").value);
    unticked.clear(); saveUnticked();
    if (who !== "active") { R("dat").value = "range"; R("d1").value = from; R("d2").value = to; R("dat").onchange(); saveOpts(); }
    refreshInfo();
    log(`Loaded ${L.length} patient(s) from the dashboard (${R("dwho").selectedOptions[0].textContent.trim()}).` + (who !== "active" ? ` Report dates set to ${from} – ${to}; change them under Dates if you like.` : ""));
    status(`${L.length} patient(s) loaded from the dashboard`);
  };

  const kwList = () => [];
  const modeHint = () => { R("mHint").textContent = R("mNew").checked ? "Skips every report already saved in the app and adds only what is new — much faster." : "Looks at every report again and replaces the saved copies."; };
  R("mNew").addEventListener("change", modeHint); R("mAll").addEventListener("change", modeHint);
  async function archStats() { const r = await bg({ type: "stats" }); if (r && r.ok) { R("archN").textContent = r.n; R("archT").textContent = (r.n === 1 ? "report" : "reports") + " from " + r.p + " patient" + (r.p === 1 ? "" : "s") + " saved"; } }
  const inApp = !!(window.Native && window.Native.openExport);
  R("archX").onclick = () => { if (inApp) window.Native.openExport(); else bg({ type: "openExcel", d1: "", d2: "", push: 0, pdf: 0, manual: 1 }); };
  if (inApp) { ["push", "xl", "pdf"].forEach((k) => R(k).style.display = "none"); R("xapp").style.display = ""; R("xapp").onclick = () => window.Native.openExport(); }

  function exportNow(push, pdf) {
    const m = R("dat").value; let d1 = "", d2 = "";
    if (m === "range") { d1 = R("d1").value; d2 = R("d2").value; }
    else if (m === "last") d1 = daysAgo(Math.max(1, Math.min(3650, parseInt(R("dn").value, 10) || 14)));
    status(pdf ? "Making the PDF…" : push ? "Sending to the dashboard…" : "Making the Excel…");
    bg({ type: "openExcel", d1, d2, push: push ? 1 : 0, pdf: pdf ? 1 : 0, inv: R("tAll").checked ? 1 : 0, only: push && R("mNew").checked && Array.isArray(S.newKeys) ? 1 : 0 });
  }
  R("xl").onclick = () => exportNow(false);
  R("pdf").onclick = () => exportNow(false, true);
  R("push").onclick = () => exportNow(true);
  R("daily").onclick = async () => {
    if (S.running) return;
    const lastD = +(await store.get("lastDaily")) || 0, gap = lastD ? Math.ceil((Date.now() - lastD) / 864e5) + 1 : 3, nDays = Math.max(2, Math.min(30, gap));
    if (!dash) { status("Open your dashboard in another Chrome tab first, then click Update now again"); bgDone({ fail: "nolist" }); return; }
    if (Date.now() - dash.t > 12 * 36e5) log("Note: the dashboard list is more than 12 hours old.");
    R("dwho").value = "active"; R("dwho").onchange(); R("dload").onclick();
    S.snap = { dat: R("dat").value, dn: R("dn").value, tAll: R("tAll").checked, tCul: R("tCul").checked, mNew: R("mNew").checked, mAll: R("mAll").checked };
    R("dat").value = "last"; R("dn").value = String(nDays); R("dat").onchange(); R("tAll").checked = true;
    S.auto = true; R("mNew").checked = true; modeHint(); run().catch((e) => { S.auto = false; log("Error: " + e.message); S.running = false; R("go").disabled = false; R("stop").disabled = true; });
  };
  chrome.storage.onChanged.addListener((ch) => { if (ch.xlResult && ch.xlResult.newValue) status(ch.xlResult.newValue.msg); });
  const applyLog = () => { const on = R("showlog").checked; R("log").classList.toggle("hide", !on); if (on) R("log").scrollTop = R("log").scrollHeight; };
  R("showlog").addEventListener("change", applyLog);
  R("stop").onclick = () => { S.stop = true; log("Stopping after the current step…"); };

  /* ───────── page actions ───────── */
  const crnBox = () => {
    let el = firstVisible(SEL.crn);
    if (el) return el;
    const lab = findByText(/^\s*CRN\s*$/i, "label,span,div,td,th");
    if (lab) {
      const nx = lab.closest("div,td,tr") && lab.closest("div,td,tr").querySelector("input");
      if (nx && visible(nx)) return nx;
      let n = lab.nextElementSibling;
      while (n) { const i = n.matches("input") ? n : n.querySelector("input"); if (i && visible(i)) return i; n = n.nextElementSibling; }
    }
    return null;
  };
  const reportMenuItem = () => findByText(/Result\s*Report\s*Printing\s*New/i) || findByText(/Result\s*Report\s*Printing/i);

  const attrText = (el) => [el.getAttribute("title"), el.getAttribute("aria-label"), el.getAttribute("data-original-title"), el.getAttribute("alt"), el.getAttribute("data-title"), el.getAttribute("data-tip")].filter(Boolean).join(" ");
  function findInvestigation() {
    let el = firstVisible(SEL.investigation); if (el) return el;
    // any visible element whose tooltip/label/own text is exactly "Investigation" (icon-only menus keep the name in title/aria-label)
    const cands = $$("*").filter((e) => visible(e) && (/^\s*investigations?\s*$/i.test(attrText(e)) || (e.children.length === 0 && /^\s*investigations?\s*$/i.test(e.textContent || ""))));
    if (cands.length) { const pick = cands.find((e) => e.getBoundingClientRect().left < 400) || cands[0]; return pick.closest("li,a,button,[role='menuitem'],[role='button']") || pick; }
    // an icon-only menu item whose hidden label mentions Investigation
    const any = $$("li,a,button,[role='menuitem']").find((e) => visible(e) && /investigation/i.test((e.textContent || "") + " " + attrText(e)) && e.getBoundingClientRect().left < 400);
    return any || null;
  }
  async function openReportScreen() {
    const inv = findInvestigation();
    if (!inv) throw new Error("Could not find the Investigation icon in the left pane ");
    clickEl(inv); log("  clicked Investigation"); await pause();
    let item = await waitFor(reportMenuItem, 5000);
    if (!item) {
      log("  sub-menu not visible — expanding the left pane");
      const tog = firstVisible(SEL.leftToggle);
      if (tog) { clickEl(tog); await pause(); }
      item = await waitFor(reportMenuItem, 3000);
      if (!item) { clickEl(findInvestigation() || inv); await pause(); item = await waitFor(reportMenuItem, 5000); }
    }
    if (!item) throw new Error("Could not find “Result Report Printing New”");
    clickEl(item); log("  clicked Result Report Printing New"); await pause();
  }

  const getRows = () => $$(SEL.rows);
  const hashStr = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
  const rowKey = (r, i, pg) => r.getAttribute("data-row-key") || "r" + hashStr($$("td", r).map((c) => c.textContent.replace(/\s+/g, " ").trim()).join("|"));
  const normKey = (k) => String(k).toLowerCase().replace(/[^a-z0-9]+/g, "");
  const noRecords = () => /No Records Available/i.test((($(".ant-empty") || $(".ant-table-placeholder") || {}).textContent) || "");
  const safeName = (k) => String(k).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "") || "report";
  const isCultureCell = (t) => /^\s*bacteriolog/i.test(t) || /cultur/i.test(t);
  const recordsTotal = () => {
    const t = ($(".ant-pagination-total-text") || $(".ant-pagination") || {}).textContent || "";
    const m = /out\s*of\s*(\d+)/i.exec(t);
    return m ? +m[1] : null;
  };

  function dateCols() {
    const cols = {};
    $$("thead.ant-table-thead th").forEach((th, i) => {
      const n = th.textContent.trim().toLowerCase();
      ["requisition", "collection", "acceptance", "report"].forEach((k) => { if (n.includes(k + " date") && !(k in cols)) cols[k] = i; });
    });
    [["requisition", 0], ["collection", 1], ["acceptance", 2], ["report", 3]].forEach(([k, i]) => { if (!(k in cols)) cols[k] = i; });
    return cols;
  }

  async function biggerPages() {
    try {
      const sc = $(".ant-pagination-options .ant-select");
      if (!sc || !visible(sc)) return;
      const sel = $(".ant-select-selector", sc) || sc;
      sel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      await sleep(600);
      let best = null, bv = 0;
      $$(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").forEach((o) => {
        const m = /\d+/.exec(o.textContent);
        if (m && +m[0] > bv) { bv = +m[0]; best = o; }
      });
      if (best && bv > 10) { best.click(); log(`  list set to ${bv} rows per page`); await pause(); }
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } catch (e) { log("  (could not change rows per page)"); }
  }

  async function closePreview() {
    for (let a = 0; a < 3; a++) {
      if (!$(SEL.modal)) return true;
      const b = firstVisible(SEL.close);
      if (b && a !== 1) b.click();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true }));
      const gone = await waitFor(() => !$(SEL.modal), 4000, 250).catch(() => null);
      if (gone || !$(SEL.modal)) { await pause(0.5); return true; }
    }
    return !$(SEL.modal);
  }

  const bytesToB64 = (buf) => {
    const b = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  };
  async function pdfFromPreview(timeout) {
    const src = await waitFor(() => {
      const f = $(SEL.iframe);
      const s = f && f.getAttribute("src");
      return s && s.length > 60 ? s : null;
    }, timeout || 15000);
    if (!src) return null;
    let b64 = "";
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      const head = src.slice(0, comma), body = src.slice(comma + 1);
      b64 = /base64/i.test(head) ? body.replace(/\s+/g, "") : btoa(unescape(decodeURIComponent(body)));
    } else {
      const r = await fetch(src, { credentials: "include" });
      b64 = bytesToB64(await r.arrayBuffer());
    }
    try { if (atob(b64.slice(0, 12)).slice(0, 5) !== "%PDF-") return null; } catch (e) { return null; }
    return b64;
  }

  /* ───────── one patient ───────── */
  async function openList(cr) {                 // search one CR number and wait for its report list; returns "rows" | "none" | other
    if (!(await closePreview())) throw new Error("A pop-up is open and could not be closed");
    let box = crnBox();
    if (!box) { await openReportScreen(); box = await waitFor(crnBox, 10000); }
    if (!box) throw new Error("Could not find the CRN box");
    const before = (getRows()[0] || {}).getAttribute && getRows()[0].getAttribute("data-row-key");
    setInput(box, ""); await sleep(250); setInput(box, cr); await pause(0.5);
    const sel = $(SEL.entryStatus);
    if (!sel) throw new Error("Could not find the ‘Reports’ drop-down (Report Generated)");
    sel.value = "1"; sel.dispatchEvent(new Event("change", { bubbles: true })); await pause(0.5);
    const go = findByText(/^\s*Go\s*$/i, "button,input,a,span");
    if (!go) throw new Error("Could not find the Go button");
    const t0 = Date.now();
    clickEl(go); log("  clicked Go"); await pause();
    return waitFor(() => {
      const rows = getRows();
      if (rows.length && rows[0].textContent.includes(cr)) return "rows";
      if (rows.length && Date.now() - t0 > 12000 && rows[0].getAttribute("data-row-key") !== before) return "rows";
      if (!rows.length && Date.now() - t0 > 2500 && noRecords()) return "none";
      return null;
    }, 30000);
  }

  /* which reports to take: cfg.filter = { all, cultures, kw[] } */
  const wanted = (cells, f) => f.all || (f.cultures && cells.some(isCultureCell)) || f.kw.some((k) => cells.some((c) => c.toLowerCase().includes(k)));
  const filterText = (f) => f.all ? "all reports" : [f.cultures ? "culture reports" : "", f.kw.length ? "reports matching: " + f.kw.join(", ") : ""].filter(Boolean).join(" + ");


  /* ───────── one patient ───────── */
  const cells0 = (row) => $$("td", row).map((c) => c.textContent.replace(/\s+/g, " ").trim());
  const knownFor = (cr) => { const f = (a) => (a || []).find((p) => p.c === cr); const p = dash && (f(dash.act) || f(dash.dis)); return new Set((p && p.k) || []); };
  async function doPatient(cr, cfg, cutoff, until, haveKeys) {
    log(`Patient CR ${cr}`);
    const state = await openList(cr);
    if (state !== "rows") {
      if (state === "none") log("  no reports listed");
      else log("  the list did not refresh for this patient — skipped (will be retried next run)");
      return { listed: 0, got: 0, failed: state === "none" ? 0 : 1 };
    }
    await biggerPages();
    if (cutoff || until) log(`  only reports ${cfg.basis}-dated${cutoff ? " on or after " + fmtDay(cutoff) : ""}${until ? " up to " + fmtDay(until) : ""}`);
    const cols = dateCols();
    let listed = 0, got = 0, skipped = 0, failed = 0, older = 0, notc = 0, page = 1, inDash = 0;
    const known = cfg.known || new Set();
    const haveNorm = new Set(Array.from(haveKeys).map(normKey));
    if (S.newOnly) log(`  ${haveKeys.size} report(s) already saved for this patient`);
    let diag = 0, fpChg = 0;
    const seen = new Set(), total = recordsTotal();
    let desc = null, stoppedEarly = false;
    for (;;) {
      const rows = getRows();
      let pHave = 0, pNew = 0;
      log(`  page ${page}: ${rows.length} report(s)`);
      if (desc === null && rows.length > 1) { const a = parseDay(cells0(rows[0])[cols[cfg.basis]]), b = parseDay(cells0(rows[rows.length - 1])[cols[cfg.basis]]); desc = a != null && b != null ? a >= b : false; }
      for (let i = 0; i < rows.length; i++) {
        if (S.stop) throw new Error("stopped");
        const row = rows[i], key = rowKey(row, i, page);
        if (seen.has(key)) continue;
        seen.add(key); listed++;
        const cells = $$("td", row).map((c) => c.textContent.replace(/\s+/g, " ").trim());
        if (cutoff || until) {
          const day = parseDay(cells[cols[cfg.basis]]);
          if (day != null && ((cutoff && day < cutoff) || (until && day > until))) { older++; continue; }
        }
        if (!wanted(cells, cfg.filter)) {
          notc++;
          if (notc <= 40) log(`    ${key}: not a wanted report type — skipped [${cells.filter(Boolean).slice(-6).join(" | ").slice(0, 120)}]`);
          continue;
        }
        if (known.size) { const flat = cells.join(" ").toUpperCase().replace(/\s+/g, ""); let hit = false; for (const t of known) if (flat.includes(t)) { hit = true; break; } if (hit) { inDash++; continue; } }
        const name = safeName(key);
        const fpNow = hashStr(cells.map((c) => String(c).replace(/\s+/g, " ").trim()).join("|"));
        let refresh = "";
        if (haveKeys.has(name) || haveNorm.has(normKey(name))) {
          const old = (S.fpOld[cr] || {})[name];
          if (old && old !== fpNow && fpChg < 3) { refresh = "its row in e-Sushrut changed"; fpChg++; }
          else if (S.refreshSet.has(cr + "/" + name + ".pdf")) refresh = "the saved copy is still preliminary";
          if (!old) (S.fpNew[cr] = S.fpNew[cr] || {})[name] = fpNow;      // first time seen: remember what the row looks like
          if (!refresh) { skipped++; pHave++; continue; }
          log(`    ${key}: ${refresh} — downloading it again`);
        } else if (S.newOnly && haveKeys.size && diag < 3) { diag++; log(`    note: ${name} is not among the saved reports (e.g. ${Array.from(haveKeys).slice(0, 2).join(", ")}) - treating it as new`); }
        if (!refresh) pNew++;
        const icon = $(SEL.printBtn, row), btn = icon && icon.closest("span.cursor-pointer");
        if (!btn) { failed++; log(`    ${key}: no print icon on this row`); continue; }
        log(`    ${key}: printing…`);
        let b64 = null;
        for (let attempt = 1; attempt <= 2 && !b64; attempt++) {
          try { clickEl(btn); b64 = await pdfFromPreview(15000); } catch (e) { if (S.stop) throw e; log("      click failed: " + e.message); }
          if (!b64 && attempt === 1) { log("      trying once more…"); await closePreview(); await pause(2); }
        }
        if (!(await closePreview())) throw new Error("Could not close the Report Preview pop-up — stopping this patient");
        if (b64) {
          const r = await bg({ type: "pdf", cr, key: name, b64, download: cfg.download });
          if (r.ok) { got++; haveKeys.add(name); (S.fpNew[cr] = S.fpNew[cr] || {})[name] = fpNow; (S.newKeys = S.newKeys || []).push(cr + "/" + name); log(`      saved ${name}.pdf (${Math.round(b64.length * 0.75 / 1024)} KB)${r.warn ? " — " + r.warn : ""}`); }
          else { failed++; log("      could not store the PDF: " + r.error); }
        } else { failed++; log("      no PDF arrived after the click"); }
        await pause();
      }
      if (S.newOnly && desc && pNew === 0 && pHave > 0) { log("  everything further down is already saved — stopped looking"); stoppedEarly = true; break; }
      const nx = firstVisible(SEL.next);
      page++;
      if (page > 60 || !nx) break;
      const first = rows.length ? rows[0].getAttribute("data-row-key") : null;
      nx.click();
      const moved = await waitFor(() => { const r = getRows(); return r.length && r[0].getAttribute("data-row-key") !== first; }, 12000);
      if (!moved) break;
      await pause();
    }
    if (!stoppedEarly && total != null && listed < total) log(`  WARNING: the page says ${total} report(s) but only ${listed} were read (paging stopped early)`);
    log(`  done: ${got} new PDF(s), ${skipped} already saved, ${failed} failed${older ? ", " + older + " outside the dates" : ""}${notc ? ", " + notc + " of other types skipped" : ""}${inDash ? ", " + inDash + " already in the dashboard" : ""} — ${listed} listed for ${cr}`);
    return { listed, got, failed };
  }

  /* ───────── fetch ONE report again (used by "Re-download from e-Sushrut" in the Android app) ───────── */
  async function fetchOne(cr, key) {
    if (S.running) return { ok: false, error: "A collection is running - try again when it has finished" };
    if (loggedOut()) return { ok: false, error: "Log in to e-Sushrut first, then try again" };
    S.running = true; S.stop = false; S.fast = true;
    bg({ type: "runState", on: true });
    try {
      log(`Re-downloading one report for CR ${cr}…`);
      const state = await openList(cr);
      if (state !== "rows") throw new Error("e-Sushrut did not show the report list for this patient");
      await biggerPages();
      let found = null, page = 1;
      for (;;) {
        const rows = getRows();
        for (let i = 0; i < rows.length; i++) { if (safeName(rowKey(rows[i], i, page)) === key) { found = rows[i]; break; } }
        if (found) break;
        const nx = firstVisible(SEL.next); page++;
        if (page > 60 || !nx) break;
        const first = rows.length ? rows[0].getAttribute("data-row-key") : null;
        nx.click();
        const moved = await waitFor(() => { const r = getRows(); return r.length && r[0].getAttribute("data-row-key") !== first; }, 12000);
        if (!moved) break;
        await pause();
      }
      if (!found) throw new Error("e-Sushrut no longer lists this report");
      const icon = $(SEL.printBtn, found), btn = icon && icon.closest("span.cursor-pointer");
      if (!btn) throw new Error("No print icon on that row");
      let b64 = null;
      for (let attempt = 1; attempt <= 2 && !b64; attempt++) {
        try { clickEl(btn); b64 = await pdfFromPreview(15000); } catch (e) { log("click failed: " + e.message); }
        if (!b64 && attempt === 1) { await closePreview(); await pause(2); }
      }
      await closePreview();
      if (!b64) throw new Error("No PDF arrived from e-Sushrut");
      const r = await bg({ type: "pdf", cr, key, b64, download: false });
      if (!r.ok) throw new Error("Could not save the PDF: " + r.error);
      log("Re-downloaded and replaced the saved copy.");
      return { ok: true };
    } catch (e) {
      log("Re-download failed: " + e.message);
      try { await closePreview(); } catch (x) {}
      return { ok: false, error: e.message };
    } finally {
      S.running = false; bg({ type: "runState", on: false });
    }
  }

  /* ───────── the run ───────── */
  async function run() {
    const p = parseCrs(R("crs").value), crs = ticked();
    if (!p.crs.length) { log("Paste or choose the patient list first."); status("Load or paste the patients first"); bgDone({ fail: "nolist" }); return; }
    if (loggedOut()) { status("Log in to e-Sushrut first, then press Start"); bgDone({ fail: "login" }); return; }
    if (!crs.length) { log("No patient is ticked."); bgDone({ fail: "none" }); return; }
    const d = p.direct;
    const filter = { all: R("tAll").checked, cultures: R("tCul").checked, kw: kwList() };
    if (!filter.all && !filter.cultures && !filter.kw.length) { log("Choose at least one report type ."); return; }
    const mode = R("dat").value, basis = "collection";
    let scope = "all", since = null, until = null;
    const today = (() => { const t = new Date(); return t.getFullYear() * 10000 + (t.getMonth() + 1) * 100 + t.getDate(); })();
    if (mode === "range") {
      scope = "since"; since = parseDay(R("d1").value); until = parseDay(R("d2").value);
      if (!since && !until) { log("Choose at least one date for the From – to range."); return; }
    } else if (mode === "last") {
      const n = Math.max(1, Math.min(3650, parseInt(R("dn").value, 10) || 14)); scope = "since"; since = addDays(today, -n); until = null;
    } else if (mode === "picu") scope = "picu";
    else if (mode === "file") {
      if (d.dates === "since") { scope = "since"; since = parseDay(d.since); until = parseDay(d.until); }
      else if (d.dates === "picu") scope = "picu";
    }
    S.fast = true; S.stop = false; S.running = true;
    bg({ type: "runState", on: true }); S.beat = setInterval(() => bg({ type: "runState", on: true }), 20000);   // lets the background worker close stray report tabs
    const cfg = { filter, basis, download: R("dl").checked };
    const sig = `types=${filter.all ? "all" : (filter.cultures ? "cult" : "") + "|" + filter.kw.join("+")},basis=${basis},scope=${scope},since=${since || ""},until=${until || ""}`;
    const done = new Set((await store.get("done")) || []);
    await store.set("done", []);
    S.newKeys = []; S.pt = {}; S.badCrs = []; S.fpNew = {}; S.fpOld = (await store.get("rowFp")) || {}; S.refreshSet = new Set((await store.get("refreshKeys")) || []); S.newOnly = R("mNew").checked;
    R("sumc").textContent = ""; R("pbar2").classList.remove("hide"); setProg(0, "Starting…"); keepAwake(true);
    S.halt = false; S.marks = {}; root.querySelectorAll(".mk").forEach((m) => (m.textContent = ""));
    R("go").disabled = true; R("stop").disabled = false;
    log(`Starting — ${crs.length} patient(s); ${S.newOnly ? "new reports only (saved ones are skipped)" : "re-checking all reports"}; ${filterText(filter)}; ` +
      (scope === "since" ? `${basis} dates ${since ? "from " + fmtDay(since) : ""} ${until ? "to " + fmtDay(until) : ""}` : scope === "picu" ? `${basis} dates from ${PICU_MARGIN_DAYS} day(s) before each PICU admission` : "all dates"));
    let ok = 0, bad = 0, idx = 0;
    const fromDaily = !!S.auto;
    try {
      for (const cr of crs) {
        idx++;
        status(`Patient ${idx} of ${crs.length}`); setProg(((idx - 1) / crs.length) * 100, `Patient ${idx} of ${crs.length}`);
        await ensureVisible();
        if (loggedOut()) { S.halt = true; log("e-Sushrut has logged you out."); status("Logged out of e-Sushrut — log in again, then press Start"); break; }
        setMark(cr, "…");
        if (false) { setMark(cr, "✓"); log(`${cr}: finished in an earlier run with the same settings — skipped (use “Redo all” to repeat)`); continue; }
        let cutoff = null;
        if (scope === "since") cutoff = since;
        else if (scope === "picu") {
          if (p.from[cr]) cutoff = addDays(p.from[cr], -PICU_MARGIN_DAYS);
          else log("  no PICU admission date in the list for " + cr + " — taking all of its reports");
        }
        try {
          const have = S.newOnly ? new Set(((await bg({ type: "have", cr })).keys) || []) : new Set();
          const res = await doPatient(cr, { ...cfg, known: S.auto && !(window.Native && window.Native.dailyDone) ? knownFor(cr) : new Set() }, cutoff, scope === "since" ? until : null, have);
          S.pt[cr] = { t: Date.now(), ok: !res.failed };
          if (!res.failed) { done.add(cr + "|" + sig); await store.set("done", Array.from(done)); ok++; setMark(cr, "✓"); } else { bad++; S.badCrs.push(cr); setMark(cr, "⚠"); }
        } catch (e) {
          if (S.stop || e.message === "stopped") throw e;
          bad++; S.pt[cr] = { t: Date.now(), ok: false }; S.badCrs.push(cr); setMark(cr, "⚠"); log(`  FAILED for ${cr}: ${e.message}`);
          if (loggedOut()) { S.halt = true; log("e-Sushrut has logged you out."); status("Logged out of e-Sushrut — log in again, then press Start"); break; }
          if (/Investigation icon/.test(e.message)) { log("Stopping: the left menu was not found, so every patient would fail the same way. Open a normal e-Sushrut page that shows the left menu (not the login or a pop-up), then press Start again."); status("Stopped - menu not found"); break; }
          try { await closePreview(); } catch (x) {}
        }
      }
      setProg(100, "Done");
      await store.set("newKeys", S.newKeys);
      const nn = S.newKeys.length, np = new Set(S.newKeys.map((k) => k.split("/")[0])).size;
      const esc2 = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const lbl = (c) => { const q = dash && (dash.act || []).find((x) => x.c === c); return q ? (q.bed ? "Bed " + q.bed + " · " : "") + (q.name || c) : c; };
      const when = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      R("sumc").innerHTML = `<div class="sumc ${bad ? "warn" : ""}">${nn ? "✅ " + nn + " new or updated report" + (nn === 1 ? "" : "s") + " from " + np + " patient" + (np === 1 ? "" : "s") : "✅ Nothing new — you are up to date"}<small>${ok} of ${crs.length} patient(s) checked at ${when}</small>` +
        (S.badCrs.length ? `<div class="probs">⚠ Not checked: ${esc2(S.badCrs.slice(0, 6).map(lbl).join(", "))}${S.badCrs.length > 6 ? " and " + (S.badCrs.length - 6) + " more" : ""} — press Update now again</div>` : "") +
        (S.halt ? `<div class="probs">You were logged out of e-Sushrut — log in again, then press Update now.</div>` : "") + `</div>`;
      const perCr = {}; (S.newKeys || []).forEach((k) => { const c = k.split("/")[0]; perCr[c] = (perCr[c] || 0) + 1; });
      await store.set("lastRun", { t: Date.now(), nNew: nn, np, checked: ok, total: crs.length, bad: S.badCrs.map(lbl), halt: !!S.halt, pats: Object.keys(perCr).map((c) => ({ cr: c, label: lbl(c), n: perCr[c] })) });
      if (fromDaily && !bad && !S.halt) await store.set("lastDaily", Date.now());
      archStats();
      log(`All done — ${ok} patient(s) complete, ${nn} new report(s)${bad ? ", " + bad + " with problems (press Start to run everything again)" : ""}. `);
      status(bad ? "Finished with problems — see ⚠ above; press Start to run everything again" : "Finished");
      if (S.auto && !bad && !S.halt) { S.auto = false; if (window.Native && window.Native.dailyDone) { /* the app shows the new reports on the Rounds page instead */ } else if (S.newKeys.length || !S.newOnly) exportNow(true); else status("Nothing new — the dashboard is already up to date"); } else if (S.auto) { S.auto = false; }
    } catch (e) {
      S.auto = false; log(e.message === "stopped" ? "Stopped." : "Error: " + e.message);
      status(e.message === "stopped" ? "Stopped" : "Error");
    } finally {
      S.running = false; S.stop = false; clearInterval(S.beat); keepAwake(false); setTimeout(() => R("tabp").classList.add("hide"), 4000); bg({ type: "runState", on: false });
      bgDone({ done: true, new: (S.newKeys || []).length, bad: bad, halt: !!S.halt, login: !!S.halt });
      if (!window.__bgAuto && S.newKeys && S.newKeys.length && window.Native && window.Native.runAlerts) { try { window.Native.runAlerts(); } catch (e) {} }
      try { const old = (await store.get("ptState")) || {}; Object.assign(old, S.pt || {}); await store.set("ptState", old); } catch (e) {}
      try { const fp = (await store.get("rowFp")) || {}; for (const c in (S.fpNew || {})) fp[c] = Object.assign(fp[c] || {}, S.fpNew[c]); await store.set("rowFp", fp); } catch (e) {}
      if (fromDaily && S.snap) { const o = S.snap; S.snap = null; R("dat").value = o.dat; R("dn").value = o.dn; R("tAll").checked = o.tAll; R("tCul").checked = o.tCul; R("mNew").checked = o.mNew; R("mAll").checked = o.mAll; R("dat").onchange(); modeHint(); }
      if (fromDaily && !window.__bgAuto && window.Native && window.Native.dailyDone) { try { window.Native.dailyDone((S.newKeys || []).length, bad + (S.halt ? 1 : 0)); } catch (e) {} }
      R("go").disabled = false; R("stop").disabled = true;
      if (R("savelog").checked) bg({ type: "saveText", filename: "esushrut_reports/collector_log.txt", text: S.log.join("\n") });
    }
  }
  R("go").onclick = () => { if (!S.running) run().catch((e) => { log("Error: " + e.message); S.running = false; R("go").disabled = false; R("stop").disabled = true; }); };
  window.__cultureCollectorApi = { parseCrs, parseDay, addDays, isCultureCell, daily: () => R("daily").onclick(),
    fetchOne: (cr, key) => fetchOne(cr, key).then((r) => { try { window.Native && window.Native.reportFetched && window.Native.reportFetched(cr, key, !!r.ok, r.error || ""); } catch (e) {} return r; }) };
})();
