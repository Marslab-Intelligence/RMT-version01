import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { sendEmail } from '../services/emailService.js';
import { generateQuotationEmailHtml } from '../services/quotationEmailTemplate.js';
import { getNextRenewalId } from '../utils/idGenerator.js';
import { assertWithinPlan } from '../services/planService.js';
import { autoBuildQuotation } from '../services/autoQuoteBuilder.js';

const router = express.Router();

// Helper to sanitize text
const clean = (val) => (val === null || val === undefined ? '' : String(val).trim());

// Helper for Indian Fiscal Year Code (e.g. "26-27" for FY 2026-2027)
function getFiscalYearCode(d = new Date()) {
  const month = d.getMonth() + 1;
  const year = d.getFullYear() % 100;
  if (month >= 4) {
    const nextYear = (year + 1) % 100;
    return `${String(year).padStart(2, '0')}-${String(nextYear).padStart(2, '0')}`;
  } else {
    const prevYear = (year - 1 + 100) % 100;
    return `${String(prevYear).padStart(2, '0')}-${String(year).padStart(2, '0')}`;
  }
}

// ============================================================
// 0. GET /api/quotations/next-number
// Returns next auto-incremented quote number in Zoho Books format: QT/26-27/0007
// ============================================================
router.get('/next-number', authenticateToken, async (req, res) => {
  try {
    const fy = getFiscalYearCode();
    const { rows } = await db.query('SELECT GREATEST(COUNT(*), COALESCE(MAX(id), 0)) as max_cnt FROM quotations');
    const seq = parseInt(rows[0]?.max_cnt || 0, 10) + 1;
    const nextNumber = `QT/${fy}/${String(seq).padStart(4, '0')}`;
    res.json({
      nextNumber,
      branch: 'Head Office',
      sourceOfSupply: 'Tamil Nadu',
      quoteDate: new Date().toISOString().split('T')[0],
      expiryDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    });
  } catch (err) {
    console.error('Error generating next quote number:', err);
    res.status(500).json({ error: 'Failed to generate quote number' });
  }
});

// ============================================================
// 0b. POST /api/quotations/auto-draft/:renewalId
// Automatically drafts a quotation based on renewal intelligence
// ============================================================
router.post('/auto-draft/:renewalId', authenticateToken, async (req, res) => {
  try {
    const { quote, renewal } = await autoBuildQuotation(
      { renewalId: req.params.renewalId, saveToDb: true },
      req.user
    );
    const { broadcastEvent } = await import('../services/realtime.js').catch(() => ({ broadcastEvent: () => {} }));
    broadcastEvent('renewals_updated', null);
    broadcastEvent('quotations_updated', null);
    res.json({ success: true, quote, renewal, message: `Quotation ${quote.quotation_number} generated successfully as Draft.` });
  } catch (err) {
    console.error('Error auto-drafting quotation:', err);
    res.status(500).json({ error: err.message || 'Failed to auto-draft quotation' });
  }
});

