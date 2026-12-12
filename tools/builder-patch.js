/* Loaded by builder.html (the Excel / PDF page) inside the app: stored PDFs come from the app, files are saved to Downloads. */
(function () {
  var N = window.Native;
  function bytesB64(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function save(name, mime, b64) { var e = N.saveFile(name, mime, b64, true); if (e) throw new Error("could not save " + name + ": " + e); }
  if (window.XLSX) {
    XLSX.writeFile = function (wb, name) {
      save(name || "reports.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", XLSX.write(wb, { type: "base64", bookType: "xlsx" }));
    };
  }
  try {
    window.jspdf.jsPDF.API.save = function (name) {
      var b64 = bytesB64(this.output("arraybuffer"));
      if (/[?&]share=1/.test(location.search) && N.shareFile) { var e = N.shareFile(name || "summary.pdf", "application/pdf", b64); if (e) throw new Error("could not share: " + e); }
      else save(name || "summary.pdf", "application/pdf", b64);
      return this;
    };
  } catch (e) {}
  window.close = function () { N.closeTool(); };
  window.__nativeAll = async function () {
    var list = JSON.parse(N.pdfList() || "[]"), out = [];
    for (var i = 0; i < list.length; i++) {
      out.push({ id: list[i][0] + "/" + list[i][1], cr: list[i][0], key: list[i][1], b64: N.pdfGet(list[i][0], list[i][1]), savedAt: Date.now() });
      if (i % 5 === 4) await new Promise(function (r) { setTimeout(r, 0); });
    }
    return out;
  };
})();
