/* Readable PDF summary of everything the collector has stored: one section per patient, cultures first, then each report as a small table. */
(function () {
  "use strict";
  var MAP = { "μ": "u", "≤": "<=", "≥": ">=", "–": "-", "—": "-", "•": "-", "↑": "H", "↓": "L", "‘": "'", "’": "'", "“": '"', "”": '"', " ": " ", "→": "->" };
  function clean(s) {
    s = String(s == null ? "" : s).replace(/[μ≤≥–—•↑↓‘’“” →]/g, function (c) { return MAP[c]; });
    return s.replace(/µ/g, "u").replace(/[^\x09\x0a\x20-\x7e¡-ÿ]/g, "").replace(/[ \t]+/g, " ").trim();
  }
  function ts(s) {                                   // -> sortable number (YYYYMMDDhhmm), 0 if unknown
    s = String(s || ""); var m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s);
    if (m) return +(m[1] + m[2] + m[3] + (m[4] || "00") + (m[5] || "00"));
    m = /(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m) { var y = m[3].length === 2 ? "20" + m[3] : m[3]; return +(y + ("0" + m[2]).slice(-2) + ("0" + m[1]).slice(-2) + ("0" + (m[4] || "0")).slice(-2) + (m[5] || "00")); }
    return 0;
  }
  function show(n) { if (!n) return ""; var t = String(n); return t.slice(6, 8) + "-" + t.slice(4, 6) + "-" + t.slice(0, 4) + (t.slice(8) !== "0000" ? " " + t.slice(8, 10) + ":" + t.slice(10, 12) : ""); }
  function refFlag(res, ref) {
    var v = parseFloat(String(res).replace(/,/g, "")); if (isNaN(v) || !/^\s*[<>]?\s*-?\d+(\.\d+)?\s*$/.test(String(res))) return "";
    var r = String(ref || "").replace(/x?\s*10\^\d+/gi, ""), m = r.match(/-?\d+(?:\.\d+)?/g);
    if (!m || m.length !== 2 || !/\d\s*[^\d\s\-–]*\s*[-–]\s*\d/.test(r)) return "";
    var lo = parseFloat(m[0]), hi = parseFloat(m[1]); if (!(hi > lo)) return "";
    return v < lo ? "L" : v > hi ? "H" : "";
  }
  var ABN = /^(H|L|HH|LL|HIGH|LOW|CRITICAL|\*|\(H\)|\(L\)|↑|↓|A|ABNORMAL)$/i;

  var SECT = [
    ["BLOOD GAS", "abg", [["type", "Type"], ["ph", "pH"], ["pco2", "pCO2"], ["po2", "pO2"], ["hco3", "HCO3"], ["na", "Na"], ["k", "K"], ["cl", "Cl"], ["lac", "Lactate"]]],
    ["CBC", "cbc", [["hb", "Hb"], ["tlc", "TLC"], ["nl", "N/L/M/E"], ["plt", "Platelets"], ["hct", "Hct"], ["mcv", "MCV"], ["mch", "MCH"], ["mchc", "MCHC"], ["rdw", "RDW"], ["retic", "Retic"]]],
    ["RFT & ELECTROLYTES", "rft", [["urea", "Urea"], ["creat", "Creatinine"], ["na", "Na"], ["k", "K"], ["ca", "Ca"], ["po4", "PO4"], ["mg", "Mg"]]],
    ["LFT & COAGS", "lft", [["tb", "T.Bil"], ["db", "D.Bil"], ["pro", "Protein"], ["alb", "Albumin"], ["ast", "AST"], ["alt", "ALT"], ["alp", "ALP"], ["ggt", "GGT"], ["pt", "PT"], ["inr", "INR"], ["aptt", "APTT"]]]
  ];
  var CLUSTER = 120;                                   // reports collected within 2 h share one column
  function mins(t) { if (!t) return 0; var s = String(t); return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)) / 6e4; }
  function colLabel(t) { if (!t) return ["Date n/a", ""]; var s = String(t); return [s.slice(6, 8) + "-" + s.slice(4, 6) + "-" + s.slice(2, 4), s.slice(8) !== "0000" ? s.slice(8, 10) + ":" + s.slice(10, 12) : ""]; }

  function make(main, inv, meta) {
    var J = window.jspdf, doc = new J.jsPDF({ unit: "pt", format: "a4", orientation: "landscape" }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 28;
    var map = (window.PicuMap && window.PicuMap.X3InvValues) || null, beds = meta.beds || {}, ages = meta.ages || {};
    var P = {}, order = [];
    function pat(name, hosp) {
      var k = hosp || ("n:" + (name || ""));
      if (!P[k]) { P[k] = { name: name || "", hosp: hosp || "", items: [], rep: {} }; order.push(k); }
      if (name && !P[k].name) P[k].name = name;
      return P[k];
    }
    main.forEach(function (r) { pat(r[0], r[1]).items.push({ t: ts(r[5]) || ts(r[6]), cult: { type: r[2], source: r[3], ttp: r[7], org: r[8], growth: r[9], S: r[10], I: r[11], R: r[12], gram: r[13] } }); });
    inv.forEach(function (r) {
      if (!String(r[7] == null ? "" : r[7]).trim()) return;
      var p = pat(r[0], r[1]), k = (r[3] || "") + "|" + (r[2] || "") + "|" + (r[4] || "");
      if (!p.rep[k]) p.rep[k] = { title: r[2] || "Report", spec: r[12] || "", panel: r[13] || "", t: ts(r[4]) || ts(r[5]), rows: [] };
      p.rep[k].rows.push({ test: r[6], result: r[7], unit: r[8], ref: r[9], flag: r[10] });
    });
    order.forEach(function (k) {
      var p = P[k];
      Object.keys(p.rep).forEach(function (rk) {
        var rp = p.rep[rk], m = map ? map(rp.rows, rp.title, rp.spec, rp.panel) : { values: {}, other: rp.rows.map(function (x) { return x.test + ": " + x.result; }) };
        p.items.push({ t: rp.t, vals: m.values || {}, other: m.other || [] });
      });
    });
    function bedNo(k) { var b = beds[P[k].hosp]; return b ? String(b) : ""; }
    order.sort(function (a, b) { var x = parseFloat(bedNo(a)), y = parseFloat(bedNo(b)); if (!isNaN(x) && !isNaN(y) && x !== y) return x - y; if (isNaN(x) !== isNaN(y)) return isNaN(x) ? 1 : -1; return (P[a].name || "").localeCompare(P[b].name || ""); });

    var NAVY = [30, 41, 59], BAND = [51, 65, 85], PARAM = [241, 245, 249], INK = [15, 23, 42], GREY = [100, 116, 139], GREEN = [21, 128, 61];
    var PER = 7, PW = 92, CW = (W - 2 * M - PW) / PER, first = true;

    order.forEach(function (k) {
      var p = P[k]; if (!p.items.length) return;
      /* columns: cluster by collection time */
      var its = p.items.slice().sort(function (a, b) { return a.t - b.t; }), cols = [];
      its.forEach(function (it) {
        var c = cols[cols.length - 1];
        if (it.t && c && c.t && mins(it.t) - mins(c.last) <= CLUSTER) { c.last = it.t; }
        else { c = { t: it.t, last: it.t, v: { abg: {}, cbc: {}, rft: {}, lft: {} }, cult: [], other: [] }; cols.push(c); }
        Object.keys(it.vals || {}).forEach(function (g) { Object.keys(it.vals[g]).forEach(function (f) { if (c.v[g][f] == null || c.v[g][f] === "") c.v[g][f] = it.vals[g][f]; }); });
        (it.other || []).forEach(function (o) { if (c.other.indexOf(o) < 0) c.other.push(o); });
        if (it.cult) c.cult.push(it.cult);
      });
      var blocks = []; for (var e = cols.length; e > 0; e -= PER) blocks.push(cols.slice(Math.max(0, e - PER), e));   // latest block first

      blocks.forEach(function (blk, bi) {
        if (!first) doc.addPage(); first = false;
        var bed = bedNo(k), title = (bed ? "BED " + bed + ": " : "") + (clean(p.name) || "PATIENT").toUpperCase() + " - LAB FLOWSHEET";
        doc.setTextColor.apply(doc, INK); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(title, M, M + 12);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor.apply(doc, GREY);
        doc.text(clean([ages[p.hosp] ? ages[p.hosp] : "", p.hosp ? "Hosp #: " + p.hosp : ""].filter(Boolean).join("     ")) + (blocks.length > 1 ? "     (dates part " + (bi + 1) + " of " + blocks.length + ", latest first)" : ""), M, M + 26);
        doc.setDrawColor.apply(doc, INK); doc.setLineWidth(2); doc.line(M, M + 33, W - M, M + 33);

        var body = [], nC = blk.length;
        function band(t) { body.push([{ content: t, colSpan: nC + 1, styles: { fillColor: BAND, textColor: 255, fontStyle: "bold", halign: "left", fontSize: 7.5 } }]); }
        function row(label, cells) { body.push([{ content: label, styles: { fontStyle: "bold", fillColor: PARAM, halign: "left" } }].concat(cells)); }
        SECT.forEach(function (s) {
          var rows = [];
          s[2].forEach(function (f) {
            var vals = blk.map(function (c) { var x = c.v[s[1]][f[0]]; return x == null || x === "" ? "-" : clean(x); });
            if (vals.some(function (x) { return x !== "-"; })) rows.push([f[1], vals.map(function (x) { return { content: x, styles: { halign: "center" } }; })]);
          });
          if (rows.length) { band(s[0]); rows.forEach(function (r) { row(r[0], r[1]); }); }
        });
        /* cultures & special */
        var hasC = blk.some(function (c) { return c.cult.length; }), hasO = blk.some(function (c) { return c.other.length; });
        if (hasC || hasO) band("CULTURES & SPECIAL");
        var CP = 3, CF = 6.5;
        if (hasC) {
          doc.setFontSize(CF);
          var cells = blk.map(function (c) {
            var L = [];
            c.cult.forEach(function (x) {
              var org = clean(x.org), none = /no\s+growth|sterile|no organism/i.test(org + " " + clean(x.growth)), await_ = /awaited/i.test(org);
              var res = none ? "No growth" : await_ ? "Organism awaited" : (org || "-");
              var seg = [{ t: clean(x.type || "Culture"), b: 1 }, { t: ": " + res }];
              L.push(seg);
              var gp = clean(x.growth || "").split(/;\s+/).filter(Boolean), mic = gp.filter(function (q) { return /^(direct microscopy|wet mount)/i.test(q); }), gro = gp.filter(function (q) { return !/^(direct microscopy|wet mount)/i.test(q); });
              if (x.gram) L.push([{ t: "Gram stain: " + clean(x.gram) }]);
              mic.forEach(function (q) { L.push([{ t: q }]); });
              if (!none && !await_ && gro.length) L.push([{ t: gro.join("; ") }]);
              if (x.ttp) L.push([{ t: "TTP: " + clean(x.ttp) + " h" }]);
              if (x.S) L.push([{ t: "S: " + clean(x.S), c: GREEN }]); else if (none) { var stx = (org + " " + gro.join(" ")).match(/sterile\s+(?:at|after)\s+\d+\s*(?:hours?|hrs?|days?)/i); if (stx) L.push([{ t: stx[0].toLowerCase().replace(/^./, function (m) { return m.toUpperCase(); }).replace(/(\d)\s*hrs?\b/i, "$1 hours"), c: GREEN }]); else if (/sterile/i.test(org + " " + gro.join(" "))) L.push([{ t: "Sterile", c: GREEN }]); }
              if (x.I) L.push([{ t: "I: " + clean(x.I), c: [180, 83, 9] }]);
              if (x.R) L.push([{ t: "R: " + clean(x.R), c: [185, 28, 28] }]);
              L.push([{ t: " " }]);
            });
            if (L.length && L[L.length - 1][0].t === " ") L.pop();
            /* wrap each line to the column width */
            var out = [];
            L.forEach(function (seg) {
              var txt = seg.map(function (s) { return s.t; }).join(""), wrapped = doc.splitTextToSize(txt, CW - 2 * CP - 1);
              var n = 0;
              wrapped.forEach(function (w, wi) {
                var parts = [], bl = seg[0].b ? Math.min(seg[0].t.length, w.length) : 0;
                if (wi === 0 && bl) { parts.push({ t: w.slice(0, bl), b: 1 }); parts.push({ t: w.slice(bl) }); } else parts.push({ t: w, c: seg[seg.length - 1].c });
                out.push(parts); n++;
              });
            });
            return out;
          });
          var mx = Math.max.apply(null, cells.map(function (c) { return c.length; }).concat([1]));
          body.push([{ content: "Cultures", styles: { fontStyle: "bold", fillColor: PARAM, halign: "left" } }].concat(cells.map(function (c) {
            return { content: c.length ? Array(c.length).fill(" ").join("\n") : "-", _lines: c, styles: { fontSize: CF, halign: "left", cellPadding: CP, textColor: INK } };
          })));
        }
        if (hasO) {
          doc.setFontSize(CF);
          var oc = blk.map(function (c) {
            var out = [];
            c.other.join(" \u2022 ").split(" \u2022 ").forEach(function (t) {
              t = clean(t); if (!t) return;
              var pos = /^Respiratory viral panel[^:]*: (?!no virus)/.test(t);
              doc.setFont("helvetica", pos ? "bold" : "normal");
              var pm = /^(.{1,60}?(?: - |: ))/.exec(t), pl = pm ? pm[1].length : 0;
              doc.splitTextToSize(t, CW - 2 * CP - 6).forEach(function (w, wi) { out.push(wi === 0 && pl && pl < w.length ? [{ t: w.slice(0, pl), b: 1 }, { t: w.slice(pl), b: pos }] : [{ t: w, b: pos && wi === 0 }]); });
            });
            doc.setFont("helvetica", "normal");
            return out;
          });
          body.push([{ content: "Special investigations", styles: { fontStyle: "bold", fillColor: PARAM, halign: "left" } }].concat(oc.map(function (c) {
            return { content: c.length ? Array(c.length).fill(" ").join("\n") : "-", _lines: c, styles: { fontSize: CF, halign: c.length ? "left" : "center", cellPadding: CP } };
          })));
        }

        var head = [[{ content: "Parameter", styles: { halign: "left" } }].concat(blk.map(function (c) { var l = colLabel(c.t); return { content: l[0] + (l[1] ? "\n" + l[1] : ""), styles: { halign: "center" } }; }))];
        var cs = { 0: { cellWidth: PW } }; for (var i = 1; i <= nC; i++) cs[i] = { cellWidth: CW };
        doc.autoTable({
          startY: M + 42, margin: { left: M, right: M, bottom: 34 }, theme: "grid", head: head, body: body, columnStyles: cs,
          rowPageBreak: "avoid", styles: { fontSize: 7.5, cellPadding: 2.2, textColor: INK, lineColor: [203, 213, 225], lineWidth: 0.5, valign: "middle" },
          headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
          didDrawPage: function () { doc.setFontSize(7); doc.setTextColor.apply(doc, GREY); doc.setFont("helvetica", "normal"); doc.text(clean("Generated " + meta.when + (meta.range ? "  |  Collection dates: " + meta.range : "") + "  |  Source: e-Sushrut reports. Verify against the original reports."), M, H - 16); },
          didDrawCell: function (d) {
            var r = d.cell.raw; if (!r || !r._lines || d.section !== "body") return;
            var y = d.cell.y + CP + CF * 0.85, lh = CF * 1.15;
            r._lines.forEach(function (parts) {
              var x = d.cell.x + CP;
              parts.forEach(function (s) { doc.setFont("helvetica", s.b ? "bold" : "normal"); doc.setFontSize(CF); doc.setTextColor.apply(doc, s.c || INK); doc.text(s.t, x, y); x += doc.getTextWidth(s.t); });
              y += lh;
            });
            doc.setFont("helvetica", "normal");
          }
        });
      });
    });
    if (first) { doc.setFontSize(12); doc.text("No collected reports to show.", M, M + 20); }
    var n = doc.getNumberOfPages(); for (var pg = 1; pg <= n; pg++) { doc.setPage(pg); doc.setFontSize(7); doc.setTextColor.apply(doc, GREY); doc.text("Page " + pg + " of " + n, W - M - 40, H - 16); }
    return doc;
  }
  window.PicuSummary = { make: make };
})();
