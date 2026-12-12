/* Rounds screen: reads the PDFs the collector stored in the app, and shows each patient's labs, cultures and trends for ward rounds. */
(function () {
  "use strict";
  var N = window.Native, $ = function (i) { return document.getElementById(i); };
  var VER = "r1";                                   // bump to throw away the parse cache
  pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.js";

  /* ---------- small helpers ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function b64ToBytes(b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function ts(s) {
    s = String(s || ""); var m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s);
    if (m) return +(m[1] + m[2] + m[3] + (m[4] || "00") + (m[5] || "00"));
    m = /(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m) { var y = m[3].length === 2 ? "20" + m[3] : m[3]; return +(y + ("0" + m[2]).slice(-2) + ("0" + m[1]).slice(-2) + ("0" + (m[4] || "0")).slice(-2) + (m[5] || "00")); }
    return 0;
  }
  function mins(t) { if (!t) return 0; var s = String(t); return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)) / 6e4; }
  function dShort(t) { if (!t) return "date n/a"; var s = String(t); return s.slice(6, 8) + "-" + s.slice(4, 6) + (s.slice(8) !== "0000" ? " " + s.slice(8, 10) + ":" + s.slice(10, 12) : ""); }
  function dFull(t) { if (!t) return "date n/a"; var s = String(t); return s.slice(6, 8) + "-" + s.slice(4, 6) + "-" + s.slice(0, 4) + (s.slice(8) !== "0000" ? " " + s.slice(8, 10) + ":" + s.slice(10, 12) : ""); }
  function ago(t) {
    if (!t) return ""; var m = (Date.now() / 6e4 - new Date().getTimezoneOffset()) - mins(t); if (m < 0) m = 0;     // stored times are IST wall clock
    if (m < 90) return Math.max(1, Math.round(m)) + " min ago"; if (m < 36 * 60) return Math.round(m / 60) + " h ago"; return Math.round(m / 1440) + " d ago";
  }
  var CLUSTER = 120;
  /* ---- abnormal / critical flags ---- */
  var FRE = { hb: /^(haemoglobin|hemoglobin|hb)\b/i, tlc: /(total\s*(leu[ck]ocyte|wbc)|^tlc|^wbc)/i, plt: /platelet/i, hct: /(h(a)?ematocrit|^hct|^pcv)/i, na: /^(sodium|na\+?)(\b|$)/i, k: /^(potassium|k\+?)(\b|$)/i, cl: /^(chloride|cl-?)(\b|$)/i, urea: /^(blood\s*)?urea/i, creat: /creatinine/i, ca: /^(calcium|ca)(\b|$)/i, po4: /phosph/i, mg: /magnes/i, ph: /^ph$/i, pco2: /pco2/i, po2: /po2/i, hco3: /(hco3|bicarb)/i, lac: /lactate/i, tb: /(total\s*bilirubin|^t\.?\s*bil|bilirubin\s*total)/i, db: /(direct\s*bilirubin|^d\.?\s*bil|bilirubin\s*direct)/i, alb: /albumin/i, ast: /^(ast|sgot|aspartate)/i, alt: /^(alt|sgpt|alanine)/i, alp: /(alkaline|^alp)/i, ggt: /(ggt|gamma)/i, inr: /^inr/i, pt: /^(pt|prothrombin)/i, aptt: /(aptt|activated\s*partial)/i, pro: /total\s*protein/i };
  var CRIT = { k: [2.5, 6.5], na: [120, 160], ph: [7.15, 7.6], lac: [null, 4], hb: [5, null], hco3: [10, null], ca: [6.5, 13] };
  function numV(x) { var v = parseFloat(String(x == null ? "" : x).replace(/[,\s]/g, "")); return isNaN(v) ? null : v; }
  function parseRange(t) {
    t = String(t || "").replace(/,/g, ""); var mul = /lakh/i.test(t) ? 1e5 : 1, m;
    if ((m = /(-?\d+(?:\.\d+)?)\s*[-\u2013]\s*(-?\d+(?:\.\d+)?)/.exec(t))) return { lo: +m[1] * mul, hi: +m[2] * mul };
    if ((m = /[<\u2264]\s*=?\s*(\d+(?:\.\d+)?)/.exec(t))) return { hi: +m[1] * mul };
    if ((m = /[>\u2265]\s*=?\s*(\d+(?:\.\d+)?)/.exec(t))) return { lo: +m[1] * mul };
    return null;
  }
  function flagFor(row) {
    var f = String(row.flag || "").toUpperCase();
    if (/^H/.test(f)) return "H"; if (/^L/.test(f)) return "L";
    var v = numV(row.result), r = parseRange(row.ref); if (v == null || !r) return "";
    var b = r.hi != null ? r.hi : r.lo; if (b && (v / b > 80 || v / b < 0.0125)) return "";          // units do not match: do not guess
    if (r.lo != null && v < r.lo) return "L"; if (r.hi != null && v > r.hi) return "H"; return "";
  }
  function critOf(g, f, val) {
    var v = numV(val); if (v == null) return false;
    if (f === "plt") return v >= 1000 && v < 20000;
    var c = CRIT[f]; if (!c) return false;
    if (f === "ph" && g !== "abg") return false;
    return (c[0] != null && v < c[0]) || (c[1] != null && v > c[1]);
  }
  function flagsFor(vals, rows) {                     // -> { group: { field: "H"|"L" } }
    var out = {};
    Object.keys(vals || {}).forEach(function (g) {
      Object.keys(vals[g]).forEach(function (f) {
        var re = FRE[f], val = vals[g][f]; if (!re || val == null || val === "") return;
        var nv = numV(val), sv = String(val).replace(/[\s,]/g, "");
        for (var i = 0; i < rows.length; i++) {
          var rw = rows[i]; if (!re.test(String(rw.test || "").trim())) continue;
          var rv = numV(rw.result); if (!(String(rw.result).replace(/[\s,]/g, "") === sv || (rv != null && nv != null && rv === nv))) continue;
          var fl = flagFor(rw); if (fl) { (out[g] = out[g] || {})[f] = fl; } break;
        }
      });
    });
    return out;
  }
  function vHtml(g, f, val, fl) {                       // coloured value with ▲ / ▼
    var c = critOf(g, f, val), a = fl === "H" ? ' <span class="hi">▲</span>' : fl === "L" ? ' <span class="lo">▼</span>' : "";
    var cls = c ? "crit" : fl === "H" ? "hi" : fl === "L" ? "lo" : "";
    return (cls ? '<span class="' + cls + '">' + esc(val) + "</span>" : esc(val)) + (c ? "" : a);
  }
  function origBtn(pdf, label) {
    return pdf ? '<div class="obtns"><button class="btn orig" data-pdf="' + esc(pdf) + '">📄 ' + (label || "View original report") + '</button></div>' : "";
  }
  function refetch(name) {
    var i = name.indexOf("/"), cr = name.slice(0, i), key = name.slice(i + 1).replace(/\.pdf$/, "");
    if (!N.refetch) { toast("Only available in the Android app"); return; }
    toast("Opening e-Sushrut to fetch it again…"); N.refetch(cr, key);
  }
  function openOrig(name) {
    var i = name.indexOf("/"), cr = name.slice(0, i), key = name.slice(i + 1).replace(/\.pdf$/, "");
    var b = N.pdfGet(cr, key); if (!b) { toast("The saved copy is missing - fetching it from e-Sushrut…"); refetch(name); return; }
    var e = N.saveFile("esushrut_reports/" + cr + "/" + key + ".pdf", "application/pdf", b, true); if (e) toast("Could not open: " + e);
  }
  function toast(t) { var d = $("toast"); d.textContent = t; d.style.display = "block"; setTimeout(function () { d.style.display = "none"; }, 2600); }
  var SECT = [
    ["BLOOD GAS", "abg", [["type", "Type"], ["ph", "pH"], ["pco2", "pCO2"], ["po2", "pO2"], ["hco3", "HCO3"], ["na", "Na"], ["k", "K"], ["cl", "Cl"], ["lac", "Lactate"]]],
    ["CBC", "cbc", [["hb", "Hb"], ["tlc", "TLC"], ["nl", "N/L/M/E"], ["plt", "Platelets"], ["hct", "Hct"], ["mcv", "MCV"], ["mch", "MCH"], ["mchc", "MCHC"], ["rdw", "RDW"], ["retic", "Retic"]]],
    ["RFT & ELECTROLYTES", "rft", [["urea", "Urea"], ["creat", "Creatinine"], ["na", "Na"], ["k", "K"], ["ca", "Ca"], ["po4", "PO4"], ["mg", "Mg"]]],
    ["LFT & COAGS", "lft", [["tb", "T.Bil"], ["db", "D.Bil"], ["pro", "Protein"], ["alb", "Albumin"], ["ast", "AST"], ["alt", "ALT"], ["alp", "ALP"], ["ggt", "GGT"], ["pt", "PT"], ["inr", "INR"], ["aptt", "APTT"]]]
  ];
  var KEY = [["cbc", "hb", "Hb"], ["cbc", "tlc", "TLC"], ["cbc", "plt", "Platelets"], ["rft", "na", "Na"], ["rft", "k", "K"], ["rft", "urea", "Urea"], ["rft", "creat", "Creat"], ["abg", "ph", "pH"], ["abg", "lac", "Lactate"], ["lft", "tb", "T.Bil"], ["lft", "ast", "AST"], ["lft", "alt", "ALT"], ["lft", "inr", "INR"]];

  /* ---------- parsed-PDF cache (so reopening is instant) ---------- */
  function openDb() {
    return new Promise(function (res) {
      try {
        var rq = indexedDB.open("rounds_cache", 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore("p", { keyPath: "id" }); };
        rq.onsuccess = function () { res(rq.result); }; rq.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  }
  function dbGet(db, id) { return new Promise(function (res) { if (!db) return res(null); var r = db.transaction("p").objectStore("p").get(id); r.onsuccess = function () { res(r.result || null); }; r.onerror = function () { res(null); }; }); }
  function dbPut(db, o) { return new Promise(function (res) { if (!db) return res(); try { var t = db.transaction("p", "readwrite"); t.objectStore("p").put(o); t.oncomplete = function () { res(); }; t.onerror = function () { res(); }; } catch (e) { res(); } }); }

  async function parsePdf(bytes) {
    var doc = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    var lines = [], head = {}, rows = [], done = false;
    for (var p = 1; p <= doc.numPages; p++) {
      var tc = await (await doc.getPage(p)).getTextContent();
      lines = lines.concat(CultureParser.linesFromItems(tc.items));
      var lp = LabParser.parse(tc.items);
      Object.keys(lp.head).forEach(function (k) { if (!head[k] && lp.head[k]) head[k] = lp.head[k]; });
      if (!done) rows = rows.concat(lp.rows);
      if (lp.stopped) done = true;
    }
    var cu = CultureParser.parseLines(lines);
    if (!head.agesex && cu && cu.agesex) head.agesex = cu.agesex;
    return { cult: cu, lab: { head: head, rows: rows } };
  }

  /* ---------- build the patient model from every stored PDF ---------- */
  var DATA = { pts: {}, order: [], built: 0, sig: "" };
  var busy = false, again = false;

  function isCR(c) { return /^\d{9,}$/.test(String(c)); }
  function crOfPdf(p) { var c = String(p || "").split("/")[0]; return isCR(c) ? c : ""; }
  function ptStates() { try { return JSON.parse(N.sGet("ptState") || "{}") || {}; } catch (e) { return {}; } }
  function agoMs(t) { var m = Math.round((Date.now() - t) / 6e4); if (m < 2) return "just now"; if (m < 60) return m + " min ago"; var h = Math.round(m / 60); if (h < 24) return h + " h ago"; return Math.round(h / 24) + " d ago"; }
  function stateLine(cr, S) {
    var q = S[cr]; if (!q) return '<div class="ustate s0">○ Not updated yet</div>';
    if (!q.ok) return '<div class="ustate s3">⚠ Could not be checked ' + agoMs(q.t) + " — press Update</div>";
    return (Date.now() - q.t) / 36e5 <= 12 ? '<div class="ustate s1">✓ Checked ' + agoMs(q.t) + "</div>" : '<div class="ustate s2">● Checked ' + agoMs(q.t) + " — may be out of date</div>";
  }
  function pdfSig() { try { return N.pdfList() || "[]"; } catch (e) { return "[]"; } }

  async function load(force) {
    if (busy) { again = true; return; }
    busy = true; again = false;
    try { await loadInner(force); LOADERR = ""; }
    catch (e) { LOADERR = String(e && e.message || e); try { $("prog").style.display = "none"; } catch (x) {} }
    finally { busy = false; }
    try { drawBad(); } catch (x) {}
    if (again) setTimeout(function () { load(false); }, 50);
  }
  var LOADERR = "";
  async function loadInner(force) {
    var list = JSON.parse(pdfSig()), prog = $("prog"), bar = prog.firstChild;
    $("msg").style.display = list.length ? "inline-block" : "none"; $("msg").textContent = list.length ? "Reading " + list.length + " stored report(s)…" : "";
    prog.style.display = list.length ? "block" : "none"; bar.style.width = "0";
    var db = await openDb();
    var ages = {}, recs = [], pdfOf = {}, inv = [], seen = {}, badList = [], usable = {};
    for (var n = 0; n < list.length; n++) {
      var cr = list[n][0], key = list[n][1], name = cr + "/" + key + ".pdf", pr = null;
      try {
        var b64 = N.pdfGet(cr, key); if (!b64) { badList.push({ name: name, why: "file is empty" }); continue; }
        var sig = VER + ":" + b64.length + ":" + b64.slice(200, 240) + b64.slice(b64.length >> 1, (b64.length >> 1) + 40) + b64.slice(-40), id = cr + "/" + key, hit = force ? null : await dbGet(db, id);
        if (hit && hit.sig === sig) pr = hit.pr;
        else { pr = await parsePdf(b64ToBytes(b64)); await dbPut(db, { id: id, sig: sig, pr: pr }); }
      } catch (e) { badList.push({ name: name, why: "could not be read" }); continue; }
      var r = pr.cult;
      var hp = (r && r.hosp) || pr.lab.head.hosp || (name.match(/(\d{9,16})/) || [])[1], ag = pr.lab.head.agesex || (r && r.agesex);
      if (hp && ag && !(ages[hp] && /[A-Za-z]{2,}/.test(ages[hp]) && !/[A-Za-z]{2,}/.test(ag))) ages[hp] = ag.replace(/\s*\/\s*/, " / ").replace(/\bYr?s?\b/i, "yr");
      var isCult = r && (r.sample || r.name) && (/cultur|bacteriolog/i.test((r.specimen || "") + " " + (r.organismsLine || "")) || (r.secs && r.secs.length) || r.noGrowth || !pr.lab.rows.length);
      if (isCult) { pdfOf[r.sample] = name; recs.push(r); usable[name] = 1; }
      else if (!pr.lab.rows.length) badList.push({ name: name, why: "no results found in it" });
      else if (pr.lab.rows.length) {
        usable[name] = 1;
        var hd = pr.lab.head;
        pr.lab.rows.filter(function (x) { return !/INCOMPLETE\s+FORM\s+FILLING|Kindly\s+mention\s+the\s+diagnosis/i.test(x.test + " " + x.result); }).forEach(function (x) {
          var row = [hd.name || "", (isCR(cr) ? cr : (hd.hosp || (name.match(/(\d{9,16})/) || [])[1] || cr)), hd.title || x.group || "", hd.sample || "", hd.coll || "", hd.rep || "", x.test, x.result, x.unit, x.ref, x.flag, name, hd.specimen || "", hd.panel || ""], k = row.slice(0, 9).join("|");
          if (seen[k]) return; seen[k] = 1; inv.push(row);
        });
      }
      if (n % 4 === 3) { bar.style.width = Math.round(100 * n / list.length) + "%"; await new Promise(function (r2) { setTimeout(r2, 0); }); }
    }
    var out = CultureParser.rowsFor(recs, null, null), main = out.main;
    var map = (window.PicuMap && window.PicuMap.X3InvValues) || null, P = {};
    function pat(name, hosp) {
      var k = hosp || ("n:" + (name || ""));
      if (!P[k]) P[k] = { key: k, name: name || "", hosp: hosp || "", items: [], rep: {}, age: "" };
      if (name && !P[k].name) P[k].name = name;
      return P[k];
    }
    main.forEach(function (r) {
      var pdf = pdfOf[r[4]] || "", pp = pat(r[0], crOfPdf(pdf) || r[1]), tt = ts(r[5]) || ts(r[6]);
      pp.items.push({ t: tt, pdf: pdf, cult: { type: r[2], source: r[3], ttp: r[7], org: r[8], growth: r[9], S: r[10], I: r[11], R: r[12], gram: r[13], pdf: pdf } });
      (pp.docs = pp.docs || []).push({ pdf: pdf, title: (r[2] || "Culture") + (r[3] ? " · " + r[3] : ""), t: tt, kind: "cult" });
    });
    inv.forEach(function (r) {
      if (!String(r[7] == null ? "" : r[7]).trim()) return;
      var p = pat(r[0], crOfPdf(r[11]) || r[1]), k = (r[3] || "") + "|" + (r[2] || "") + "|" + (r[4] || "");
      if (!p.rep[k]) p.rep[k] = { title: r[2] || "Report", spec: r[12] || "", panel: r[13] || "", t: ts(r[4]) || ts(r[5]), pdf: r[11] || "", rows: [] };
      p.rep[k].rows.push({ test: r[6], result: r[7], unit: r[8], ref: r[9], flag: r[10] });
    });
    Object.keys(P).forEach(function (k) {
      var p = P[k]; p.age = ages[p.hosp] || "";
      Object.keys(p.rep).forEach(function (rk) {
        var rp = p.rep[rk], m;
        try { m = map ? map(rp.rows, rp.title, rp.spec, rp.panel) : null; } catch (e) { m = null; }
        if (!m) m = { values: {}, other: rp.rows.map(function (x) { return x.test + ": " + x.result; }) };
        var fl = {}; try { fl = flagsFor(m.values || {}, rp.rows); } catch (e) { fl = {}; }
        p.items.push({ t: rp.t, vals: m.values || {}, other: m.other || [], fl: fl, pdf: rp.pdf });
        (p.docs = p.docs || []).push({ pdf: rp.pdf, title: rp.title + (rp.spec ? " · " + rp.spec : ""), t: rp.t, kind: "lab" });
      });
      /* columns clustered by collection time */
      var its = p.items.slice().sort(function (a, b) { return a.t - b.t; }), cols = [];
      its.forEach(function (it) {
        var c = cols[cols.length - 1];
        if (it.t && c && c.t && mins(it.t) - mins(c.last) <= CLUSTER) c.last = it.t;
        else { c = { t: it.t, last: it.t, v: { abg: {}, cbc: {}, rft: {}, lft: {} }, fl: {}, pdfs: [], otherPdf: {}, cult: [], other: [] }; cols.push(c); }
        if (it.pdf && c.pdfs.indexOf(it.pdf) < 0) c.pdfs.push(it.pdf);
        Object.keys(it.vals || {}).forEach(function (g) { if (!c.v[g]) c.v[g] = {}; Object.keys(it.vals[g]).forEach(function (f) { if (c.v[g][f] == null || c.v[g][f] === "") { c.v[g][f] = it.vals[g][f]; var q = it.fl && it.fl[g] && it.fl[g][f]; if (q) { (c.fl[g] = c.fl[g] || {})[f] = q; } } }); });
        (it.other || []).forEach(function (o) { if (c.other.indexOf(o) < 0) { c.other.push(o); c.otherPdf[o] = it.pdf || ""; } });
        if (it.cult) c.cult.push(it.cult);
      });
      p.cols = cols; p.latest = cols.length ? cols[cols.length - 1].last : 0;
    });
    DATA.pts = P; DATA.sig = pdfSig(); DATA.built = Date.now(); DATA.bad = badList; DATA.total = list.length;
    prog.style.display = "none";
    try {                                                // tell the collector which saved culture reports are still preliminary, so it refreshes them
      var pend = [], lim = Date.now() - 14 * 864e5;
      recs.forEach(function (r) {
        var pdf = pdfOf[r.sample], when = Date.parse(String(r.report || r.advised || "").replace(" ", "T")) || Date.now();
        if (pdf && when > lim && (r.astPending || r.afstPending || (r.ttp && r.gram && !r.organismsLine))) pend.push(pdf);
      });
      N.sSet("refreshKeys", JSON.stringify(pend));
    } catch (e) {}
    render(); drawBad(); drawLast(); try { window.__roundsSetup(false); } catch (e) {}
    if (again || pdfSig() !== DATA.sig) { setTimeout(function () { load(false); }, 50); }
    if (window.__alertMode) { try { doAlerts(); } catch (e) {} try { N.bgAlertsDone && N.bgAlertsDone(); } catch (e) {} }
  }

  function drawLast() {
    var el = $("lastrun"), r = null; try { r = JSON.parse(N.sGet("lastRun") || "null"); } catch (e) {}
    if (!r) { el.style.display = "none"; return; }
    var d = new Date(r.t), tm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2), warn = (r.bad && r.bad.length) || r.halt;
    el.style.display = "block"; el.className = "lastrun" + (warn ? " warn" : "");
    el.innerHTML = (warn ? "⚠ " : "✅ ") + (r.nNew ? "" + r.nNew + " new or updated report" + (r.nNew === 1 ? "" : "s") + " from " + r.np + " patient" + (r.np === 1 ? "" : "s") : "Nothing new — up to date") + " · " + tm +
      "<small>" + r.checked + " of " + r.total + " patients checked" + (r.halt ? " · logged out of e-Sushrut" : "") + (r.pats && r.pats.length ? "<div style='margin-top:6px'>" + r.pats.slice(0, 8).map(function (x) { return '<button class="btn" style="padding:4px 9px;font-size:12.5px;margin:2px 4px 2px 0" data-open="' + esc(x.cr) + '">' + esc(x.label) + " · " + x.n + "</button>"; }).join("") + "</div>" : "") + (r.bad && r.bad.length ? "<br>⚠ Not checked: " + esc(r.bad.slice(0, 5).join(", ")) + (r.bad.length > 5 ? " and " + (r.bad.length - 5) + " more" : "") : "") + "</small>";
  }
  var SETUP = [["login", "Sign in to e-Sushrut and save the login"], ["dash", "Open the Dashboard once (loads your patients)"], ["notif", "Allow notifications (critical results, update summaries)"], ["battery", "Let the app run in the background (battery: Unrestricted)"], ["auto", "Optional: update automatically every day"]];
  window.__roundsSetup = function (force) {
    var el = $("setup"), st = {}; try { st = JSON.parse(N.setupStatus ? N.setupStatus() : "{}") || {}; } catch (e) {}
    st.dash = !!ward().any;
    var done = SETUP.filter(function (x) { return st[x[0]]; }).length, req = SETUP.slice(0, 4).every(function (x) { return st[x[0]]; });
    var hidden = false; try { hidden = N.sGet("setupHidden") === "1"; } catch (e) {}
    if (!force && (req || hidden) || !N.setupStatus) { el.style.display = "none"; return; }
    el.style.display = "block"; el.className = "setup";
    el.innerHTML = "<h3>🚀 Get started · " + done + " of " + SETUP.length + " done</h3>" + SETUP.filter(function (x) { return !st[x[0]]; }).map(function (x) {
      return '<div class="si' + (st[x[0]] ? " done" : "") + '">' + (st[x[0]] ? '<span class="ok">✓</span>' : "○") + '<span class="t">' + esc(x[1]) + "</span>" + (st[x[0]] ? "" : '<button class="btn" data-su="' + x[0] + '">Set up</button>') + "</div>";
    }).join("") + '<div class="row" style="margin-top:8px"><button class="btn" id="suHide">Hide this checklist</button></div>';
  };
  document.addEventListener("click", function (e) {
    if (e.target.closest("#retryLoad")) { load(true); return; }
    if (e.target.closest("#badToggle")) { BADOPEN = !BADOPEN; drawBad(); return; }
    if (e.target.closest("#badDismiss")) { var h2 = []; try { h2 = JSON.parse(N.sGet("badHidden") || "[]") || []; } catch (x) {} (DATA.bad || []).forEach(function (x) { if (h2.indexOf(x.name) < 0) h2.push(x.name); }); try { N.sSet("badHidden", JSON.stringify(h2)); } catch (x) {} drawBad(); toast("Dismissed. It will only come back for new problem reports."); return; }
    var op = e.target.closest("[data-open]"); if (op) { var c = op.getAttribute("data-open"); if (DATA.pts[c]) { TAB = "sum"; showDetail(c); } else toast("Those reports could not be placed on Rounds yet - see the yellow box, or press ↻"); return; }
    var b = e.target.closest("[data-su]"); if (b) { try { N.setupDo(b.getAttribute("data-su")); } catch (x) {} return; }
    if (e.target.closest("#suHide")) { try { N.sSet("setupHidden", "1"); } catch (x) {} $("setup").style.display = "none"; }
  });
  window.__roundsExport = function () { if (CUR) openSheet("one"); else openSheet("adm"); };
  function drawBad() {
    var b = $("bad"), hid = []; try { hid = JSON.parse(N.sGet("badHidden") || "[]") || []; } catch (e) {}
    var l = (DATA.bad || []).filter(function (x) { return hid.indexOf(x.name) < 0; });
    if (LOADERR) { b.style.display = "block"; b.innerHTML = '<div class="card" style="border-color:#fca5a5;background:#fef2f2"><b>⚠ Rounds hit a problem while reading the reports</b><div class="sub" style="margin:4px 0 8px">' + esc(LOADERR) + '</div><button class="btn pri" id="retryLoad">Try again</button></div>'; return; }
    if (!l.length) { b.style.display = "none"; return; }
    b.style.display = "block";
    var head = '<div class="row" style="align-items:center;margin:0"><div style="flex:1;font-weight:800">⚠ ' + l.length + ' stored report' + (l.length === 1 ? "" : "s") + " could not be added to a patient</div>" +
      '<button class="btn" id="badToggle" style="flex:0 0 auto">' + (BADOPEN ? "Hide list" : "Show") + '</button><button class="btn" id="badDismiss" style="flex:0 0 auto">✕ Dismiss</button></div>';
    b.innerHTML = '<div class="card" style="border-color:#fcd34d;background:#fffbeb;padding:10px 12px">' + head + (BADOPEN ?
      '<div class="sub" style="margin:6px 0 8px">Tap one to see the original, or press ↻ to read everything again.</div>' +
      l.slice(0, 8).map(function (x) { return '<div style="margin:4px 0"><button class="btn orig" data-pdf="' + esc(x.name) + '">📄 ' + esc(x.name.replace(/\.pdf$/, "").slice(-34)) + " · " + esc(x.why) + "</button></div>"; }).join("") + (l.length > 8 ? '<div class="sub">…and ' + (l.length - 8) + " more</div>" : "") : "") + "</div>";
  }
  var BADOPEN = false;
  window.__roundsRefresh = function () { if (pdfSig() !== DATA.sig) load(false); };

  /* ---------- who is on the ward now (names and beds come from the dashboard) ---------- */
  function ward() {
    var o = {}; try { o = JSON.parse(N.sGet("dashPatients") || "{}") || {}; } catch (e) {}
    var by = {}, any = false; (o.act || []).forEach(function (q) { if (q.c) { by[q.c] = { name: q.name || "", bed: String(q.bed || ""), cur: true }; any = true; } });
    return { by: by, any: any, t: o.t || 0 };
  }

  /* ---------- list screen ---------- */
  var FLT = "cur";
  function numVal(x) { var v = parseFloat(String(x).replace(/,/g, "")); return isNaN(v) ? null : v; }
  function latestOf(p, g, f) { for (var i = p.cols.length - 1; i >= 0; i--) { var v = p.cols[i].v[g] && p.cols[i].v[g][f]; if (v != null && v !== "") return { v: v, t: p.cols[i].t, i: i, fl: (p.cols[i].fl[g] || {})[f] || "", g: g, f: f }; } return null; }
  function cultState(c) {
    var org = String(c.org || ""), none = /no\s+growth|sterile|no organism/i.test(org + " " + (c.growth || "")), aw = /awaited/i.test(org);
    var contam = /contaminat/i.test(c.growth || "");
    return { none: none && !aw, aw: aw, contam: contam };
  }
  function cultTitle(c) { return String(c.type || "Culture").replace(/\s+culture$/i, "").replace(/^Blood Culture$/i, "Blood"); }
  function cardTags(p) {
    var tags = [], cs = [];
    p.cols.forEach(function (col) { col.cult.forEach(function (c) { cs.push({ t: col.t, c: c }); }); });
    cs.sort(function (a, b) { return b.t - a.t; });
    cs.slice(0, 3).forEach(function (x) {
      var st = cultState(x.c), nm = cultTitle(x.c);
      if (st.none) tags.push('<span class="tag ok">' + esc(nm) + ': no growth</span>');
      else if (st.aw) tags.push('<span class="tag warn">' + esc(nm) + ': awaited</span>');
      else if (st.contam) tags.push('<span class="tag warn">' + esc(nm) + ': contaminant ' + esc(x.c.org) + '</span>');
      else tags.push('<span class="tag bad">' + esc(nm) + ': ' + esc(x.c.org) + '</span>');
    });
    return tags.join("");
  }
  function tiles(rows) {
    var withR = rows.filter(function (r) { return r.p.cols.length; }).length, pos = 0, aw = 0;
    rows.forEach(function (r) { var t = cardTags(r.p); if (/class="tag bad"/.test(t)) pos++; if (/class="tag warn"/.test(t)) aw++; });
    var T = [["👥", "#dbeafe", "Patients", rows.length], ["🧪", "#f3e8ff", "With reports", withR], ["🦠", "#fee2e2", "Positive culture", pos], ["⏳", "#fef3c7", "Awaited / contaminant", aw]];
    $("tiles").innerHTML = T.map(function (t) { return '<div class="tile"><div class="ic" style="background:' + t[1] + '">' + t[0] + '</div><div><div class="l">' + t[2] + '</div><div class="n">' + t[3] + "</div></div></div>"; }).join("");
  }
  /* ---- what's new ---- */
  var NEWSPAN = "y", LBL = {};
  SECT.forEach(function (z) { z[2].forEach(function (f) { LBL[z[1] + "." + f[0]] = f[1]; }); });
  function sinceMin() {
    if (NEWSPAN === "24") return Date.now() / 6e4 - new Date().getTimezoneOffset() - 24 * 60;
    var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - 1) / 6e4;      // yesterday 00:00
  }
  function newCols(p, since) { return p.cols.filter(function (c) { return c.last && mins(c.last) >= since; }); }
  function newSummary(p, since) {
    var cols = newCols(p, since), tags = [], bad = 0, crit = 0, seen = {};
    cols.slice().reverse().forEach(function (c) {
      c.cult.forEach(function (x) {
        var st = cultState(x), nm = cultTitle(x);
        if (st.none) tags.push('<span class="tag ok">' + esc(nm) + ': no growth</span>');
        else if (st.aw) { tags.push('<span class="tag warn">' + esc(nm) + ': awaited' + (x.gram ? " · " + esc(x.gram) : "") + '</span>'); }
        else if (st.contam) tags.push('<span class="tag warn">' + esc(nm) + ': contaminant ' + esc(x.org) + '</span>');
        else { bad++; tags.push('<span class="tag bad">' + esc(nm) + ': ' + esc(x.org) + '</span>'); }
      });
      Object.keys(c.v).forEach(function (g) {
        Object.keys(c.v[g]).forEach(function (f) {
          var v = c.v[g][f]; if (v == null || v === "" || seen[g + f]) return;
          var fl = (c.fl[g] || {})[f] || "", cr = critOf(g, f, v); if (!fl && !cr) return;
          seen[g + f] = 1; if (cr) crit++; else bad++;
          tags.push('<span class="tag ' + (cr ? "bad" : "warn") + '">' + esc(LBL[g + "." + f] || f) + " " + vHtml(g, f, v, fl) + "</span>");
        });
      });
    });
    if (cols.length && !bad && !crit && !tags.some(function (t) { return /tag (bad|warn)/.test(t); })) tags.unshift('<span class="tag ok">✓ nothing abnormal in the new results</span>');
    return { n: cols.length, tags: tags.slice(0, 14), bad: bad, crit: crit };
  }
  /* ---- critical alerts (phone notifications) ---- */
  function doAlerts() {
    if (String(N.sGet("alertsOn") || "") === "false") return 0;
    var seenArr = []; try { seenArr = JSON.parse(N.sGet("alertSeen") || "[]") || []; } catch (e) {}
    var seen = {}; seenArr.forEach(function (k) { seen[k] = 1; });
    var now = Date.now() / 6e4 - new Date().getTimezoneOffset(), W = ward(), sent = 0;
    Object.keys(DATA.pts).forEach(function (k) {
      var p = DATA.pts[k], w = W.by[p.hosp]; if (W.any && !w) return;           // only patients still in the unit
      var lines = [], ids = [];
      p.cols.forEach(function (c) {
        if (!c.last || now - mins(c.last) > 36 * 60) return;
        c.cult.forEach(function (x) {
          var st = cultState(x), ty = String(x.type || ""), id;
          if (/blood|csf|cerebro|sterile|fluid|pleural|ascitic|peritoneal|synovial/i.test(ty) && !st.none && !st.contam) {
            if (st.aw) { if (/blood/i.test(ty) && x.gram && !/no organism|not seen|nil/i.test(x.gram)) { id = "G|" + p.hosp + "|" + ty + "|" + x.gram + "|" + c.t; lines.push("Blood culture: " + x.gram + " (organism awaited)"); ids.push(id); } }
            else { id = "C|" + p.hosp + "|" + ty + "|" + x.org + "|" + c.t; lines.push(cultTitle(x) + " culture POSITIVE: " + x.org + (x.gram ? " (" + x.gram + ")" : "")); ids.push(id); }
          }
        });
        Object.keys(c.v).forEach(function (g) { Object.keys(c.v[g]).forEach(function (f) {
          var v = c.v[g][f]; if (!critOf(g, f, v)) return;
          lines.push((LBL[g + "." + f] || f) + " " + v + ((c.fl[g] || {})[f] === "L" ? " ▼" : (c.fl[g] || {})[f] === "H" ? " ▲" : "")); ids.push("V|" + p.hosp + "|" + g + f + "|" + c.t + "|" + v);
        }); });
      });
      var fresh = ids.some(function (id) { return !seen[id]; });
      if (lines.length && fresh) {
        var title = "⚠ " + (w && w.bed ? "Bed " + w.bed + " · " : "") + ((w && w.name) || p.name || "Patient");
        try { N.notifyAlert(title, lines.slice(0, 6).join("\n"), p.hosp || ""); sent++; } catch (e) {}
      }
      ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; seenArr.push(id); } });
    });
    try { N.sSet("alertSeen", JSON.stringify(seenArr.slice(-600))); } catch (e) {}
    return sent;
  }
  window.__alertMode = /[?&]alerts=1/.test(location.search);
  window.__roundsDaily = function (n, bad) {
    var go = function () {
      FLT = "new"; Array.prototype.forEach.call($("flt").children, function (x) { x.className = x.getAttribute("data-f") === "new" ? "on" : ""; });
      if (CUR) { try { history.back(); } catch (e) {} }
      render(); toast(n ? "✅ " + n + " new report" + (n === 1 ? "" : "s") + " added" + (bad ? " · some patients had problems" : "") : bad ? "Finished with problems - some patients were not checked" : "Nothing new - you are up to date");
    };
    var t = setInterval(function () { if (!busy) { clearInterval(t); (pdfSig() !== DATA.sig ? load(false) : Promise.resolve()).then(function () { var u = setInterval(function () { if (!busy) { clearInterval(u); go(); } }, 200); }); } }, 200);
  };
  window.__roundsAlerts = function () {
    var go = function () { try { doAlerts(); } catch (e) {} };
    if (busy || !DATA.built) { var t = setInterval(function () { if (!busy && DATA.built) { clearInterval(t); go(); } }, 400); } else go();
  };

  function render() {
    var W = ward(), q = $("q").value.trim().toLowerCase(), rows = [];
    var seenKeys = {};
    Object.keys(DATA.pts).forEach(function (k) {
      var p = DATA.pts[k], w = W.by[p.hosp]; seenKeys[p.hosp] = 1;
      rows.push({ p: p, w: w || null });
    });
    Object.keys(W.by).forEach(function (c) { if (!seenKeys[c]) rows.push({ p: { key: c, name: W.by[c].name, hosp: c, cols: [], latest: 0, age: "", items: [] }, w: W.by[c] }); });
    rows = rows.filter(function (r) {
      if (FLT === "cur" && W.any && !r.w) return false;
      if (FLT === "new") { if (W.any && !r.w) return false; if (!newCols(r.p, sinceMin()).length) return false; }
      if (!q) return true;
      var hay = ((r.w ? r.w.name + " " + r.w.bed + " " : "") + r.p.name + " " + r.p.hosp).toLowerCase(); return hay.indexOf(q) >= 0;
    });
    rows.sort(function (a, b) {
      var x = parseFloat(a.w && a.w.bed), y = parseFloat(b.w && b.w.bed);
      if (!isNaN(x) && !isNaN(y) && x !== y) return x - y; if (isNaN(x) !== isNaN(y)) return isNaN(x) ? 1 : -1;
      return (a.w ? a.w.name : a.p.name).localeCompare(b.w ? b.w.name : b.p.name);
    });
    $("newopts").style.display = FLT === "new" ? "flex" : "none";
    var m = $("msg"); m.style.display = rows.length ? "inline-block" : "none";
    m.innerHTML = (FLT === "cur" ? "🏥 Inside" : FLT === "new" ? "🆕 What's new" : "📚 All") + ' <small>· ' + rows.length + " patient" + (rows.length === 1 ? "" : "s") + (W.any ? "" : " · open Dashboard once for bed numbers") + "</small>";
    if (!rows.length) { $("list").innerHTML = '<div class="empty"><b>' + (Object.keys(DATA.pts).length ? "Nobody matches" : "No reports yet") + "</b>" + (Object.keys(DATA.pts).length ? "Try a different search, or switch to “All”." : "Tap “Update” above to get lab reports from e-Sushrut.") + "</div>"; tiles(rows); return; }
    var PS = ptStates();
    $("list").innerHTML = rows.map(function (r) {
      var p = r.p, w = r.w, bed = w && w.bed ? esc(w.bed) : "", nm = (w && w.name) || p.name || "(no name)";
      var vals = KEY.map(function (k) { var l = latestOf(p, k[0], k[1]); return l ? k[2] + " <b>" + vHtml(k[0], k[1], l.v, l.fl) + "</b>" : ""; }).filter(Boolean).slice(0, 7).join(" · ");
      var NS = FLT === "new" ? newSummary(p, sinceMin()) : null;
      if (NS) { vals = ""; }
      var tags = NS ? NS.tags.join("") : cardTags(p), cls = NS && NS.crit ? "bad" : !p.cols.length ? "none" : /class="tag bad"/.test(tags) ? "bad" : /class="tag warn"/.test(tags) ? "warn" : "";
      var day = NS ? NS.n + " new" : p.latest ? ago(p.latest) : "no reports";
      return '<div class="pcard pt ' + cls + '" data-k="' + esc(p.key) + '"><div class="ph"><div class="t"><span class="bed">' + (bed ? "Bed " + bed : "") + '</span><span class="nm"' + (bed ? "" : ' style="margin-left:0"') + '>' + esc(nm) + '</span>' +
        '<div class="meta">' + esc([p.age, p.hosp ? "CR " + p.hosp : ""].filter(Boolean).join(" • ")) + '</div></div><span class="chip">' + esc(day) + '</span></div>' +
        stateLine(p.hosp || p.key, PS) + (vals ? '<div class="vals">' + vals + "</div>" : "") + (tags ? '<div class="tags">' + tags + "</div>" : "") +
        '<div class="pf"><span class="btn pri">🧪 Open reports</span></div></div>';
    }).join("");
    tiles(rows);
  }

  /* ---------- detail screen ---------- */
  var TAB = "sum", CUR = null;
  function trend(a, b) {
    var x = numVal(a), y = numVal(b); if (x == null || y == null || x === y) return "";
    return x > y ? ' <span class="up">▲</span>' : ' <span class="dn">▼</span>';
  }
  function cultCard(c, t) {
    var st = cultState(c), cls = st.none ? "ok" : st.aw || st.contam ? "warn" : "bad";
    var gp = String(c.growth || "").split(/;\s+/).filter(Boolean), mic = gp.filter(function (q) { return /^(direct microscopy|wet mount)/i.test(q); }), gro = gp.filter(function (q) { return !/^(direct microscopy|wet mount)/i.test(q); });
    var h = '<div class="card big ' + cls + '"><div class="h">' + esc(c.type || "Culture") + (c.source && String(c.type || "").toLowerCase().indexOf(String(c.source).toLowerCase()) < 0 && String(c.source).toLowerCase().indexOf(String(c.type || "").toLowerCase().replace(/ culture$/, "")) < 0 ? " · " + esc(c.source) : "") + ' <span class="sub">' + esc(dFull(t)) + "</span></div>";
    h += '<div class="o ' + (st.none ? "ok" : st.aw || st.contam ? "" : "bad") + '">' + esc(st.none ? "No growth" : st.aw ? "Organism awaited" : c.org || "-") + "</div>";
    if (c.gram) h += '<div class="ln"><b>Gram stain:</b> ' + esc(c.gram) + "</div>";
    mic.forEach(function (q) { h += '<div class="ln">' + esc(q) + "</div>"; });
    if (gro.length) h += '<div class="ln">' + esc(gro.join("; ")) + "</div>";
    if (c.ttp) h += '<div class="ln"><b>Time to positivity:</b> ' + esc(c.ttp) + " h</div>";
    [["S", "Sensitive", "cs"], ["I", "Intermediate", "ci"], ["R", "Resistant", "cr"]].forEach(function (z) {
      if (c[z[0]]) h += '<div class="lbl">' + z[1] + "</div><div>" + String(c[z[0]]).split(/,\s*/).map(function (a) { return '<span class="ab ' + z[2] + '">' + esc(a) + "</span>"; }).join("") + "</div>";
    });
    h += origBtn(c.pdf) ? '<div style="margin-top:10px">' + origBtn(c.pdf) + "</div>" : "";
    return h + "</div>";
  }
  function showDetail(k, push) {
    var p = DATA.pts[k], W = ward(), w = W.by[p ? p.hosp : k];
    if (!p) p = { key: k, name: w ? w.name : "", hosp: k, cols: [], age: "" };
    CUR = p; if (push !== false) history.pushState({ k: k }, "", "#p=" + encodeURIComponent(k));
    $("home").style.display = "none"; $("detail").style.display = "block";
        drawDetail(); window.scrollTo(0, 0);
  }
  function drawDetail() {
    var p = CUR, cols = p.cols, h = "";
    var W0 = ward(), w0 = W0.by[p.hosp];
    h += '<div class="bar"><button class="bk" id="back">⬅️</button><div class="tt">' + esc((w0 && w0.bed ? "Bed " + w0.bed + " · " : "") + ((w0 && w0.name) || p.name || "Patient")) + '</div><button class="bk" id="share" title="Share flowsheet">📤</button></div><div class="page">';
    h += '<div class="meta" style="margin:0 0 10px">' + esc([p.age, p.hosp ? "CR " + p.hosp : "", p.latest ? "last report " + dFull(p.latest) + " (" + ago(p.latest) + ")" : ""].filter(Boolean).join(" · ")) + "</div>";
    h += '<div class="row"><div class="seg tabs">' + [["sum", "Summary"], ["trend", "Trends"], ["cult", "Cultures"], ["oth", "Other tests"], ["rep", "Reports"]].map(function (t) { return '<button data-t="' + t[0] + '" class="' + (TAB === t[0] ? "on" : "") + '">' + t[1] + "</button>"; }).join("") + "</div></div>";
    if (!cols.length) h += '<div class="empty">No reports for this patient in the app yet.</div>';
    else if (TAB === "sum") {
      h += "<h2>Latest results</h2><div class='stiles'>";
      var any = false;
      KEY.forEach(function (k) {
        var l = latestOf(p, k[0], k[1]); if (!l) return; any = true;
        var prev = null; for (var i = l.i - 1; i >= 0; i--) { var v = p.cols[i].v[k[0]] && p.cols[i].v[k[0]][k[1]]; if (v != null && v !== "") { prev = v; break; } }
        h += '<div class="st"><div class="l">' + esc(k[2]) + '</div><div class="v">' + vHtml(k[0], k[1], l.v, l.fl) + trend(l.v, prev) + '</div><div class="d">' + esc(dShort(l.t)) + (prev != null ? " · was " + esc(prev) : "") + "</div></div>";
      });
      if (!any) h += '<div class="sub">No blood test values recognised yet.</div>';
      h += "</div>";
      var cs = []; cols.forEach(function (c) { c.cult.forEach(function (x) { cs.push({ t: c.t, c: x }); }); }); cs.sort(function (a, b) { return b.t - a.t; });
      if (cs.length) { h += "<h2>Recent cultures</h2>"; cs.slice(0, 4).forEach(function (x) { h += cultCard(x.c, x.t); }); }
      var os = []; cols.slice().reverse().forEach(function (c) { c.other.forEach(function (o) { os.push({ t: c.t, o: o }); }); });
      if (os.length) { h += "<h2>Recent special tests</h2><div class='card'>" + os.slice(0, 5).map(function (x) { return '<div class="o1"><span class="sub">' + esc(dShort(x.t)) + "</span><br>" + esc(x.o) + "</div>"; }).join("") + "</div>"; }
    } else if (TAB === "trend") {
      var tcols = cols.filter(function (c) { return SECT.some(function (z) { return z[2].some(function (f) { var x = c.v[z[1]] && c.v[z[1]][f[0]]; return x != null && x !== ""; }); }); }); cols = tcols;
      var hd = "<tr><th>Parameter</th>" + cols.map(function (c) { return "<th>" + esc(dShort(c.t).replace(" ", "\n")).replace("\n", "<br>") + "</th>"; }).join("") + "</tr>", body = "";
      SECT.forEach(function (s) {
        var rows = "";
        s[2].forEach(function (f) {
          var vals = cols.map(function (c) { var x = c.v[s[1]] && c.v[s[1]][f[0]]; return x == null || x === "" ? "" : String(x); });
          var fls = cols.map(function (c) { return (c.fl[s[1]] || {})[f[0]] || ""; });
          if (!vals.some(Boolean)) return;
          rows += "<tr><td>" + esc(f[1]) + "</td>" + vals.map(function (x, i) { return '<td class="' + (i === vals.length - 1 ? "last" : "") + '">' + (x ? vHtml(s[1], f[0], x, fls[i]) : "–") + "</td>"; }).join("") + "</tr>";
        });
        if (rows) body += '<tr class="band"><td>' + s[0] + '</td><td colspan="' + cols.length + '"></td></tr>' + rows;
      });
      h += body ? '<div class="wrap" id="wrap"><table>' + hd + body + "</table></div><div class='sub' style='margin-top:6px'>Swipe sideways for older results. Latest is on the right. <span class=\"hi\">▲</span> high · <span class=\"lo\">▼</span> low (lab reference range) · <span class=\"crit\">red box</span> = critical.</div>" : '<div class="empty">No blood test values recognised yet.</div>';
    } else if (TAB === "cult") {
      var cs2 = []; cols.forEach(function (c) { c.cult.forEach(function (x) { cs2.push({ t: c.t, c: x }); }); }); cs2.sort(function (a, b) { return b.t - a.t; });
      h += cs2.length ? cs2.map(function (x) { return cultCard(x.c, x.t); }).join("") : '<div class="empty">No cultures.</div>';
    } else if (TAB === "rep") {
      var dl = (p.docs || []).filter(function (d) { return d.pdf; }).sort(function (a, b) { return b.t - a.t; });
      h += dl.length ? "<div class='card'>" + dl.map(function (d) { return '<div class="o1"><b>' + esc(d.title) + '</b><br><span class="sub">' + esc(dFull(d.t)) + '</span><div style="margin-top:6px">' + origBtn(d.pdf) + "</div></div>"; }).join("") + "</div>" : '<div class="empty">No stored reports.</div>';
    } else {
      var os2 = []; cols.slice().reverse().forEach(function (c) { c.other.forEach(function (o) { os2.push({ t: c.t, o: o, pdf: c.otherPdf[o] }); }); });
      h += os2.length ? "<div class='card'>" + os2.map(function (x) { return '<div class="o1"><span class="sub">' + esc(dFull(x.t)) + "</span><br>" + esc(x.o) + (x.pdf ? '<div style="margin-top:6px">' + origBtn(x.pdf, "Original") + "</div>" : "") + "</div>"; }).join("") + "</div>" : '<div class="empty">No special investigations.</div>';
    }
    $("detail").innerHTML = h + "</div>";
    var wr = $("wrap"); if (wr) wr.scrollLeft = wr.scrollWidth;
  }
  function showHome() { CUR = null; $("detail").style.display = "none"; $("home").style.display = "block"; }

  /* ---------- wiring ---------- */
  $("list").addEventListener("click", function (e) { var c = e.target.closest(".pt"); if (c) { TAB = "sum"; showDetail(c.getAttribute("data-k")); } });
  $("detail").addEventListener("click", function (e) { var b = e.target.closest(".tabs button"); if (b) { TAB = b.getAttribute("data-t"); drawDetail(); } });
  $("flt").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; FLT = b.getAttribute("data-f"); Array.prototype.forEach.call($("flt").children, function (x) { x.className = x === b ? "on" : ""; }); render(); });
  $("q").addEventListener("input", render);
  $("newopts").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; NEWSPAN = b.getAttribute("data-n"); Array.prototype.forEach.call($("newopts").children, function (x) { x.classList.toggle("on", x === b); }); render(); });
  document.addEventListener("click", function (e) { var o = e.target.closest(".orig"); if (o) { e.stopPropagation(); openOrig(o.getAttribute("data-pdf")); } });
  var SHSPAN = "3", SHWHO = "adm";
  function openSheet(who) {
    SHWHO = who; $("shOne").style.display = CUR && CUR.hosp ? "" : "none";
    Array.prototype.forEach.call($("shWho").children, function (x) { x.classList.toggle("on", x.getAttribute("data-w") === SHWHO); });
    $("sheet").style.display = "block";
  }
  $("detail").addEventListener("click", function (e) { if (e.target.closest("#share")) openSheet("one"); });
  $("goExport").onclick = function () { CUR = null; openSheet("adm"); };
  $("shOpts").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; SHSPAN = b.getAttribute("data-d"); Array.prototype.forEach.call($("shOpts").children, function (x) { x.classList.toggle("on", x === b); }); });
  $("shWho").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; SHWHO = b.getAttribute("data-w"); Array.prototype.forEach.call($("shWho").children, function (x) { x.classList.toggle("on", x === b); }); });
  $("shNo").onclick = function () { $("sheet").style.display = "none"; };
  function sheetGo(extra) {
    var d1 = ""; if (SHSPAN !== "all") { var f = new Date(); f.setDate(f.getDate() - (+SHSPAN)); d1 = new Date(f.getTime() - f.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
    var q = { auto: "1", inv: "1", d1: d1, d2: "" };
    if (SHWHO === "one") { if (!CUR || !CUR.hosp) { toast("No CR number for this patient"); return; } q.cr = CUR.hosp; } else if (SHWHO === "adm") q.adm = "1";
    for (var k in extra) q[k] = extra[k];
    $("sheet").style.display = "none"; toast(extra.push ? "Preparing… the dashboard will open with a preview" : "Making the PDF…");
    N.openTool("https://app.local/builder.html?" + new URLSearchParams(q).toString());
  }
  $("shPdf").onclick = function () { sheetGo({ pdf: "1", share: "1" }); };
  $("shDash").onclick = function () { sheetGo({ push: "1" }); };
  $("detail").addEventListener("click", function (e) { if (e.target.closest("#back")) history.back(); });
  $("goCollect").onclick = function () { try { N.openCollector ? N.openCollector() : window.DashNative && DashNative.openCollector(); } catch (x) {} };
  $("reload").onclick = function () { load(true); };
  window.addEventListener("popstate", function () { if (/#p=/.test(location.hash)) { var k = decodeURIComponent(location.hash.slice(3)); showDetail(k, false); } else showHome(); });
  window.__roundsOpen = function (cr) {
    var go = function () { var k = Object.keys(DATA.pts).filter(function (x) { return DATA.pts[x].hosp === cr; })[0] || cr; TAB = "sum"; showDetail(k); };
    if (busy || !DATA.built) { var t = setInterval(function () { if (!busy && DATA.built) { clearInterval(t); go(); } }, 300); } else go();
  };
  window.__roundsShown = function () { if (pdfSig() !== DATA.sig) load(false); else { if (CUR) drawDetail(); else { render(); drawLast(); } } try { window.__roundsSetup(false); } catch (e) {} };
  load(false);
})();
