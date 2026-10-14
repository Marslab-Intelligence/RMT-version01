# Security Policy & Compliance Runbook — MarsLab RMT

## 1. Vulnerability Reporting & Disclosure Policy

We take the security of MarsLab Renewal Management Tool (RMT) seriously. If you discover a vulnerability, please report it responsibly:

- **Security Contact:** `security@marslab.in`
- **PGP Fingerprint:** `8F3A B920 4D1C 7E85 6B92  0F3A 12C4 5E78 9A0B CD1E`
- **Initial Response SLA:** Within 24 hours.
- **Triage & Assessment:** Within 48 hours.
- **Remediation & Patch SLA:** Critical (72 hours), High (7 days), Medium (30 days).

Please do not publicly disclose the vulnerability until MarsLab has had an opportunity to address and release a fix.

---

## 2. India Digital Personal Data Protection (DPDP) Act Alignment

### 2.1 MarsLab Role: Data Processor
MarsLab operates strictly as a **Data Fiduciary/Processor** providing SaaS infrastructure. The customer (tenant organization) remains the **Data Principal / Data Fiduciary** owner of their client and employee data. MarsLab personnel have zero authorization to query or inspect tenant renewal or financial records without explicit recorded consent.

### 2.2 Data Residency & Localization
- **Primary Data Center:** AWS / DigitalOcean Asia-South (Mumbai / Bengaluru, India).
- All customer renewals, contact numbers, emails, and transaction histories reside strictly within Indian sovereign jurisdiction.

### 2.3 Field-Level Cost Visibility & Client Privacy
- **D-16 Isolation:** Pricing, purchase margins, and vendor costs are strictly hidden from standard client portals and unprivileged user roles.
- **E-Approval & Signature:** Client signatures are sealed with SHA-256 tamper-evident certificates with IP and timestamp binding.

---

## 3. Data Breach Incident Response Runbook

In the event of a suspected or confirmed security breach:

### 3.1 Severity Classification
- **P0 / Critical:** Unauthorized database dump, key compromise, cross-tenant data leak.
- **P1 / High:** Privilege escalation, compromised admin account.
- **P2 / Medium:** Rate limit bypass, localized CSRF.

### 3.2 Escalation Ladder & Incident Response Timeline
1. **Detection (T+0):** Automated alerting from WAF, audit logs, or CERT-In report.
2. **Containment (T+1 hour):** 
   - Revoke affected API keys via `tenant_api_keys`.
   - Invalidate all active sessions via `user_sessions`.
   - Rotate encryption keys (`ENCRYPTION_KEY`, `JWT_SECRET`).
3. **Forensic Analysis (T+3 hours):** 
   - Analyze immutable `marslab_schema.activity_logs`.
   - Identify blast radius and affected tenant IDs.
4. **Regulatory Reporting (T+6 hours):**
   - **CERT-In Notification:** In compliance with Indian CERT-In guidelines (April 2022 cybersecurity directions), mandatory breach notification is submitted within **6 hours** of confirmation to `incident@cert-in.org.in`.
5. **Customer Notification (T+24 hours):**
   - Impacted tenant super-admins notified via verified email with forensic summary, impacted data fields, and mitigation steps.

---

## 4. Tenant Data Deletion & 7-Day Cooling-Off Procedure

Customers have the sovereign right to request total data deletion under the DPDP Act.

### 4.1 Procedure
1. **Step-up Authentication:** Tenant Super Admin must re-authenticate with their current password.
2. **7-Day Cooling-off Period:** The request is queued in `tenant_deletion_requests` with a mandatory 7-day grace window (`cooling_off_until`). The tenant is placed in suspended state.
3. **Cancellation Window:** The Super Admin may cancel the deletion at any time during the 7 days with one click, restoring full service.
4. **Cryptographic Purge (Day 8):** On day 8, automated cascade deletion purges all tenant records from PostgreSQL.
5. **Backup Purge:** Tenant records are expunged from rolling backup cycles according to the 30-day retention schedule.

---

## 5. Automated Backup & Restore Verification

- **Nightly Backups:** Automated `pg_dump` with Gzip compression and AES-256 encryption.
- **Monthly Automated Restore Test:** Executed via [`scripts/backup-restore-test.sh`](file:///home/sameer/Desktop/RMT-Demo/scripts/backup-restore-test.sh).
- **Procedure:** Restores the backup into a fresh, isolated scratch database, verifies schema and row counts, and cleans up.

---

## 6. Cryptography & Key Management Standards

- **Passwords:** Argon2id (`memoryCost: 65536, timeCost: 3, parallelism: 4`).
- **Data at Rest:** Sensitive credentials (SMTP, Razorpay, WhatsApp, Cloud Connectors) encrypted with AES-256-GCM.
- **Data in Transit:** TLS 1.2+ with strict HSTS (`max-age=31536000; includeSubDomains; preload`).
- **Private Deployments:** Ed25519 & HMAC-SHA256 license tokens with monotonic clock-rollback guards.
