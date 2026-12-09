# UI and UX audit

Public login and the anonymous Remi guard are the initial real-browser smoke targets. Browser widths are 1440 px and 390 px. Login form timing, body width and screenshots are collected where the page reaches a renderable state. Further work covers keyboard navigation, focus and accessibility tooling, authenticated navigation, narrow locked tables, reduced motion, and Firefox, Safari/WebKit and Edge.

The full-page Remi workspace is checked separately from the floating drawer. Authenticated synchronization, message history, resizing, suggestions and proof of reasoning-panel removal require usable authenticated fixtures.

[Browser output](evidence/logs/browser.log) · [Desktop login](evidence/screenshots/login-desktop.png) · [Mobile login](evidence/screenshots/login-mobile.png)

## 2 December 2026 Chromium review

The signed-in and public route sweep used 360, 390, 768, 1024, 1440 and 1920 px. The first three desk and mobile regressions below were confirmed from the rendered UI. The reports, renewals, Remi and executive pages were inspected with screenshots. The document-width measurements found zero overflow in the sampled routes. The Reports KPI failure occurred inside cards while the document still fit.

| Surface | What changed and how it was verified |
|---|---|
| Demo account picker | Native keyboard-operable buttons with visible focus. Tab reached five native buttons and Enter populated sign-in. [Before](evidence/screenshots/qa-006-demo-before.png) · [After](evidence/screenshots/qa-006-demo-after.png) |
| CEO Renewals | The restored API supplies the metrics and dates the view needs. [Before](evidence/screenshots/qa-007-ceo-renewals-before.png) · [After](evidence/screenshots/qa-007-ceo-renewals-after.png) |
| Activity Logs | A populated user dropdown replaced the empty roster. A named user was selected through the control. [Before](evidence/screenshots/qa-009-activity-before.png) · [After](evidence/screenshots/qa-009-activity-after.png) |
| Reports | The cards stack at mobile widths. The first two labels and values fit at 360 and 390 px. The pipeline modal responds to search and Escape. [Before](evidence/screenshots/qa-010-reports-before.png) · [After](evidence/screenshots/qa-010-reports-after.png) |

Cross-browser compatibility, screen-reader walkthroughs, WCAG 2.2 AA conformance, reduced motion, and complete theme and per-control coverage remain unverified. [Rendered route measurements](evidence/api-results/2026-12-02-browser-routes.csv)

Public signup now confirms the active account and directs the user to sign in. Chromium verified a new signup, the success panel and its action. [Before](evidence/screenshots/qa-015-signup-before.png) · [After](evidence/screenshots/qa-015-signup-after.png)

The hidden authentication forms and panels are now excluded from keyboard navigation. Chromium verified both directions of the sign-in and signup switch. [Before](evidence/screenshots/qa-016-login-focus-before.png) · [After](evidence/screenshots/qa-016-login-focus-after.png)

Light and dark preferences selected through Settings persisted across reload and seven sampled tenant routes at 1440 and 390 px. The historical theme script still expects an in-page sidebar toggle. Its landmark-remount checks were blocked at that step in all 13 trials. [Verification output](evidence/api-results/2026-12-02-regression.txt)
