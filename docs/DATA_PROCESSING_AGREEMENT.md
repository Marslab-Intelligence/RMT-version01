# Data Processing Agreement (DPA)

This Data Processing Agreement ("DPA") governs the processing of personal data by MarsLab Intelligence LLP ("Processor") on behalf of the Customer ("Controller" or "Data Fiduciary") under the Renewal Management Tool SaaS Agreement.

## 1. Subject Matter and Duration
The Processor processes Customer personal data solely for the provision of the RMT service for the duration of the subscription agreement.

## 2. Technical and Organizational Security Measures (TOMs)
- **Encryption at Rest:** Sensitive credentials, API keys, and third-party connector tokens are encrypted using AES-256-GCM.
- **Encryption in Transit:** Mandatory TLS 1.2+ with HSTS across all public and internal service communications.
- **Authentication:** Password hashing with Argon2id, time-based one-time password (TOTP) multi-factor authentication, and scoped session lifetimes.
- **Tenant Isolation:** Logical separation via PostgreSQL Row-Level Security (RLS) and schema policies preventing cross-tenant data access.
- **Private Deployments:** Offline cryptographic license enforcement with tamper detection and monotonic clock-rollback guards.

## 3. Sub-Processors
The Processor engages verified infrastructure sub-processors located within India:
1. **Cloud Hosting Provider:** AWS / DigitalOcean India (Compute and Database Infrastructure)
2. **Transactional Messaging:** Twilio / WhatsApp Cloud API / Meta (Tenant-configured direct credentials)

## 4. Breach Notification
The Processor shall notify the Controller without undue delay and no later than **24 hours** after becoming aware of a personal data breach impacting Customer data.
