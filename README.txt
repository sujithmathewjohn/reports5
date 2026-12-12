PICU Dashboard for Android  -  v3.7.2   (not yet run on a real phone - expect a round or two of fixes)
=====================================================================================================

WHAT IT IS
  Your whole PICU dashboard as one Android app, with the report collector and a ward-rounds screen built in.
  The screens are the tabs at the bottom (white bar, blue = current, same look as the dashboard):
    Dashboard   - your live PICU dashboard, exactly as on the web (opens first; log in once, it remembers you).
                  Its Settings/Help menu has two extra items in the app: "Ward rounds" and "Report Collector" (they jump to those tabs).
    Rounds      - for ward rounds: every patient as a card in bed order; tap a patient to see latest results, trends,
                  cultures (organism, gram stain, microscopy, sensitivities) and special tests.
    Collect     - the e-Sushrut report collector (same panel as the Chrome extension: Daily update, Start, To dashboard, Excel file, PDF).
    Reports file- appears only while reports.xlsx or the PDF summary is being made.
  Collected PDFs are kept inside the app (never uploaded anywhere). Excel / PDF files are saved to the phone's Downloads folder.
  A thin blue bar shows while a page loads; if there is no internet the dashboard tab shows a "Try again" page.
  The phone's Back button goes back inside a page, then returns to the Dashboard tab, then leaves the app.
  The dashboard is loaded from its web address (default picujipmerdashboard.netlify.app), so it needs internet and is always the latest version
  you published. Change the address in the menu (three dots) > "Set dashboard address".

HOW TO INSTALL  (about 10 minutes the first time, free, no programming)
  You need: a computer (for steps 1-4), a free GitHub account, and the Android phone (Android 10 or newer).

  PART A - get the app built (on the computer)
   1. Go to github.com, sign in (or create a free account).
   2. Click the "+" at top right > "New repository". Name it anything (e.g. picu-collector). Choose PRIVATE. Click "Create repository".
   3. Unzip the file "e-Sushrut Report Collector Android v2.3.0 source.zip" on the computer.
      Open the unzipped folder. You will see: app, tools, .github (may be hidden), README.txt, build.gradle.kts, settings.gradle.kts ...
   4. On the new repository page click "uploading an existing file" (or "Add file" > "Upload files").
      Select EVERYTHING inside the unzipped folder (not the folder itself) and drag it into the browser. Wait until all files are listed
      (the app folder contains a file called picu-collector.keystore - it must go too). Click "Commit changes".
      If the hidden .github folder did not upload (check: the repository should show a folder named ".github"):
        "Add file" > "Create new file", type this as the name:   .github/workflows/build-apk.yml
        open tools/build-apk.yml.txt from the unzipped folder in Notepad, copy all of it, paste into the box, click "Commit changes".
   5. Click the "Actions" tab. A run called "Build Android APK" starts by itself (if there is a green "I understand my workflows..." button, press it).
      Wait 3-6 minutes until it shows a green tick.  (If it shows a red cross, open it, copy the red error text and send it to Claude.)
   6. Click the finished run (the green tick line). Scroll to "Artifacts" at the bottom. Click "ReportCollector-APK" to download a zip.
      Unzip it: it contains app-debug.apk.

  PART B - put it on the phone
   7. Move app-debug.apk to the phone (USB cable, Google Drive, or email it to yourself and open the mail on the phone).
   8. On the phone, tap the file (use the "Files" app, or Drive). Android says it cannot install unknown apps:
      tap Settings > switch on "Allow from this source" for that app (Files / Drive / Chrome) > press Back.
   9. Tap "Install". If Play Protect warns about an unrecognised app, tap "More details" > "Install anyway".
  10. Tap "Open". Allow notifications when asked (the app shows a notification while it is collecting so Android does not stop it).

  UPDATING LATER: build the new project the same way (or replace the files in the same repository) and install the new app-debug.apk
  over the old one - no need to uninstall, and your stored reports stay. (Every build is signed with the same key inside the project.)

FIRST USE
  1. Dashboard tab: log in (it remembers you). This is also what gives the app the bed numbers and names.
  2. Collect tab: log in to e-Sushrut and solve the captcha yourself. Press "Load from dashboard" in the panel, then collect.
     "To dashboard" sends the result to the Dashboard tab (import preview), exactly like the extension.
  3. Rounds tab: the reports appear here automatically after collecting.

