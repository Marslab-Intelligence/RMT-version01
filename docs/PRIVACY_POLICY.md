# MarsLab Renewal Management Tool (RMT) — Privacy Policy

*Last Updated: October 2026*  
*Compliant with the Digital Personal Data Protection Act, 2023 (India) & Global Privacy Standards*

## 1. Introduction & Scope
MarsLab Intelligence LLP ("MarsLab", "we", "us", or "our") provides the Renewal Management Tool (RMT) as a multi-tenant SaaS application. This policy details how personal data is collected, stored, processed, and protected.

## 2. MarsLab's Role as Data Processor
For all client contract, renewal, quotation, and employee records entered by the subscribing organization ("Customer" or "Tenant"), **MarsLab acts exclusively as a Data Processor / Intermediary**. The Customer remains the sole Data Fiduciary / Controller.

## 3. Data Localization & Sovereignty
In accordance with Indian regulatory standards:
- **Residency:** All primary production data, backups, and encryption keys are stored within the Republic of India (AWS/DigitalOcean Asia-South Mumbai region).
- **Cross-Border Transfers:** No tenant data is transferred outside India without explicit organizational consent.

## 4. Categories of Data Processed
- **Administrative Account Data:** Name, business email, hashed credentials (Argon2id), MFA secrets, role assignments.
- **Client & Renewal Records:** Client contact persons, phone numbers, renewal dates, license quantities, quotation values.
- **Audit & Telemetry Logs:** Login timestamps, IP addresses, user agent strings, and state modification audit logs.

## 5. Field-Level Privacy & Visibility Controls
- Strict role-based access control (Super Admin, Dept Admin, User, CEO).
- **Cost Concealment:** Margin Guard and purchase costs are shielded from standard users and external client access tokens (D-16).
- **Data Export:** Complete self-service export in ZIP format is available at all times, including during subscription suspension.

## 6. Data Subject Rights & 7-Day Cooling-Off Deletion
- **Right to Erasure:** A Super Admin may trigger organization-wide data deletion.
- **7-Day Grace Period:** To prevent malicious or accidental loss, deletion requests undergo a mandatory 7-day cooling-off period during which the request may be cancelled at any time.
- **Cryptographic Purging:** Upon cooling-off expiration, data is cascaded from production databases and expunged from rolling backups.

## 7. Contact Data Protection Officer (DPO)
- **Email:** `privacy@marslab.in` / `dpo@marslab.in`
- **Address:** MarsLab Intelligence, Bengaluru, Karnataka, India
