#!/usr/bin/env python3
"""Copies the collector code from the Chrome extension folder into the Android app's assets, with the phone-specific tweaks."""
import os, re, shutil, sys
EXT = sys.argv[1]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "src", "main", "assets")
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
T = os.path.dirname(os.path.abspath(__file__))
for f in ["parser.js","labs.js","mapper.js","summary.js"]: shutil.copy(os.path.join(EXT,f), OUT)
shutil.copytree(os.path.join(EXT,"lib"), os.path.join(OUT,"lib"))
os.makedirs(os.path.join(OUT,"icons")); shutil.copy(os.path.join(EXT,"icons","icon48.png"), os.path.join(OUT,"icons"))
for f in ["shim.js","dashbridge.js","builder-patch.js","autofill.js","rounds.html","rounds.js"]: shutil.copy(os.path.join(T,f), OUT)
def sub(s, a, b):
    assert s.count(a) == 1, (a, s.count(a)); return s.replace(a, b)
c = open(os.path.join(EXT,"content.js"), encoding="utf-8").read()
c = sub(c, "document.body.appendChild(host);", "document.body.appendChild(host); if (window.__mobileFit) window.__mobileFit(host, root);")
c = c.replace("#0f766e", "#2563eb")   # same blue as the dashboard
open(os.path.join(OUT,"content.js"),"w",encoding="utf-8").write(c)
x = open(os.path.join(EXT,"excel.js"), encoding="utf-8").read()
x = sub(x, "async function allStored() {", "async function allStored() {\n    if (window.__nativeAll) return window.__nativeAll();")
x = sub(x, "const report = (msg) => {", "const report = (msg) => { try { window.Native && window.Native.toast && window.Native.toast(String(msg)); } catch (e) {}")
open(os.path.join(OUT,"excel.js"),"w",encoding="utf-8").write(x)
h = open(os.path.join(EXT,"excel.html"), encoding="utf-8").read()
h = sub(h, "<head>", '<head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="shim.js"></script>')
h = sub(h, '<script src="excel.js"></script>', '<script src="builder-patch.js"></script><script src="excel.js"></script>')
h = h.replace("#0f766e", "#2563eb")
open(os.path.join(OUT,"builder.html"),"w",encoding="utf-8").write(h)
print("assets ready:", sorted(os.listdir(OUT)))
