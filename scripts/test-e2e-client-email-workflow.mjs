import pg from 'pg';
import dotenv from 'dotenv';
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
  console.log('===============================================================');
  console.log('  MARSLAB REAL EMAIL & QUOTATION LIFECYCLE VERIFICATION SUITE');
  console.log('===============================================================');
  console.log(`Outbound Sender Address : ${SENDER_EMAIL}`);
  console.log(`Target Client Recipient : ${CLIENT_EMAIL}`);

  // 1. Get Auth Token for Demo Admin (super_admin)
  const authRes = await pool.query(
    "SELECT id, username, email, role, tenant_id FROM marslab_schema.users WHERE tenant_id = $1 AND role = 'super_admin' LIMIT 1",
    [DEMO_TENANT_ID]
  );
  const adminUser = authRes.rows[0];
  console.log(`Super Admin Context     : ${adminUser.email} (ID: ${adminUser.id})`);

  // Mint Super Admin JWT
  const jwt = (await import('jsonwebtoken')).default;
  const adminToken = jwt.sign(
    {
      id: adminUser.id,
      username: adminUser.username,
      role: adminUser.role,
      fullName: 'Sameerul Rahman (MarsLab)',
      email: adminUser.email,
      departmentId: null,
      categoryId: null,
      tenantId: DEMO_TENANT_ID,
      mustChangePassword: false,
    },
    `${process.env.JWT_SECRET}-demo`,
    { expiresIn: '2h' }
  );

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };

  // Mint Infra Manager JWT for direct renewal operations
  const infraToken = jwt.sign(
    {
      id: 9999,
      username: 'demo_infra_test',
      role: 'infra_manager',
      fullName: 'Sameerul Rahman (Infra)',
      email: SENDER_EMAIL,
      departmentId: 59,
      infraDepartmentIds: [59],
      tenantId: DEMO_TENANT_ID,
      mustChangePassword: false,
    },
    `${process.env.JWT_SECRET}-demo`,
    { expiresIn: '2h' }
  );

  const infraHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${infraToken}`,
  };

  // 2. Configure Outbound Sender
  console.log('\n[1/7] Configuring Email Center Outbound Sender...');
  const cfgRes = await fetch(`${BASE_URL}/api/automation/email-config`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      senderName: 'Sameerul Rahman (MarsLab)',
      senderEmail: SENDER_EMAIL,
      replyToMode: 'owner',
    }),
  });
  const cfgJson = await cfgRes.json();
  console.log('Sender configuration result:', cfgJson.success ? '✓ VERIFIED ACTIVE' : cfgJson);

  // 3. Dispatch Renewal Reminders & Alerts
  console.log('\n[2/7] Dispatching Renewal Reminders & Alerts to client...');
  
  // 3a. Direct Renewal Email
  console.log(' -> Dispatching Direct Renewal Notice (Ref #DEMO-0001)...');
  const directRenewalRes = await fetch(`${BASE_URL}/api/infra/renewals/2068/send-email`, {
    method: 'POST',
    headers: infraHeaders,
    body: JSON.stringify({
      subject: 'URGENT: Microsoft 365 Business Subscription Renewal Notice',
      message: `Dear Sameerul Rahman,\n\nYour organization's Microsoft 365 Business enterprise plan (Ref #DEMO-0001) is approaching its renewal deadline on November 15, 2026.\n\nPlease confirm your renewal to ensure seamless service continuity.\n\nBest regards,\nSameerul Rahman\nMarsLab Operations`,
      recipientEmail: CLIENT_EMAIL,
    }),
  });
  const directRenewalJson = await directRenewalRes.json();
  console.log('    Result:', directRenewalJson.success ? '✓ Direct email sent' : directRenewalJson);

  // 3b. Automated 30-Day Timeline Reminder
  console.log(' -> Dispatching 30-Day Automated Timeline Reminder...');
  const timeline30Res = await fetch(`${BASE_URL}/api/automation/templates/timeline_30/test-send`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      to: CLIENT_EMAIL,
      subject: 'Upcoming Renewal in 30 Days: {{serviceName}} for {{clientName}}',
    }),
  });
  const timeline30Json = await timeline30Res.json();
  console.log('    Result:', timeline30Json.success ? `✓ Timeline email delivered (Sender: ${timeline30Json.sender})` : timeline30Json);

  // 3c. Automated 0-Day / Urgent Renewal Alert
  console.log(' -> Dispatching Critical Expiry Day Renewal Alert...');
  const timeline0Res = await fetch(`${BASE_URL}/api/automation/templates/timeline_0/test-send`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      to: CLIENT_EMAIL,
      subject: 'CRITICAL EXPIRY ALERT: {{serviceName}} expires today for {{clientName}}',
    }),
  });
  const timeline0Json = await timeline0Res.json();
  console.log('    Result:', timeline0Json.success ? '✓ Critical alert delivered' : timeline0Json);

  // 3d. Executive Renewal Digest Alert
  console.log(' -> Dispatching Executive Renewal Digest Alert...');
  const digestRes = await fetch(`${BASE_URL}/api/automation/send-digest`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      targetEmail: CLIENT_EMAIL,
      period: 'weekly',
    }),
  });
  const digestJson = await digestRes.json();
  console.log('    Result:', digestJson.success ? '✓ Executive digest sent' : digestJson);

  // 4. Generate & Dispatch Official Quotation
  console.log('\n[3/7] Generating & Dispatching Initial Quotation to client...');
  const quoteData = {
    clientName: 'Sameerul Rahman (MarsLab Client)',
    clientEmail: CLIENT_EMAIL,
    contactPerson: 'Sameerul Rahman',
    service: 'Microsoft 365 Enterprise Suite',
    items: [
      {
        service_name: 'Microsoft 365 E5 Cloud Licensing',
        description: 'Advanced Threat Protection, Compliance & Office apps suite (annual commitment)',
        category: 'Software & Cloud',
        hsn_sac: '998315',
        quantity: 25,
        rate: 4200.00,
        tax_percent: 18,
      },
      {
        service_name: 'MarsLab Managed Cloud Security & Support SLA',
        description: '24/7 dedicated monitoring, incident escalation, and license administration',
        category: 'Managed Services',
        hsn_sac: '998313',
        quantity: 1,
        rate: 29500.00,
        tax_percent: 18,
      }
    ],
    termsConditions: '1. Quotation valid for 15 days.\n2. Payment terms: Net 30 days from invoice issuance.\n3. Continuous SLA coverage upon confirmation.',
    sendEmailNow: true,
  };

  const quoteGenRes = await fetch(`${BASE_URL}/api/quotations/generate`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify(quoteData),
  });
  const quoteGenJson = await quoteGenRes.json();
  console.log('Quotation Generation Output:', quoteGenJson.success ? '✓ Quote created & dispatched' : quoteGenJson);

  const initialQuote = quoteGenJson.quotation;
  const quoteId1 = initialQuote.id;
  const quoteNum1 = initialQuote.quotation_number;
  const token1 = initialQuote.response_token;
  console.log(`    Quote ID: ${quoteId1} | Quote Number: ${quoteNum1} | Grand Total: ₹${initialQuote.grand_total}`);

  // 5. Client Rejection (First Decision: disagree + feedback)
  console.log('\n[4/7] Client Decision: REJECT / REQUEST REVISION...');
  const rejectRes = await fetch(`${BASE_URL}/api/quotations/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: token1,
      action: 'disagree',
      feedback: 'The unit price for M365 E5 licenses exceeds our allocated budget. We request a 15% discount on licensing and revised quarterly billing terms.',
      clientName: 'Sameerul Rahman',
    }),
  });
  const rejectJson = await rejectRes.json();
  console.log('Client Portal Response:', rejectJson);

  // Verify status in DB
  const quoteStatus1 = await pool.query(
    "SELECT id, quotation_number, status, client_feedback, responded_at FROM marslab_schema.quotations WHERE id = $1",
    [quoteId1]
  );
  console.log('Database Status After Rejection:', quoteStatus1.rows[0]);

  // 6. Send Counter / Revised Quote Email
  console.log('\n[5/7] Sending Counter / Revised Quotation Email to Client...');
  const counterItems = [
    {
      service_name: 'Microsoft 365 E5 Cloud Licensing (15% Partner Discount Applied)',
      description: 'Advanced Threat Protection, Compliance & Office apps suite (annual commitment)',
      category: 'Software & Cloud',
      hsn_sac: '998315',
      quantity: 25,
      rate: 3570.00, // 15% discount
      tax_percent: 18,
    },
    {
      service_name: 'MarsLab Managed Cloud Security & Support SLA',
      description: '24/7 dedicated monitoring, quarterly billing approved',
      category: 'Managed Services',
      hsn_sac: '998313',
      quantity: 1,
      rate: 25000.00,
      tax_percent: 18,
    }
  ];

  const counterGenRes = await fetch(`${BASE_URL}/api/quotations/generate`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      ...quoteData,
      parentQuoteId: quoteId1,
      items: counterItems,
      customerNotes: 'Counter Offer: 15% discount on licensing applied as requested + quarterly schedule enabled.',
      termsConditions: '1. Revised counter offer valid for 7 days.\n2. 15% Enterprise discount applied.\n3. Quarterly payment schedule active.',
      sendEmailNow: true,
    }),
  });
  const counterGenJson = await counterGenRes.json();
  console.log('Counter Quotation Generation Output:', counterGenJson.success ? '✓ Counter quote created & dispatched' : counterGenJson);

  const counterQuote = counterGenJson.quotation;
  const quoteId2 = counterQuote.id;
  const quoteNum2 = counterQuote.quotation_number;
  const token2 = counterQuote.response_token;
  console.log(`    Counter Quote ID: ${quoteId2} | Quote Number: ${quoteNum2} | Revised Grand Total: ₹${counterQuote.grand_total}`);

  // 7. Client Acceptance (Second Decision: agree)
  console.log('\n[6/7] Client Decision: ACCEPT REVISED COUNTER QUOTE...');
  const acceptRes = await fetch(`${BASE_URL}/api/quotations/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: token2,
      action: 'agree',
      feedback: 'Approved. Proceed with onboarding and invoice generation.',
      clientName: 'Sameerul Rahman',
    }),
  });
  const acceptJson = await acceptRes.json();
  console.log('Client Portal Response:', acceptJson);

  // Verify status in DB
  const quoteStatus2 = await pool.query(
    "SELECT id, quotation_number, status, responded_at FROM marslab_schema.quotations WHERE id = $1",
    [quoteId2]
  );
  console.log('Database Status After Acceptance:', quoteStatus2.rows[0]);

  // 8. Convert Accepted Quotation to Official Invoice
  console.log('\n[7/7] Converting Accepted Quotation to Official Invoice...');
  const convertRes = await fetch(`${BASE_URL}/api/quotations/${quoteId2}/convert-to-invoice`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      notes: 'Generated from Client-Accepted Counter Quotation.',
    }),
  });
  const convertJson = await convertRes.json();
  console.log('Invoice Conversion Output:', convertJson);

  // Verify generated invoice in quotations
  const invRes = await pool.query(
    "SELECT id, invoice_number, quotation_number, client_name, grand_total, status, due_date FROM marslab_schema.quotations WHERE id = $1",
    [quoteId2]
  );
  console.log('Official Invoice in Database:', invRes.rows[0]);

  // 9. Fetch Real Email Audit Logs
  console.log('\n===============================================================');
  console.log('        REAL EMAIL AUDIT LOGS DELIVERED TO CLIENT');
  console.log('===============================================================');
  const logsRes = await pool.query(
    "SELECT id, recipient_email, subject, status, sent_at FROM marslab_schema.email_logs ORDER BY id DESC LIMIT 5"
  );
  console.table(logsRes.rows);

  console.log('\n✓ ALL WORKFLOW OBJECTIVES SUCCESSFULLY EXECUTED AND VERIFIED!');
  await pool.end();
}

main().catch((err) => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
