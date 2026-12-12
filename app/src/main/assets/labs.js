/* Investigation (non-culture) report reader: turns a lab report PDF (positioned text items from pdf.js) into one row per test result.
   Generic on purpose: it finds "Test name ... Result ... Unit ... Reference range" lines, so CBC, biochemistry, blood gas, coagulation,
   serology, urine, CRP/PCT etc. all come out in the same shape. The dashboard maps the common ones (CBC, RFT, LFT, ABG) to its own boxes
   and keeps the rest as text. */
(function (root) {
  "use strict";
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var z = function (n) { return String(n).padStart(2, "0"); };

  function lines(items) {                        // group items into lines by y; keep x so columns survive
    var its = items.filter(function (i) { return i.str && i.str.trim(); }).map(function (i) { return { s: i.str.trim(), x: i.transform[4], w: i.width || 0, y: i.transform[5], h: Math.abs(i.transform[3]) || 8 }; });
    its.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var out = [];
    its.forEach(function (it) {
      var ln = out.length ? out[out.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= Math.max(2.5, it.h * 0.35)) ln.items.push(it); else out.push({ y: it.y, items: [it] });
    });
    out.forEach(function (l) { l.items.sort(function (a, b) { return a.x - b.x; }); l.text = l.items.map(function (i) { return i.s; }).join(" ").replace(/\s+/g, " ").trim(); });
    return out;
  }

  function dt(s) {                               // "03-Dec-2026 14:35" | "03/12/2026 14:35" | "2026-12-03 14:35" -> "YYYY-MM-DD HH:MM"
    s = String(s || "");
    var m = /(\d{1,2})[-\/. ]([A-Za-z]{3})[a-z]*[-\/. ,]+(\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m && MON[m[2].toLowerCase()]) { var y = +m[3]; if (y < 100) y += 2000; return y + "-" + z(MON[m[2].toLowerCase()]) + "-" + z(+m[1]) + (m[4] ? " " + z(+m[4]) + ":" + m[5] : ""); }
    m = /(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return m[3] + "-" + z(+m[2]) + "-" + z(+m[1]) + (m[4] ? " " + z(+m[4]) + ":" + m[5] : "");
    m = /(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m) return m[1] + "-" + m[2] + "-" + m[3] + (m[4] ? " " + z(+m[4]) + ":" + m[5] : "");
    return "";
  }
  var DATE_RE = "(\\d{1,2}[-\\/. ][A-Za-z]{3}[a-z]*[-\\/. ,]+\\d{2,4}(?:[ ,T]+\\d{1,2}:\\d{2})?|\\d{1,2}[-\\/.]\\d{1,2}[-\\/.]\\d{4}(?:[ ,T]+\\d{1,2}:\\d{2})?|\\d{4}-\\d{2}-\\d{2}(?:[ T]+\\d{1,2}:\\d{2})?)";
  function dateAfter(text, labels) {
    for (var i = 0; i < labels.length; i++) {
      var m = new RegExp(labels[i].source + "[^0-9A-Za-z]{0,16}" + DATE_RE, "i").exec(text);
      if (m) { var d = dt(m[1]); if (d) return d; }
    }
    return "";
  }

  var JUNK = /\b(CR\s*NO|LAB\s*NO|AGE|SEX|WARD|OPD|DEPT|UNIT|SAMPLE|COLLECT\w*|ACCEPT\w*|REPORT(ED)?|PATIENT|HOSP\w*|NAME|DATE|TIME|PAGE|PHONE|E-?MAIL|WEBSITE|METHOD|TEST|INVESTIGATIONS?|RESULTS?|NORMAL|RANGE|REFERENCE|INTERVAL|COMMENTS?|SERVICES?|CLINICIAN|ADVISED|SPECIMEN|SOURCE|DIAGNOSIS|VALIDATED|ENTERED|PROCESSED|PRINTED|POWERED|DOCTOR|PROFESSOR|SIGNATURE|NOTE|ADDRESS|UHID|MRN|BED|JAWAHARLAL|INSTITUTE|DEPARTMENT|TECHNICIAN|PATHOLOGIST|CONSULTANT)\b/i;
  var JUNKN = new RegExp(JUNK.source.replace("|TIME|", "|").replace("|TEST|", "|").replace("|NOTE|", "|").replace("|RESULTS?|", "|"), "i");   // for test NAMES: "Prothrombin Time", "HIV 1/2 Test" are fine
  var NUM = /^[<>≤≥]?\s*-?\d+(?:[.,]\d+)*$/;
  var QUAL = /^(positive|negative|reactive|non[- ]?reactive|detected|not detected|present|absent|normal|abnormal|nil|trace|seen|not seen|clear|turbid|yellow|pale yellow|straw|adequate|inadequate|\+{1,4}|[ABO]{1,2}\s*(?:positive|negative|\+|-)?|AB\s*(?:positive|negative|\+|-))$/i;
  var UNIT = /^(%|[A-Za-zµμ][A-Za-z0-9µμ%\/^.*\-]*(?:\/[A-Za-z0-9µμ%^.*]+)?|x?\s*10\^?\d+\/?[A-Za-z]*|10\^?\d+\/?[A-Za-z]*|\/\s*[A-Za-z]+|[A-Za-z]+\/[A-Za-z]+)$/;
  var FLAG = /^(H|L|HH|LL|HIGH|LOW|CRITICAL|\*|↑|↓|\(H\)|\(L\))$/i;
  var REFTXT = /(\d\s*[-–]\s*\d|^[<>≤≥]\s*\d|up to|upto|normal|negative|nil|adult|child|male|female)/i;

  function parse(items, fileName) {
    var L = lines(items), all = L.map(function (l) { return l.text; }).join("\n");
    var h = {};
    h.hosp = (/(?:CR\s*NO|HOSP(?:ITAL)?\s*(?:NO|NUMBER)|UHID)\s*[:\-]?\s*(\d{9,16})/i.exec(all) || /\b(\d{12,16})\b/.exec(all) || [])[1] || "";
    h.name = ((/PATIENT\s*NAME\s*:?\s*([A-Z][A-Za-z .\/'-]+?)(?:\s{2,}|\s+AGE|\s+SEX|\n|$)/i.exec(all) || /\bNAME\s*:\s*([A-Z][A-Za-z .\/'-]+?)(?:\s+ADVISED|\s+AGE|\s+SEX|\n|$)/i.exec(all) || [])[1] || "").trim();
    h.agesex = ((/AGE\s*\/\s*SEX\s*:?\s*(\d+\s*[A-Za-z]{0,7}\s*\/\s*[MFT])/i.exec(all) || [])[1] || "").replace(/\s+/g, " ").trim();
    h.sample = (/(?:SAMPLE|LAB|ACCESSION|REQ(?:UISITION)?)\s*(?:NO|ID|NUMBER)\s*[:\-]?\s*([A-Z0-9\/-]{5,})/i.exec(all) || [])[1] || "";
    h.coll = dateAfter(all, [/COLLECT(?:ION|ED)\s*(?:DATE|TIME|ON)?\s*(?:&\s*TIME)?/, /SAMPLE\s*(?:DATE|COLLECTED)/, /ADVISED\s*DATE\s*&?\s*TIME/, /(?:RECEIVED|ACCEPT(?:ANCE|ED))\s*(?:DATE|ON)/]);
    h.rep = dateAfter(all, [/(?:REPORT(?:ED)?|RESULT|VALIDATED|AUTHORI[SZ]ED)\s*(?:DATE|ON|AT)?\s*(?:&\s*TIME)?/]);
    var title = "";
    for (var i = 0; i < Math.min(L.length, 18); i++) {
      var t = L[i].text;
      if (/(haematolog|hematolog|biochem|serolog|coagulation|blood gas|urine|clinical pathology|immunolog|microbiolog|endocrin|profile|panel|report)/i.test(t) && t.length < 80 && !/jawaharlal|institute|^page|^ward|dept\/unit/i.test(t) && !/^report\s*(date|no)/i.test(t)) { title = t.replace(/\s+/g, " "); break; }
    }
    if (/^\*|END OF|^page\b/i.test(title)) title = "";
    var spm = /SAMPLE\s*NO\s*\/\s*TYPE\s*:?\s*[A-Z0-9-]+\s*\/\s*([A-Za-z][A-Za-z ,]{1,40}?)(?:\s{2,}|\n|$)/i.exec(all);
    h.specimen = spm ? spm[1].split(",")[0].trim() : "";
    if (!title) for (var j = 0; j < Math.min(L.length, 6); j++) if (/^DEPARTMENT OF/i.test(L[j].text) && L[j + 1] && L[j + 1].text.length < 40 && !/NO:|DATE/i.test(L[j + 1].text)) { title = L[j + 1].text.trim(); break; }
    if (h.specimen && !/^(blood|serum|plasma|whole blood|edta blood|urine)$/i.test(h.specimen) && title.toLowerCase().indexOf(h.specimen.toLowerCase()) < 0) title = (title ? title + " – " : "") + h.specimen;
    h.title = title;
    /* "Peripheral Smear Report" block (RBC / WBC / Platelets / MP-MF / Impression): labels sit at the left, the text in a column to the right,
       each label vertically centred on its text - so every text line goes to the nearest label. Becomes ONE row: "Peripheral smear". */
    var smearRow = null;
    (function () {
      var i0 = -1, i1 = L.length;
      for (var a0 = 0; a0 < L.length; a0++) if (/^Peripheral\s+(Smear|Blood Smear|Film)(\s+Report)?\s*:?$/i.test(L[a0].text)) { i0 = a0; break; }
      if (i0 < 0) return;
      for (var a1 = i0 + 1; a1 < L.length; a1++) if (/^(Reported by|COMMENTS?\b|\*{3,}|Processed By)/i.test(L[a1].text)) { i1 = a1; break; }
      var blk = L.slice(i0 + 1, i1), its = [];
      blk.forEach(function (l) { l.items.forEach(function (x) { its.push(x); }); });
      if (!its.length) return;
      var minX = Math.min.apply(null, its.map(function (x) { return x.x; })), maxX = Math.max.apply(null, its.map(function (x) { return x.x; }));
      var cut = minX + 0.35 * (maxX - minX), labels = [], texts = [];
      its.forEach(function (x) { (x.x < cut ? labels : texts).push(x); });
      labels = labels.filter(function (x) { return /^[A-Za-z]/.test(x.s) && x.s.length <= 24; });
      if (!labels.length || !texts.length) return;
      // a label may be split over two items on one line ("MP" "/MF"): merge by y
      var lab = [];
      labels.sort(function (p, q) { return q.y - p.y || p.x - q.x; });
      labels.forEach(function (x) { var l = lab[lab.length - 1]; if (l && Math.abs(l.y - x.y) < 3) l.s += " " + x.s; else lab.push({ s: x.s, y: x.y, t: [] }); });
      var tl = lines(texts.map(function (x) { return { str: x.s, transform: [1, 0, 0, x.h, x.x, x.y], width: x.w }; }));
      tl.forEach(function (l) {
        var best = lab[0];
        lab.forEach(function (c) { if (Math.abs(c.y - l.y) < Math.abs(best.y - l.y)) best = c; });
        best.t.push(l.text);
      });
      var parts = [];
      lab.forEach(function (c) {
        var txt = c.t.join(" ").replace(/\s+/g, " ").trim();
        if (!txt) return;
        var nm = c.s.replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim();
        parts.push(nm + ": " + txt.replace(/[.\s]+$/, ""));
      });
      if (!parts.length) return;
      smearRow = { group: "", test: "Peripheral smear", result: parts.join("; "), unit: "", ref: "", flag: "" };
      L = L.slice(0, i0).concat([{ text: "Impression", items: [], y: 0 }]);   // the old behaviour: stop reading rows here
    })();
    var rows = [], curGroup = "", pend = "", prevRow = null, prevQual = null, ctrl = null, section = "", stopped = false;
    var qp = null, lastName = null, QUALW = /^(positive|negative|reactive|non[- ]?reactive|detected|not detected|present|absent|MTB\s+(?:not\s+)?detected|sample\s+insufficient)\b/i;
    var flushQ = function (c) { if (!c || /^[-\u2013\u2014]{1,3}$/.test(c.res)) return; var qr = { group: curGroup, test: c.name.replace(/[:.]+$/, ""), result: c.res.replace(/\s+/g, " ").trim(), unit: "", ref: "", flag: "" }; rows.push(qr); };
    var DANGLE = /(International|Partial|Activated|Normali[sz]ed|Mean|Corpuscular|Sedimentation|Thromboplastin)\s*$/i;
    var STOP = /^(Therapeutic range|Interpretation$|Impression$|\*{3,}\s*END)/i;
    var ctr = function (i) { return i.x + (i.w || 0) / 2; };
    var VALFIRST = /^[<>≤≥]?\s*-?\d+(?:\.\d+)?(?:\s*[A-Za-zµ%\/].*)?$/;
    var NUMU = "\\d+(?:\\.\\d+)?(?:\\s*(?:%|x?10\\^\\d+\\/?\\S*|[A-Za-zµ\\/]\\S*))?";
    var ONLYRANGE = new RegExp("^" + NUMU + "\\s*[-–]\\s*" + NUMU + "$");
    L.forEach(function (ln) {
      var it = ln.items, tx0 = ln.text;
      if (stopped) return;
      if (STOP.test(tx0)) { stopped = true; return; }                                  // footer tables (therapeutic ranges, interpretation …)
      { var tmn = /^Test\s*:\s*(.+)$/i.exec(tx0); if (tmn && /syndrome|illness|panel/i.test(tmn[1]) && !h.panel) h.panel = tmn[1].trim(); }
      if (/^(Test|Method|Profile)\s*:/i.test(tx0) || /^End of\b/i.test(tx0) || /^Bold\b/i.test(tx0)) { pend = ""; prevRow = null; prevQual = null; return; }
      var sec = /^(.+?)\s*:\s*Report$/i.exec(tx0); if (sec) { if (/syndrome|illness|panel|malaria|genexpert|mtb\b/i.test(sec[1]) && !h.panel) h.panel = sec[1].trim(); section = sec[1].trim(); pend = ""; prevRow = null; prevQual = null; return; }
      if (it.length >= 3 && it.some(function (x) { return /^TEST$/i.test(x.s); }) && it.some(function (x) { return /^CONTROL$/i.test(x.s); })) {   // two-column layout: TEST and CONTROL values
        ctrl = { t: ctr(it.filter(function (x) { return /^TEST$/i.test(x.s); })[0]), c: ctr(it.filter(function (x) { return /^CONTROL$/i.test(x.s); })[0]) }; pend = ""; prevRow = null; return;
      }
      // a long test name that wraps around its result ("Orientia tsutsugamushi real time" / "Not detected" / "PCR"): the result sits on its own line between the two name halves
      if (qp) { var cont = it.length === 1 && Math.abs(it[0].x - qp.x) < 8 && tx0.length < 20 && !/\d/.test(tx0) && !/:/.test(tx0); if (cont) { qp.name += " " + tx0; flushQ(qp); qp = null; lastName = null; return; } flushQ(qp); qp = null; }
      if (lastName && it.length === 1 && it[0].x - lastName.x > 100 && (QUALW.test(tx0) || /^[-\u2013\u2014]{1,3}$/.test(tx0))) { qp = { name: lastName.text, res: tx0, x: lastName.x }; lastName = null; pend = ""; return; }
      lastName = (it.length === 1 && /^[A-Za-z]/.test(tx0) && tx0.length >= 3 && tx0.length < 80 && !/:/.test(tx0) && !/^(page|dr\b|mr\b|mrs\b|ms\b|comments?)/i.test(tx0)) ? { text: tx0, x: it[0].x } : null;
      // a long qualitative result wrapped onto the next line ("Negative for HIV 1/2 antibodies by Rapid" / "Test")
      if (prevQual && it.length === 1 && Math.abs(it[0].x - prevQual.x) < 8 && !/\d/.test(tx0) && !/:/.test(tx0) && tx0.length < 40) { prevQual.row.result += " " + tx0; prevQual = null; return; }
      prevQual = null;
      // the second half of a wrapped name can print just below the value line: "(MCH)", "Concentration (MCHC)", "Normalized Ratio"
      if (prevRow && it.length <= 3 && !/:/.test(tx0) && !/\d/.test(tx0.replace(/\([^)]*\)/g, "")) && ((/\([A-Za-z0-9\-]{2,}\)\s*$/.test(tx0) && !/\)\s*$/.test(prevRow.test)) || DANGLE.test(prevRow.test)) && !JUNK.test(tx0)) { prevRow.test = prevRow.test + " " + tx0; prevRow = null; pend = ""; return; }
      prevRow = null;
      // name that starts on the line above and carries on in front of the values ("Activated Partial" / "Thromboplastin Time 28.6 …")
      if (pend && it.length && !VALFIRST.test(it[0].s) && DANGLE.test(pend)) { it = it.slice(); it[0] = { s: pend + " " + it[0].s, x: it[0].x, w: it[0].w }; }
      // a test name that wrapped onto earlier line(s): the value line then starts with the number
      if (it.length && pend && VALFIRST.test(it[0].s)) { it = [{ s: pend, x: -1 }].concat(it); pend = ""; }
      else if (!(it.length && VALFIRST.test(it[0].s))) {
        var tx = ln.text;
        if (tx.length >= 2 && tx.length < 80 && /^[A-Za-z(]/.test(tx) && !/\d/.test(tx.replace(/\(\w+\)/g, "")) && !JUNK.test(tx)) pend = pend ? pend + " " + tx : tx; else pend = "";
      }
      if (it.length < 2) { var g = ln.text; if (g.length >= 3 && g.length < 50 && /^[A-Za-z][A-Za-z &\/()\-,.]+$/.test(g) && !JUNK.test(g) && g === g.toUpperCase()) curGroup = g; return; }
      if (ctrl && it.length > 1) {                                        // keep the TEST-column value, drop the CONTROL-column one
        var keep = [it[0]], hasT = false;
        for (var q = 1; q < it.length; q++) {
          if (NUM.test(it[q].s)) { var cc = ctr(it[q]); if (Math.abs(cc - ctrl.c) < Math.abs(cc - ctrl.t)) continue; hasT = true; }
          keep.push(it[q]);
        }
        if (!hasT) { pend = ""; return; }
        it = keep;
      }
      if (it.length === 2 && /^(positive|negative|reactive|non[- ]?reactive|detected|not detected|present|absent|MTB\s+(?:not\s+)?detected|sample\s+insufficient)\b/i.test(it[1].s) && it[1].s.length > 5 && /^[A-Za-z]/.test(it[0].s) && !JUNKN.test(it[0].s)) {
        var qn = it[0].s.replace(/[:.]+$/, "");
        if (section && /^(ELISA|PCR|IgG|IgM|Rapid|Result|Titer|Titre|Antibody|Antigen)\b/i.test(qn)) qn = section + " " + qn;
        prevRow = null; pend = "";
        var qr = { group: curGroup, test: qn, result: it[1].s.replace(/\s+/g, " ").trim(), unit: "", ref: "", flag: "" };
        rows.push(qr); prevQual = { row: qr, x: it[1].x }; return;
      }
      // result = first item (not the first) that looks like a number or qualitative word
      var ri = -1;
      for (var k = 1; k < it.length; k++) { var s = it[k].s; if (NUM.test(s) || QUAL.test(s)) { ri = k; break; } if (/^[<>≤≥]?\s*-?\d+(?:\.\d+)?\s*[A-Za-zµ%\/]/.test(s) && it.length - k <= 4) { ri = k; break; } }
      if (ri < 1) return;
      if (ONLYRANGE.test(it.slice(ri).map(function (x) { return x.s; }).join(" ").replace(/\s+/g, " ").trim())) { pend = ""; return; }   // only a normal range printed: no result was entered
      var name = it.slice(0, ri).map(function (x) { return x.s; }).join(" ").replace(/\s+/g, " ").trim().replace(/[:.]+$/, "");
      if (name.length < 2 || !/[A-Za-z]{2}/.test(name) || JUNKN.test(name) && !/(bilirubin|protein|sample)/i.test(name) || /^(page|dr|mr|mrs)\b/i.test(name)) return;
      if (/\d{2}[-\/]\d{2}[-\/]\d{2,4}|\d:\d\d/.test(name) || /^sample\s*no\b|^nikshay/i.test(name)) return;
      if (section && /^(ELISA|PCR|IgG|IgM|Rapid|Result|Titer|Titre|Antibody|Antigen)\b/i.test(name)) name = section + " " + name;
      var res = it[ri].s, rest = it.slice(ri + 1).map(function (x) { return x.s; }), unit = "", flag = "", ref = [];
      var m = /^([<>≤≥]?\s*-?\d+(?:\.\d+)?)\s*([A-Za-zµ%\/].*)$/.exec(res);
      if (m) { res = m[1]; rest.unshift(m[2]); }
      if (rest.length && /^manual$/i.test(rest[0])) { rest.shift(); name += " (Manual)"; }
      rest.forEach(function (s) {
        if (!flag && FLAG.test(s)) { flag = s.replace(/[()]/g, "").toUpperCase().replace("HIGH", "H").replace("LOW", "L").replace("↑", "H").replace("↓", "L"); return; }
        if (!unit && !ref.length && UNIT.test(s) && !REFTXT.test(s) && s.length <= 16 && !NUM.test(s)) { unit = s; return; }
        ref.push(s);
      });
      if (!unit) { var rj = ref.join(" "), um = /^[<>≤≥]?\s*-?\d+(?:\.\d+)?\s*([A-Za-zµ%\/][^\s]*(?:\s*10\^\d+\/?\S*)?)?\s*[-–]/.exec(rj); if (!(um && um[1])) um = /(?:[-–]|<|>)\s*\d+(?:\.\d+)?\s*([A-Za-zµ%\/]\S*)\s*$/.exec(rj); if (um && um[1] && UNIT.test(um[1]) && um[1].length <= 16) unit = um[1]; }
      pend = "";
      prevRow = { group: curGroup, test: name, result: res.replace(/\s+/g, ""), unit: unit, ref: ref.join(" ").replace(/\s+/g, " ").trim(), flag: flag };
      rows.push(prevRow);
    });
    if (qp) flushQ(qp);
    if (smearRow) rows.push(smearRow);
    if (/Procalcitonin/i.test(all)) {            /* the value sits alone on its own line, between wrapped name halves and the interpretation ranges */
      var pv = null;
      L.forEach(function (l) { var mm = /^(\d+(?:\.\d+)?)\s*ng\/ml$/i.exec(l.text.trim()); if (mm && !pv) pv = mm; });
      if (pv) rows = [{ group: "", test: "Procalcitonin", result: pv[1], unit: "ng/ml", ref: "", flag: "" }];
    }
    return { head: h, rows: rows, stopped: stopped };
  }

  var api = { parse: parse, lines: lines, dt: dt };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LabParser = api;
})(typeof self !== "undefined" ? self : this);