// ============================================================
// 1b. GET /api/quotations/catalog-services
// Returns all product pricing catalog items and renewal services
// for searchable autocomplete with auto-fill attributes
// ============================================================
router.get('/catalog-services', authenticateToken, async (req, res) => {
  try {
    // 1. Fetch from product_pricing
    const pricingRes = await db.query(`
      SELECT 
        id, 
        vendor, 
        product_name, 
        service_category, 
        list_price, 
        erp_price, 
        purchase_cost, 
        sales_cost, 
        description 
      FROM product_pricing
      ORDER BY vendor ASC, product_name ASC
    `);

    // 2. Fetch distinct services from renewals
    const renewalRes = await db.query(`
      SELECT DISTINCT ON (LOWER(TRIM(service)))
        id,
        vendor,
        service,
        product,
        value,
        sales_cost,
        description
      FROM renewals
      WHERE service IS NOT NULL AND TRIM(service) != ''
        AND (is_deleted IS NULL OR is_deleted = FALSE)
      ORDER BY LOWER(TRIM(service)), id DESC
    `);

    const normalizeCategory = (cat, name = '') => {
      const lower = `${cat || ''} ${name || ''}`.toLowerCase();
      if (lower.includes('cloud') || lower.includes('aws') || lower.includes('azure') || lower.includes('hosting')) {
        return 'Cloud Infrastructure';
      }
      if (lower.includes('sla') || lower.includes('managed') || lower.includes('support') || lower.includes('maintenance')) {
        return 'Managed Service / SLA';
      }
      if (lower.includes('security') || lower.includes('sophos') || lower.includes('sentinel') || lower.includes('firewall') || lower.includes('antivirus') || lower.includes('xdr')) {
        return 'Cybersecurity';
      }
      if (lower.includes('hardware') || lower.includes('laptop') || lower.includes('server') || lower.includes('router') || lower.includes('switch')) {
        return 'Hardware';
      }
      if (lower.includes('consulting') || lower.includes('professional') || lower.includes('implementation') || lower.includes('migration')) {
        return 'Professional Services';
      }
      return 'Software';
    };

    const getHsnSac = (category) => {
      switch (category) {
        case 'Cloud Infrastructure': return '998315';
        case 'Managed Service / SLA': return '998313';
        case 'Cybersecurity': return '998315';
        case 'Hardware': return '847130';
        case 'Professional Services': return '998311';
        default: return '998315';
      }
    };

    const serviceMap = new Map();

    for (const p of pricingRes.rows) {
      const pName = (p.product_name || '').trim();
      if (!pName) continue;
      const key = `${p.vendor ? p.vendor + ' ' : ''}${pName}`.toLowerCase();
      const displayName = p.vendor && !pName.toLowerCase().includes(p.vendor.toLowerCase())
        ? `${p.vendor} - ${pName}`
        : pName;
      const category = normalizeCategory(p.service_category, pName);
      const rate = parseFloat(p.list_price) || parseFloat(p.sales_cost) || parseFloat(p.erp_price) || 0;

      serviceMap.set(key, {
        id: `prod_${p.id}`,
        name: displayName,
        rawName: pName,
        vendor: p.vendor || '',
        category,
        hsnSac: getHsnSac(category),
        unitRate: rate,
        taxPercent: 18,
        description: p.description || `${displayName} subscription and licensing coverage with dedicated SLA.`,
        source: 'product_catalog'
      });
    }

    for (const r of renewalRes.rows) {
      const rName = (r.service || '').trim();
      if (!rName) continue;
      const key = rName.toLowerCase();
      if (!serviceMap.has(key)) {
        const category = normalizeCategory(r.product, rName);
        const rate = parseFloat(r.sales_cost) || parseFloat(r.value) || 0;
        serviceMap.set(key, {
          id: `ren_${r.id}`,
          name: rName,
          rawName: rName,
          vendor: r.vendor || '',
          category,
          hsnSac: getHsnSac(category),
          unitRate: rate,
          taxPercent: 18,
          description: r.description || `${rName} ongoing managed cloud & license service plan.`,
          source: 'renewals'
        });
      }
    }

    // Standard enterprise presets
    const presets = [
      { name: 'Microsoft 365 Business Premium', vendor: 'Microsoft', category: 'Software', hsnSac: '998315', unitRate: 1850, description: 'Cloud Productivity, Advanced Security & Device Management suite with Teams, Exchange & Defender.', taxPercent: 18 },
      { name: 'Microsoft 365 Business Standard', vendor: 'Microsoft', category: 'Software', hsnSac: '998315', unitRate: 980, description: 'Fully installed Office desktop apps, business email & cloud storage.', taxPercent: 18 },
      { name: 'Microsoft 365 Business Basic', vendor: 'Microsoft', category: 'Software', hsnSac: '998315', unitRate: 180, description: 'Web and mobile apps for Word, Excel, PowerPoint, with 1 TB OneDrive & Exchange.', taxPercent: 18 },
      { name: 'AWS Cloud Infrastructure Hosting', vendor: 'Amazon Web Services', category: 'Cloud Infrastructure', hsnSac: '998315', unitRate: 15000, description: 'Enterprise AWS compute instances, VPC architecture, automated snapshot backups & 99.99% SLA.', taxPercent: 18 },
      { name: 'Google Workspace Business Starter', vendor: 'Google', category: 'Software', hsnSac: '998315', unitRate: 175, description: 'Custom business email, 30 GB pooled storage per user, 100-participant video meetings.', taxPercent: 18 },
      { name: 'Google Workspace Business Standard', vendor: 'Google', category: 'Software', hsnSac: '998315', unitRate: 840, description: 'Business email, 2 TB pooled storage, 150-participant video meetings with recording.', taxPercent: 18 },
      { name: 'Sophos Intercept X Advanced with XDR', vendor: 'Sophos', category: 'Cybersecurity', hsnSac: '998315', unitRate: 2450, description: 'Next-gen endpoint protection, anti-ransomware CryptoGuard & cross-product threat investigation.', taxPercent: 18 },
      { name: 'SentinelOne Singularity Complete', vendor: 'SentinelOne', category: 'Cybersecurity', hsnSac: '998315', unitRate: 2850, description: 'Autonomous AI-powered EDR with automated 1-click remediation and rollback.', taxPercent: 18 },
      { name: 'Veeam Backup & Replication Enterprise', vendor: 'Veeam', category: 'Software', hsnSac: '998315', unitRate: 4200, description: 'Comprehensive backup, recovery and data security across cloud, virtual and physical workloads.', taxPercent: 18 },
      { name: 'Fortinet FortiGate UTM Annual License', vendor: 'Fortinet', category: 'Cybersecurity', hsnSac: '998315', unitRate: 18500, description: 'Unified Threat Management subscription including IPS, Antivirus, Web Filtering & FortiCare 24/7.', taxPercent: 18 },
      { name: 'Enterprise Managed IT SLA Support', vendor: 'Internal MSP', category: 'Managed Service / SLA', hsnSac: '998313', unitRate: 8500, description: 'Comprehensive 24/7/365 infrastructure monitoring, proactive patch management, and priority ticketing.', taxPercent: 18 }
    ];

    for (const preset of presets) {
      const key = preset.name.toLowerCase();
      if (!serviceMap.has(key)) {
        serviceMap.set(key, {
          id: `preset_${key.replace(/[^a-z0-9]/g, '_')}`,
          ...preset,
          rawName: preset.name,
          source: 'standard_catalog'
        });
      }
    }

    const catalogList = Array.from(serviceMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    res.json(catalogList);
  } catch (err) {
    console.error('Error fetching catalog services:', err);
    res.status(500).json({ error: 'Failed to fetch catalog services' });
  }
});
// 1. GET /api/quotations/clients
// Returns distinct clients with total services & nearest renewal date
// Includes both existing active renewal clients and new prospect clients!
// Urgently expiring clients (going to end soon) come on top!
// ============================================================
router.get('/clients', authenticateToken, async (req, res) => {
  try {
    const query = `
      WITH active_clients AS (
        SELECT 
          r.client_name,
          COALESCE(MAX(r.client_email), '') as client_email,
          COALESCE(MAX(r.sales_email), '') as sales_email,
          COUNT(r.id)::int as total_services,
          MIN(r.renewal_date) as nearest_renewal_date,
          SUM(COALESCE(r.value, 0))::numeric(15,2) as total_portfolio_value,
          STRING_AGG(DISTINCT r.service, ', ') as services_list,
          COUNT(DISTINCT q.id)::int as previous_quotes_count,
          MAX(q.quotation_number) as latest_quote_number,
          MAX(q.status) as latest_quote_status,
          false as is_prospect
        FROM renewals r
        LEFT JOIN quotations q ON LOWER(q.client_name) = LOWER(r.client_name)
        WHERE (r.is_deleted IS NULL OR r.is_deleted = FALSE)
          AND r.client_name IS NOT NULL AND r.client_name != ''
        GROUP BY r.client_name
      ),
      prospect_clients AS (
        SELECT 
          q.client_name,
          COALESCE(MAX(q.client_email), '') as client_email,
          COALESCE(MAX(q.sales_email), '') as sales_email,
          0 as total_services,
          NULL::date as nearest_renewal_date,
          SUM(COALESCE(q.grand_total, 0))::numeric(15,2) as total_portfolio_value,
          'Prospect Quotation Proposed' as services_list,
          COUNT(DISTINCT q.id)::int as previous_quotes_count,
          MAX(q.quotation_number) as latest_quote_number,
          MAX(q.status) as latest_quote_status,
          true as is_prospect
        FROM quotations q
        WHERE NOT EXISTS (
          SELECT 1 FROM renewals r 
          WHERE LOWER(r.client_name) = LOWER(q.client_name)
            AND (r.is_deleted IS NULL OR r.is_deleted = FALSE)
        )
        AND q.client_name IS NOT NULL AND q.client_name != ''
        GROUP BY q.client_name
      )
      SELECT * FROM (
        SELECT * FROM active_clients
        UNION ALL
        SELECT * FROM prospect_clients
      ) combined_clients
      ORDER BY 
        is_prospect ASC,
        nearest_renewal_date ASC NULLS LAST,
        client_name ASC
    `;

    const { rows } = await db.query(query);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enriched = rows.map(c => {
      let daysLeft = null;
      if (c.nearest_renewal_date) {
        const renDate = new Date(c.nearest_renewal_date);
        renDate.setHours(0, 0, 0, 0);
        daysLeft = Math.ceil((renDate - today) / (1000 * 60 * 60 * 24));
      }
      return {
        ...c,
        days_left: daysLeft,
        is_ending_soon: daysLeft !== null && daysLeft <= 30 && daysLeft >= 0,
        is_expired: daysLeft !== null && daysLeft < 0
      };
    });

    res.json({ clients: enriched });
  } catch (err) {
    console.error('Error fetching quotation clients:', err);
    res.status(500).json({ error: 'Failed to fetch quotation client list.' });
  }
});

// ============================================================
// 1.1 POST /api/quotations/clients
// Create a new client profile with contact details, address & GSTIN
// ============================================================
router.post('/clients', authenticateToken, async (req, res) => {
  try {
    const {
      client_name,
      client_email,
      contact_number,
      contact_person,
      client_address,
      client_gstin,
    } = req.body;

    if (!client_name || !client_name.trim()) {
      return res.status(400).json({ error: 'Client name is required.' });
    }

    const trimmedName = client_name.trim();
    const trimmedEmail = (client_email || '').trim();
    const trimmedContact = (contact_number || '').trim();
    const trimmedAddress = (client_address || req.body.billing_address || '').trim();
    const trimmedPerson = (contact_person || '').trim();
    const trimmedGstin = (client_gstin || '').trim();

    // Check if client exists
    const { rows: existing } = await db.query(
      `SELECT client_name, client_email, contact_number, client_address FROM renewals
       WHERE LOWER(client_name) = LOWER($1) AND (is_deleted IS NULL OR is_deleted = FALSE)
       LIMIT 1`,
      [trimmedName]
    );

    if (existing.length === 0) {
      await db.query(
        `INSERT INTO renewals (
          client_name, client_email, contact_number, contact_person, client_address,
          service, renewal_date, value, status, sales_email, created_by, is_deleted
        ) VALUES (
          $1, $2, $3, $4, $5,
          'Account Setup', CURRENT_DATE + INTERVAL '30 days', 0, 'draft', $6, $7, FALSE
        )`,
        [
          trimmedName,
          trimmedEmail,
          trimmedContact,
          trimmedPerson,
          trimmedAddress,
          req.user.email || '',
          req.user.id || null
        ]
      );
    }

    res.json({
      success: true,
      client: {
        client_name: trimmedName,
        client_email: trimmedEmail,
        contact_number: trimmedContact,
        billing_address: trimmedAddress,
        client_address: trimmedAddress,
        client_gstin: trimmedGstin,
        contact_person: trimmedPerson,
        is_prospect: true,
        total_services: 0
      }
    });
  } catch (err) {
    console.error('Error creating quotation client:', err);
    res.status(500).json({ error: 'Failed to create new client.' });
  }
});

// ============================================================
// 2. GET /api/quotations/client-services/:clientName
// Returns all services belonging to a selected client + previous quote history
// ============================================================
router.get('/client-services/:clientName', authenticateToken, async (req, res) => {
  try {
    const { clientName } = req.params;
    const decodedName = decodeURIComponent(clientName).trim();

    // 1. Fetch all renewals / services for this client
    const servicesQuery = `
      SELECT 
        id, unique_id, client_name, service, product, renewal_date, 
        value, quantity, purchase_cost, total_purchase_cost,
        sales_cost, total_sales_cost, profit, vendor, status,
        renewal_confirmation, quotation_number, client_email, sales_email,
        plan_period, plan_duration, description
      FROM renewals
      WHERE LOWER(client_name) = LOWER($1)
        AND (is_deleted IS NULL OR is_deleted = FALSE)
      ORDER BY 
        CASE WHEN renewal_date IS NULL THEN 1 ELSE 0 END ASC,
        renewal_date ASC
    `;
    const { rows: services } = await db.query(servicesQuery, [decodedName]);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enrichedServices = services.map(s => {
      let daysLeft = null;
      if (s.renewal_date) {
        const renDate = new Date(s.renewal_date);
        renDate.setHours(0, 0, 0, 0);
        daysLeft = Math.ceil((renDate - today) / (1000 * 60 * 60 * 24));
      }
      return {
        ...s,
        days_left: daysLeft,
        value: parseFloat(s.value || 0),
        purchase_cost: parseFloat(s.purchase_cost || 0),
        sales_cost: parseFloat(s.sales_cost || 0),
      };
    });

    // 2. Fetch existing quotations for this client
    const quotesQuery = `
      SELECT 
        id, quotation_number, client_name, client_email, sales_email,
        items, subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, client_feedback, responded_at,
        ai_pitch, ai_pricing_strategy, version, parent_quote_id,
        created_at, updated_at
      FROM quotations
      WHERE LOWER(client_name) = LOWER($1)
      ORDER BY version DESC, created_at DESC
    `;
    const { rows: quoteHistory } = await db.query(quotesQuery, [decodedName]);

    res.json({
      clientName: decodedName,
      services: enrichedServices,
      quoteHistory: quoteHistory || [],
      latestQuote: quoteHistory[0] || null
    });
  } catch (err) {
    console.error('Error fetching client services for quotation:', err);
    res.status(500).json({ error: 'Failed to fetch client services.' });
  }
});

// ============================================================
// 3. POST /api/quotations/ai-assist
// AI Intelligence Layer: Calculates smart pricing recommendation & generates executive proposal pitch
// ============================================================
router.post('/ai-assist', authenticateToken, async (req, res) => {
  try {
    const { clientName, selectedServices = [], targetDiscount = 0, customNotes = '' } = req.body;

    const totalCurrentVal = selectedServices.reduce((acc, s) => acc + (parseFloat(s.value) || 0), 0);
    const totalPurchaseCost = selectedServices.reduce((acc, s) => acc + (parseFloat(s.purchase_cost || 0) * (s.quantity || 1)), 0);
    const baseMargin = totalCurrentVal > 0 ? ((totalCurrentVal - totalPurchaseCost) / totalCurrentVal) * 100 : 25;

    // Nearest expiry calculation
    const daysArr = selectedServices.map(s => s.days_left).filter(d => d !== null && d !== undefined);
    const minDays = daysArr.length > 0 ? Math.min(...daysArr) : 30;

    let strategyReasoning = '';
    let suggestedDiscountPct = targetDiscount || 0;

    if (!suggestedDiscountPct) {
      if (minDays <= 7) {
        suggestedDiscountPct = 7.5;
        strategyReasoning = `Urgent renewal (${minDays} days remaining): Recommended 7.5% renewal incentive to secure immediate sign-off while preserving ${Math.round(baseMargin - 7.5)}% healthy gross margin.`;
      } else if (selectedServices.length >= 3) {
        suggestedDiscountPct = 10.0;
        strategyReasoning = `Multi-Service Bundle (${selectedServices.length} active licenses): 10% multi-product bundle discount recommended to guarantee multi-cloud retention across ${selectedServices.map(s => s.service).join(', ')}.`;
      } else if (baseMargin > 35) {
        suggestedDiscountPct = 5.0;
        strategyReasoning = `Strong margin headroom (${Math.round(baseMargin)}%): 5% loyalty renewal discount to encourage rapid approval without contract renegotiations.`;
      } else {
        suggestedDiscountPct = 3.0;
        strategyReasoning = `Standard enterprise renewal: 3% early-commitment pricing lock guarantee.`;
      }
    } else {
      strategyReasoning = `Sales-directed ${suggestedDiscountPct}% price adjustment with full SLA continuity guarantee.`;
    }

    const usedAi = false; // the pitch is a fixed template (no external AI service)
    const serviceListStr = selectedServices.map(s => s.service).join(' and ');
    const aiPitch = `We appreciate your ongoing partnership with Sidcorp Technologies. As your upcoming term for ${serviceListStr} approaches its scheduled renewal milestone, we are pleased to present our customized commercial renewal proposal designed to secure uninterrupted enterprise continuity.

This proposal incorporates an optimized pricing schedule with a guaranteed price-lock throughout the renewed plan period, shielding your infrastructure against mid-year rate increases while ensuring full compliance and 24/7 dedicated support.

Please review the consolidated service schedule below and confirm your renewal decision directly using the response options provided.`;

    res.json({
      strategy: strategyReasoning,
      pricingStrategy: strategyReasoning,
      suggestedDiscountPct,
      pitch: aiPitch,
      usedAi,
      baseMarginPercent: Math.round(baseMargin)
    });
  } catch (err) {
    console.error('Error generating AI assist for quotation:', err);
    res.status(500).json({ error: 'Failed to generate AI quotation assistance.' });
  }
});

// ============================================================
// 3.5. TEMPLATES & BRANDING MANAGEMENT
// ============================================================
router.get('/templates', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT * FROM quotation_templates ORDER BY is_default DESC, created_at ASC`
    );
    res.json({ templates: rows });
  } catch (err) {
    console.error('Error fetching quotation templates:', err);
    res.status(500).json({ error: 'Failed to fetch quotation templates' });
  }
});

router.post('/templates', authenticateToken, async (req, res) => {
  try {
    const { name, description, layoutType = 'system', branding = {}, customFields = [], templateHtml = '', cssTheme = {} } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Template name is required' });
    }
    const templateKey = `tpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const { rows: [created] } = await db.query(
      `INSERT INTO quotation_templates (template_key, name, description, layout_type, branding, custom_fields, template_html, css_theme, is_default, tenant_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9)
       RETURNING *`,
      [templateKey, name.trim(), description || '', layoutType, JSON.stringify(branding), JSON.stringify(customFields), templateHtml || '', JSON.stringify(cssTheme), req.user?.tenantId || null]
    );
    res.json({ template: created });
  } catch (err) {
    console.error('Error saving quotation template:', err);
    res.status(500).json({ error: 'Failed to save quotation template' });
  }
});

router.delete('/templates/:id', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT is_default FROM quotation_templates WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Template not found' });
    if (rows[0].is_default) return res.status(400).json({ error: 'Default templates cannot be deleted' });
    await db.query('DELETE FROM quotation_templates WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting quotation template:', err);
    res.status(500).json({ error: 'Failed to delete template' });
  }
});

router.get('/branding', authenticateToken, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM quotation_branding ORDER BY id ASC LIMIT 1');
    if (rows.length > 0) {
      res.json({ branding: rows[0] });
    } else {
      res.json({
        branding: {
          company_name: 'Enterprise Solutions & Services',
          tagline: 'Managed IT Infrastructure & Cloud Services',
          address: 'Tech Park, Main Boulevard, Chennai, Tamil Nadu, India, 600001',
          gstin: '33AAAAA0000A1Z5',
          pan: 'AAAAA0000A',
          cin: '',
          email: 'billing@enterprisesolutions.io',
          phone: '+91 44 4000 0000',
          website: 'https://enterprisesolutions.io',
          logo_url: '',
          default_tax_percent: 18,
          default_tax_type: 'IGST',
          bank_name: 'HDFC Bank Ltd',
          account_number: '50200000000000',
          ifsc: 'HDFC0000001',
          branch: 'Main Branch',
          upi_id: 'billing@hdfcbank',
          signatory_name: 'Authorized Signatory',
          signatory_title: 'Director / Authorized Signatory',
          msme_udyam: 'UDYAM-TN-00-0000000',
          msme_type: 'Micro',
          include_msme: true,
          include_banking: true,
          registered_office: 'Tech Park, Main Boulevard, Chennai, Tamil Nadu, India, 600001'
        }
      });
    }
  } catch (err) {
    console.error('Error fetching branding:', err);
    res.status(500).json({ error: 'Failed to fetch branding' });
  }
});

