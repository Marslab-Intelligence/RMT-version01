# Prioritized fix plan

| Priority | Finding | Fix and acceptance |
|---|---|---|
| P0 | QA-001 | Place base schema prerequisites before dependent migrations. An empty database reaches the latest schema on first boot, with a successful upgrade and safe second run. |
| P0 | QA-002 | Add readiness separate from liveness and fail startup on migration errors. No readiness success during failure, and the instance becomes ready after healthy initialization. |
| P0 | QA-004 | Separate license signing from application runtime and review trusted keys. Use disposable test identities to verify valid, expired and mismatched license behavior. |
| P1 | QA-003 | Fix the malformed CountUp export and add a repository-wide TypeScript check to CI. |

Resolve QA-001 before interpreting database-dependent failures as individual product bugs. Retest against known-good data before reprioritizing them. [Regression plan](19-REGRESSION-TEST-PLAN.md)
