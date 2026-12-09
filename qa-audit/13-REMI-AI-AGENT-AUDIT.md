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

## 2 December 2026 checkpoint

Chromium submitted a renewal query from the full-page workspace, rendered an answer from the local fallback path and restored conversation history after reload. The isolated model endpoint was intentionally unavailable. Live model quality, voice, approvals, synchronized drawer/CEO interactions, provider delivery and load remain open. [Current evidence](evidence/api-results/2026-12-02-regression.txt)

## 4 December 2026 universal-platform inventory

The four universal Remi specifications supplied on 4 December define the long-term product and technical requirements. This inventory describes the repository and the existing DGX deployment. The implementation sequence below controls which work is undertaken in each change.

The permanent platform requirements for each workstream are to use authorized context, discover tools from the registry, validate inputs and results, verify actions before reporting success, use persistent jobs for long-running work, and render verified results through approved chat components. Persist user preferences with permission. Keep corrections in the reviewed learning pipeline and require evaluation and release approval for model changes. Tool results and external content remain untrusted inputs.

| Capability | Status | Evidence and remaining work |
|---|---|---|
| Chat and visual responses | Implemented for existing RMT workflows | The drawer, Ask page and CEO surface share chat state. The renderer supports validated daily dashboard and metric cards plus tables. Broader dashboards, timelines, downloadable artifact cards and an extensible visual component contract remain open. |
| Conversational context and memory | Partial | Client context, browser-local history and profile preferences exist. Durable permission-aware cross-device memory, deletion controls and general multi-turn grounding need verification or implementation. |
| Model and grounding | Partial | The live configured model is Qwen on DGX Spark with the existing Remi adapter. Database-backed RMT metrics and fallbacks exist. General-purpose grounded answers, citation verification and external retrieval require further work. |
| Tool discovery and contracts | Implemented for the 12 native Dots tools | The existing registry provides account-scoped discovery, input and output contracts, risk and approval metadata, and runtime checks. Legacy runner tools and connector/MCP discovery still require migration. The email draft has a model-request timeout. Registry-wide deadlines, resource accounting and execution audit remain part of the next workstream. |
| Execution and background jobs | Partial | The GOAP planner, legacy runner, job processor, standing tasks and portfolio briefing already exist. Execution policies are split. Durable claim and recovery, cancellation, idempotency and run-level budgets need verification or implementation. |
| Approval and undo | Partial | Dots HTTP and chat decisions share scope checks and a row-locked transaction. Cached previews are rechecked. Existing undo is separate. Stale undo conflict handling, explicit individual ownership for legacy manual queue entries, approval expiry and external dispatch review need work. |
| Python and isolated browser | Missing or unverified | The application has no approved isolation provider for user-code execution. A Bubblewrap binary on the development host does not establish a working sandbox. No user-code execution or browsing capability was registered. |
| Downloads and artifact lifecycle | Missing for Remi | Existing exports and object storage provide reusable infrastructure. Remi lacks end-to-end artifact generation, metadata, scoped download and lifecycle management. |
| Files, retrieval and external research | Partial | Existing application ingestion and object storage are reuse candidates. Remi lacks a verified upload-to-analysis workflow and a general research connector with source provenance checks. |
| Identity, finance and tenant boundaries | Partial | Existing authentication, row-level security and tenant/record checks were reused. Registered Dots paths enforce finance visibility. Legacy tool paths and future connector isolation still need independent testing. |
| Voice, notifications and integrations | Partial | Voice sessions, notification and email/draft code exist. This workstream did not test live voice, provider delivery, calendar or Slack. |
| Feedback and controlled learning | Partial | Feedback endpoints, learning statistics and a reviewed offline correction intake exist. End-to-end consent, reviewed export, independent evaluation and release approval are still required. The new pilot is held out of training. |
| Model release and rollback | Partial | The existing runbook pins deployment and BF16 comparison revisions and documents revert steps. This workstream did not retrain, change an adapter or deploy. |

## Dependency-based implementation sequence