router.put('/branding', authenticateToken, async (req, res) => {
  try {
    const b = req.body;
    const { rows: existing } = await db.query('SELECT id FROM quotation_branding ORDER BY id ASC LIMIT 1');
    if (existing.length > 0) {
      const { rows: [updated] } = await db.query(`
        UPDATE quotation_branding SET
          company_name = $1, tagline = $2, address = $3, gstin = $4, pan = $5,
          cin = $6, email = $7, phone = $8, website = $9, logo_url = $10,
          default_tax_percent = $11, default_tax_type = $12, bank_name = $13,
          account_number = $14, ifsc = $15, branch = $16, upi_id = $17,
          signatory_name = $18, signatory_title = $19, msme_udyam = $20,
          msme_type = $21, include_msme = $22, include_banking = $23,
          registered_office = $24, signature_url = $25, upi_qr_url = $26,
          updated_at = NOW()
        WHERE id = $27
        RETURNING *
      `, [
        b.company_name || 'Enterprise Solutions & Services',
        b.tagline || '',
        b.address || '',
        b.gstin || '',
        b.pan || '',
        b.cin || '',
        b.email || '',
        b.phone || '',
        b.website || '',
        b.logo_url || '',
        parseFloat(b.default_tax_percent) || 18,
        b.default_tax_type || 'IGST',
        b.bank_name || '',
        b.account_number || '',
        b.ifsc || '',
        b.branch || '',
        b.upi_id || '',
        b.signatory_name || 'Authorized Signatory',
        b.signatory_title || 'Director / Authorized Signatory',
        b.msme_udyam || '',
        b.msme_type || 'Micro',
        b.include_msme !== false,
        b.include_banking !== false,
        b.registered_office || b.address || '',
        b.signature_url || '',
        b.upi_qr_url || '',
        existing[0].id
      ]);
      res.json({ branding: updated });
    } else {
      const { rows: [inserted] } = await db.query(`
        INSERT INTO quotation_branding (
          company_name, tagline, address, gstin, pan, cin, email, phone, website,
          logo_url, default_tax_percent, default_tax_type, bank_name, account_number,
          ifsc, branch, upi_id, signatory_name, signatory_title, msme_udyam,
          msme_type, include_msme, include_banking, registered_office,
          signature_url, upi_qr_url
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
        RETURNING *
      `, [
        b.company_name || 'Enterprise Solutions & Services',
        b.tagline || '',
        b.address || '',
        b.gstin || '',
        b.pan || '',
        b.cin || '',
        b.email || '',
        b.phone || '',
        b.website || '',
        b.logo_url || '',
        parseFloat(b.default_tax_percent) || 18,
        b.default_tax_type || 'IGST',
        b.bank_name || '',
        b.account_number || '',
        b.ifsc || '',
        b.branch || '',
        b.upi_id || '',
        b.signatory_name || 'Authorized Signatory',
        b.signatory_title || 'Director / Authorized Signatory',
        b.msme_udyam || '',
        b.msme_type || 'Micro',
        b.include_msme !== false,
        b.include_banking !== false,
        b.registered_office || b.address || '',
        b.signature_url || '',
        b.upi_qr_url || ''
      ]);
      res.json({ branding: inserted });
    }
  } catch (err) {
    console.error('Error updating branding:', err);
    res.status(500).json({ error: 'Failed to update branding' });
  }
});

// ============================================================
// 4. POST /api/quotations/generate
// Creates quotation record, updates renewals, sends email with Agree/Disagree links
// Supports Zoho Books quotes: Save as Draft vs Save and Send, custom quote number, and all details
// ============================================================
router.post('/generate', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const {
      clientName,
      clientEmail,
      salesEmail,
      salesName,
      items = [],
      subtotal,
      taxPercent = 18,
      taxAmount,
      grandTotal,
      validUntil,
      aiPitch,
      aiStrategy,
      parentQuoteId = null,
      sendEmailNow = true,
      isNewClient = false,
      clientContactPerson = '',
      clientPhone = '',
      clientGstin = '',
      clientBillingAddress = '',
      departmentId = null,
      // Zoho Books fields:
      quoteNumber: customQuoteNumber,
      branch = 'Head Office',
      referenceNumber = '',
      quoteDate = null,
      salesperson = '',
      projectName = '',
      subject = '',
      customerNotes = '',
      termsConditions = '',
      discountPercent = 0,
      discountAmount = 0,
      tdsTcsType = '',
      tdsTcsRate = null,
      tdsTcsAmount = 0,
      adjustment = 0,
      roundOff = 0,
      attachments = [],
      pdfTemplate = 'WOD',
      customFields = [],
      branding = {},
      templateId = 'executive_msp',
      status: requestStatus = null
    } = req.body;

    if (!clientName || !clientEmail) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Client name and email are required.' });
    }

    if (!items || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'At least one service line-item is required.' });
    }

    // Determine version and sequence number
    let version = 1;
    let previousGrandTotal = null;
    if (parentQuoteId) {
      const { rows: parentRows } = await client.query(
        'SELECT version, grand_total FROM quotations WHERE id = $1',
        [parentQuoteId]
      );
      if (parentRows.length > 0) {
        version = (parentRows[0].version || 1) + 1;
        previousGrandTotal = parseFloat(parentRows[0].grand_total);
        // Mark previous parent quote as 'superseded'
        await client.query(
          "UPDATE quotations SET status = 'superseded', updated_at = NOW() WHERE id = $1",
          [parentQuoteId]
        );
      }
    }

    // Generate unique quotation number: Zoho Books format QT/26-27/0007 if custom is not passed
    let quoteNumber = customQuoteNumber ? String(customQuoteNumber).trim() : '';
    if (!quoteNumber) {
      const fy = getFiscalYearCode();
      await client.query("SET LOCAL app.bypass_rls = 'on'");
      const { rows: countRows } = await client.query('SELECT COUNT(*) as cnt, MAX(id) as max_id FROM quotations');
      await client.query("SET LOCAL app.bypass_rls = 'off'");
      const seq = Math.max(parseInt(countRows[0]?.cnt || 0, 10), parseInt(countRows[0]?.max_id || 0, 10)) + 1;
      quoteNumber = `QT/${fy}/${String(seq).padStart(4, '0')}${version > 1 ? `-R${version}` : ''}`;
    }

    // Generate secure response token for Agree/Disagree buttons
    const responseToken = crypto.randomBytes(32).toString('hex');

    // Calculate dates
    const quoteDateVal = quoteDate || new Date().toISOString().split('T')[0];
    const quoteValidUntil = validUntil || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Compute amounts if not explicitly supplied
    const computedSubtotal = subtotal !== undefined && subtotal !== null && !isNaN(parseFloat(subtotal))
      ? parseFloat(subtotal)
      : items.reduce((sum, it) => sum + ((parseFloat(it.rate || it.unitPrice) || 0) * (parseFloat(it.quantity) || 1) - (parseFloat(it.discount) || 0)), 0);

    const computedTaxPercent = taxPercent !== undefined && taxPercent !== null && !isNaN(parseFloat(taxPercent))
      ? parseFloat(taxPercent)
      : 18;

    const computedTaxAmount = taxAmount !== undefined && taxAmount !== null && !isNaN(parseFloat(taxAmount))
      ? parseFloat(taxAmount)
      : Math.round(computedSubtotal * (computedTaxPercent / 100) * 100) / 100;

    const computedAdjustment = parseFloat(adjustment) || 0;
    const computedRoundOff = parseFloat(roundOff) || 0;
    const computedTdsTcs = parseFloat(tdsTcsAmount) || 0;

    const computedGrandTotal = grandTotal !== undefined && grandTotal !== null && !isNaN(parseFloat(grandTotal))
      ? parseFloat(grandTotal)
      : Math.round((computedSubtotal + computedTaxAmount - (tdsTcsType === 'tds' ? computedTdsTcs : -computedTdsTcs) + computedAdjustment + computedRoundOff) * 100) / 100;

    // Resolve department_id
    let quoteDepartmentId = req.user.departmentId || null;
    const renewalIds = items.map(it => it.renewalId || it.id).filter(Boolean);
    if (!quoteDepartmentId && renewalIds.length > 0) {
      const { rows: deptRows } = await client.query(
        'SELECT department_id FROM renewals WHERE id = ANY($1::int[]) AND department_id IS NOT NULL LIMIT 1',
        [renewalIds]
      );
      if (deptRows.length > 0) quoteDepartmentId = deptRows[0].department_id;
    }
    if (!quoteDepartmentId && departmentId) {
      quoteDepartmentId = parseInt(departmentId, 10);
    }
    if (!quoteDepartmentId) {
      quoteDepartmentId = 1; // Default to main department if unassigned
    }

    // Resolve tenantId
    let quoteTenantId = req.user?.tenantId || req.tenant?.id;
    if (!quoteTenantId) {
      const { rows: tRows } = await client.query('SELECT tenant_id FROM users WHERE id = $1', [req.user.id]);
      quoteTenantId = tRows[0]?.tenant_id || null;
    }
    if (!quoteTenantId) {
      const { rows: tRows } = await client.query('SELECT id FROM tenants LIMIT 1');
      quoteTenantId = tRows[0]?.id || null;
    }

    // Determine status (draft vs sent)
    const quoteStatus = requestStatus || (sendEmailNow ? 'sent' : 'draft');

    // Insert quotation into DB
    const insertQuery = `
      INSERT INTO quotations (
        quotation_number, client_name, client_email, sales_email, created_by, department_id,
        items, subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, response_token, ai_pitch, ai_pricing_strategy,
        version, parent_quote_id, tenant_id, is_new_client, contact_person,
        contact_number, client_gstin, billing_address,
        branch, reference_number, quote_date, salesperson, project_name, subject,
        customer_notes, terms_conditions, discount_percent, discount_amount,
        tds_tcs_type, tds_tcs_rate, tds_tcs_amount, adjustment, round_off,
        attachments, pdf_template, custom_fields, branding, template_id, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18, $19, $20, $21,
        $22, $23, $24,
        $25, $26, $27, $28, $29, $30,
        $31, $32, $33, $34,
        $35, $36, $37, $38, $39,
        $40, $41, $42, $43, $44, NOW(), NOW()
      )
      RETURNING *
    `;

    const { rows: [createdQuote] } = await client.query(insertQuery, [
      quoteNumber,
      clientName,
      clientEmail,
      salesEmail || req.user.email,
      req.user.id,
      quoteDepartmentId,
      JSON.stringify(items),
      computedSubtotal,
      computedTaxPercent,
      computedTaxAmount,
      computedGrandTotal,
      quoteValidUntil,
      quoteStatus,
      responseToken,
      aiPitch || '',
      aiStrategy || '',
      version,
      parentQuoteId || null,
      quoteTenantId,
      Boolean(isNewClient),
      clientContactPerson || '',
      clientPhone || '',
      clientGstin || '',
      clientBillingAddress || '',
      branch || 'Head Office',
      referenceNumber || '',
      quoteDateVal,
      salesperson || salesName || req.user.full_name || 'Account Executive',
      projectName || '',
      subject || '',
      customerNotes || '',
      termsConditions || '',
      parseFloat(discountPercent) || 0,
      parseFloat(discountAmount) || 0,
      tdsTcsType || '',
      tdsTcsRate ? parseFloat(tdsTcsRate) : null,
      computedTdsTcs,
      computedAdjustment,
      computedRoundOff,
      JSON.stringify(attachments || []),
      pdfTemplate || 'WOD',
      JSON.stringify(customFields || []),
      JSON.stringify(branding || {}),
      templateId || 'executive_msp'
    ]);

    // If existing client renewals are being quoted and status is sent, link quotation number
    if (!isNewClient && quoteStatus === 'sent') {
      if (renewalIds.length > 0) {
        await client.query(`
          UPDATE renewals 
          SET quotation_number = $1,
              renewal_confirmation = 'quote_sent',
              updated_at = NOW()
          WHERE id = ANY($2::int[])
        `, [quoteNumber, renewalIds]);
      } else {
        // Update by client name if specific renewalIds weren't linked
        await client.query(`
          UPDATE renewals
          SET quotation_number = $1,
              renewal_confirmation = 'quote_sent',
              updated_at = NOW()
          WHERE LOWER(client_name) = LOWER($2)
            AND (is_deleted IS NULL OR is_deleted = FALSE)
        `, [quoteNumber, clientName]);
      }
    }

    // Log Activity
    await client.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.id,
      quoteStatus === 'draft' ? 'draft_quotation' : 'create_quotation',
      'quotation',
      createdQuote.id,
      `${quoteStatus === 'draft' ? 'Saved Draft' : 'Issued'} Quotation #${quoteNumber} (v${version}) for ${clientName} totaling ₹${Number(computedGrandTotal).toLocaleString('en-IN')}`
    ]);

    // Create Notification
    await client.query(`
      INSERT INTO notifications (user_id, role, title, message, type, link)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.id,
      req.user.role,
      `Quotation #${quoteNumber} ${quoteStatus === 'draft' ? 'Saved as Draft' : 'Sent'}`,
      `Quotation ${quoteNumber} for ${clientName} (${clientEmail}) ${quoteStatus === 'draft' ? 'saved as draft' : 'dispatched successfully'}.`,
      'success',
      '/quotations'
    ]);

    await client.query('COMMIT');

    // Post to connected finance application (non-blocking, never fails the request)
    if (quoteStatus === 'sent') {
      import('../services/finance/sync.js').then((m) => m.pushQuotationEverywhere(quoteTenantId, createdQuote.id)).catch(() => {});
    }

    // Send Email asynchronously via emailService if sent
    let emailResult = { success: false };
    if (quoteStatus === 'sent' && sendEmailNow) {
      try {
        const emailOptions = {
          quoteNumber,
          clientName,
          clientEmail,
          salesEmail: salesEmail || req.user.email,
          salesName: salesperson || salesName || req.user.full_name || 'Account Executive',
          items,
          subtotal: computedSubtotal,
          taxPercent: computedTaxPercent,
          taxAmount: computedTaxAmount,
          grandTotal: computedGrandTotal,
          validUntil: quoteValidUntil,
          quoteDate: quoteDateVal,
          branch,
          termsConditions,
          responseToken,
          frontendUrl: process.env.FRONTEND_URL || `${req.protocol}://${req.get('host')}`,
          version,
          status: 'sent',
          previousGrandTotal,
        };

        const emailHtml = generateQuotationEmailHtml(emailOptions);

        // Generate matching PDF attachment using Puppeteer
        const attachments = [];
        try {
          const { generatePdfFromHtml } = await import('../services/pdfService.js');
          const pdfHtml = generateQuotationEmailHtml({ ...emailOptions, forPdf: true });
          const pdfBuffer = await generatePdfFromHtml(pdfHtml);
          const safeFilename = `Quotation_${String(quoteNumber).replace(/[\/\\]/g, '_')}.pdf`;
          attachments.push({
            filename: safeFilename,
            content: pdfBuffer,
            contentType: 'application/pdf',
          });
        } catch (pdfErr) {
          console.warn('PDF generation warning:', pdfErr.message);
        }

        const { getTenantSenderConfig } = await import('../services/emailService.js');
        const tenantSender = await getTenantSenderConfig(req.user.tenantId);

        emailResult = await sendEmail({
          to: clientEmail,
          cc: salesEmail || req.user.email,
          subject: `Quotation #${quoteNumber} – ${clientName}`,
          html: emailHtml,
          from: tenantSender.senderString,
          tenantId: req.user.tenantId,
          attachments,
        });

        if (emailResult.success) {
          await db.query(
            `INSERT INTO email_logs (
              tenant_id, client_name, service, recipient_email, recipient_type, email_type, subject, status
            ) VALUES ($1, $2, $3, $4, 'client', 'quotation', $5, 'sent')`,
            [req.user.tenantId, clientName, service, clientEmail, `Quotation #${quoteNumber} – ${clientName}`]
          ).catch((e) => console.warn('Failed to record email log:', e.message));
        }
      } catch (mailErr) {
        console.warn('Email dispatch warning:', mailErr.message);
      }
    }

    res.status(201).json({
      success: true,
      quotation: createdQuote,
      emailSent: emailResult.success,
      isSimulated: emailResult.simulated || false,
      message: quoteStatus === 'draft' ? `Quotation #${quoteNumber} saved as draft.` : `Quotation #${quoteNumber} created and sent successfully.`
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error generating quotation:', err);
    res.status(500).json({ error: 'Failed to generate quotation: ' + err.message });
  } finally {
    client.release();
  }
});

