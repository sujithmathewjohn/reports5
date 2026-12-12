/* Saved-login helper: fills the login form on e-Sushrut / the dashboard, and offers to save what you type. */
(function () {
  if (window.__picuAF) return; window.__picuAF = 1;
  var B = (window.Native && window.Native.credGet) ? window.Native : window.DashNative;
  if (!B || !B.credGet) return;
  var saved = null; try { saved = JSON.parse(B.credGet() || "null"); } catch (e) {}
  function setVal(el, v) {
    var d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    d.set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function vis(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function fields() {
    var pw = [].filter.call(document.querySelectorAll("input[type=password]"), vis)[0]; if (!pw) return null;
    var scope = pw.form || pw.closest("form") || pw.parentElement.parentElement.parentElement || document;
    var u = null;
    [].forEach.call(scope.querySelectorAll("input"), function (i) {
      if (vis(i) && /^(text|email|tel|number|)$/i.test(i.type) && (i.compareDocumentPosition(pw) & 4)) u = i;
    });
    return { pw: pw, u: u };
  }
  var filled = false, hooked = false, lastOffer = "";
  function toast(t) {
    var d = document.createElement("div");
    d.textContent = t;
    d.style.cssText = "position:fixed;left:50%;top:18px;transform:translateX(-50%);background:#1e293b;color:#fff;padding:10px 16px;border-radius:12px;font:600 14px system-ui;z-index:2147483647;box-shadow:0 6px 20px #0005";
    document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2600);
  }
  function capture() {
    var f = fields(); if (!f || !f.pw.value) return;
    var u = f.u ? f.u.value : "", p = f.pw.value, sig = u + "\u0001" + p;
    if (saved && saved.u === u && saved.p === p) return;
    if (sig === lastOffer) return; lastOffer = sig;
    try { B.credOffer(u, p); } catch (e) {}
  }
  function hook() {
    if (hooked) return; hooked = true;
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button,input[type=submit],[role=button],a");
      if (!b) return;
      var t = (b.textContent || b.value || "") + "";
      if (b.type === "submit" || /log\s*in|sign\s*in|secure|submit|proceed|enter|continue/i.test(t)) capture();
    }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") capture(); }, true);
    document.addEventListener("submit", capture, true);
  }
  function tick() {
    var f = fields();
    if (!f) { filled = false; return; }
    hook();
    if (saved && !filled && !f.pw.value) {
      if (f.u && saved.u && !f.u.value) setVal(f.u, saved.u);
      setVal(f.pw, saved.p); filled = true; toast("🔐 Saved login filled in");
    }
  }
  /* used by the scheduled background run: press the Log in button once the saved login is filled in */
  window.__picuAutoLogin = function () {
    var f = fields(); if (!f || !f.pw.value) return false;
    var scope = f.pw.form || f.pw.closest("form") || document, btns = [].slice.call(scope.querySelectorAll("button,input[type=submit]")).filter(vis);
    var b = btns.filter(function (x) { return x.type === "submit" || /log\s*in|sign\s*in|submit|secure/i.test((x.textContent || x.value || "") + ""); })[0] || btns[0];
    if (!b) return false; b.click(); return true;
  };
  setInterval(tick, 900); tick();
})();