ROUNDS SCREEN
  List: patients in bed order, with the latest Hb / TLC / platelets / Na / K / urea / creatinine and coloured culture tags
        (red = growth, amber = contaminant or awaited, green = no growth). Search box at the top (name, bed or hospital number).
        "Current patients" shows only those on the dashboard's active list; "All with reports" shows everyone stored.
  Tap a patient:
        Summary      - latest key values with an arrow (up/down) against the previous result, recent cultures, recent special tests.
        Trends       - date columns (latest on the right, swipe sideways for older) for blood gas, CBC, RFT & electrolytes, LFT & coags.
        Cultures     - every culture: organism, gram stain, microscopy / wet mount, growth, time to positivity, sensitive / intermediate / resistant.
        Other tests  - CSF counts and biochemistry, viral panels, GeneXpert, HIV, procalcitonin and the like.
  The back button of the phone returns from a patient to the list. The round arrow (top right) re-reads every PDF.
  The first read of many PDFs takes a minute (a progress bar shows); afterwards it opens instantly.

MENU (three dots, bottom right)
  Reload this page, change the dashboard address, see / delete stored PDFs, e-Sushrut home.

NOTES
  - Use only with your own e-Sushrut login and keep patient data on your own phone; the app has no server of its own.
  - Keep the phone locked with a PIN / fingerprint, because the stored reports are patient data.
  - Needs Android 10 or newer.

v3.1.0 - What changed
  - Rounds page redesigned to look like the dashboard: big bed/name headings, colour-topped patient cards
    (red = positive culture, amber = awaited/contaminant, green = clear), summary tiles, pill filters,
    larger touch targets, and a 'Collect reports' shortcut on the page.
  - Patient screen: sticky header with bed and name, segmented Summary / Trends / Cultures / Other tests.
  - Empty states now say what to do next.

v3.2.0 - What changed
  - ALL collected reports are now kept in the app for good (before, every run cleared them). Menu > Stored reports shows the count.
  - Saved reports / export page (Rounds > "Export PDF", or Collect panel > Export): PDF or Excel for any dates - Today, Yesterday,
    Last 3 / 7 / 30 days, or a custom range - optionally only for patients currently admitted.
  - Collect panel has "New reports only" (default) and "Re-check everything". New-only skips everything already saved and stops
    scanning a patient as soon as it reaches reports it already has. Daily update uses it and sends only the new reports to the dashboard.
    A summary card shows how many new reports came in.
  - Saved logins: log in to e-Sushrut or the dashboard once and the app asks "Save this login?". Next time the fields are filled in for you.
    Stored encrypted with a key held in the phone's Android Keystore (never leaves the phone). Manage under menu > Saved logins.
    (You still press the Log in button yourself - e-Sushrut may ask for a captcha.)
  - New modern look for the Collect panel and the export page, same blue and card style as the dashboard.

v3.3.0 - What changed
  1. Abnormal values: in Rounds, every result outside the lab's own reference range shows red ▲ (high) or blue ▼ (low); CRITICAL values
     (K, Na, pH, lactate, Hb, HCO3, Ca, platelets) get a red box. Summary tiles, Trends table and the patient cards all use it.
  2. View original report: a button on every culture, every other-test entry and in a new "Reports" tab. It opens the original PDF that
     e-Sushrut produced (saved on the phone when it was collected - instant, works offline, no login needed).
  3. What's new: Rounds > "What's new" lists patients with results since yesterday (or the last 24 h): new cultures, abnormal values.
  4. Share flowsheet: the 📤 button on a patient makes a PDF of that patient (24 h / 3 days / 7 days / whole stay) and opens the share sheet.
  5. Auto-collect: menu > Auto-collect & alerts. Pick a time; every day the app collects NEW reports in the background (no screen needed),
     then notifies you. Tap the notification to send the new reports to the dashboard. Needs: e-Sushrut login saved, Dashboard opened once,
     battery use of this app set to Unrestricted (button in the same screen). A small alarm icon shows in the status bar.
  6. Critical alerts: after every collection (manual or automatic) a phone notification is raised for a positive blood/CSF/sterile-fluid
     culture, a Gram stain on a blood culture, or a critical lab value. Tap it to open that patient. Switch on/off in the same screen.
  7. Offline dashboard: the dashboard and its libraries are saved on the phone the first time it loads (needs one online open after updating).
     With no internet it opens the saved copy and the last synced patient data; changes you make offline sync when you are back online.

v3.3.1 - Re-download from e-Sushrut
  Next to every "View original report" there is now "Re-download from e-Sushrut". It switches to the Collect tab, opens that patient's list
  in e-Sushrut, finds that exact report, downloads it again (replacing the saved copy) and opens it. Needs e-Sushrut open and logged in.