// ============================================================
// 5. GET /api/quotations/compare
// Compares two quotation versions side-by-side with diff metrics
// ============================================================
router.get('/compare', authenticateToken, async (req, res) => {
  try {
    const { currentId, previousId } = req.query;

    if (!currentId || !previousId) {
      return res.status(400).json({ error: 'currentId and previousId are required for comparison.' });
    }

    const { rows: quotes } = await db.query(
      'SELECT * FROM quotations WHERE id IN ($1, $2)',
      [currentId, previousId]
    );

    const currentQuote = quotes.find(q => String(q.id) === String(currentId));
    const previousQuote = quotes.find(q => String(q.id) === String(previousId));

    if (!currentQuote || !previousQuote) {
      return res.status(404).json({ error: 'One or both quotations could not be found.' });
    }

    const currentItems = currentQuote.items || [];
    const previousItems = previousQuote.items || [];

    // Line items diff
    const comparison = currentItems.map(cur => {
      const prev = previousItems.find(p => p.service === cur.service || (p.renewalId && p.renewalId === cur.renewalId));
      const curPrice = parseFloat(cur.totalPrice || cur.unitPrice || 0);
      const prevPrice = prev ? parseFloat(prev.totalPrice || prev.unitPrice || 0) : null;
      const delta = prevPrice !== null ? curPrice - prevPrice : 0;
      const deltaPct = prevPrice && prevPrice > 0 ? ((delta / prevPrice) * 100).toFixed(1) : 0;

      return {
        service: cur.service,
        product: cur.product,
        currentPrice: curPrice,
        previousPrice: prevPrice,
        delta,
        deltaPercent: deltaPct,
        isNew: !prev,
      };
    });

    // Check for removed items
    previousItems.forEach(prev => {
      const exists = currentItems.some(c => c.service === prev.service || (c.renewalId && c.renewalId === prev.renewalId));
      if (!exists) {
        comparison.push({
          service: prev.service,
          product: prev.product,
          currentPrice: 0,
          previousPrice: parseFloat(prev.totalPrice || prev.unitPrice || 0),
          delta: -parseFloat(prev.totalPrice || prev.unitPrice || 0),
          deltaPercent: -100,
          isRemoved: true,
        });
      }
    });

    const totalDiff = parseFloat(currentQuote.grand_total) - parseFloat(previousQuote.grand_total);
    const totalDiffPct = parseFloat(previousQuote.grand_total) > 0 
      ? ((totalDiff / parseFloat(previousQuote.grand_total)) * 100).toFixed(1) 
      : 0;

    res.json({
      current: currentQuote,
      previous: previousQuote,
      lineItemsDiff: comparison,
      grandTotalDelta: totalDiff,
      grandTotalDeltaPct: totalDiffPct,
      feedbackAddressed: previousQuote.client_feedback || 'No previous feedback recorded'
    });

  } catch (err) {
    console.error('Error comparing quotations:', err);
    res.status(500).json({ error: 'Failed to compare quotations.' });
  }
});

// ============================================================
// 6. GET /api/quotations/verify-token/:token
// Public endpoint for client email response landing page
// ============================================================
router.get('/verify-token/:token', async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'Token missing.' });

    const query = `
      SELECT 
        quotation_number, client_name, client_email, items,
        subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, client_feedback, responded_at,
        version, ai_pitch, created_at
      FROM quotations
      WHERE response_token = $1
    `;

    const { rows } = await db.query(query, [token]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Quotation link invalid or expired.' });
    }

    res.json({
      valid: true,
      quote: rows[0],
      quotation: rows[0]
    });
  } catch (err) {
    console.error('Error verifying quotation token:', err);
    res.status(500).json({ error: 'Failed to verify quotation link.' });
  }
});

// ============================================================
// 6.5 Helper: Convert agreed quote into active renewals
// ============================================================
export async function convertAgreedQuoteToRenewals(client, quote) {
  // 1. Check if renewals already exist for this quotation
  const { rows: existingRenewals } = await client.query(
    'SELECT id, renewal_date FROM renewals WHERE quotation_number = $1',
    [quote.quotation_number]
  );

  if (existingRenewals.length > 0) {
    // Already existing renewals linked to this quote — confirm them
    await client.query(`
      UPDATE renewals
      SET renewal_confirmation = 'confirmed',
          status = 'Active',
          updated_at = NOW()
      WHERE quotation_number = $1
    `, [quote.quotation_number]);
    return { renewedExisting: existingRenewals.length, createdNew: 0 };
  }

  // 2. No renewals exist yet (e.g. New / Unonboarded Prospect Client, or new service line items)
  const items = typeof quote.items === 'string' ? JSON.parse(quote.items) : (quote.items || []);
  if (!items || items.length === 0) {
    return { renewedExisting: 0, createdNew: 0 };
  }

  // Resolve tenant ID
  let tenantId = quote.tenant_id;
  if (!tenantId && quote.created_by) {
    const { rows: uRows } = await client.query('SELECT tenant_id FROM users WHERE id = $1', [quote.created_by]);
    tenantId = uRows[0]?.tenant_id;
  }
  if (!tenantId) {
    const { rows: tRows } = await client.query('SELECT id FROM tenants LIMIT 1');
    tenantId = tRows[0]?.id;
  }

  // Resolve id_prefix
  let idPrefix = 'RMT';
  if (tenantId) {
    const { rows: tRows } = await client.query('SELECT id_prefix FROM tenants WHERE id = $1', [tenantId]);
    if (tRows[0]?.id_prefix) idPrefix = tRows[0].id_prefix;
  }

  // Resolve owner display name
  let owner = 'Sales Specialist';
  if (quote.created_by) {
    const { rows: uRows } = await client.query('SELECT full_name, username, email FROM users WHERE id = $1', [quote.created_by]);
    if (uRows.length > 0) {
      owner = uRows[0].full_name || uRows[0].username || 'Sales Specialist';
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let createdCount = 0;

  for (const item of items) {
    // Determine dates
    const startDateStr = item.startDate ? String(item.startDate).split('T')[0] : today.toISOString().split('T')[0];
    const startDate = new Date(startDateStr);

    let renewalDateStr = '';
    if (item.renewalDate) {
      renewalDateStr = String(item.renewalDate).split('T')[0];
    } else {
      const periodLower = String(item.period || 'yearly').toLowerCase();
      const renDate = new Date(startDate);
      if (periodLower.includes('month') && !periodLower.includes('12')) {
        renDate.setMonth(renDate.getMonth() + 1);
      } else if (periodLower.includes('quarter') || periodLower.includes('3 month')) {
        renDate.setMonth(renDate.getMonth() + 3);
      } else if (periodLower.includes('half') || periodLower.includes('6 month')) {
        renDate.setMonth(renDate.getMonth() + 6);
      } else {
        renDate.setFullYear(renDate.getFullYear() + 1);
      }
      renewalDateStr = renDate.toISOString().split('T')[0];
    }

    // Determine days left & status
    const rDate = new Date(renewalDateStr);
    rDate.setHours(0, 0, 0, 0);
    const diff = rDate.getTime() - today.getTime();
    const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24));

    const status = daysLeft < 0 ? 'Expired' : daysLeft <= 30 ? 'Pending Renewal' : 'Active';

    // Timeline reminder flags: if renewal date is in the future (>30d), all are 'No' so reminders trigger on timeline!
    const day_30_sent = daysLeft < 30 ? 'Yes' : 'No';
    const day_20_sent = daysLeft < 20 ? 'Yes' : 'No';
    const day_15_sent = daysLeft < 15 ? 'Yes' : 'No';
    const day_10_sent = daysLeft < 10 ? 'Yes' : 'No';
    const day_5_sent  = daysLeft < 5  ? 'Yes' : 'No';
    const day_3_sent  = daysLeft < 3  ? 'Yes' : 'No';
    const day_0_sent  = daysLeft < 0  ? 'Yes' : 'No';

    // Pricing & units
    const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
    const unitPrice = parseFloat(item.unitPrice) || 0;
    const totalPrice = parseFloat(item.totalPrice) || (unitPrice * quantity);
    const purchaseCost = parseFloat(item.purchaseCost) || 0;
    const totalPurchaseCost = purchaseCost * quantity;
    const profit = Math.max(0, totalPrice - totalPurchaseCost);

    // Plan period mapping
    let planPeriod = 'yearly_plan';
    const pStr = String(item.period || '').toLowerCase();
    if (pStr.includes('month') && !pStr.includes('12')) planPeriod = 'monthly_plan';
    else if (pStr.includes('quarter')) planPeriod = 'quarterly_plan';
    else if (pStr.includes('half')) planPeriod = 'halfly_plan';

    // Unique ID
    const unique_id = await getNextRenewalId(tenantId, idPrefix);
    const cycle_key = `cycle_${renewalDateStr}`;
    const departmentId = item.departmentId || quote.department_id || 1;
    const categoryId = item.categoryId || null;

    // Check plan limits (soft check / non-blocking)
    try {
      if (tenantId) await assertWithinPlan(client, tenantId, 'renewal', 1);
    } catch (e) {
      console.warn('Plan limit soft warning on quotation conversion:', e.message);
    }

    const { rows: [newRen] } = await client.query(`
      INSERT INTO renewals (
        unique_id, client_name, service, product, renewal_date, value, owner,
        client_email, sales_email, contact_number, reference_id, status, locked,
        created_by, day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent,
        day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent,
        plan_period, plan_duration, quantity, purchase_cost, total_purchase_cost,
        sales_cost, total_sales_cost, profit, vendor, quotation_number,
        department_id, category_id, tenant_id, cycle_key, notice_days, renewal_confirmation,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, 1,
        $13, $14, $15, $16, $17, $18,
        $19, $20, 'No', 'No', 'No',
        $21, 1, $22, $23, $24,
        $25, $26, $27, $28, $29,
        $30, $31, $32, $33, 30, 'confirmed',
        NOW(), NOW()
      ) RETURNING id
    `, [
      unique_id,
      quote.client_name,
      item.service || 'Managed Service',
      item.product || item.service || '',
      renewalDateStr,
      totalPrice,
      owner,
      quote.client_email,
      quote.sales_email || '',
      quote.contact_number || '',
      quote.quotation_number,
      status,
      quote.created_by,
      day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent,
      day_3_sent, day_0_sent,
      planPeriod,
      quantity,
      purchaseCost,
      totalPurchaseCost,
      unitPrice,
      totalPrice,
      profit,
      item.vendor || 'Direct Cloud/IT Provider',
      quote.quotation_number,
      departmentId,
      categoryId,
      tenantId,
      cycle_key
    ]);

    if (newRen?.id) {
      createdCount++;
      await client.query(`
        INSERT INTO renewal_history (renewal_id, action, new_data, performed_by)
        VALUES ($1, 'created_from_quotation', $2, $3)
      `, [
        newRen.id,
        JSON.stringify({
          source: 'quotation',
          quotation_number: quote.quotation_number,
          service: item.service,
          totalPrice,
          renewal_date: renewalDateStr
        }),
        quote.created_by
      ]);
    }
  }

  // Create notifications and activity logs
  if (quote.created_by) {
    await client.query(`
      INSERT INTO notifications (user_id, role, title, message, type, link)
      VALUES ($1, 'sales', $2, $3, 'success', '/renewals')
    `, [
      quote.created_by,
      `🎉 Client Onboarded & Renewals Active: ${quote.client_name}`,
      `Quotation #${quote.quotation_number} was accepted! ${createdCount} active renewal contract(s) created and registered on the email reminder timeline.`
    ]);
  }

  await client.query(`
    INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
    VALUES ($1, 'quotation_converted_renewals', 'quotation', $2, $3)
  `, [
    quote.created_by || 1,
    quote.id,
    `Converted accepted Quote #${quote.quotation_number} into ${createdCount} active renewal contracts for client "${quote.client_name}"`
  ]);

  return { renewedExisting: 0, createdNew: createdCount };
}

