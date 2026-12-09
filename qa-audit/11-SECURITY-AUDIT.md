# Defensive security audit

Scope covers source review, existing denial-path and permission regressions, signing configuration and the repository's credential scan. Evidence includes finding locations and boolean key-format results. The scan returned two findings, one in the runtime licensing service and one in a test fixture. Trust and provenance of the runtime key were not established. See QA-004.

Frontend route guards provide usability controls. Test API authorization separately for authenticated roles, tenant ownership, payment visibility, and Remi tools. Cross-tenant and role integration results in the full suite are affected by database initialization. Defensive authorization validation remains incomplete.

[Credential scan](evidence/logs/secret-scan.log) · [Key evidence](evidence/logs/license-key-format.log) · [Role matrix](14-ROLE-PERMISSION-MATRIX.md)

## 2 December 2026 defensive verification

The original lockfile returned 18 production package entries with advisories, including two critical and eight high. A compatible lockfile update cleared the critical and high results in both production and full audit scope. Five moderate entries remain in both scopes. They cover the MinIO/stream-json and ExcelJS/LDAP/uuid dependency chains, so provider-specific and breaking-version validation remains open. Registry counts include dependent packages and describe affected versions. [proxy-addr advisory](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) · [cross-spawn advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Dependency findings](07-BUG-REPORT.md)

The approved Master Admin fix uses a signed HttpOnly, SameSite=Strict refresh cookie and the existing four-hour platform session. Server checks cover expiry, revocation, account activation and IP rules. An MFA-authenticated Chromium session restored on reload and revoked its database session on sign-out. Integration tests confirmed expiry and revocation deny access. The repository's credential scanner exited successfully. [Current verification](evidence/api-results/2026-12-02-regression.txt)
