# Integration audit

| Integration | Initial status | Required fixture |
|---|---|---|
| PostgreSQL and realtime | Real disposable DB connectivity passed. App bootstrap failed before schema completion. | Clean startup, worker fixture and two SSE clients |
| Model adapter | Offline and mocked checks only | Staging model and bounded quality fixture |
| SMTP, Slack/Cliq, WhatsApp | Live delivery blocked | Test-only recipients, credentials and delivery logs |
| Razorpay and customer payment portals | Existing tests inspected. Live payments excluded | Sandbox payment account and webhooks |
| SSO | Identity configuration source and selected tests present | Dedicated identity-provider sandbox and disposable identities |
| Zoho/finance/connectors | Paths inventoried | Staging organizations and providers with synthetic data |
| Calendar, voice and isolated browser | Release evidence unavailable | Configured test services and an explicit capability inventory |

Read-only analysis and isolated tests intentionally disabled outbound delivery. Provider status here is an audit status, independent of whether a production integration exists.