// ============================================================
// 7. POST /api/quotations/respond
// Public endpoint where client confirms Agree or Disagree + Feedback
// ============================================================
router.post('/respond', async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const token = clean(req.body.token);
    const rawAction = req.body.action || req.body.decision || '';
    const action = String(rawAction).toLowerCase().trim();
    const feedback = clean(req.body.feedback);

    if (!token || !action) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Token and action are required.' });
    }

    if (!['agree', 'disagree'].includes(action)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Action must be agree or disagree.' });
    }

    const { rows: quotes } = await client.query(
      'SELECT * FROM quotations WHERE response_token = $1',
      [token]
    );

    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Invalid or expired quotation token.' });
    }

    const quote = quotes[0];
    const newStatus = action === 'agree' ? 'agreed' : 'disagreed';

    // Update quotation record
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = $1,
          client_feedback = COALESCE($2, client_feedback),
          responded_at = NOW(),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [newStatus, feedback || null, quote.id]);

    // If Agreed: onboard / activate renewal records
    if (action === 'agree') {
      await convertAgreedQuoteToRenewals(client, updatedQuote);
    } else {
      // Disagreed / Decline
      await client.query(`
        INSERT INTO notifications (user_id, role, title, message, type, link)
        VALUES ($1, 'sales', $2, $3, 'warning', '/renewals')
      `, [
        quote.created_by,
        `⚠️ Revision Requested: ${quote.client_name}`,
        `Client requested revision on Quote #${quote.quotation_number}. Feedback: "${feedback.slice(0, 100)}"`,
      ]);

      await client.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'quotation_disagreed', 'quotation', $2, $3)
      `, [
        quote.created_by,
        quote.id,
        `Client ${quote.client_name} declined Quotation #${quote.quotation_number} with feedback: ${feedback}`
      ]);
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      status: newStatus,
      quoteNumber: quote.quotation_number,
      message: action === 'agree' 
        ? `Thank you! Quotation #${quote.quotation_number} has been accepted. Your services and contract are now active.` 
        : `Your feedback on Quotation #${quote.quotation_number} has been received. Our solutions team will review and get back to you shortly.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording quotation response:', err);
    res.status(500).json({ error: 'Failed to record response.' });
  } finally {
    client.release();
  }
});

// ============================================================
// 7.1 GET /api/quotations/one-click-respond
// Instant 1-click confirmation endpoint directly from email links
// ============================================================
router.get('/one-click-respond', async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const token = clean(req.query.token);
    const rawAction = req.query.action || req.query.decision || 'agree';
    const action = String(rawAction).toLowerCase().trim();
    const feedback = clean(req.query.feedback) || (action === 'disagree' ? 'Client requested revision via 1-click email action.' : null);

    if (!token || !action || !['agree', 'disagree'].includes(action)) {
      await client.query('ROLLBACK');
      return res.status(400).send(`
        <!DOCTYPE html><html><head><meta charset="utf-8"><title>Response Error</title></head>
        <body style="font-family:sans-serif;text-align:center;padding:50px;background:#f8fafc;">
          <div style="max-width:500px;margin:auto;background:#fff;padding:30px;border-radius:12px;box-shadow:0 4px 15px rgba(0,0,0,0.05);">
            <h2 style="color:#ef4444;">⚠️ Invalid or Missing Response Token</h2>
            <p style="color:#64748b;">The link you clicked appears to be incomplete or expired.</p>
          </div>
        </body></html>
      `);
    }

    const { rows: quotes } = await client.query(
      'SELECT * FROM quotations WHERE response_token = $1',
      [token]
    );

    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).send(`
        <!DOCTYPE html><html><head><meta charset="utf-8"><title>Quotation Expired</title></head>
        <body style="font-family:sans-serif;text-align:center;padding:50px;background:#f8fafc;">
          <div style="max-width:500px;margin:auto;background:#fff;padding:30px;border-radius:12px;box-shadow:0 4px 15px rgba(0,0,0,0.05);">
            <h2 style="color:#ef4444;">⚠️ Quotation Not Found</h2>
            <p style="color:#64748b;">This quotation token has expired or has already been fulfilled.</p>
          </div>
        </body></html>
      `);
    }

    const quote = quotes[0];
    const newStatus = action === 'agree' ? 'agreed' : 'disagreed';

    // Update quotation record
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = $1,
          client_feedback = COALESCE($2, client_feedback),
          responded_at = NOW(),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [newStatus, feedback || null, quote.id]);

    if (action === 'agree') {
      await convertAgreedQuoteToRenewals(client, updatedQuote);
    } else {
      await client.query(`
        INSERT INTO notifications (user_id, role, title, message, type, link)
        VALUES ($1, 'sales', $2, $3, 'warning', '/renewals')
      `, [
        quote.created_by,
        `⚠️ Revision Requested: ${quote.client_name}`,
        `Client requested revision on Quote #${quote.quotation_number}.`,
      ]);

      await client.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'quotation_disagreed', 'quotation', $2, $3)
      `, [
        quote.created_by,
        quote.id,
        `Client ${quote.client_name} requested revision on Quotation #${quote.quotation_number} via 1-click email response.`
      ]);
    }

    await client.query('COMMIT');

    const formattedAmount = Number(quote.grand_total).toLocaleString('en-IN', { minimumFractionDigits: 2 });
    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Quotation #${quote.quotation_number} Confirmed</title>
      </head>
      <body style="margin:0;padding:40px 16px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,sans-serif;-webkit-font-smoothing:antialiased;">
        <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 12px 30px rgba(0,0,0,0.06);border:1px solid #e2e8f0;text-align:center;">
          <div style="background:${action === 'agree' ? 'linear-gradient(135deg, #15803d, #16a34a)' : 'linear-gradient(135deg, #b91c1c, #dc2626)'};padding:36px 32px;color:#ffffff;">
            <div style="font-size:44px;margin-bottom:12px;">${action === 'agree' ? '🎉' : '📝'}</div>
            <h1 style="margin:0;font-size:24px;font-weight:800;letter-spacing:-0.5px;">
              ${action === 'agree' ? 'Quotation Accepted Successfully!' : 'Revision Request Received'}
            </h1>
            <p style="margin:8px 0 0 0;font-size:13px;opacity:0.92;">
              Quote Ref #${quote.quotation_number} • ${quote.client_name}
            </p>
          </div>
          <div style="padding:32px 32px 36px 32px;color:#334155;">
            <p style="font-size:15px;line-height:1.6;margin:0 0 20px 0;font-weight:500;">
              ${action === 'agree' 
                ? 'Thank you for your confirmation! Your commercial agreement and service coverage are now officially active.' 
                : 'Thank you for your feedback. Our solutions desk has been notified and will reach out with a revised counter quotation shortly.'}
            </p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px 20px;text-align:left;font-size:13px;margin-bottom:24px;">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
                <span style="color:#64748b;">Quotation Number:</span>
                <strong style="color:#0f172a;font-family:monospace;">${quote.quotation_number}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
                <span style="color:#64748b;">Total Value:</span>
                <strong style="color:#16a34a;">₹${formattedAmount}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;">
                <span style="color:#64748b;">Status:</span>
                <span style="background:${action === 'agree' ? '#dcfce7' : '#fee2e2'};color:${action === 'agree' ? '#15803d' : '#991b1b'};padding:2px 8px;border-radius:100px;font-size:11px;font-weight:700;text-transform:uppercase;">
                  ${action === 'agree' ? 'Accepted & Won' : 'Revision Pending'}
                </span>
              </div>
            </div>
            <p style="font-size:12px;color:#94a3b8;margin:0;">
              ✓ You can close this browser window safely. An official record has been logged in your account history.
            </p>
          </div>
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error handling 1-click quotation response:', err);
    res.status(500).send('An error occurred recording your response.');
  } finally {
    client.release();
  }
});

// ============================================================
// 7.2 POST /api/quotations/:id/agree
// Internal endpoint: Super Admin or Sales marks a quotation as Agreed
// Automatically onboards client and creates renewals on the timeline
// ============================================================
router.post('/:id/agree', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows: quotes } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found.' });
    }

    const quote = quotes[0];
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = 'agreed',
          responded_at = COALESCE(responded_at, NOW()),
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `, [id]);

    const result = await convertAgreedQuoteToRenewals(client, updatedQuote);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updatedQuote,
      message: `🎉 Quotation #${quote.quotation_number} marked as Agreed! ${result.createdNew > 0 ? `${result.createdNew} new renewal(s) registered for ${quote.client_name}` : 'Renewals updated'} on the email automation timeline.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error marking quote as agreed:', err);
    res.status(500).json({ error: err.message || 'Failed to agree quotation.' });
  } finally {
    client.release();
  }
});

// ============================================================
// 7.3 POST /api/quotations/:id/disagree
// Internal endpoint: Sales or Client records Disagree / Revision Requested
// ============================================================
router.post('/:id/disagree', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const feedback = clean(req.body.feedback) || 'Client requested pricing / terms revisions.';

    const { rows: quotes } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (quotes.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found.' });
    }

    const quote = quotes[0];
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations
      SET status = 'disagreed',
          client_feedback = $1,
          responded_at = COALESCE(responded_at, NOW()),
          updated_at = NOW()
      WHERE id = $2
      RETURNING *
    `, [feedback, id]);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updatedQuote,
      message: `Quotation #${quote.quotation_number} marked as Changes Requested.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error marking quote as disagreed:', err);
    res.status(500).json({ error: err.message || 'Failed to update quotation status.' });
  } finally {
    client.release();
  }
});


