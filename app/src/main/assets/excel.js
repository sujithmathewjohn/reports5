(function () {
  "use strict";
  const $ = (i) => document.getElementById(i);
  const Q = new URLSearchParams(location.search), AUTO = Q.get("auto") === "1";
  const report = (msg) => { try { window.Native && window.Native.toast && window.Native.toast(String(msg)); } catch (e) {} try { chrome.storage.local.set({ xlResult: { t: Date.now(), msg } }); } catch (e) {} };
  const log = (m) => { const l = $("log"); l.textContent += m + "\n"; l.scrollTop = l.scrollHeight; };
  pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.js";

  function openDb() {
    return new Promise((res, rej) => {
      const rq = indexedDB.open("culture_collector", 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("pdfs", { keyPath: "id" });
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
  }
  async function allStored() {
    if (window.__nativeAll) return window.__nativeAll();
    const db = await openDb();
    return new Promise((res, rej) => {
      const rq = db.transaction("pdfs").objectStore("pdfs").getAll();
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
    });
  }
  async function refresh() {
    const a = await allStored();
    const crs = new Set(a.map((x) => x.cr));
    $("count").textContent = `${a.length} report${a.length === 1 ? "" : "s"} · ${crs.size} patient${crs.size === 1 ? "" : "s"}`;
    return a;
  }
  const b64ToBytes = (b) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

  async function parsePdf(bytes) {               // -> { cult: culture record, lab: {head, rows} }
    const doc = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    let lines = [], head = {}, rows = [], done = false;
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      lines = lines.concat(CultureParser.linesFromItems(tc.items));
      const lp = LabParser.parse(tc.items);
      Object.keys(lp.head).forEach((k) => { if (!head[k] && lp.head[k]) head[k] = lp.head[k]; });
      if (!done) rows = rows.concat(lp.rows);
      if (lp.stopped) done = true;          // later pages are only footer tables
    }
    const cu = CultureParser.parseLines(lines);
    if (!head.agesex && cu && cu.agesex) head.agesex = cu.agesex;
    return { cult: cu, lab: { head, rows } };
  }
  const day = (v) => (v ? +v.replace(/-/g, "") : null);

  async function build(mode) {
    if (AUTO) { $("d1").value = Q.get("d1") || ""; $("d2").value = Q.get("d2") || ""; $("inv").checked = Q.get("inv") === "1"; if (Q.get("adm") === "1") $("adm").checked = true; }
    $("go").disabled = true; $("log").textContent = "";
    try {
      const stored = await allStored();
      let pool = stored;
      if (AUTO && Q.get("only") === "1") {                       // only what the last collector run brought in
        const nk = new Set(((await chrome.storage.local.get("newKeys")).newKeys) || []);
        pool = stored.filter((x) => nk.has(x.cr + "/" + x.key));
        if (!pool.length) { log("Nothing new to send."); report("Nothing new — the dashboard is already up to date"); setTimeout(() => window.close(), 1500); return; }
      }
      if (Q.get("cr")) pool = pool.filter((x) => x.cr === Q.get("cr"));
      if ($("adm").checked) {
        const d = ((await chrome.storage.local.get("dashPatients")).dashPatients) || {}, on = new Set((d.act || []).map((q) => q.c));
        if (on.size) pool = pool.filter((x) => on.has(x.cr)); else log("No dashboard patient list yet — open the Dashboard tab once. Using all patients.");
      }
      const items = pool.map((x) => ({ name: x.cr + "/" + x.key + ".pdf", get: () => b64ToBytes(x.b64) }));
      Array.from($("extra").files).forEach((f) => items.push({ name: f.name, get: null, file: f }));
      if (!items.length) { log("No PDFs yet — run the collector first."); report("Nothing new to send — no reports were collected"); return; }
      const ages = {}, recs = [], pdfOf = {}, inv = [], withInv = mode === "pdf" || $("inv").checked;
      let n = 0, nInv = 0, dupInv = 0; const seenInv = new Set();
      const dFrom = day($("d1").value), dTo = day($("d2").value);
      for (const it of items) {
        n++;
        try {
          const bytes = it.file ? new Uint8Array(await it.file.arrayBuffer()) : it.get();
          const pr = await parsePdf(bytes), r = pr.cult;
          { const hp = (r && r.hosp) || pr.lab.head.hosp || (it.name.match(/(\d{9,16})/) || [])[1], ag = pr.lab.head.agesex || (r && r.agesex); if (hp && ag && !(ages[hp] && /[A-Za-z]{2,}/.test(ages[hp]) && !/[A-Za-z]{2,}/.test(ag))) ages[hp] = ag.replace(/\s*\/\s*/, " / ").replace(/\bYr?s?\b/i, "yr"); }
          const isCult = r && (r.sample || r.name) && (/cultur|bacteriolog/i.test((r.specimen || "") + " " + (r.organismsLine || "")) || (r.secs && r.secs.length) || r.noGrowth);
          if (isCult) { pdfOf[r.sample] = it.name; recs.push(r); continue; }
          if (!withInv) continue;
          const hd = pr.lab.head;
          if (!pr.lab.rows.length) { log(`  ${it.name}: no test results recognised — skipped`); continue; }
          const dd = day((hd.coll || hd.rep || "").slice(0, 10));
          if (dd && ((dFrom && dd < dFrom) || (dTo && dd > dTo))) continue;
          nInv++;
          pr.lab.rows.filter((x) => !/INCOMPLETE\s+FORM\s+FILLING|Kindly\s+mention\s+the\s+diagnosis/i.test(x.test + " " + x.result)).forEach((x) => { const row = [hd.name || "", hd.hosp || (it.name.match(/(\d{9,16})/) || [])[1] || "", hd.title || x.group || "", hd.sample || "", hd.coll || "", hd.rep || "", x.test, x.result, x.unit, x.ref, x.flag, it.name, hd.specimen || "", hd.panel || ""], k = row.slice(0, 9).join("|"); if (seenInv.has(k)) { dupInv++; return; } seenInv.add(k); inv.push(row); });
        } catch (e) { log(`  ${it.name}: error ${e.message}`); }
        if (n % 10 === 0) log(`read ${n} of ${items.length}…`);
      }
      const out = CultureParser.rowsFor(recs, day($("d1").value), day($("d2").value));
      const main = out.main.map((r) => r.concat([pdfOf[r[4]] || ""]));
      if (mode === "pdf") {                                   // one readable PDF of everything collected
        const tt = new Date(), z = (n) => String(n).padStart(2, "0");
        const when = `${z(tt.getDate())}-${z(tt.getMonth() + 1)}-${tt.getFullYear()} ${z(tt.getHours())}:${z(tt.getMinutes())}`;
        const fm = (v) => (v ? v.split("-").reverse().join("-") : "");
        const range = $("d1").value || $("d2").value ? `${fm($("d1").value) || "start"} to ${fm($("d2").value) || "today"}` : "";
        let beds = {};
        try { const o = await chrome.storage.local.get("dashPatients"), d = o.dashPatients || {}; (d.act || []).concat(d.dis || []).forEach((q) => { if (q.c && q.bed && !beds[q.c]) beds[q.c] = q.bed; }); } catch (x) {}
        const doc = PicuSummary.make(out.main, inv, { when, range, ages, beds });
        doc.save(`${Q.get("cr") ? "PICU flowsheet CR" + Q.get("cr") : "PICU lab report summary"} ${tt.getFullYear()}-${z(tt.getMonth() + 1)}-${z(tt.getDate())}.pdf`);
        log(`PDF saved to Downloads: ${out.main.length} culture row(s) and ${inv.length} test result(s) from ${n} stored PDF(s).`);
        if (AUTO) { report(`PDF summary saved to Downloads (${out.main.length} culture row(s), ${inv.length} test result(s))`); setTimeout(() => window.close(), 2500); }
        return;
      }
      const H1 = ["Name", "Hospital No", "Culture type", "Source", "Sample no", "Advised (collection) date", "Report date", "Time to positivity (h)", "Organism", "Growth / count", "Sensitive", "Intermediate", "Resistant", "Gram stain", "PDF"];
      const H2 = ["Name", "Hospital No", "Sample no", "Culture type", "Organism", "Antibiotic", "MIC", "Result"];
      const wb = XLSX.utils.book_new();
      const s1 = XLSX.utils.aoa_to_sheet([H1].concat(main));
      s1["!cols"] = [22, 16, 18, 16, 14, 18, 18, 10, 26, 18, 50, 30, 50, 24, 28].map((w) => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, s1, "Cultures");
      const s2 = XLSX.utils.aoa_to_sheet([H2].concat(out.det)); s2["!cols"] = [22, 16, 14, 18, 26, 26, 10, 14].map((w) => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, s2, "AST detail");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Sample no", "Problem"]].concat(out.check)), "Check these");
      if (withInv) {
        const H3 = ["Name", "Hospital No", "Report", "Sample no", "Collected", "Report date", "Test", "Result", "Unit", "Reference", "Flag", "PDF", "Specimen", "Panel"];
        const s3 = XLSX.utils.aoa_to_sheet([H3].concat(inv)); s3["!cols"] = [22, 16, 24, 16, 17, 17, 28, 12, 10, 18, 6, 28, 14, 24].map((w) => ({ wch: w }));
        XLSX.utils.book_append_sheet(wb, s3, "Investigations");
      }
      let pushed = false;
      if (AUTO && Q.get("push") === "1") {
        const b64 = XLSX.write(wb, { type: "base64", bookType: "xlsx" });
        const r = await new Promise((res) => chrome.runtime.sendMessage({ type: "pushImport", b64, name: "reports.xlsx" }, (x) => res(x || { ok: false })));
        pushed = !!r.ok;
        if (!pushed) log("Could not send to the dashboard (" + (r.error || "unknown") + ") — saving the Excel file instead.");
      }
      if (!pushed) XLSX.writeFile(wb, "reports.xlsx");
      log(`Done: ${main.length} culture row(s) from ${recs.length} PDF(s)` + (withInv ? `; ${inv.length} test result(s) from ${nInv} other report(s)${dupInv ? " (" + dupInv + " duplicate row(s) left out)" : ""}` : "") + `; ${out.check.length} item(s) to check. reports.xlsx is in your Downloads folder — import it in the dashboard (Import lab reports).`);
      if (AUTO) { report((pushed ? `Sent to the dashboard — check the preview there (${main.length} culture row(s)` : `Excel saved to Downloads — reports.xlsx (${main.length} culture row(s)`) + (withInv ? `, ${nInv} other report(s)` : "") + ")"); setTimeout(() => window.close(), 2500); }
    } catch (e) { log("Error: " + e.message); report("Excel failed: " + e.message); } finally { $("go").disabled = false; }
  }
  const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $("pre").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    Array.prototype.forEach.call($("pre").children, (x) => x.classList.toggle("on", x === b));
    const k = b.getAttribute("data-d"), t = new Date();
    if (k === "all") { $("d1").value = ""; $("d2").value = ""; return; }
    const n = +k, f = new Date(); f.setDate(t.getDate() - n);
    $("d1").value = ymd(f); $("d2").value = k === "1" ? ymd(f) : ymd(t);
  };
  ["d1", "d2"].forEach((i) => $(i).addEventListener("change", () => Array.prototype.forEach.call($("pre").children, (x) => x.classList.remove("on"))));
  $("go").onclick = () => build(); $("pdf").onclick = () => build("pdf"); $("ref").onclick = refresh;
  $("clr").onclick = () => { if (confirm("Delete all stored PDFs from the extension? (Copies in Downloads are not touched.)")) chrome.runtime.sendMessage({ type: "clear" }, refresh); };
  refresh().then(() => { if (AUTO) { document.body.classList.add("auto"); build(Q.get("pdf") === "1" ? "pdf" : undefined); } });
})();