v3.4.0 - New-only fix, Daily update feeds Rounds, send-all to dashboard
- "New reports only": reports are now matched by a tolerant key, rows without an id are keyed by their content (not their position, which shifted whenever a new report arrived), and the log says how many saved reports it knows for each patient and why a row counts as new.
- Daily update: checks every currently admitted patient since the last successful daily run (at least 2 days back), downloads only what is new, then opens Rounds on "What's new". It no longer pushes to the dashboard by itself.
- "View original report" opens the saved copy. A re-download from e-Sushrut is attempted only if the saved copy is missing.
- Rounds has a "Send all to dashboard" button: sends every stored report of the admitted patients (the dashboard shows a preview and skips what it already has).


v3.5.0 - Reliable Rounds, one Export sheet, background runs
- Rounds now files every stored report under the patient CR it was collected for (before, a report whose own text lacked the CR could land under a different "patient" and look missing). Reports that cannot be read, are empty or contain no results are listed in a yellow box on the Rounds home screen instead of disappearing. Rounds also re-reads automatically when a collection finishes, and re-reads again if new reports arrived while it was busy.
- One "Export & send" sheet on Rounds replaces the old Export PDF page and the separate share sheet: choose whose reports (this patient / admitted / everyone), how far back, then Make PDF & share or Send to dashboard. The old builder page is no longer opened by hand.
- Background runs: while collecting, the collector page is kept alive (kept visible under the active tab, timers resumed when the app goes to the background, a silent sound keeps Android from pausing it) and the notification shows live progress. On phones with aggressive battery saving set the app to "Unrestricted" battery (Auto-collect & alerts... has a button).
- When the collector panel is minimised, its icon now shows a progress bar and "Patient x of y".


v3.6.0 - One Update screen, simpler words, checklist
- Words: "Update" gets new reports from e-Sushrut (tab, button, notifications), "Export" makes a PDF, "Send to dashboard" sends reports there. "Collect", "Daily update" and "Reports file" are gone.
- Update tab: one big "Update now" (with Stop) and the result right below it (new reports, patients checked, who could not be checked). Patient list, dates, report types and "re-check all reports" are under Advanced and are used only by "Run with these settings"; Update now always uses the standard settings and leaves yours unchanged.
- The "Reports file" tab and page are gone: Export & send (on Rounds, or "Export..." on the Update tab) works out of sight and answers with a message. One sheet, one place.
- Rounds shows the last update at the top and, on each patient, whether it was checked recently (green), is getting old (amber), failed (red) or was never updated.
- First-run checklist on Rounds (sign in, open Dashboard, notifications, battery, optional auto-update). It hides itself when done; menu > Setup checklist brings it back.
- Menu reordered: Setup checklist, Auto-update & alerts, Saved logins, Dashboard address, Reports stored on this phone, Reload, Open e-Sushrut, About.


v3.6.1 - Specimen subtype
- The "Specimen Subtype" line of a culture report (e.g. Blood-Venepuncture(Right)) is now shown with the source everywhere: Rounds, Excel, PDF summary and the dashboard import, e.g. "Peripheral Line · Blood-Venepuncture(Right)".


v3.6.2 - Build fix
- Fixed a Kotlin syntax error in the About dialog text (MainActivity.kt) that stopped the first GitHub build.


v3.7.0 - Reports that changed were checked but not updated
- Cause: "New reports only" skipped every report it already had, so a culture that was preliminary (gram stain only, AST pending) when first saved was never refreshed when the lab finalised it - the update said "checked" but Rounds kept the old copy. Rounds also did not notice a saved PDF being replaced.
- Now: saved reports are downloaded again when (a) Rounds says the saved culture is still preliminary (updated in the last 14 days), or (b) its row in e-Sushrut has changed since it was saved. The summary counts "new or updated" reports.
- Rounds notices replaced files (file time is part of its change check) and compares more of each file, so refreshed reports show up straight away.


v3.7.1 - Found-but-not-on-Rounds
- The "last update" box on Rounds now lists each patient who got new reports (tap a name to open that patient, even if they are filtered out of "Inside").
- Rounds can no longer get stuck: a problem while reading reports now shows a red box with the reason and "Try again", instead of silently stopping all further refreshes.
- A culture-type report with no recognisable organism/growth text is now still placed on the patient instead of being dropped.


v3.7.2 - The yellow "could not be added" box is now one compact line (Show / ✕ Dismiss). Dismiss hides those reports; it only returns for new problem reports.