// ============================================================
// 7.5 GET /api/quotations/admin-filters
// Provides scoped filter options for Super Admin and Department Admin
// ============================================================
router.get('/admin-filters', authenticateToken, async (req, res) => {
  try {
    const isSuperAdmin = req.user.role === 'super_admin' || req.user.role === 'ceo';
    const isDeptAdmin = req.user.role === 'dept_admin';
    const userDeptId = req.user.departmentId;

    let departments = [];
    let teamMembers = [];
    let currentDepartment = null;

    if (isSuperAdmin) {
      const { rows: deptRows } = await db.query(
        'SELECT id, name, slug FROM departments WHERE is_active = TRUE ORDER BY name ASC'
      );
      departments = deptRows;

      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.is_active = TRUE
        ORDER BY d.name NULLS LAST, u.full_name ASC
      `);
      teamMembers = memberRows;
    } else if (isDeptAdmin) {
      const { rows: deptRows } = await db.query(
        'SELECT id, name, slug FROM departments WHERE id = $1',
        [userDeptId]
      );
      departments = deptRows;
      currentDepartment = deptRows[0] || null;

      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.is_active = TRUE AND u.department_id = $1
        ORDER BY u.full_name ASC
      `, [userDeptId]);
      teamMembers = memberRows;
    } else {
      // Standard sales user
      const { rows: memberRows } = await db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.role, u.department_id,
               d.name as department_name, u.avatar_color
        FROM users u
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = $1
      `, [req.user.id]);
      teamMembers = memberRows;
    }

    // Common server/service categories
    const { rows: serviceRows } = await db.query(`
      SELECT DISTINCT service
      FROM renewals
      WHERE (is_deleted IS NULL OR is_deleted = FALSE)
        AND service IS NOT NULL AND service != ''
      ORDER BY service ASC
    `);

    res.json({
      role: req.user.role,
      isSuperAdmin,
      isDeptAdmin,
      currentDepartment,
      departments,
      teamMembers,
      salesUsers: teamMembers.filter(m => m.role === 'user'),
      services: serviceRows.map(s => s.service),
    });
  } catch (err) {
    console.error('Error fetching quotation admin filters:', err);
    res.status(500).json({ error: 'Failed to fetch admin filter metadata.' });
  }
});

// ============================================================
// 8. GET /api/quotations
// Returns quotations with role-based scoping, admin filters, today dispatch tracking & KPIs
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const {
      status,
      search,
      departmentId,
      createdBy,
      dateRange = 'all',
      service,
      limit = 200,
    } = req.query;

    const isSuperAdmin = req.user.role === 'super_admin' || req.user.role === 'ceo';
    const isDeptAdmin = req.user.role === 'dept_admin';
    const userDeptId = req.user.departmentId;

    let whereClauses = [];
    let params = [];

    // 1. Role-Based Scoping
    if (isDeptAdmin) {
      params.push(userDeptId);
      whereClauses.push(`(COALESCE(q.department_id, u.department_id) = $${params.length})`);

      // If filtering by specific person in department
      if (createdBy && createdBy !== 'all') {
        params.push(parseInt(createdBy, 10));
        whereClauses.push(`q.created_by = $${params.length}`);
      }
    } else if (isSuperAdmin) {
      // Super admin can filter by department or see all
      if (departmentId && departmentId !== 'all') {
        params.push(parseInt(departmentId, 10));
        whereClauses.push(`(COALESCE(q.department_id, u.department_id) = $${params.length})`);
      }
      // Super admin can filter by specific sender across company
      if (createdBy && createdBy !== 'all') {
        params.push(parseInt(createdBy, 10));
        whereClauses.push(`q.created_by = $${params.length}`);
      }
    } else {
      // Standard sales user only sees their own sent quotations
      params.push(req.user.id);
      whereClauses.push(`q.created_by = $${params.length}`);
    }

    // 2. Status Filter
    if (status && status !== 'all') {
      params.push(status);
      whereClauses.push(`q.status = $${params.length}`);
    }

    // 3. Date / "todata" Filter
    if (dateRange === 'today') {
      whereClauses.push(`q.created_at >= CURRENT_DATE`);
    } else if (dateRange === 'yesterday') {
      whereClauses.push(`q.created_at >= (CURRENT_DATE - INTERVAL '1 day') AND q.created_at < CURRENT_DATE`);
    } else if (dateRange === '7days') {
      whereClauses.push(`q.created_at >= (CURRENT_DATE - INTERVAL '7 days')`);
    } else if (dateRange === 'this_month') {
      whereClauses.push(`q.created_at >= DATE_TRUNC('month', CURRENT_DATE)`);
    } else if (dateRange && /^\d{4}-\d{2}-\d{2}$/.test(dateRange)) {
      params.push(dateRange);
      whereClauses.push(`DATE(q.created_at) = $${params.length}::date`);
    }

    // 4. Service / Server Filter
    if (service && service !== 'all') {
      params.push(`%${service.trim().toLowerCase()}%`);
      whereClauses.push(`EXISTS (
        SELECT 1 FROM jsonb_array_elements(q.items) item
        WHERE LOWER(COALESCE(item->>'service', '')) LIKE $${params.length}
           OR LOWER(COALESCE(item->>'product', '')) LIKE $${params.length}
      )`);
    }

    // 5. Search Filter
    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      const sParam = `$${params.length}`;
      whereClauses.push(`(
        LOWER(q.client_name) LIKE ${sParam}
        OR LOWER(q.quotation_number) LIKE ${sParam}
        OR LOWER(COALESCE(q.client_email, '')) LIKE ${sParam}
        OR LOWER(COALESCE(u.full_name, '')) LIKE ${sParam}
        OR LOWER(COALESCE(u.email, '')) LIKE ${sParam}
        OR LOWER(COALESCE(d.name, '')) LIKE ${sParam}
        OR LOWER(q.items::text) LIKE ${sParam}
      )`);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const listQuery = `
      SELECT 
        q.*,
        COALESCE(u.full_name, u.username, 'System Dispatch') as sender_name,
        u.email as sender_email,
        u.role as sender_role,
        u.avatar_color as sender_avatar,
        COALESCE(q.department_id, u.department_id) as department_id,
        COALESCE(d.name, 'Software Renewals') as department_name,
        COALESCE(d.slug, 'software-renewals') as department_slug,
        (q.created_at >= CURRENT_DATE) as is_sent_today
      FROM quotations q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN departments d ON COALESCE(q.department_id, u.department_id) = d.id
      ${whereStr}
      ORDER BY q.created_at DESC
      LIMIT ${parseInt(limit, 10) || 200}
    `;

    const { rows: quotations } = await db.query(listQuery, params);

    // Compute Scoped Statistics (within the current user's role scope)
    let statsWhere = [];
    let statsParams = [];
    if (isDeptAdmin) {
      statsParams.push(userDeptId);
      statsWhere.push(`(COALESCE(q.department_id, u.department_id) = $1)`);
    } else if (isSuperAdmin) {
      if (departmentId && departmentId !== 'all') {
        statsParams.push(parseInt(departmentId, 10));
        statsWhere.push(`(COALESCE(q.department_id, u.department_id) = $1)`);
      }
    } else {
      statsParams.push(req.user.id);
      statsWhere.push(`q.created_by = $1`);
    }

    const statsWhereStr = statsWhere.length > 0 ? `WHERE ${statsWhere.join(' AND ')}` : '';

    const statsQuery = `
      SELECT 
        COUNT(*) as total_quotes,
        COALESCE(SUM(q.grand_total), 0) as total_value,
        COUNT(*) FILTER (WHERE q.created_at >= CURRENT_DATE) as today_quotes,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.created_at >= CURRENT_DATE), 0) as today_value,
        COUNT(*) FILTER (WHERE q.status = 'agreed') as agreed_count,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.status = 'agreed'), 0) as agreed_value,
        COUNT(*) FILTER (WHERE q.status = 'disagreed') as disagreed_count,
        COUNT(*) FILTER (WHERE q.status = 'sent') as pending_count,
        COALESCE(SUM(q.grand_total) FILTER (WHERE q.status = 'sent'), 0) as pending_value,
        COUNT(*) FILTER (WHERE q.status = 'superseded') as superseded_count,
        COUNT(DISTINCT q.created_by) as active_senders_count
      FROM quotations q
      LEFT JOIN users u ON q.created_by = u.id
      ${statsWhereStr}
    `;
    const { rows: [stats] } = await db.query(statsQuery, statsParams);

    // Department name resolution for scope label
    let scopeLabel = 'Global Company-Wide Dispatch';
    if (isDeptAdmin) {
      const { rows: deptNameRows } = await db.query('SELECT name FROM departments WHERE id = $1', [userDeptId]);
      scopeLabel = deptNameRows[0]?.name ? `${deptNameRows[0].name} Department` : 'Department Dispatch';
    } else if (isSuperAdmin && departmentId && departmentId !== 'all') {
      const { rows: deptNameRows } = await db.query('SELECT name FROM departments WHERE id = $1', [departmentId]);
      if (deptNameRows[0]?.name) scopeLabel = `${deptNameRows[0].name} Department`;
    }

    res.json({
      quotations,
      scopeLabel,
      userRole: req.user.role,
      userDepartmentId: req.user.departmentId,
      stats: {
        totalQuotes: parseInt(stats?.total_quotes || 0, 10),
        totalValue: parseFloat(stats?.total_value || 0),
        todayQuotes: parseInt(stats?.today_quotes || 0, 10),
        todayValue: parseFloat(stats?.today_value || 0),
        agreedCount: parseInt(stats?.agreed_count || 0, 10),
        agreedValue: parseFloat(stats?.agreed_value || 0),
        disagreedCount: parseInt(stats?.disagreed_count || 0, 10),
        pendingCount: parseInt(stats?.pending_count || 0, 10),
        pendingValue: parseFloat(stats?.pending_value || 0),
        supersededCount: parseInt(stats?.superseded_count || 0, 10),
        activeSendersCount: parseInt(stats?.active_senders_count || 0, 10),
      }
    });
  } catch (err) {
    console.error('Error fetching quotations list:', err);
    res.status(500).json({ error: 'Failed to fetch quotations.' });
  }
});

// ============================================================
// 9. POST /api/quotations/:id/resend
// Re-sends quotation email to client
// ============================================================
router.post('/:id/resend', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await db.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Quotation not found' });
    const quote = rows[0];

    const host = req.get('host') || 'localhost:3001';
    const protocol = req.protocol || 'http';
    const baseUrl = `${protocol}://${host}`;

    const items = typeof quote.items === 'string' ? JSON.parse(quote.items) : (quote.items || []);

    const emailHtml = generateQuotationEmailHtml({
      quotationNumber: quote.quotation_number,
      clientName: quote.client_name,
      items,
      subtotal: parseFloat(quote.subtotal),
      taxPercent: parseFloat(quote.tax_percent),
      taxAmount: parseFloat(quote.tax_amount),
      grandTotal: parseFloat(quote.grand_total),
      validUntil: quote.valid_until,
      aiPitch: quote.ai_pitch,
      salesName: quote.sales_name || quote.salesperson || 'Commercial Sales Desk',
      salesEmail: quote.sales_email,
      responseToken: quote.response_token,
      baseUrl,
    });

    await sendEmail({
      to: quote.client_email,
      cc: quote.sales_email,
      subject: `Renewal Quotation #${quote.quotation_number} – ${quote.client_name} [Action Required]`,
      html: emailHtml,
      from: '"Sidcorp Commercial Operations" <renewals@sidcorptech.net>',
    });

    res.json({ success: true, message: `Quotation #${quote.quotation_number} re-sent to ${quote.client_email}` });
  } catch (err) {
    console.error('Error resending quotation:', err);
    res.status(500).json({ error: 'Failed to resend quotation.' });
  }
});

