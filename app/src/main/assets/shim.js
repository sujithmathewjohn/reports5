/* Android app shim: gives the extension code a "chrome" object backed by the app (Native = Java side). */
(function () {
  "use strict";
  if (window.chrome && window.chrome.__appShim) return;
  var N = window.Native;
  var changed = [], msgListeners = [];
  function parse(s) { if (s == null || s === "") return undefined; try { return JSON.parse(s); } catch (e) { return undefined; } }
  function keysOf(k) {
    if (k == null) return [];
    if (typeof k === "string") return [k];
    if (Array.isArray(k)) return k;
    return Object.keys(k);
  }
  function localGet(keys) {
    var out = {};
    keysOf(keys).forEach(function (k) {
      var v = parse(N.sGet(k));
      if (v !== undefined) out[k] = v;
      else if (keys && typeof keys === "object" && !Array.isArray(keys) && typeof keys !== "string") out[k] = keys[k];
    });
    return out;
  }
  function withCb(fn, cb) {
    var res = fn();
    if (typeof cb === "function") { setTimeout(function () { cb(res); }, 0); return undefined; }
    return Promise.resolve(res);
  }
  var local = {
    get: function (keys, cb) { return withCb(function () { return localGet(keys); }, cb); },
    set: function (obj, cb) { return withCb(function () { Object.keys(obj).forEach(function (k) { N.sSet(k, JSON.stringify(obj[k])); }); return undefined; }, cb); },
    remove: function (keys, cb) { return withCb(function () { keysOf(keys).forEach(function (k) { N.sRemove(k); }); return undefined; }, cb); }
  };
  window.__shimChanged = function (key, val) {     // called by the app when any page changes a stored value
    var ch = {}; ch[key] = { newValue: val };
    changed.slice().forEach(function (f) { try { f(ch, "local"); } catch (e) {} });
  };
  function b64Text(s) { return btoa(unescape(encodeURIComponent(s))); }
  function handle(m) {
    switch (m && m.type) {
      case "pdf":
        N.pdfPut(String(m.cr), String(m.key), m.b64);
        if (m.download) { var er = N.saveFile("esushrut_reports/" + m.cr + "/" + m.key + ".pdf", "application/pdf", m.b64, false); if (er) return { ok: true, warn: "stored, but could not save a copy to Downloads: " + er }; }
        return { ok: true };
      case "runState": N.runState(!!m.on); return { ok: true };
      case "focusMe": N.focusMe(); return { ok: true };
      case "openOptions": return { ok: true };
      case "have": return { ok: true, keys: parse(N.pdfKeys(String(m.cr))) || [] };
      case "stats": var pl = parse(N.pdfList()) || [], pp = {}; pl.forEach(function (x) { pp[x[0]] = 1; }); return { ok: true, n: pl.length, p: Object.keys(pp).length };
      case "clear": N.pdfClear(); return { ok: true };
      case "saveText": var es = N.saveFile(m.filename, "text/plain", b64Text(m.text), false); return es ? { ok: false, error: es } : { ok: true };
      case "dashPatients": local.set({ dashPatients: { t: Date.now(), act: (m.payload && m.payload.act) || [], dis: (m.payload && m.payload.dis) || [] } }); return { ok: true };
      case "openExcel":
        N.openTool("https://app.local/builder.html" + (m.manual ? "" : "?" + new URLSearchParams({ auto: "1", inv: m.inv ? "1" : "0", d1: m.d1 || "", d2: m.d2 || "", push: m.push ? "1" : "0", pdf: m.pdf ? "1" : "0", only: m.only ? "1" : "0" }).toString()));
        return { ok: true };
      case "pushImport": var ep = N.pushImport(m.b64, m.name || "reports.xlsx"); return ep ? { ok: false, error: ep } : { ok: true };
      default: return { ok: false, error: "unknown message" };
    }
  }
  var chromeObj = {
    __appShim: true,
    storage: { local: local, onChanged: { addListener: function (f) { changed.push(f); } } },
    runtime: {
      id: "app", lastError: undefined,
      getURL: function (p) { return "https://app.local/" + p; },
      sendMessage: function (m, cb) {
        var r; try { r = handle(m); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
        if (typeof cb === "function") { setTimeout(function () { cb(r); }, 0); return undefined; }
        return Promise.resolve(r);
      },
      onMessage: { addListener: function (f) { msgListeners.push(f); } }
    }
  };
  try { Object.defineProperty(window, "chrome", { value: chromeObj, configurable: true, writable: true }); } catch (e) { try { window.chrome = chromeObj; } catch (e2) {} }

  /* phone layout: the e-Sushrut page is shown 1000 px wide, so the collector panel is enlarged to fit the screen */
  window.__mobileFit = function (host, root) {
    function fit() {
      var W = window.innerWidth || 1000, z = Math.min(3.2, Math.max(1, (W * 0.94) / 360));
      host.style.zoom = z; host.style.right = "6px"; host.style.bottom = "6px";
      var card = root.getElementById("card");
      if (card) { card.style.width = Math.floor(Math.min(360, (W * 0.94) / z)) + "px"; card.style.maxHeight = Math.floor((window.innerHeight * 0.8) / z) + "px"; }
    }
    fit(); setTimeout(fit, 700); setTimeout(fit, 2500); window.addEventListener("resize", fit);
  };
})();
