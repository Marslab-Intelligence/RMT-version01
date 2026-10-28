# Renewal Intelligence (risk · anomalies · next best action)

Built for Build Prompts 2.1, 2.2 and 2.3. Runs per tenant; results are stored, so pages never wait for a calculation.

## How it works
| Piece | File | What it does |
|---|---|---|
| Risk engine | `server/services/renewalIntel/riskEngine.js` | Six weighted factors (engagement, history, quotation, payment, market, time) → 0-100 score, tier, 3-5 explained drivers with a recommended fix. Expired/imminent renewals are floored (70 / 50); closed renewals are not scored. |
| Anomaly rules | `anomalyDetector.js` | Duplicate, value change, discount (quotation), margin, overdue payment, payment mismatch, value outlier, data quality. Each has a threshold and an on/off switch. |
| Next best action | `nextAction.js` | Blockers → critical anomalies → risk → progress. Gives type, owner role, deadline, reason. Never repeats an action finished in the last 7 days. |
| Runner | `service.js` | Loads signals in bulk, scores every open renewal, upserts results, clears anomalies that no longer apply, supersedes stale actions, sends capped alerts. ~4.5 s for 20,000 renewals. |
| Config | `config.js` | Defaults + industry templates (software, equipment, telecom, healthcare, facilities). Invalid values are rejected. |

Triggers: every 15 min (scheduler), 4 s after any renewal create/update/delete/import (debounced), when an action is completed, on "Recalculate now", and lazily when a renewal is opened and is out of date.

## API (all under `/api`)
`GET /renewals/:id/intelligence` · `/risk` · `/risk/history` · `/anomalies` · `/next-action` · `PUT /renewals/:id/next-action` (`op`: dismiss | postpone | reassign) · `POST /renewals/:id/action-history` · `GET /anomalies[/:TYPE]` · `PUT /anomalies/:id/status` · `GET|PUT /risk-config` · `GET|PUT /anomaly-config` (super admin) · `POST /risk/recalculate-all` (admins) · `GET /actions` · `POST /actions/assign` · `GET /intel/summary` · `GET /intel/risk-list`.

Visibility follows the normal scope rules: a user sees their own renewals, a dept admin their department, a super admin everything.

## Where to see it
* A renewal → Overview: the **Renewal Intelligence** card (score, drivers, trend, next action, anomalies with the investigation workflow).
* Sidebar → **Renewal Intelligence**: risk list, anomalies, actions, and (super admin) settings.

## Tests
`node --test test/renewal_intel.test.js` (pure engine tests). The scenario run against a sandbox is in the session scratchpad (`intel_e2e.mjs`, 53 checks).

## Known limits
* No CRM / email-reply data, so "engagement" uses visits, follow-ups and quotation activity.
* There is no approval-code field, so a discount over the limit stays "critical" until someone reviews it.
* Notifications are in-app only (email/Teams/Slack channels are Build Prompt 4.1).