// ============================================================
// 9b. POST /api/quotations/:id/send-invoice
// Dispatches official Tax Invoice email to customer with payment instructions
// ============================================================
router.post('/:id/send-invoice', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { customSubject, customMessage, recipientEmail, ccEmail } = req.body;

    const { rows } = await db.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Quotation / Invoice not found' });
    const inv = rows[0];

    const toEmail = recipientEmail || inv.client_email;
    if (!toEmail) return res.status(400).json({ error: 'Recipient client email is required' });

    const invoiceNumber = inv.invoice_number || `INV/${inv.quotation_number.replace('QT/', '')}`;
    const gTotal = parseFloat(inv.grand_total || 0);
    const aPaid = parseFloat(inv.amount_paid || 0);
    const balanceDue = Math.max(0, gTotal - aPaid);

    let brand = {
      company_name: 'Enterprise Commercial Operations',
      bank_name: 'Authorized Bank',
      account_number: '50200000000000',
      ifsc: 'HDFC0000001',
      upi_id: 'billing@hdfcbank'
    };
    try {
      const { rows: bRows } = await db.query('SELECT * FROM quotation_branding ORDER BY id ASC LIMIT 1');
      if (bRows.length > 0 && bRows[0].company_name) brand = { ...brand, ...bRows[0] };
    } catch (_) {}

    const emailSubject = customSubject || `Tax Invoice #${invoiceNumber} – ${inv.client_name} [${brand.company_name}]`;

    const htmlBody = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 650px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); padding: 24px 32px; color: #ffffff;">
          <table style="width: 100%;">
            <tr>
              <td>
                <h1 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.5px;">${brand.company_name.toUpperCase()}</h1>
                <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.85;">Official Commercial Tax Invoice Dispatch</p>
              </td>
              <td style="text-align: right;">
                <span style="display: inline-block; padding: 6px 14px; background: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.3); border-radius: 20px; font-size: 12px; font-weight: 700;">
                  TAX INVOICE
                </span>
              </td>
            </tr>
          </table>
        </div>

        <div style="padding: 32px;">
          <p style="font-size: 14px; color: #334155; margin-top: 0;">
            Dear <strong>${inv.client_name}</strong>,
          </p>
          <p style="font-size: 13px; color: #475569; line-height: 1.6;">
            ${customMessage || 'Thank you for your business. Please find your commercial tax invoice details below. Kindly remit payment at your earliest convenience.'}
          </p>

          <div style="margin: 24px 0; padding: 18px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
            <table style="width: 100%; font-size: 13px; color: #1e293b;">
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Invoice Number:</td>
                <td style="padding: 6px 0; font-weight: 700; text-align: right; font-family: monospace; color: #0f172a;">${invoiceNumber}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Quotation Reference:</td>
                <td style="padding: 6px 0; text-align: right; font-family: monospace;">${inv.quotation_number}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Issue Date:</td>
                <td style="padding: 6px 0; text-align: right;">${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Due Date:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600;">${inv.due_date ? new Date(inv.due_date).toLocaleDateString('en-IN') : 'Net 15 Days'}</td>
              </tr>
              <tr style="border-top: 1px solid #cbd5e1;">
                <td style="padding: 10px 0 4px; font-size: 14px; font-weight: 700;">Total Invoiced:</td>
                <td style="padding: 10px 0 4px; font-size: 14px; font-weight: 800; text-align: right;">₹${gTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
              ${aPaid > 0 ? `
              <tr>
                <td style="padding: 4px 0; color: #16a34a; font-weight: 600;">Amount Paid:</td>
                <td style="padding: 4px 0; color: #16a34a; font-weight: 700; text-align: right;">(-) ₹${aPaid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
              ` : ''}
              <tr style="border-top: 1px dashed #cbd5e1;">
                <td style="padding: 10px 0 0; font-size: 15px; font-weight: 800; color: #0284c7;">Balance Due:</td>
                <td style="padding: 10px 0 0; font-size: 16px; font-weight: 900; text-align: right; color: #0284c7;">₹${balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
            </table>
          </div>

          <div style="margin: 24px 0; padding: 18px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
            <h3 style="margin: 0 0 10px; font-size: 12px; font-weight: 800; color: #334155; text-transform: uppercase; letter-spacing: 0.5px;">Bank Remittance Details</h3>
            <table style="width: 100%; font-size: 12px; color: #475569;">
              <tr><td style="padding: 3px 0; width: 140px; color: #64748b;">Bank Name:</td><td style="padding: 3px 0; font-weight: 600;">${brand.bank_name || 'Authorized Bank'}</td></tr>
              <tr><td style="padding: 3px 0; color: #64748b;">Account Name:</td><td style="padding: 3px 0; font-weight: 600;">${brand.company_name}</td></tr>
              <tr><td style="padding: 3px 0; color: #64748b;">Current A/C No:</td><td style="padding: 3px 0; font-weight: 700; font-family: monospace;">${brand.account_number || '–'}</td></tr>
              <tr><td style="padding: 3px 0; color: #64748b;">IFSC Code:</td><td style="padding: 3px 0; font-weight: 700; font-family: monospace;">${brand.ifsc || '–'}</td></tr>
              ${brand.upi_id ? `<tr><td style="padding: 3px 0; color: #64748b;">UPI ID:</td><td style="padding: 3px 0; font-weight: 700; font-family: monospace; color: #0284c7;">${brand.upi_id}</td></tr>` : ''}
            </table>
          </div>

          <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
            This is an electronically generated invoice from Commercial Billing Platform.
          </p>
        </div>
      </div>
    `;

    await sendEmail({
      to: toEmail,
      cc: ccEmail || inv.sales_email,
      subject: emailSubject,
      html: htmlBody,
      from: `"${brand.company_name}" <billing@enterprisesolutions.io>`,
    });

    // Update quote record
    await db.query(`
      UPDATE quotations 
      SET updated_at = NOW() 
      WHERE id = $1
    `, [id]);

    res.json({
      success: true,
      message: `Tax Invoice #${invoiceNumber} successfully dispatched to ${toEmail}!`,
      invoiceNumber,
      sentTo: toEmail
    });
  } catch (err) {
    console.error('Error sending invoice:', err);
    res.status(500).json({ error: 'Failed to send invoice email.' });
  }
});


// ============================================================
// 10. POST /api/quotations/ai-counter-pitch
// AI Counter-Negotiation: Analyzes client objection and devises smart concession pitch
// ============================================================
router.post('/ai-counter-pitch', authenticateToken, async (req, res) => {
  try {
    const { clientName, clientFeedback, previousGrandTotal, services = [] } = req.body;

    let aiCounterProposal = '';
    let counterDiscount = 5;

    // Analyze requested discount in feedback if any
    const discountMatch = (clientFeedback || '').match(/(\d+)%/);
    const requestedDiscount = discountMatch ? parseInt(discountMatch[1], 10) : 10;
    
    // Balanced counter-concession (e.g. client asked 10%, counter at 6% or 7.5% with multi-term lock)
    counterDiscount = Math.max(3, Math.min(requestedDiscount - 2.5, 8.5));

    aiCounterProposal = `Thank you for sharing your thoughtful feedback regarding the proposed terms. We value our ongoing commercial partnership with ${clientName} and have carefully evaluated your pricing review request with executive management.

To accommodate your budget parameters while safeguarding full enterprise SLA performance, we are pleased to present an amended counter-proposal reflecting an optimized ${counterDiscount}% commercial concession. This proposal guarantees locked-in rates and prioritized SLA continuity for the upcoming service cycle.`;

    res.json({
      counterProposal: aiCounterProposal,
      recommendedDiscount: counterDiscount,
      strategyNote: `AI recommends countering client's ${requestedDiscount}% request with ${counterDiscount}% to preserve gross margin while securing immediate agreement.`
    });
  } catch (err) {
    console.error('Error generating AI counter pitch:', err);
    res.status(500).json({ error: 'Failed to generate counter-proposal.' });
  }
});

// ============================================================
// 10b. GET /api/quotations/invoices
// Fetches all invoiced records with payment summaries and KPIs
// ============================================================
router.get('/invoices', authenticateToken, async (req, res) => {
  try {
    const { rows: invoices } = await db.query(`
      SELECT q.*, 
             u.full_name as sender_name, 
             u.email as sender_email,
             d.name as department_name
      FROM quotations q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN departments d ON q.department_id = d.id
      WHERE q.status IN ('invoiced', 'paid', 'partially_paid') OR q.invoice_number IS NOT NULL
      ORDER BY COALESCE(q.invoiced_at, q.updated_at, q.created_at) DESC
    `);

    let totalInvoiced = 0;
    let totalPaid = 0;
    let totalPending = 0;
    let paidCount = 0;
    let unpaidCount = 0;
    let partiallyPaidCount = 0;

    for (const inv of invoices) {
      const gTotal = parseFloat(inv.grand_total) || 0;
      const aPaid = parseFloat(inv.amount_paid) || 0;
      totalInvoiced += gTotal;
      totalPaid += aPaid;
      totalPending += Math.max(0, gTotal - aPaid);

      const st = String(inv.payment_status || 'unpaid').toLowerCase();
      if (st === 'paid') paidCount++;
      else if (st === 'partially_paid') partiallyPaidCount++;
      else unpaidCount++;
    }

    res.json({
      invoices,
      stats: {
        totalInvoices: invoices.length,
        totalInvoiced: Math.round(totalInvoiced * 100) / 100,
        totalPaid: Math.round(totalPaid * 100) / 100,
        totalPending: Math.round(totalPending * 100) / 100,
        paidCount,
        unpaidCount,
        partiallyPaidCount
      }
    });
  } catch (err) {
    console.error('Error fetching invoices:', err);
    res.status(500).json({ error: 'Failed to fetch invoices' });
  }
});

// ============================================================
// 11. GET /api/quotations/:id
// Fetches full detail of a single quotation by ID or quotation_number
// ============================================================
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const isNumeric = /^\d+$/.test(id);
    const query = isNumeric
      ? 'SELECT q.*, u.full_name as sender_name, u.email as sender_email FROM quotations q LEFT JOIN users u ON q.created_by = u.id WHERE q.id = $1'
      : 'SELECT q.*, u.full_name as sender_name, u.email as sender_email FROM quotations q LEFT JOIN users u ON q.created_by = u.id WHERE q.quotation_number = $1';
    
    const { rows } = await db.query(query, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Quotation not found' });
    }
    res.json({ quotation: rows[0] });
  } catch (err) {
    console.error('Error fetching quotation details:', err);
    res.status(500).json({ error: 'Failed to fetch quotation.' });
  }
});

