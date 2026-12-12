/* Runs inside the dashboard page in the app: hands the patient list to the collector (same as the extension's bridge.js). */
(function () {
  if (window.__rcBridge) return; window.__rcBridge = true;
  window.addEventListener("message", function (e) {
    if (e.source !== window || !e.data || e.data.type !== "picu-patients-v1" || !e.data.payload) return;
    try { DashNative.patients(JSON.stringify(e.data.payload)); } catch (x) {}
  });
  window.postMessage({ type: "picu-bridge-hello" }, location.origin);
})();