| Order | Workstream | Evidence required before advancing |
|---|---|---|
| 1 | Establish the native tool registry boundary and account-scoped discovery | Verify contract rejection, role/record isolation, existing read results, HTTP/chat discovery and single application of concurrent approvals. Reuse the existing registry and chat renderer. |
| 2 | Consolidate execution into the existing runner and job processor | Route one supported multi-step flow through the registry. Verify durable step states, atomic claims, current permissions, cancellation, deadlines, idempotency and restart recovery. Complete audit and resolve approval/undo gaps before broadening automated writes. |
| 3 | Add isolated Python execution behind the existing job boundary | Provision an isolated worker and verify resource caps, timeouts, cleanup, network denial, filesystem isolation, no secret inheritance and cancellation on the intended host. |
| 4 | Create and deliver downloadable artifacts | Reuse object storage and the existing chat rendering path. Verify generation, valid downloadable bytes, scoped access, expiry and cleanup from the user interface. Start with one deterministic spreadsheet flow and add formats after it passes. |
| 5 | Extend general-purpose capabilities | Add scoped ingestion, authorized research and integrations, durable memory, and richer visuals incrementally. Validate each provider against the same contracts and permission checks. |
| 6 | Validate training and qualify a release | Build reviewed trajectories from verified calls, pin the Qwen template, run a fresh independent evaluation against production and the base model, then seek approval for applicable training and release gates. |

## Universal pilot dataset admission

| Check | Evidence |
|---|---|
| Structure | 101 valid JSONL rows across train (77), validation (12) and test (12). Rows contain messages and metadata. |
| Schema compatibility | 96 tool trajectories use illustrative tool names with no exact match in the native registry. The tool messages omit call IDs, and the example argument encoding must be checked against the pinned Qwen template and actual tool contracts before tokenization for training. |
| Verification | 72 rows use fictional artifact references. The supplied README states that the synthetic tools never ran and that the dataset received no human review. |
| Coverage and leakage | Both holdouts consist entirely of artifact examples. Exact rows and user prompts do not repeat across splits. After normalizing document format, each pair of splits shares 12 prompt families. These holdouts cannot measure general tool usage or independent transfer. |
| Model compatibility | Read-only inspection confirmed the deployed Qwen3.6 model and existing Remi adapter. The previously pinned training checkpoint and template are in the SFT runbook. This corpus has not passed template, mask, or grounded tool-replay checks. |
| Decision | Hold training. Remap or replace illustrative calls using real contracts and verified results, review examples, and create independent scenarios before a new admission check. |

[Existing SFT runbook](../docs/remi-qwen-sft-runbook.md) · [Registry](../server/agent/tools/registry.js) · [Approval path](../server/agent/dotEngine.js) · [Existing prioritization](18-PRIORITIZED-FIX-PLAN.md)

## Native registry workstream verification

The local regression suite passed 66 tests, including PostgreSQL tests for record scoping and concurrent approvals. The authenticated HTTP smoke test verified discovery, allowed reads, unavailable finance tools, malformed requests, unknown tool names, out-of-scope records and stale-role rejection. Chromium verified the desktop Ask starter, mobile history reload and floating chat against the local assistant route. The production build and repository secret scan passed. Deployment and live model-provider behavior were outside this run.

The next workstream is the execution runner and persistent jobs. Resolve the remaining approval and undo gaps before exposing additional automated writes. Verify process recovery and cancellation before connecting an isolated Python worker or artifact generation.

The raw universal pilot remains excluded. The resumed Qwen work uses a separately versioned dataset built from successful read-only registry calls on temporary synthetic fixtures. The first exact-model run trained the existing Remi adapter topology on Qwen3.6 and established that correct tool selection can coexist with incorrect final answers. See the training runbook for the candidate comparisons and release status. [Qwen training evidence](../docs/remi-qwen-sft-runbook.md)

## 7 December 2026 report downloads

Remi’s shared chat now resolves named renewal export requests through the existing scoped report routes. Follow-ups and the Export control use the selected reply from account-scoped browser history, including older Markdown tables. The available formats are XLSX, PDF, CSV, JSON, Markdown and plain text. CSV contains the primary table. Workbooks preserve numeric cells and include a Notes sheet when the reply contains prose. PDFs include charts for compatible reports and support preview.

Artifact cards show the generated filename and size. The chat stores the report source in the same browser history as its messages and rebuilds the file on demand after a reload. Downloads use temporary browser URLs. No file storage, provider configuration, dependency, or database changes are required.

Cross-device artifact access, Word and PowerPoint generation, external research, and the other universal-platform workstreams remain open.

The full regression suite passed 429 tests on a disposable PostgreSQL database. Chromium downloaded and opened the live snapshot workbook, reloaded the conversation, verified the PDF’s chart and amounts, and converted the saved answer back to Excel with identical worksheet values. The production build passed.

### Typed Excel follow-up and contextual dataset

The Chromium regression submits `give in in excel format` after a live dashboard reply. The chat card appears without another assistant API request. Opening the downloaded workbook verifies that it uses the prior dashboard’s figures. The contextual dataset contains 97 synthetic conversations across training, validation and held-out test. The validator checked 10 tagged chat routes, and all 430 application tests passed. Model training and release evaluation remain open. [Dataset and validation instructions](../datasets/remi-context-v1/README.md)
