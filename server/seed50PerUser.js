import db, { initDb } from './db.js';

const CITIES = [
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Hyderabad', lat: 17.3850, lng: 78.4867 },
  { name: 'Mumbai', lat: 19.0760, lng: 72.8777 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
  { name: 'Coimbatore', lat: 11.0168, lng: 76.9558 },
  { name: 'Delhi NCR', lat: 28.6139, lng: 77.2090 },
  { name: 'Kochi', lat: 9.9312, lng: 76.2673 },
];

const COMPANIES = [
  { name: 'Agaram Technologies Pvt Ltd', domain: 'agaramtech.com', contact: 'Mukunth Venkatesan', city: 'Chennai' },
  { name: 'SuperOps Technologies Inc', domain: 'superops.ai', contact: 'Denis Vincent', city: 'Chennai' },
  { name: 'SCM Cube Technologies Pvt Ltd', domain: 'scmcube.in', contact: 'Mani Arumugam', city: 'Bengaluru' },
  { name: 'Talodyn Networks Private Limited', domain: 'talodyn.com', contact: 'Rajthilak G', city: 'Coimbatore' },
  { name: 'Winsar Infosoft Private Limited', domain: 'winsarinfo.com', contact: 'Ashok Ramakrishnan', city: 'Chennai' },
  { name: 'DNO Technologies Pvt Ltd', domain: 'dnotech.com', contact: 'Preetha Raj', city: 'Chennai' },
  { name: 'Spinebiz Services Private Limited', domain: 'spinebiz.com', contact: 'Santhosh VS', city: 'Mumbai' },
  { name: 'The IT Man Private Limited', domain: 'theitman.com', contact: 'Viswa Anand', city: 'Chennai' },
  { name: 'CloudScale Solutions India', domain: 'cloudscalesol.com', contact: 'Anand Parthasarathy', city: 'Bengaluru' },
  { name: 'NexaByte Labs India Pvt Ltd', domain: 'nexabytelabs.com', contact: 'Karthik Raja', city: 'Hyderabad' },
  { name: 'InfraCore Networks Pvt Ltd', domain: 'infracore.in', contact: 'Devanathan S', city: 'Chennai' },
  { name: 'Syntron Digital Systems', domain: 'syntrondigital.com', contact: 'Prakash Rao', city: 'Bengaluru' },
  { name: 'Zephyr Mobility Technologies', domain: 'zephyrmobility.io', contact: 'Naveen Chandran', city: 'Chennai' },
  { name: 'OmniCloud Analytics LLP', domain: 'omnicloud.in', contact: 'Siddharth Iyer', city: 'Pune' },
  { name: 'Vanguard Cyber Defense Systems', domain: 'vanguardcyber.com', contact: 'Harish Babu', city: 'Bengaluru' },
  { name: 'AppVantage Software Solutions', domain: 'appvantage.in', contact: 'Meenakshi Sundaram', city: 'Chennai' },
  { name: 'Trident Data Engineering Pvt Ltd', domain: 'tridentdata.io', contact: 'Venkat Raman', city: 'Hyderabad' },
  { name: 'PixelCraft Interactive Studio', domain: 'pixelcraft.co', contact: 'Divya Nair', city: 'Bengaluru' },
  { name: 'AlphaMatrix AI Labs India', domain: 'alphamatrix.ai', contact: 'Arunmozhi Varman', city: 'Chennai' },
  { name: 'CyberShield InfoTech Solutions', domain: 'cybershield.in', contact: 'Rohit Kulkarni', city: 'Pune' },
  { name: 'Aadit Auto Company Pvt Ltd', domain: 'aaditauto.com', contact: 'Vikram Doraisamy', city: 'Chennai' },
  { name: 'Sri Balaji Castings Pvt Ltd', domain: 'sbcmail.in', contact: 'Sathish Kumar M', city: 'Coimbatore' },
  { name: 'Swelect Energy Systems Limited', domain: 'swelectes.com', contact: 'Suresh Babu E', city: 'Chennai' },
  { name: 'Coral Reef Logistics India', domain: 'coralreefs.in', contact: 'Subramanian Swamy', city: 'Kochi' },
  { name: 'Harborline Shipping & Freight', domain: 'harborlineship.com', contact: 'Capt. Jude Fernando', city: 'Chennai' },
  { name: 'Sunrise Retail Group India', domain: 'sunriseretail.in', contact: 'Jayanthi Sridhar', city: 'Bengaluru' },
  { name: 'Silverline Pharmaceuticals Ltd', domain: 'silverlinepharma.com', contact: 'Dr. Aravind Swaminathan', city: 'Hyderabad' },
  { name: 'Apex Diagnostic Labs Chain', domain: 'apexdiagnostics.in', contact: 'Dr. Priya Varma', city: 'Chennai' },
  { name: 'MedVantage Hospitals Group', domain: 'medvantage.in', contact: 'Senthil Kumaran', city: 'Bengaluru' },
  { name: 'BrightPath Education Systems', domain: 'brightpathedu.in', contact: 'Prof. Sridharan K', city: 'Chennai' },
  { name: 'Paramount Financial Advisory', domain: 'paramountfin.in', contact: 'Rajesh Singhania', city: 'Mumbai' },
  { name: 'FinEdge Capital Markets LLP', domain: 'finedgecap.com', contact: 'Ananya Deshmukh', city: 'Mumbai' },
  { name: 'GreenLeaf Agro Industries', domain: 'greenleafagro.in', contact: 'Gopalakrishnan V', city: 'Coimbatore' },
  { name: 'BlueStar Marine Exports Ltd', domain: 'bluestarmarine.com', contact: 'Mathew Thomas', city: 'Kochi' },
  { name: 'Horizon Media & Entertainment', domain: 'horizonmedia.in', contact: 'Shreya Sengupta', city: 'Delhi NCR' },
  { name: 'Astraea Aerospace Technologies', domain: 'astraea-aero.io', contact: 'Dr. Bhaskar Murthy', city: 'Bengaluru' },
  { name: 'Kuber Logistics & Warehousing', domain: 'kuberlogistics.in', contact: 'Gurmeet Singh', city: 'Delhi NCR' },
  { name: 'Zenith Health Diagnostics', domain: 'zenithhealth.in', contact: 'Dr. Shalini Rao', city: 'Hyderabad' },
  { name: 'Kavitha Silks & Textiles Pvt Ltd', domain: 'kavithasilks.in', contact: 'Murugesan Chettiar', city: 'Chennai' },
  { name: 'Pioneer Heavy Electricals Ltd', domain: 'pioneerheavy.com', contact: 'Naresh Bansal', city: 'Pune' },
  { name: 'Quantum Leap Fintech Solutions', domain: 'quantumleapfin.io', contact: 'Varun Grover', city: 'Bengaluru' },
  { name: 'Velammal Infra Developers', domain: 'velammalinfra.in', contact: 'Ramesh Velappan', city: 'Chennai' },
  { name: 'Sterling BioSciences Pvt Ltd', domain: 'sterlingbio.com', contact: 'Dr. Neha Kapoor', city: 'Hyderabad' },
  { name: 'Falcon Express Couriers', domain: 'falconexpress.in', contact: 'Syed Musthafa', city: 'Chennai' },
  { name: 'Indo-Asian Steel & Forgings', domain: 'indoasiansteel.in', contact: 'Harpreet Ahluwalia', city: 'Delhi NCR' },
  { name: 'PrimeCare Multi-Speciality Clinics', domain: 'primecareclinic.in', contact: 'Dr. S. K. Narayanan', city: 'Chennai' },
  { name: 'Aakash Educational Publishers', domain: 'aakashpublish.in', contact: 'Sunil Aggarwal', city: 'Delhi NCR' },
  { name: 'Novateur Engineering Labs', domain: 'novateurlabs.com', contact: 'Aditya Birla K', city: 'Pune' },
  { name: 'RapidRoute Fleet Solutions', domain: 'rapidroute.in', contact: 'Deepak Chhabra', city: 'Mumbai' },
  { name: 'Kavery Water & Environment Ltd', domain: 'kaverywater.in', contact: 'Ganesan Thanikachalam', city: 'Chennai' },
];

// Product catalogs mapped to specific user categories
const USER_PROFILES = [
  {
    id: 2,
    fullName: 'Rohan Mehta',
    email: 'sales.demo1@marslab.work',
    departmentId: 1,
    categoryId: 27,
    service: 'MS365',
    catalog: [
      { product: 'MS365 Business Standard', vendor: 'Microsoft', unitBuy: 660, minQty: 25, maxQty: 300, baseMargin: 0.22, desc: 'Microsoft 365 Business Standard Annual Cloud License' },
      { product: 'MS365 E5 Enterprise Suite', vendor: 'Microsoft', unitBuy: 3200, minQty: 50, maxQty: 500, baseMargin: 0.25, desc: 'Microsoft 365 E5 Enterprise Security, Compliance & Analytics' },
      { product: 'Exchange Online Plan 1', vendor: 'Microsoft', unitBuy: 310, minQty: 40, maxQty: 450, baseMargin: 0.18, desc: 'Cloud Email & Calendar Hosting with 50GB Mailbox' },
      { product: 'Microsoft M365 License', vendor: 'Microsoft', unitBuy: 1100, minQty: 30, maxQty: 250, baseMargin: 0.24, desc: 'Microsoft 365 Apps for Enterprise with Copilot Ready' },
      { product: 'Microsoft Teams Enterprise Suite', vendor: 'Microsoft', unitBuy: 420, minQty: 50, maxQty: 600, baseMargin: 0.20, desc: 'Full Cloud Voice, Webinar, and HD Video Calling' },
      { product: 'Microsoft Defender for Endpoint', vendor: 'Microsoft', unitBuy: 280, minQty: 50, maxQty: 400, baseMargin: 0.28, desc: 'Enterprise Endpoint Detection and Automated Remediation' },
    ]
  },
  {
    id: 3,
    fullName: 'Priya Nair',
    email: 'sales.demo2@marslab.work',
    departmentId: 1,
    categoryId: 28,
    service: 'GWS',
    catalog: [
      { product: 'Google Workspace Business Starter', vendor: 'Google', unitBuy: 175, minQty: 30, maxQty: 500, baseMargin: 0.20, desc: 'Google Workspace Starter Edition 30GB Cloud Storage per user' },
      { product: 'Google Workspace Business Standard', vendor: 'Google', unitBuy: 780, minQty: 25, maxQty: 350, baseMargin: 0.24, desc: 'Google Workspace Standard with 2TB Shared Drive and Meet Recording' },
      { product: 'Google Workspace Business Plus', vendor: 'Google', unitBuy: 1550, minQty: 20, maxQty: 250, baseMargin: 0.26, desc: 'Google Workspace Plus with Vault eDiscovery and Enhanced Endpoint' },
      { product: 'Google Workspace Enterprise Standard', vendor: 'Google', unitBuy: 2400, minQty: 30, maxQty: 300, baseMargin: 0.28, desc: 'Unlimited Cloud Storage with S/MIME Encryption and DLP Policies' },
      { product: 'Google Cloud Identity Premium', vendor: 'Google', unitBuy: 480, minQty: 40, maxQty: 400, baseMargin: 0.22, desc: 'Enterprise Identity & Access Management with Zero-Trust Security' },
    ]
  },
  {
    id: 7,
    fullName: 'Ranjith Kumar',
    email: 'ranjithkumar.v@marslab.work',
    departmentId: 1,
    categoryId: 29,
    service: 'Storage',
    catalog: [
      { product: 'Acronis Cloud Backup 10TB', vendor: 'Acronis', unitBuy: 42000, minQty: 1, maxQty: 12, baseMargin: 0.26, desc: '10TB Hybrid Cloud Cyber Protect with Instant Disaster Recovery' },
      { product: 'Acronis Cyber Protect Cloud 5TB', vendor: 'Acronis', unitBuy: 24000, minQty: 1, maxQty: 20, baseMargin: 0.25, desc: '5TB Automated Endpoint and Server Ransomware Protection' },
      { product: 'Acronis Cloud Backup 25TB', vendor: 'Acronis', unitBuy: 95000, minQty: 1, maxQty: 8, baseMargin: 0.28, desc: '25TB Enterprise High-Throughput Archival and Cloud Repository' },
      { product: 'AWS S3 Enterprise Tier', vendor: 'AWS', unitBuy: 18500, minQty: 2, maxQty: 30, baseMargin: 0.20, desc: 'Amazon S3 Standard Tier Multi-Region Resilient Object Storage' },
      { product: 'Wasabi Hot Cloud Storage Tier', vendor: 'Wasabi', unitBuy: 12000, minQty: 2, maxQty: 35, baseMargin: 0.30, desc: 'Zero Egress Fees High-Performance Cloud Storage Service' },
      { product: 'Dell PowerScale SAN Enterprise', vendor: 'Dell', unitBuy: 145000, minQty: 1, maxQty: 4, baseMargin: 0.16, desc: 'Dedicated On-Premise Scalable NAS Storage Appliance Support' },
    ]
  },
  {
    id: 8,
    fullName: 'Sakthivel K',
    email: 'sakthivel.k@marslab.work',
    departmentId: 1,
    categoryId: 30,
    service: 'Firewall',
    catalog: [
      { product: 'Sophos XGS 2100 Enterprise Firewall', vendor: 'Sophos', unitBuy: 185000, minQty: 1, maxQty: 4, baseMargin: 0.24, desc: 'Dual-Engine Architecture Next-Gen Firewall with Deep Packet Inspection' },
      { product: 'Sophos Central Intercept X Advanced', vendor: 'Sophos', unitBuy: 1450, minQty: 30, maxQty: 400, baseMargin: 0.26, desc: 'AI-Powered Exploit Prevention and Endpoint Detection & Response' },
      { product: 'Sophos Firewall License', vendor: 'Sophos', unitBuy: 65000, minQty: 1, maxQty: 6, baseMargin: 0.22, desc: 'Xstream Protection Bundle 1-Year Comprehensive Security License' },
      { product: 'Fortinet FortiGate 60F UTM', vendor: 'Fortinet', unitBuy: 54000, minQty: 1, maxQty: 8, baseMargin: 0.25, desc: 'High-Performance Secure SD-WAN and IPS Threat Protection Appliance' },
      { product: 'Palo Alto PA-440 Appliance', vendor: 'Palo Alto', unitBuy: 220000, minQty: 1, maxQty: 3, baseMargin: 0.15, desc: 'Next-Generation Machine Learning Powered Core Firewall Appliance' },
      { product: 'SonicWall TZ470 Security Suite', vendor: 'SonicWall', unitBuy: 78000, minQty: 1, maxQty: 5, baseMargin: 0.28, desc: 'Advanced Total Secure Protection with Real-Time Deep Memory Inspection' },
    ]
  },
  {
    id: 12,
    fullName: 'ranjitjh',
    email: 'ranjith@gmail.com',
    departmentId: 14,
    categoryId: 50,
    service: 'testing',
    catalog: [
      { product: 'Cloud Testing Enterprise Suite', vendor: 'Rackbank', unitBuy: 45000, minQty: 1, maxQty: 10, baseMargin: 0.25, desc: 'Automated Continuous Testing Infrastructure and VM Environment' },
      { product: 'QA Automation Platform Pro', vendor: 'Zoho Corporation', unitBuy: 18500, minQty: 2, maxQty: 15, baseMargin: 0.28, desc: 'Cross-Browser Distributed Selenium and Appium Execution Farm' },
      { product: 'DevOps Load Testing Node', vendor: 'Seqrite', unitBuy: 28000, minQty: 1, maxQty: 8, baseMargin: 0.22, desc: 'Concurrent Virtual User Stress and Performance Analysis Cluster' },
      { product: 'Enterprise Security Audit Tool', vendor: 'Rackbank', unitBuy: 65000, minQty: 1, maxQty: 5, baseMargin: 0.30, desc: 'DAST/SAST Dynamic Vulnerability Scanning and Penetration Suite' },
      { product: 'Continuous Integration Cloud Runner', vendor: 'Independent', unitBuy: 32000, minQty: 1, maxQty: 10, baseMargin: 0.20, desc: 'High-Throughput Dedicated Docker Container Build and Test Runners' },
    ]
  },
];

const FOLLOWUP_REMARKS = [
  'Client requested updated quotation with multi-year discount. Sent via portal.',
  'Held technical review call with CIO. Client satisfied with uptime and support SLA.',
  'Procurement team asked for GST breakdown and credit terms. Response submitted.',
  'Budget approved by internal finance committee. Commercial PO awaited.',
  'Client evaluating competitive quotes. Followed up highlighting MarsLab dedicated support.',
  'Quotation revised with 5% volume rebate. Client confirmed sign-off for next week.',
  'Decision maker on annual leave; executive assistant confirmed review upon return.',
  'Service review completed successfully. Client acknowledged zero-downtime milestone.',
  'Renewal notice dispatched via registered email. IT Director acknowledged receipt.',
  'Discussed migration roadmap and license true-up. Additional seat requirements identified.'
];

const EXPIRY_REASONS = [
  'Client transitioned to global enterprise agreement negotiated by parent MNC',
  'Severe internal budget cuts and downsizing reduced departmental licensing needs',
  'Migrated workload to alternative vendor platform citing specific legacy integrations',
  'Business operations merged with sister concern; licenses consolidated centrally',
  'Commercial terms not aligned after client requested unsustainable discount',
  'Client company shut down regional office and terminated local operations',
];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function calculateEmailFlags(daysOffset) {
  return {
    day_30_sent: daysOffset <= 30 ? 'Yes' : 'No',
    day_20_sent: daysOffset <= 20 ? 'Yes' : 'No',
    day_15_sent: daysOffset <= 15 ? 'Yes' : 'No',
    day_10_sent: daysOffset <= 10 ? 'Yes' : 'No',
    day_5_sent:  daysOffset <= 5  ? 'Yes' : 'No',
    day_3_sent:  daysOffset <= 3  ? 'Yes' : 'No',
    day_0_sent:  daysOffset <= 0  ? 'Yes' : 'No',
    sales_15_sent: daysOffset <= 15 ? 'Yes' : 'No',
    sales_5_sent:  daysOffset <= 5  ? 'Yes' : 'No',
    sales_3_sent:  daysOffset <= 3  ? 'Yes' : 'No',
  };
}

/**
 * Builds 50 structured plans per user (250 total)
 * Distribution:
 * - 6 Expired (Offsets -65 to -4 days, status: 'Expired', renewalConfirmation: 'cancelled'/'lost'/'pending')
 * - 8 High Risk / Due Soon (Offsets +1 to +14 days, status: 'Pending Renewal', <=15 days to trigger CEO High Risk)
 * - 8 Medium Risk (Offsets +16 to +45 days, status: 'Pending Renewal', 16-45 days to trigger CEO Medium Risk)
 * - 18 Active Future (Offsets +50 to +320 days, status: 'Active', renewalConfirmation: 'renewed')
 * - 10 Renewed (Offsets -30 to +20 days, status: 'Renewed', paymentStatus: 'Yes')
 */
function generate50Plans() {
  const plans = [];

  // 1. 6 Expired
  plans.push({ daysOffset: -65, status: 'Expired', renewalConfirmation: 'cancelled', expiryReason: EXPIRY_REASONS[0], invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: -48, status: 'Expired', renewalConfirmation: 'lost', expiryReason: EXPIRY_REASONS[1], invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: true, isLowMargin: false });
  plans.push({ daysOffset: -32, status: 'Expired', renewalConfirmation: 'cancelled', expiryReason: EXPIRY_REASONS[2], invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: true });
  plans.push({ daysOffset: -20, status: 'Expired', renewalConfirmation: 'lost', expiryReason: EXPIRY_REASONS[3], invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: -11, status: 'Expired', renewalConfirmation: 'pending', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: -4,  status: 'Expired', renewalConfirmation: 'pending', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: true, isLowMargin: false });

  // 2. 8 High Risk / Due Soon (1 to 14 days)
  plans.push({ daysOffset: 1,  status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: true, isLowMargin: false });
  plans.push({ daysOffset: 3,  status: 'Pending Renewal', renewalConfirmation: 'awaiting_client_approval', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 5,  status: 'Pending Renewal', renewalConfirmation: 'reminder_sent', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: false, isLowMargin: true });
  plans.push({ daysOffset: 7,  status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 9,  status: 'Pending Renewal', renewalConfirmation: 'pending', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: true, isLowMargin: false });
  plans.push({ daysOffset: 11, status: 'Pending Renewal', renewalConfirmation: 'awaiting_client_approval', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 13, status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 14, status: 'Pending Renewal', renewalConfirmation: 'reminder_sent', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: true, isLowMargin: false });

  // 3. 8 Medium Risk (16 to 45 days)
  plans.push({ daysOffset: 17, status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 20, status: 'Pending Renewal', renewalConfirmation: 'awaiting_client_approval', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 24, status: 'Pending Renewal', renewalConfirmation: 'reminder_sent', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 28, status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: true, isLowMargin: false });
  plans.push({ daysOffset: 32, status: 'Pending Renewal', renewalConfirmation: 'pending', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 36, status: 'Pending Renewal', renewalConfirmation: 'quote_sent', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: true });
  plans.push({ daysOffset: 40, status: 'Pending Renewal', renewalConfirmation: 'awaiting_client_approval', expiryReason: null, invoiceStatus: 'Sent', paymentStatus: 'No', isHighValue: false, isLowMargin: false });
  plans.push({ daysOffset: 44, status: 'Pending Renewal', renewalConfirmation: 'reminder_sent', expiryReason: null, invoiceStatus: 'Not', paymentStatus: 'No', isHighValue: true, isLowMargin: false });

  // 4. 18 Active Future (50 to 320 days)
  const futureOffsets = [52, 60, 72, 85, 95, 110, 125, 140, 155, 170, 185, 200, 220, 240, 260, 280, 300, 320];
  futureOffsets.forEach((offset, idx) => {
    plans.push({
      daysOffset: offset,
      status: 'Active',
      renewalConfirmation: 'renewed',
      expiryReason: null,
      invoiceStatus: idx % 2 === 0 ? 'Sent' : 'Not',
      paymentStatus: 'No',
      isHighValue: idx % 4 === 0,
      isLowMargin: idx === 3,
    });
  });

  // 5. 10 Renewed (offsets -35 to +15 days)
  const renewedOffsets = [-35, -25, -18, -12, -7, -2, 2, 6, 10, 15];
  renewedOffsets.forEach((offset, idx) => {
    plans.push({
      daysOffset: offset,
      status: 'Renewed',
      renewalConfirmation: 'renewed',
      expiryReason: null,
      invoiceStatus: 'Sent',
      paymentStatus: 'Yes',
      isHighValue: idx === 1 || idx === 6,
      isLowMargin: false,
    });
  });

  return plans;
}

export async function seed50PerUser() {
  await initDb();
  console.log('🚀 Seeding exactly 50 sample records per sales user (5 users = 250 total)...');

  const client = await db.connect();
  let totalInserted = 0;
  const userBreakdown = {};

  try {
    await client.query('BEGIN');

    // Get starting unique id counter
    const { rows: maxRow } = await client.query('SELECT COALESCE(MAX(id), 0) as max_id FROM renewals');
    let seqCounter = parseInt(maxRow[0].max_id, 10) + 1;

    let companyIdx = 0;

    for (const u of USER_PROFILES) {
      console.log(`\n📦 Processing User: ${u.fullName} (ID: ${u.id}, Dept: ${u.departmentId}, Cat: ${u.categoryId} - ${u.service})...`);
      const plans = generate50Plans();
      userBreakdown[u.fullName] = { total: 0, expired: 0, pending: 0, active: 0, renewed: 0, revenue: 0, profit: 0 };

      const userRenewals = [];

      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i];
        const unique_id = `RMT-${String(seqCounter).padStart(5, '0')}`;
        seqCounter++;

        const company = COMPANIES[companyIdx % COMPANIES.length];
        companyIdx++;

        const catalogItem = u.catalog[i % u.catalog.length];
        const city = CITIES.find(c => c.name === company.city) || CITIES[i % CITIES.length];

        const client_lat = +(city.lat + (Math.random() - 0.5) * 0.04).toFixed(6);
        const client_lng = +(city.lng + (Math.random() - 0.5) * 0.04).toFixed(6);
        const renewal_date = addDays(plan.daysOffset);
        const flags = calculateEmailFlags(plan.daysOffset);

        // Calculate realistic quantities, values & margins
        let quantity;
        if (plan.isHighValue) {
          quantity = Math.max(catalogItem.maxQty, Math.round(catalogItem.maxQty * 1.5));
        } else {
          quantity = randInt(catalogItem.minQty, catalogItem.maxQty);
        }

        const purchase_cost = catalogItem.unitBuy;
        let margin;
        if (plan.isLowMargin) {
          margin = 0.08 + (i % 4) * 0.015; // 8% to 12.5% (triggers CEO low margin attention)
        } else if (plan.isHighValue) {
          margin = 0.28 + (i % 5) * 0.02; // 28% to 36%
        } else {
          margin = catalogItem.baseMargin + (i % 6) * 0.015; // 18% to 30%
        }

        const sales_cost = +(purchase_cost * (1 + margin)).toFixed(2);
        const total_purchase = +(purchase_cost * quantity).toFixed(2);
        const total_sales = +(sales_cost * quantity).toFixed(2);
        const value = total_sales;
        const profit = +(total_sales - total_purchase).toFixed(2);

        const invoiceNum = plan.invoiceStatus === 'Sent' ? `INV-2026-${String(10000 + seqCounter).padStart(5, '0')}` : null;
        const invoiceDate = plan.invoiceStatus === 'Sent' ? addDays(plan.daysOffset - randInt(5, 14)) : null;
        const paymentDate = plan.paymentStatus === 'Yes' ? addDays(plan.daysOffset - randInt(1, 7)) : null;

        const followUpStatus = plan.status === 'Renewed' ? 'Completed' : (
          plan.status === 'Expired' ? 'Lost / Expired' : pick([
            'Follow-up Scheduled', 'Quote Under Negotiation', 'PO Awaited', 'Client Agreed - Processing', 'Contacted Decision Maker'
          ])
        );

        const followUpRemarks = plan.status === 'Renewed' ? 'Renewal completed and full payment received.' : (
          plan.status === 'Expired' ? (plan.expiryReason || 'Contract reached expiry without client confirmation.') : pick(FOLLOWUP_REMARKS)
        );

        const quoteNum = `QT-2026-${String(10000 + seqCounter).padStart(5, '0')}`;

        const insertQuery = `
          INSERT INTO renewals (
            unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email,
            contact_number, reference_id, status, locked, follow_up_status, follow_up_remarks,
            day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent,
            sales_15_sent, sales_5_sent, sales_3_sent,
            renewal_confirmation, edit_status, edit_reason, expiry_reason,
            invoice_status, invoice_number, invoice_value, invoice_sent_date,
            plan_period, plan_duration, product, description, quantity,
            purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
            vendor, entity, created_by, is_deleted,
            payment_status, payment_amount, payment_received_date,
            client_latitude, client_longitude, invoice_type, payment_state, quotation_number,
            department_id, category_id
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
            $15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
            $25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,
            $38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48,$49,$50,$51,$52,$53,$54,$55,$56
          ) RETURNING id
        `;

        const values = [
          unique_id,
          company.name,
          u.service,
          renewal_date,
          value,
          u.fullName,
          `finance@${company.domain}`,
          u.email,
          `+91 ${randInt(97000, 99999)} ${randInt(10000, 99999)}`,
          `REF-${seqCounter}`,
          plan.status,
          1,
          followUpStatus,
          followUpRemarks,
          flags.day_30_sent,
          flags.day_20_sent,
          flags.day_15_sent,
          flags.day_10_sent,
          flags.day_5_sent,
          flags.day_3_sent,
          flags.day_0_sent,
          flags.sales_15_sent,
          flags.sales_5_sent,
          flags.sales_3_sent,
          plan.renewalConfirmation,
          null,
          null,
          plan.expiryReason,
          plan.invoiceStatus,
          invoiceNum,
          invoiceNum ? value : null,
          invoiceDate,
          'yearly_plan',
          1,
          catalogItem.product,
          `${catalogItem.desc} for ${company.name}`,
          quantity,
          purchase_cost,
          total_purchase,
          sales_cost,
          total_sales,
          profit,
          catalogItem.vendor,
          'MarsLab Technologies',
          u.id,
          false,
          plan.paymentStatus,
          plan.paymentStatus === 'Yes' ? value : null,
          paymentDate,
          client_lat,
          client_lng,
          'Invoice',
          plan.paymentStatus === 'Yes' ? 'paid' : (plan.invoiceStatus === 'Sent' ? 'unpaid' : 'unknown'),
          quoteNum,
          u.departmentId,
          u.categoryId,
        ];

        const { rows: inserted } = await client.query(insertQuery, values);
        const newId = inserted[0].id;
        userRenewals.push({ id: newId, unique_id, company, plan, value, profit, renewal_date, client_lat, client_lng });

        // Update breakdown metrics
        userBreakdown[u.fullName].total++;
        if (plan.status === 'Expired') userBreakdown[u.fullName].expired++;
        else if (plan.status === 'Pending Renewal') userBreakdown[u.fullName].pending++;
        else if (plan.status === 'Active') userBreakdown[u.fullName].active++;
        else if (plan.status === 'Renewed') userBreakdown[u.fullName].renewed++;
        userBreakdown[u.fullName].revenue += value;
        userBreakdown[u.fullName].profit += profit;

        // 1. Audit history entry for ~40% of records
        if (i % 3 === 0) {
          await client.query(`
            INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by, performed_at)
            VALUES ($1, $2, $3, $4, $5, NOW() - INTERVAL '${randInt(1, 30)} days')
          `, [
            newId,
            plan.status === 'Renewed' ? 'Renewal confirmed & invoice generated' : (
              plan.status === 'Expired' ? 'Marked expired after review' : 'Updated quotation & follow-up note'
            ),
            JSON.stringify({ status: 'Active', value: value * 0.92 }),
            JSON.stringify({ status: plan.status, value, remarks: followUpRemarks }),
            u.id
          ]);
        }

        // 2. Email log entry for records where reminders sent
        if (flags.day_30_sent === 'Yes') {
          await client.query(`
            INSERT INTO email_logs (renewal_id, recipient_email, recipient_type, email_type, subject, status, sent_at, client_name, service)
            VALUES ($1, $2, 'client', 'day_30_reminder', $3, 'sent', NOW() - INTERVAL '${randInt(1, 15)} days', $4, $5)
          `, [
            newId,
            `finance@${company.domain}`,
            `MarsLab Renewal Reminder: ${catalogItem.product} (${unique_id})`,
            company.name,
            u.service
          ]);
        }

        // 3. User notifications for high-risk / expired records
        if (['Pending Renewal', 'Expired'].includes(plan.status) && i < 12) {
          await client.query(`
            INSERT INTO notifications (user_id, role, title, message, type, read, link, created_at)
            VALUES ($1, 'sales', $2, $3, $4, 0, $5, NOW() - INTERVAL '${randInt(1, 8)} hours')
          `, [
            u.id,
            plan.status === 'Expired' ? 'Contract Expired' : 'Renewal Due Attention',
            `${company.name} contract for ${catalogItem.product} (${unique_id}) requires action.`,
            plan.status === 'Expired' ? 'error' : 'warning',
            `/renewals?search=${encodeURIComponent(company.name)}`
          ]);
        }
      }

      // 4. Seed 4 Field Visits for this user
      for (let vIdx = 0; vIdx < 4; vIdx++) {
        const ren = userRenewals[vIdx * 10];
        const vStatus = vIdx === 0 ? 'completed' : (vIdx === 1 ? 'checked_in' : (vIdx === 2 ? 'active' : 'cancelled'));
        const startLat = ren.client_lat + (Math.random() - 0.5) * 0.01;
        const startLng = ren.client_lng + (Math.random() - 0.5) * 0.01;
        const reached = ['completed', 'checked_in'].includes(vStatus);
        const arrivalLat = reached ? ren.client_lat : null;
        const arrivalLng = reached ? ren.client_lng : null;
        const arrivalDist = reached ? 45.5 : null;
        const checkOut = vStatus === 'completed';

        await client.query(`
          INSERT INTO visits (
            renewal_id, cst_id, status, start_time, arrival_time, check_in_time, check_out_time,
            start_latitude, start_longitude, client_reached, arrival_latitude, arrival_longitude,
            arrival_distance_meters, notes, created_at, updated_at
          ) VALUES (
            $1, $2, $3,
            NOW() - INTERVAL '${vIdx * 2 + 1} days',
            NOW() - INTERVAL '${vIdx * 2 + 1} days' + INTERVAL '35 minutes',
            NOW() - INTERVAL '${vIdx * 2 + 1} days' + INTERVAL '40 minutes',
            ${checkOut ? `NOW() - INTERVAL '${vIdx * 2 + 1} days' + INTERVAL '95 minutes'` : 'NULL'},
            $4, $5, $6, $7, $8, $9, $10,
            NOW() - INTERVAL '${vIdx * 2 + 1} days',
            NOW()
          )
        `, [
          ren.id,
          u.id,
          vStatus,
          startLat,
          startLng,
          reached,
          arrivalLat,
          arrivalLng,
          arrivalDist,
          `Executive client renewal review with ${ren.company.contact}. Discussed SLA, license utilization and 2026 expansion.`
        ]);
      }

      totalInserted += plans.length;
    }

    await client.query('COMMIT');
    console.log(`\n🎉 ALL 250 RECORDS COMMITTED SUCCESSFULLY! (5 sales users x 50 records)`);
    return { totalInserted, userBreakdown };
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Transaction rolled back due to error:', err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed50PerUser.js')) {
  seed50PerUser()
    .then(({ totalInserted, userBreakdown }) => {
      console.log('\n================ SEEDING BREAKDOWN ================');
      console.log(`Total Renewals Inserted: ${totalInserted}`);
      for (const [user, data] of Object.entries(userBreakdown)) {
        console.log(`\n👤 User: ${user}`);
        console.log(`   - Total Records: ${data.total}`);
        console.log(`   - Expired: ${data.expired}`);
        console.log(`   - Pending Renewal: ${data.pending}`);
        console.log(`   - Active Contracts: ${data.active}`);
        console.log(`   - Renewed: ${data.renewed}`);
        console.log(`   - Total Revenue: ₹${Math.round(data.revenue).toLocaleString('en-IN')}`);
        console.log(`   - Total Profit:  ₹${Math.round(data.profit).toLocaleString('en-IN')}`);
        console.log(`   - Margin: ${Math.round((data.profit / data.revenue) * 100)}%`);
      }
      process.exit(0);
    })
    .catch(err => {
      console.error('Fatal error during seeding:', err);
      process.exit(1);
    });
}
