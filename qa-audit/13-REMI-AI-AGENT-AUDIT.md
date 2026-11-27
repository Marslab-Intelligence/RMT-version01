# Remi capability audit

| Capability | Discovered state and initial evidence |
|---|---|
| Profile and customization | Name/time-zone service and migration. Validation and tenant/user scope covered with mocked DB. Persistence awaits initialized schema. |
| Floating and full-page chat | Shared state and routes present. Anonymous full-page guard in browser smoke. Signed-in sync still open. |
| Conversation history and memory | Browser-local account history. Durable cross-device history remains outside current implementation. |
| Context navigation | Client context carried in API. Portfolio briefing retains context in focused tests. Record navigation needs live fixtures. |
| Structured tools | Twelve declared tools with risk and argument metadata. Registry and policy checks passed focused tests. |
| Multi-step execution | Planner and bounded fallback tested. End-to-end state transitions remain open. |
| Background task processing | Scheduler and Dots ownership checks covered with mocked DB. Worker recovery and persistent runs remain open. |
| Human approval | API/chat handlers exist. Dedicated approval inbox route redirects. Live approval lifecycle open. |
| Activity timeline | Trace and log sources present. Dedicated end-to-end timeline unverified. |
| Daily personalized briefing | Briefing adapter and on-demand portfolio report exist. Scheduled per-user delivery unverified. |
| Renewal monitoring | Scheduler and renewal scope test available. Real reminder outcomes unverified. |
| Invoice monitoring | Finance permissions tested in orchestration and scheduler. Live invoice alerts unverified. |
| Approval reminders | Production delivery and expiry behavior unverified. |
| Natural-language recurring automation | Standing goals parse in focused tests. Full scheduling controls remain open. |
| Voice calls | Live voice capability evidence unavailable. |
| Slack | Connector-level evidence requires authorized sandbox and delivery test. |
| Email and calendar | Existing email draft/provider paths. External delivery and calendar integration evidence unavailable. |
| Isolated browser | No release evidence for this capability in the current pass. |
| Multi-agent orchestration | Renewal and Finance portfolio briefing passes scoped read, partial failure and restricted finance tests. Broader agent collaboration unverified. |
| Answer quality | Deterministic and fallback behavior tested offline. Live model evaluation and load remain open. |

[Focused tests](evidence/logs/focused-tests.log) · [Remi and UI coverage](03-FEATURE-COVERAGE-MATRIX.md)
