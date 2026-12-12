/* Culture report parser — turns the text of an e-Sushrut / JIPMER Microbiology "CULTURE REPORT" PDF into rows.
   Used by excel.js (in the browser) and by the test script (in Node). Same rules as the Python bot's culture_excel.py. */
(function (root) {
  "use strict";

  /* ---------- text from pdf.js items: group by line (y), left to right ---------- */
  function linesFromItems(items) {
    var its = items.filter(function (i) { return i.str && i.str.trim(); })
      .map(function (i) { return { s: i.str, x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || 8 }; });
    its.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var lines = [];
    its.forEach(function (it) {
      var ln = lines.length ? lines[lines.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= Math.max(2.5, it.h * 0.3)) ln.items.push(it);
      else lines.push({ y: it.y, items: [it] });
    });
    return lines.map(function (l) {
      l.items.sort(function (a, b) { return a.x - b.x; });
      return l.items.map(function (i) { return i.s.trim(); }).join(" ").replace(/\s+/g, " ").trim();
    });
  }

  var INT_WORD = { S: "Sensitive", I: "Intermediate", R: "Resistant", SDD: "Intermediate", MS: "Sensitive", NS: "Resistant" };
  var AST_ROW = /^(.+?)\s+((?:First|Second|Third|Fourth|Fifth|Reserve|Restricted)\s*line|Reserve|Restricted)?\s*((?:[<>]=?|=)?\s*\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?)\s+(SDD|NS|MS|S|I|R)\b(?:\s+(\S+))?\s*$/i;
  var AST_ROW_DISK = /^(.+?)\s+((?:First|Second|Third|Fourth|Fifth)\s*line|Reserve|Restricted)\s+(SDD|NS|MS|S|I|R)\s*(?:\(([^)]*)\))?\s*$/i;
  var AST_ROW_NOMIC = /^([A-Za-z][A-Za-z \/\-\(\)]+?)\s+(SDD|NS|MS|S|I|R)\s*$/;
  var STOP_AST = /^(•|S-SUSCEPTIBLE|R-RESISTANT|I-INTERMEDIATE|I–INTERMEDIATE|SDD-SUSCEPTIBLE|Breakpoint to MIC|Note the colony|MIC GUIDING|ORGANISM SPECIFIC|INTRINSIC RESISTANCE|ANTIBIOTICS SPECIFIC|INFECTION CONTROL|Powered By)/i;

  function parseDt(s) {
    s = String(s || "").trim();
    var mo = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m && mo[m[2].toLowerCase()]) {
      var y = +m[3]; if (y < 100) y += 2000;
      return { y: y, mo: mo[m[2].toLowerCase()], d: +m[1], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, hasTime: !!m[4] };
    }
    return null;
  }
  function fmtDt(d) {
    if (!d) return "";
    var z = function (n) { return String(n).padStart(2, "0"); };
    return d.y + "-" + z(d.mo) + "-" + z(d.d) + " " + z(d.h) + ":" + z(d.mi);
  }
  function dtKey(d) { return d ? ((((d.y * 100 + d.mo) * 100 + d.d) * 100 + d.h) * 100 + d.mi) : 0; }

  function grab(text, re) { var m = re.exec(text); return m ? m[1].trim() : ""; }

  function header(lines, text) {
    var h = {};
    h.hosp = grab(text, /HOSP\s*NO\s*:\s*(\d{6,})/i);
    h.name = grab(text, /(?<!CLINICIAN\s)\bNAME\s*:\s*(.+?)(?=\s+ADVISED\s+DATE|\s+AGE\/SEX|\n|$)/i);
    h.agesex = grab(text, /AGE\s*\/\s*SEX\s*:?\s*(\d+\s*[A-Za-z]{0,7}\s*\/\s*[MFT])/i);
    h.sample = grab(text, /SAMPLE\s*NO\s*:\s*([A-Z]{2,5}\d{5,})/i);
    h.advised = grab(text, /ADVISED\s+DATE\s*&\s*TIME\s*:\s*(\d{1,2}-[A-Za-z]{3}-\d{2,4}(?:\s+\d{1,2}:\d{2})?)/i);
    h.report = grab(text, /REPORT\s+DATE\s*&\s*TIME\s*:\s*(\d{1,2}-[A-Za-z]{3}-\d{2,4}(?:\s+\d{1,2}:\d{2})?)/i);
    // SPECIMEN : <text> (may continue on the next line: "Culture" / "(BACT001)")
    for (var i = 0; i < lines.length; i++) {
      var m = /SPECIMEN\s*:\s*(.*)$/i.exec(lines[i]);
      if (m) {
        var sp = m[1].trim(), nx = (lines[i + 1] || "").trim();
        if (!/culture$/i.test(sp) && /^culture\b/i.test(nx)) sp += " Culture";
        h.specimen = sp.replace(/\s*\([A-Z]{2,6}\d{2,}\)\s*/g, " ").replace(/\s+/g, " ").trim();
        break;
      }
    }
    if (!h.specimen) {                       // labels and values on separate lines: "…(JUNIOR : Exudate Culture" above "CLINICIAN NAME SPECIMEN"
      for (var q = 1; q < lines.length; q++) {
        if (/\bSPECIMEN\s*$/.test(lines[q]) && !/Subtype/i.test(lines[q])) {
          var parts = lines[q - 1].split(/\s:\s*|^:\s*/);
          var sp2 = (parts[parts.length - 1] || "").trim();
          if (!/culture$/i.test(sp2) && /^culture\b/i.test(lines[q + 1] || "")) sp2 += " Culture";
          h.specimen = sp2.replace(/\s*\([A-Z]{2,6}\d{2,}\)\s*/g, " ").replace(/\s+/g, " ").trim();
          break;
        }
      }
    }
    h.specimen = h.specimen || "";
    return h;
  }

  function initialInfo(lines) {
    var info = {};
    lines.forEach(function (ln) {
      var m;
      if (!info.source && (m = /^Source\s+(.+)$/i.exec(ln))) info.source = m[1].trim();
      if (!info.subtype && (m = /^Specimen Subtype\s+(.+)$/i.exec(ln))) info.subtype = m[1].trim();
    });
    return info;
  }

  function ttp(text) {
    var m = /TIME TO POSITIVITY\s*[:\-]?\s*([\d.]+)/i.exec(text);
    if (!m) return null;
    var v = parseFloat(m[1]);
    return isNaN(v) ? null : v;
  }

  function organismsLine(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (/ORGANISMS?\s+GROWN\s+IN\s+CULTURE/i.test(lines[i])) {
        var out = [];
        for (var j = i + 1; j < lines.length && out.length < 3; j++) {
          if (/^(Powered By|NOTE\b|SIGNIFICANT|ANTIMICROBIAL|COLONY|MIC GUIDING|Page \d|INCOMPLETE FORM|CULTURE COLLECTION TIME|DIAGNOSIS\s*-|(?:MR|MS|MRS|DR)\.?\s+[A-Z]|Technical Officer|Senior Resident|Assistant Professor|Professor)/i.test(lines[j])) break;
          out.push(lines[j]);
        }
        return out.join(" ").replace(/\s+/g, " ").trim();
      }
    }
    return "";
  }

  var SECT = /^(INITIAL INFORMATION|DIRECT\b|GRAM\s+STAIN|ORGANISMS?\b|WET MOUNT|Powered By|REPORT$|TIME[- ]TO[- ]POSITIVITY|ANTIMICROBIAL|INTRINSIC|INFECTION CONTROL|NOTE\b|COMMENT|SIGNIFICANT|COLONY|MIC GUIDING|Page \d|CULTURE REPORT|[A-Z .]+\/[A-Z .]+$)/i;
  function sentenceCase(t) { t = String(t || "").replace(/\s+/g, " ").trim(); return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t; }
  /* "GRAM STAINING" section: the result text on the next line(s). Present on its own in preliminary reports (organism not yet identified). */
  function gramStain(lines) {
    for (var i = 0; i < lines.length; i++) {
      var m = /^(?:DIRECT\s+)?GRAM\s+STAIN(?:ING)?\s*:?\s*(.*)$/i.exec(lines[i]);
      if (!m) continue;
      var out = m[1] ? [m[1]] : [];
      for (var j = i + 1; j < lines.length && out.length < 3; j++) { if (!lines[j]) continue; if (SECT.test(lines[j])) break; out.push(lines[j]); }
      var t = out.join(" ").replace(/\s+/g, " ").trim();
      if (t && t.length < 160) return sentenceCase(t);
    }
    return "";
  }
  /* text of the REPORT section ("Pathogen is grown after aerobic incubation ...") */
  function reportText(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (/^REPORT$/i.test(lines[i])) {
        var sec = [];
        for (var j = i + 1; j < lines.length && sec.length < 3; j++) { if (!lines[j]) continue; if (SECT.test(lines[j])) break; sec.push(lines[j]); }
        return sec.join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
      }
    }
    return "";
  }

  /* "DIRECT MICROSCOPY" (respiratory / pus cultures): "Pus Cells->25/LPF, Epithelial Cells<10/LPF" */
  function microscopy(lines) {
    for (var i = 0; i < lines.length; i++) {
      var m = /^DIRECT\s+MICROSCOPY\s*:?\s*(.*)$/i.exec(lines[i]);
      if (!m) continue;
      var out = m[1] ? [m[1]] : [];
      for (var j = i + 1; j < lines.length && out.length < 3; j++) { if (!lines[j]) continue; if (SECT.test(lines[j]) || /^(ORGANISM SPECIFIC|INCOMPLETE|CULTURE OF)/i.test(lines[j]) || (lines[j] === lines[j].toUpperCase() && /[A-Z]{4}/.test(lines[j]))) break; out.push(lines[j]); }
      var t = out.join(" ").replace(/\s+/g, " ").replace(/->/g, " >").replace(/([A-Za-z])-(?=\d|Nil\b|Absent\b|Present\b)/g, "$1 ").replace(/[,\s]+$/, "").replace(/\s+/g, " ").trim();
      if (t && t.length < 200) return "Direct microscopy: " + t.replace(/([A-Za-z])([<>])/g, "$1 $2").toLowerCase().replace(/\/lpf/g, "/LPF").replace(/\/hpf/g, "/HPF");
    }
    return "";
  }
  /* "ORGANISM SPECIFIC COMMENT": "Moderate growth of yeast species grown. ?coloniser" -> {org, growth, note} (only used when there is no organism list) */
  function orgComment(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (!/^ORGANISM SPECIFIC COMMENT\s*:?$/i.test(lines[i])) continue;
      var out = [];
      for (var j = i + 1; j < lines.length && out.length < 3; j++) { if (!lines[j]) continue; if (/^(INCOMPLETE|CULTURE COLLECTION|DIAGNOSIS\s*-|Powered By|Page \d)/i.test(lines[j]) || SECT.test(lines[j])) break; out.push(lines[j]); }
      var t = out.join(" ").replace(/\s+/g, " ").trim();
      if (!t) return null;
      var m = /^(.*?)\bgrowth\s+of\s+(.+?)(?:\s+(?:grown|isolated|seen|noted|present))?\s*\.\s*(.*)$/i.exec(t);
      if (m) {
        var o = m[2].trim(), g = m[1].trim();
        return { org: o.charAt(0).toUpperCase() + o.slice(1), growth: (g ? g.charAt(0).toUpperCase() + g.slice(1).toLowerCase() + " growth" : "Growth"), note: m[3].trim() };
      }
      return { org: "", growth: "", note: t };
    }
    return null;
  }
  function wetMount(lines) {
    for (var i = 0; i < lines.length; i++) {
      var m = /^WET\s+MOUNT\s*:?\s*(.*)$/i.exec(lines[i]);
      if (!m) continue;
      var out = m[1] ? [m[1]] : [];
      for (var j = i + 1; j < lines.length && out.length < 3; j++) { if (!lines[j]) continue; if (SECT.test(lines[j]) || /^(ORGANISM|INCOMPLETE|CULTURE OF)/i.test(lines[j]) || (lines[j] === lines[j].toUpperCase() && /[A-Z]{4}/.test(lines[j]))) break; out.push(lines[j]); }
      var t = out.join(" ").replace(/\s+/g, " ").trim().replace(/[,.\s]+$/, "");
      if (t && t.length < 220) return "Wet mount: " + t.replace(/\bRBC cells\b/i, "RBC").toLowerCase().replace(/\/hpf/g, "/HPF").replace(/\brbc\b/g, "RBC");
    }
    return "";
  }
  function drugOfChoice(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (!/^Comment$/i.test(lines[i])) continue;
      for (var j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        var m = /^DOC\b[\s:\-–]*(.+)$/i.exec(lines[j] || "");
        if (m) { var t = m[1].replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim(); return "Drug of choice: " + t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); }
      }
    }
    return "";
  }
  function nameCase(t) { t = String(t || "").replace(/\s+/g, " ").trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); }
  function contaminated(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (/^REPORT$/i.test(lines[i])) {
        var t = lines.slice(i + 1, i + 4).join(" ").replace(/\s+/g, " ");
        var m = /^[^.]*contaminat[^.]*/i.exec(t);
        return m ? m[0].trim() : "";
      }
    }
    return "";
  }

  function growthComment(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (/^REPORT$/i.test(lines[i])) {
        var sec = [];
        for (var j = i + 1; j < lines.length && sec.length < 3; j++) {
          if (/^(INITIAL INFORMATION|DIRECT|GRAM|ORGANISMS|WET MOUNT|Powered By|[A-Z .]+\/[A-Z .]+$)/.test(lines[j])) break;
          sec.push(lines[j]);
        }
        var t = sec.join(" ").replace(/\s+/g, " ").trim();
        var hd = /^STERILE\s+(AT|AFTER)\s+(\d+)\s*(HOURS?|HRS?|DAYS?)\b/.exec(t);
        if (hd) return "Sterile " + hd[1].toLowerCase() + " " + hd[2] + " " + (/^H/.test(hd[3]) ? "hours" : "days");
        if (/sterile|no growth|no organism|not isolated|no pathogen|negative/i.test(t)) {
          var mm = /^(.*[.!?])\s+([^.!?]+)$/.exec(t);          // drop a last sentence that was cut off ("However, the blood culture bottle")
          if (mm && (/^(however|but|please|kindly|note)\b/i.test(mm[2]) || /\b(the|a|an|of|to|and|for|bottle|culture|blood)$/i.test(mm[2].trim()))) t = mm[1];
          return t.slice(0, 300);
        }
        return "";
      }
    }
    return "";
  }

  function astSections(lines) {
    var secs = [], cur = null, inAst = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (/ANTIMICROBIAL SUSCEPTIBILITY TEST/i.test(ln)) { inAst = true; cur = null; continue; }
      if (!inAst || !ln) continue;
      if (/^AST$/i.test(ln) || /^Antimicrobial Agent/i.test(ln)) continue;
      if (/^(CULTURE REPORT|SAMPLE NO)/i.test(ln)) continue;
      if (/^((?:MR|MS|MRS|DR)\.?\s+[A-Z]|Technical Officer|Senior Resident|Assistant Professor|Professor)/i.test(ln)) { cur = null; inAst = false; continue; }
      if (STOP_AST.test(ln)) {
        cur = null;
        if (/^(MIC GUIDING|ORGANISM SPECIFIC|INTRINSIC|ANTIBIOTICS SPECIFIC|INFECTION CONTROL)/i.test(ln)) inAst = false;
        continue;
      }
      var m = AST_ROW.exec(ln), kind = 1;
      if (!m) { m = AST_ROW_DISK.exec(ln); kind = 2; }
      if (!m) { m = AST_ROW_NOMIC.exec(ln); kind = 3; }
      if (m && cur) {
        var ab = m[1].trim(), mic = "", res = "";
        if (kind === 1) { mic = (m[3] || "").replace(/\s+/g, ""); res = m[4]; }
        else if (kind === 2) { mic = (m[4] || "").trim(); res = m[3]; }
        else { res = m[2]; }
        cur.rows.push([ab, mic, res.toUpperCase()]);
        continue;
      }
      var nxt = "";
      for (var k = i + 1; k < Math.min(lines.length, i + 4); k++) if (lines[k]) { nxt = lines[k]; break; }
      if (/^AST$|^Antimicrobial Agent/i.test(nxt) || (cur === null && ln === ln.toUpperCase() && /[A-Z]/.test(ln))) {
        cur = { org: ln, rows: [] };
        secs.push(cur);
      }
    }
    return secs;
  }

  function parseLines(lines) {
    var text = lines.join("\n");
    if (!/CULTURE REPORT|ANTIMICROBIAL SUSCEPTIBILITY|ORGANISMS?\s+GROWN/i.test(text)) return null;
    var h = header(lines, text), info = initialInfo(lines), spec = h.specimen, sub = info.subtype || "";
    var title = function (s) { return s.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }).replace(/\b(Csf|Bal|Ett?)\b/g, function (m) { return m.toUpperCase(); }); };
    var ctype;
    if (/blood/i.test(spec)) ctype = "Blood Culture";
    else if (sub && /specimen/i.test(spec)) ctype = title(sub) + " culture";
    else ctype = spec || (sub ? title(sub) + " culture" : "");
    return {
      hosp: h.hosp, agesex: h.agesex, name: h.name, sample: h.sample, specimen: ctype,
      subtype: sub,
      source: [info.source ? (sub ? title(info.source) : info.source) : "", sub ? title(sub) : ""].filter(function (x, k, A) { return x && A.findIndex(function (y) { return y && y.toLowerCase() === x.toLowerCase(); }) === k; }).join(" · "),
      advised: parseDt(h.advised), report: parseDt(h.report),
      ttp: ttp(text), organismsLine: organismsLine(lines), secs: astSections(lines),
      astPending: /AST\s+IN\s+PROGRESS|susceptibility\s+testing\s+is\s+in\s+progress/i.test(text), afstPending: /AFST\s+IN\s+PROGRESS/i.test(text), noGrowth: growthComment(lines), gram: gramStain(lines), micro: microscopy(lines), wet: wetMount(lines), doc: drugOfChoice(lines), orgc: orgComment(lines), contam: contaminated(lines), reportText: reportText(lines)
    };
  }

  /* ---------- records -> sheet rows ---------- */
  function rowsFor(recs, from, to) {
    // keep the latest report per sample number
    var best = {};
    recs.forEach(function (r) {
      var key = r.sample || ("x" + Math.random());
      var rank = [dtKey(r.report), r.secs.reduce(function (n, s) { return n + s.rows.length; }, 0)];
      var old = best[key];
      if (!old || rank[0] > old.rank[0] || (rank[0] === old.rank[0] && rank[1] > old.rank[1])) best[key] = { rank: rank, r: r };
    });
    var list = Object.keys(best).map(function (k) { return best[k].r; });
    list.sort(function (a, b) { return (a.name || "").localeCompare(b.name || "") || dtKey(a.advised) - dtKey(b.advised); });
    var main = [], det = [], check = [];
    list.forEach(function (r) {
      var adv = r.advised;
      if (from && adv && dtKey(adv) < from * 10000) return;
      if (to && adv && dtKey(adv) >= (to + 1) * 10000) return;   // 'to' = YYYYMMDD of the last day
      var base = [r.name, r.hosp, r.specimen, r.source, r.sample, fmtDt(adv), fmtDt(r.report), r.ttp];
      var extras = [r.micro, r.wet, r.doc].filter(Boolean), firstDone = false;
      if (r.secs.length) {
        r.secs.forEach(function (s) {
          var org = s.org, growth = "", gm = /\(([^)]*(?:growth|cfu)[^)]*)\)\s*$/i.exec(org);
          if (gm) growth = gm[1].charAt(0).toUpperCase() + gm[1].slice(1).toLowerCase();
          org = org.replace(/\s*\([^)]*(?:growth|cfu)[^)]*\)\s*$/i, "");
          if (!growth) {
            var esc = org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            var g2 = new RegExp(esc + "[^()]*\\(([^)]*(?:growth|cfu)[^)]*)\\)", "i").exec(r.organismsLine);
            growth = g2 ? g2[1].charAt(0).toUpperCase() + g2[1].slice(1).toLowerCase() : "";
          }
          var b = { S: [], I: [], R: [] };
          s.rows.forEach(function (q) {
            var w = INT_WORD[q[2]] || "";
            var key = w === "Sensitive" ? "S" : w === "Intermediate" ? "I" : "R";
            b[key].push(q[0] + (q[2] === "SDD" ? " (SDD)" : ""));
            det.push([r.name, r.hosp, r.sample, r.specimen, org, q[0], q[1], w]);
          });
          if (!s.rows.length) check.push([r.sample, "organism '" + org + "' has no antibiotic rows that could be read"]);
          if (!firstDone) { growth = [growth].concat(extras).filter(Boolean).join("; "); firstDone = true; }
          main.push(base.concat([org, growth, b.S.join(", "), b.I.join(", "), b.R.join(", "), r.gram || ""]));
        });
      } else {
        var oc = !r.organismsLine && r.orgc && r.orgc.org ? r.orgc : null;
        var fl = !r.organismsLine && !oc && /flora|commensal/i.test(r.reportText || "") ? r.reportText.replace(/\s+grown in culture\.?$/i, "").replace(/\.\s.*$/, "").replace(/\.$/, "").trim() : "";
        var gramOnly = !r.organismsLine && !r.noGrowth && !oc && !fl && (r.gram || r.micro || r.wet);
        var org2 = r.organismsLine || (oc ? oc.org : fl ? fl : r.noGrowth ? (/sterile/i.test(r.noGrowth) ? "No growth (sterile)" : "No growth") : gramOnly ? "Organism awaited (" + (r.gram ? "Gram stain" : "microscopy") + " only)" : "No organism reported");
        var contamTxt = r.contam && r.organismsLine ? r.contam + " (contaminant: " + nameCase(r.organismsLine.replace(/\s*\([^)]*\)\s*/g, " ")) + ") - no sensitivity reported" : "";
        var gr2 = r.organismsLine ? (contamTxt || (r.afstPending ? "Antifungal susceptibility pending (AFST in progress)" : r.astPending ? "Sensitivity pending (Vitek AST in progress)" : ""))
          : oc ? (oc.growth + (oc.note ? " - " + oc.note : "")) : (r.noGrowth || (gramOnly ? r.reportText : ""));
        gr2 = (r.organismsLine ? extras.concat([gr2]) : [gr2].concat(extras)).filter(Boolean).join("; ");
        main.push(base.concat([org2, gr2, "", "", "", r.gram || ""]));
        if (r.organismsLine && !r.contam && !r.afstPending) check.push([r.sample, "organism reported but no antibiotic table found (still pending?)"]);
      }
    });
    return { main: main, det: det, check: check };
  }

  var api = { linesFromItems: linesFromItems, parseLines: parseLines, rowsFor: rowsFor, parseDt: parseDt, fmtDt: fmtDt };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CultureParser = api;
})(typeof self !== "undefined" ? self : this);
