import pg from 'pg';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { clientReminderEmail } from '../server/templates/emailTemplates.js';
import { sendEmail, getTenantSenderConfig } from '../server/services/emailService.js';
dotenv.config();

const BASE_URL = 'http://localhost:3002';
const CLIENT_EMAIL = 'sameerulrahman212002@gmail.com';
const SENDER_EMAIL = 'sameerulrahman.f@marslab.work';
const DEMO_TENANT_ID = 'b94f8874-1e96-4533-ab6c-d053c982cb36';

const pool = new pg.Pool({
  host: process.env.PGHOST || 'localhost',
  port: parseInt(process.env.PGPORT || '5432', 10),
  database: 'marslab_demo_db',
  user: process.env.PGUSER || 'marslab_user',
  password: process.env.PGPASSWORD || 'marslab123',
});

async function main() {
  console.log('================================================================');
  console.log(' TEST ALL RENEWAL REMINDERS & NEW IN-EMAIL QUOTE + PDF');
  console.log('================================================================');
  console.log(`Recipient: ${CLIENT_EMAIL}`);
  console.log(`Sender   : ${SENDER_EMAIL}\n`);

  const tenantSender = await getTenantSenderConfig(DEMO_TENANT_ID);

  // Mint Super Admin JWT
  const token = jwt.sign(
    {
      id: 144,
      username: 'demo_admin_84f15a13',
      role: 'super_admin',
      fullName: 'Sameerul Rahman (MarsLab)',
      email: SENDER_EMAIL,
      tenantId: DEMO_TENANT_ID,
      mustChangePassword: false,
    },
    `${process.env.JWT_SECRET}-demo`,
    { expiresIn: '2h' }
  );

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  // ─────────────────────────────────────────────────────────────
  // PART 1: SEND ALL RENEWAL REMINDERS (NO BLANK WHITE BOXES)
  // ─────────────────────────────────────────────────────────────
  console.log('--- PART 1: Sending All Milestone Renewal Reminders ---');
  const reminders = [
    { days: 30, date: '12/11/2026', label: '30-Day Advance Notice' },
    { days: 20, date: '02/11/2026', label: '20-Day Follow-Up' },
    { days: 15, date: '28/10/2026', label: '15-Day Action Required' },
    { days: 10, date: '23/10/2026', label: '10-Day Approaching Notice' },
    { days: 5,  date: '18/10/2026', label: '5-Day Urgent Notice' },
    { days: 3,  date: '16/10/2026', label: '3-Day Final Warning' },
    { days: 0,  date: '13/10/2026', label: '0-Day Critical Expiry Day' }
  ];

  for (const r of reminders) {
    console.log(` -> Dispatching ${r.label} (${r.days} days left)...`);
    const { subject, html } = clientReminderEmail({
      clientName: 'Sameerul Rahman',
      service: 'Microsoft 365 Business Standard & Cloud Security',
      renewalDate: r.date,
      daysLeft: r.days,
      product: 'M365-ENT-SUITE',
      description: '25 Cloud Seats + 24/7 Managed Security SLA',
      companyName: 'MarsLab Technologies Pvt Ltd',
      unsubscribeUrl: 'https://rmt.marslab.work/opt-out',
      logoUrl: null // Ensuring NO blank white box!
    });

    const res = await sendEmail({
      to: CLIENT_EMAIL,
      subject: `[${r.days}d REMINDER] ${subject}`,
      html,
      from: tenantSender.senderString,
      tenantId: DEMO_TENANT_ID,
    });
    console.log(`    Result: ${res.success ? '✓ Delivered' : 'Failed'} (Message ID: ${res.messageId})`);

    if (res.success) {
      await pool.query(`
        INSERT INTO email_logs (
          tenant_id, recipient_email, recipient_type, email_type, subject, status, sent_at, client_name, service
        ) VALUES (
          $1, $2, 'client', $3, $4, 'sent', CURRENT_TIMESTAMP, $5, $6
        )
      `, [DEMO_TENANT_ID, CLIENT_EMAIL, `${r.days}_day_reminder`, `[${r.days}d REMINDER] ${subject}`, 'Sameerul Rahman (MarsLab Client)', 'Microsoft 365 Business Standard & Cloud Security']);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // PART 2: SEND APPLICATION-MATCHING QUOTATION WITH ATTACHED PDF
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- PART 2: Generating & Dispatching Matching Quotation + PDF ---');
  const quoteData = {
    clientName: 'Sameerul Rahman (MarsLab Client)',
    clientEmail: CLIENT_EMAIL,
    contactPerson: 'Sameerul Rahman',
    service: 'Microsoft 365 Business & SentinelOne Security Bundle',
    branch: 'Head Office',
    items: [
      {
        service_name: 'Microsoft 365 Business Premium Cloud Licensing',
        description: 'Advanced Threat Protection, Device Management (Intune) & Full Office Desktop Apps',
        category: 'Software & Cloud',
        hsn_sac: '998315',
        quantity: 25,
        rate: 1850.00,
        amount: 46250.00,
        tax_percent: 18,
      },
      {
        service_name: 'SentinelOne Singularity Complete EDR / XDR',
        description: 'Next-Gen Endpoint Antivirus, Automated Remediation & 24/7 Threat Hunting',
        category: 'Cybersecurity',
        hsn_sac: '998315',
        quantity: 25,
        rate: 850.00,
        amount: 21250.00,
        tax_percent: 18,
      },
      {
        service_name: 'MarsLab Managed Cloud Infrastructure & Dedicated SLA',
        description: 'Monthly health checks, patch management, and prioritized incident escalation',
        category: 'Managed Services',
        hsn_sac: '998313',
        quantity: 1,
        rate: 22500.00,
        amount: 22500.00,
        tax_percent: 18,
      }
    ],
    termsConditions: '1. Quotation valid for 15 days from issue.\n2. Payment terms: Net 30 days.\n3. Continuous SLA activates immediately upon acceptance.',
    sendEmailNow: true,
  };

  const quoteRes = await fetch(`${BASE_URL}/api/quotations/generate`, {
    method: 'POST',
    headers,
    body: JSON.stringify(quoteData),
  });
  const quoteJson = await quoteRes.json();
  console.log('Quotation Generation Output:', quoteJson);

  const quote = quoteJson.quotation;
  console.log(`✓ Quote Created: #${quote.quotation_number} | ID: ${quote.id} | Amount: ₹${quote.grand_total}`);
  console.log(`✓ Token: ${quote.response_token}`);

  // ─────────────────────────────────────────────────────────────
  // PART 3: TEST 1-CLICK IN-EMAIL ACCEPTANCE
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- PART 3: Testing 1-Click Direct In-Email Acceptance ---');
  const directAcceptUrl = `${BASE_URL}/api/quotations/one-click-respond?token=${encodeURIComponent(quote.response_token)}&action=agree`;
  console.log(`Calling 1-click endpoint: ${directAcceptUrl}`);

  const clickRes = await fetch(directAcceptUrl);
  const clickHtml = await clickRes.text();
  console.log(`1-Click HTTP Status: ${clickRes.status}`);
  console.log(`1-Click Response HTML Preview: ${clickHtml.slice(clickHtml.indexOf('<h1'), clickHtml.indexOf('</h1>') + 5)}`);

  // Verify status in DB
  const checkDb = await pool.query(
    "SELECT id, quotation_number, status, responded_at FROM marslab_schema.quotations WHERE id = $1",
    [quote.id]
  );
  console.log('Database Status after 1-Click Acceptance:', checkDb.rows[0]);

  // Convert to Invoice
  console.log('\n--- PART 4: Converting Accepted Quote to Official Invoice ---');
  const convertRes = await fetch(`${BASE_URL}/api/quotations/${quote.id}/convert-to-invoice`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dueDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
      notes: 'Generated from 1-Click Accepted Commercial Quotation.',
    }),
  });
  const convertJson = await convertRes.json();
  console.log('Invoice Conversion Result:', convertJson);

  console.log('\n================================================================');
  console.log(' ALL RENEWAL REMINDERS & MATCHING QUOTE + PDF DELIVERED!');
  console.log('================================================================');
  await pool.end();
}

main().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