// ============================================================
// 12. PUT /api/quotations/:id
// Updates an existing quotation (e.g. editing draft or updating terms)
// ============================================================
router.put('/:id', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows: existingRows } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (existingRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found' });
    }
    const current = existingRows[0];

    const {
      clientName = current.client_name,
      clientEmail = current.client_email,
      salesEmail = current.sales_email,
      branch = current.branch || 'Head Office',
      referenceNumber = current.reference_number || '',
      quoteDate = current.quote_date,
      validUntil = current.valid_until,
      salesperson = current.salesperson || current.sales_email,
      projectName = current.project_name || '',
      subject = current.subject || '',
      items = current.items || [],
      subtotal,
      taxPercent = current.tax_percent || 18,
      taxAmount,
      grandTotal,
      customerNotes = current.customer_notes || '',
      termsConditions = current.terms_conditions || '',
      discountPercent = current.discount_percent || 0,
      discountAmount = current.discount_amount || 0,
      tdsTcsType = current.tds_tcs_type || '',
      tdsTcsRate = current.tds_tcs_rate,
      tdsTcsAmount = current.tds_tcs_amount || 0,
      adjustment = current.adjustment || 0,
      roundOff = current.round_off || 0,
      attachments = current.attachments || [],
      pdfTemplate = current.pdf_template || 'WOD',
      status = current.status,
      clientGstin = current.client_gstin || '',
      clientBillingAddress = current.billing_address || ''
    } = req.body;

    const computedSubtotal = subtotal !== undefined && subtotal !== null && !isNaN(parseFloat(subtotal))
      ? parseFloat(subtotal)
      : (Array.isArray(items) ? items : []).reduce((sum, it) => sum + ((parseFloat(it.rate || it.unitPrice) || 0) * (parseFloat(it.quantity) || 1) - (parseFloat(it.discount) || 0)), 0);

    const computedTaxPercent = parseFloat(taxPercent) || 18;
    const computedTaxAmount = taxAmount !== undefined && taxAmount !== null && !isNaN(parseFloat(taxAmount))
      ? parseFloat(taxAmount)
      : Math.round(computedSubtotal * (computedTaxPercent / 100) * 100) / 100;

    const computedAdjustment = parseFloat(adjustment) || 0;
    const computedRoundOff = parseFloat(roundOff) || 0;
    const computedTdsTcs = parseFloat(tdsTcsAmount) || 0;

    const computedGrandTotal = grandTotal !== undefined && grandTotal !== null && !isNaN(parseFloat(grandTotal))
      ? parseFloat(grandTotal)
      : Math.round((computedSubtotal + computedTaxAmount - (tdsTcsType === 'tds' ? computedTdsTcs : -computedTdsTcs) + computedAdjustment + computedRoundOff) * 100) / 100;

    const updateQuery = `
      UPDATE quotations SET
        client_name = $1,
        client_email = $2,
        sales_email = $3,
        branch = $4,
        reference_number = $5,
        quote_date = $6,
        valid_until = $7,
        salesperson = $8,
        project_name = $9,
        subject = $10,
        items = $11,
        subtotal = $12,
        tax_percent = $13,
        tax_amount = $14,
        grand_total = $15,
        customer_notes = $16,
        terms_conditions = $17,
        discount_percent = $18,
        discount_amount = $19,
        tds_tcs_type = $20,
        tds_tcs_rate = $21,
        tds_tcs_amount = $22,
        adjustment = $23,
        round_off = $24,
        attachments = $25,
        pdf_template = $26,
        status = $27,
        client_gstin = $28,
        billing_address = $29,
        updated_at = NOW()
      WHERE id = $30
      RETURNING *
    `;

    const { rows: [updatedQuote] } = await client.query(updateQuery, [
      clientName,
      clientEmail,
      salesEmail,
      branch,
      referenceNumber,
      quoteDate,
      validUntil,
      salesperson,
      projectName,
      subject,
      JSON.stringify(items),
      computedSubtotal,
      computedTaxPercent,
      computedTaxAmount,
      computedGrandTotal,
      customerNotes,
      termsConditions,
      parseFloat(discountPercent) || 0,
      parseFloat(discountAmount) || 0,
      tdsTcsType,
      tdsTcsRate ? parseFloat(tdsTcsRate) : null,
      computedTdsTcs,
      computedAdjustment,
      computedRoundOff,
      JSON.stringify(attachments),
      pdfTemplate,
      status,
      clientGstin,
      clientBillingAddress,
      id
    ]);

    await client.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.id,
      'update_quotation',
      'quotation',
      id,
      `Updated Quotation #${updatedQuote.quotation_number} (${updatedQuote.status})`
    ]);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updatedQuote,
      message: `Quotation #${updatedQuote.quotation_number} updated successfully.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error updating quotation:', err);
    res.status(500).json({ error: 'Failed to update quotation: ' + err.message });
  } finally {
    client.release();
  }
});

// ============================================================
// 13. POST /api/quotations/:id/convert-to-invoice
// Converts quotation to an invoice (assigns sequential invoice_number, sets status to 'invoiced', sets renewal confirmation)
// ============================================================
router.post('/:id/convert-to-invoice', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found' });
    }
    const quote = rows[0];

    // Validate quotation status: Only allowed if quote has already been sent to client
    if (quote.status === 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'This quotation is still in draft state. It must be sent to the client before converting to an invoice.'
      });
    }

    if (quote.status === 'invoiced' || quote.invoice_number) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Quotation #${quote.quotation_number} has already been converted to Invoice #${quote.invoice_number || 'INV'}.`
      });
    }

    if (!['sent', 'agreed'].includes(quote.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot convert quotation with status "${quote.status}" to an invoice. Quotation must be sent to the client first.`
      });
    }

    // Determine sequential invoice number if not already present
    let invoiceNum = quote.invoice_number;
    if (!invoiceNum) {
      const { rows: seqRows } = await client.query(`
        SELECT invoice_number 
        FROM quotations 
        WHERE invoice_number LIKE 'INV/26-27/%' 
        ORDER BY id DESC LIMIT 1
      `);
      let nextSeq = 1;
      if (seqRows.length > 0 && seqRows[0].invoice_number) {
        const parts = seqRows[0].invoice_number.split('/');
        const lastNum = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(lastNum)) nextSeq = lastNum + 1;
      }
      invoiceNum = `INV/26-27/${String(nextSeq).padStart(4, '0')}`;
    }

    const dueDate = req.body?.dueDate || new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const paymentTerms = req.body?.paymentTerms || 'Net 15';

    // Update quote status to invoiced with invoice details
    const { rows: [updatedQuote] } = await client.query(`
      UPDATE quotations 
      SET status = 'invoiced',
          invoice_number = COALESCE(invoice_number, $1),
          invoiced_at = COALESCE(invoiced_at, NOW()),
          due_date = COALESCE(due_date, $2::date),
          payment_terms = COALESCE(payment_terms, $3),
          payment_status = COALESCE(payment_status, 'unpaid'),
          amount_paid = COALESCE(amount_paid, 0),
          payment_history = COALESCE(payment_history, '[]'::jsonb),
          updated_at = NOW() 
      WHERE id = $4 
      RETURNING *
    `, [invoiceNum, dueDate, paymentTerms, id]);

    // Update corresponding renewals
    await client.query(`
      UPDATE renewals 
      SET renewal_confirmation = 'confirmed',
          status = 'Renewed',
          updated_at = NOW()
      WHERE quotation_number = $1
    `, [quote.quotation_number]);

    // Log Activity
    await client.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.id,
      'convert_to_invoice',
      'quotation',
      id,
      `Converted Quotation #${quote.quotation_number} to Invoice #${invoiceNum} for ${quote.client_name}`
    ]);

    // Create Notification
    await client.query(`
      INSERT INTO notifications (user_id, role, title, message, type, link)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      req.user.id,
      req.user.role,
      `Quotation #${quote.quotation_number} Converted to Invoice #${invoiceNum}`,
      `Commercial invoice #${invoiceNum} created for ${quote.client_name}. Renewals marked as confirmed.`,
      'success',
      '/quotations?tab=invoices'
    ]);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updatedQuote,
      invoiceNumber: invoiceNum,
      message: `Quotation #${quote.quotation_number} successfully converted to Invoice #${invoiceNum}.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error converting quotation to invoice:', err);
    res.status(500).json({ error: 'Failed to convert quotation to invoice.' });
  } finally {
    client.release();
  }
});

// ============================================================
// 13b. POST /api/quotations/:id/payments
// Records a payment receipt against an invoice/quotation
// ============================================================
router.post('/:id/payments', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const {
      amount,
      paymentDate = new Date().toISOString().split('T')[0],
      paymentMode = 'Bank Transfer',
      referenceNumber = '',
      bankAccount = 'HDFC Bank - 50200081531173 (Ayanavaram)',
      notes = ''
    } = req.body;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Please enter a valid positive payment amount.' });
    }

    const { rows } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation/Invoice not found.' });
    }
    const quote = rows[0];

    const currentPaid = parseFloat(quote.amount_paid) || 0;
    const grandTotal = parseFloat(quote.grand_total) || 0;
    const newPaid = Math.round((currentPaid + parsedAmount) * 100) / 100;
    const newPaymentStatus = newPaid >= grandTotal ? 'paid' : 'partially_paid';

    let history = [];
    if (Array.isArray(quote.payment_history)) {
      history = quote.payment_history;
    } else if (typeof quote.payment_history === 'string') {
      try { history = JSON.parse(quote.payment_history); } catch { history = []; }
    }

    const paymentRecord = {
      id: 'PAY-' + Date.now(),
      amount: parsedAmount,
      paymentDate,
      paymentMode,
      referenceNumber,
      bankAccount,
      notes,
      recordedBy: req.user.full_name || req.user.username || 'System User',
      recordedAt: new Date().toISOString()
    };
    history.push(paymentRecord);

    const { rows: [updated] } = await client.query(`
      UPDATE quotations
      SET amount_paid = $1,
          payment_status = $2,
          payment_history = $3::jsonb,
          updated_at = NOW()
      WHERE id = $4
      RETURNING *
    `, [newPaid, newPaymentStatus, JSON.stringify(history), id]);

    // Log Activity
    await client.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [
      req.user.id,
      'record_payment',
      'quotation',
      id,
      `Recorded payment of ₹${parsedAmount.toLocaleString('en-IN')} for ${quote.invoice_number || quote.quotation_number} (${newPaymentStatus})`
    ]);

    await client.query('COMMIT');

    res.json({
      success: true,
      quotation: updated,
      payment: paymentRecord,
      message: `Payment of ₹${parsedAmount.toLocaleString('en-IN')} recorded successfully!`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording payment:', err);
    res.status(500).json({ error: 'Failed to record payment.' });
  } finally {
    client.release();
  }
});

// ============================================================
// 14. POST /api/quotations/:id/status
// Updates quote status (e.g. 'draft', 'sent', 'accepted', 'declined', 'expired', 'invoiced')
// ============================================================
router.post('/:id/status', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const validStatuses = ['draft', 'sent', 'accepted', 'declined', 'expired', 'invoiced', 'agreed', 'disagreed', 'superseded'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status: ${status}. Must be one of: ${validStatuses.join(', ')}` });
    }

    const { rows } = await db.query(
      'UPDATE quotations SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [status, id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Quotation not found' });

    res.json({
      success: true,
      quotation: rows[0],
      message: `Quotation #${rows[0].quotation_number} marked as ${status.toUpperCase()}.`
    });
  } catch (err) {
    console.error('Error updating quotation status:', err);
    res.status(500).json({ error: 'Failed to update quotation status.' });
  }
});

// ============================================================
// 15. POST /api/quotations/:id/duplicate
// Clones quote with a new quote number and 'draft' status
// ============================================================
router.post('/:id/duplicate', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found' });
    }
    const orig = rows[0];

    const fy = getFiscalYearCode();
    const { rows: countRows } = await client.query('SELECT COUNT(*) as cnt FROM quotations');
    const seq = parseInt(countRows[0]?.cnt || 0, 10) + 1;
    const newQuoteNumber = `QT/${fy}/${String(seq).padStart(4, '0')}`;
    const newResponseToken = crypto.randomBytes(32).toString('hex');

    const insertQuery = `
      INSERT INTO quotations (
        quotation_number, client_name, client_email, sales_email, created_by, department_id,
        items, subtotal, tax_percent, tax_amount, grand_total,
        valid_until, status, response_token, ai_pitch, ai_pricing_strategy,
        version, parent_quote_id, tenant_id, is_new_client, contact_person,
        contact_number, client_gstin, billing_address,
        branch, reference_number, quote_date, salesperson, project_name, subject,
        customer_notes, terms_conditions, discount_percent, discount_amount,
        tds_tcs_type, tds_tcs_rate, tds_tcs_amount, adjustment, round_off,
        attachments, pdf_template, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, 'draft', $13, $14, $15,
        1, NULL, $16, $17, $18,
        $19, $20, $21,
        $22, $23, CURRENT_DATE, $24, $25, $26,
        $27, $28, $29, $30,
        $31, $32, $33, $34, $35,
        $36, $37, NOW(), NOW()
      )
      RETURNING *
    `;

    const { rows: [clonedQuote] } = await client.query(insertQuery, [
      newQuoteNumber,
      orig.client_name,
      orig.client_email,
      req.user.email,
      req.user.id,
      orig.department_id,
      orig.items,
      orig.subtotal,
      orig.tax_percent,
      orig.tax_amount,
      orig.grand_total,
      new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      newResponseToken,
      orig.ai_pitch,
      orig.ai_pricing_strategy,
      orig.tenant_id,
      orig.is_new_client,
      orig.contact_person,
      orig.contact_number,
      orig.client_gstin,
      orig.billing_address,
      orig.branch || 'Head Office',
      orig.reference_number || '',
      orig.salesperson || req.user.full_name,
      orig.project_name || '',
      orig.subject || '',
      orig.customer_notes || '',
      orig.terms_conditions || '',
      orig.discount_percent || 0,
      orig.discount_amount || 0,
      orig.tds_tcs_type || '',
      orig.tds_tcs_rate,
      orig.tds_tcs_amount || 0,
      orig.adjustment || 0,
      orig.round_off || 0,
      orig.attachments || '[]',
      orig.pdf_template || 'WOD'
    ]);

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      quotation: clonedQuote,
      message: `Cloned Quotation as #${newQuoteNumber} (Draft)`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error duplicating quotation:', err);
    res.status(500).json({ error: 'Failed to duplicate quotation: ' + err.message });
  } finally {
    client.release();
  }
});

// ============================================================
// 16. DELETE /api/quotations/:id
// Deletes a quotation and unlinks from renewals
// ============================================================
router.delete('/:id', authenticateToken, async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const { rows } = await client.query('SELECT * FROM quotations WHERE id = $1', [id]);
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Quotation not found' });
    }
    const quote = rows[0];

    // Unlink renewals
    await client.query(`
      UPDATE renewals
      SET quotation_number = NULL,
          renewal_confirmation = 'not_sent',
          updated_at = NOW()
      WHERE quotation_number = $1
    `, [quote.quotation_number]);

    // Delete quotation
    await client.query('DELETE FROM quotations WHERE id = $1', [id]);

    await client.query('COMMIT');
    res.json({ success: true, message: `Quotation #${quote.quotation_number} deleted.` });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error deleting quotation:', err);
    res.status(500).json({ error: 'Failed to delete quotation.' });
  } finally {
    client.release();
  }
});

export default router;
