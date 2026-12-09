/**
 * Intelligent Vendor Pricing Sheet Extractor for RMT
 * Automatically identifies:
 * 1. Vendor (Microsoft, Google, Veeam, Sophos, Cisco, AWS, Adobe, Zoom, etc.)
 * 2. Products, service plans, procurement/purchase costs, ERP/sales prices
 * 3. Margins, SKUs, and categories
 */
import { checkNemotronHealth } from './nemotronService.js';
import axios from 'axios';
import pool from '../db.js';

const DGX_BASE_URL = process.env.NEMOTRON_BASE_URL || process.env.OPENAI_BASE_URL || 'http://127.0.0.1:14000/v1';
const DGX_API_KEY = process.env.NEMOTRON_API_KEY || process.env.OPENAI_API_KEY || '';
const DGX_MODELS = (process.env.NEMOTRON_MODEL || process.env.OPENAI_MODEL || 'nemotron-lightning')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);
const DGX_MODEL = DGX_MODELS[0] || 'nemotron-lightning';

// Catalog of known vendor profiles and their distinctive product keywords
const KNOWN_VENDORS = [
  {
    name: 'Microsoft',
    aliases: ['msft', 'microsoft', 'ms', 'office 365', 'o365', 'm365', 'azure', 'csp'],
    category: 'Microsoft 365',
    keywords: ['microsoft', 'office 365', 'm365', 'business basic', 'business standard', 'business premium', 'e3', 'e5', 'f3', 'azure', 'intune', 'exchange online', 'teams', 'sharepoint', 'dynamics', 'copilot', 'power bi', 'visio', 'project plan']
  },
  {
    name: 'Google',
    aliases: ['google', 'google cloud', 'gsuite', 'g-suite', 'gsuite', 'workspace'],
    category: 'Google Workspace',
    keywords: ['google', 'workspace', 'gsuite', 'business starter', 'business standard', 'business plus', 'enterprise standard', 'enterprise plus', 'cloud identity', 'gemini for workspace', 'gcp', 'google vault']
  },
  {
    name: 'Veeam',
    aliases: ['veeam', 'veeam software', 'vbr'],
    category: 'Backup & Recovery',
    keywords: ['veeam', 'backup & replication', 'vbr', 'veeam data cloud', 'veeam backup for microsoft 365', 'veeam one', 'vaw', 'val', 'nas backup', 'universal license', 'vul']
  },
  {
    name: 'Sophos',
    aliases: ['sophos', 'sophos central', 'sophos ltd'],
    category: 'Endpoint Security',
    keywords: ['sophos', 'intercept x', 'xdr', 'edr', 'central endpoint', 'central server', 'xg firewall', 'xgs', 'mdr', 'complete', 'central email', 'phish threat', 'synchronised security']
  },
  {
    name: 'Cisco',
    aliases: ['cisco', 'meraki', 'webex', 'umbrella', 'duo'],
    category: 'Networking & Security',
    keywords: ['cisco', 'meraki', 'umbrella', 'webex', 'duo security', 'catalyst', 'anyconnect', 'secure endpoint', 'firepower', 'dna spaces', 'smartnet', 'enterprise agreement']
  },
  {
    name: 'Adobe',
    aliases: ['adobe', 'creative cloud', 'adobe systems'],
    category: 'Software & Creative',
    keywords: ['adobe', 'creative cloud', 'acrobat pro', 'acrobat standard', 'photoshop', 'illustrator', 'premiere pro', 'indesign', 'substance 3d', 'sign', 'document cloud', 'cce', 'cct']
  },
  {
    name: 'Zoom',
    aliases: ['zoom', 'zoom video'],
    category: 'SaaS & Communications',
    keywords: ['zoom', 'zoom one', 'zoom workplace', 'zoom meetings', 'zoom phone', 'zoom rooms', 'zoom webinar', 'whiteboard', 'ai companion']
  },
  {
    name: 'AWS',
    aliases: ['aws', 'amazon web services', 'amazon'],
    category: 'AWS',
    keywords: ['aws', 'amazon', 'ec2', 's3', 'rds', 'lambda', 'route 53', 'cloudfront', 'elastic compute', 'ebs', 'vpc']
  },
  {
    name: 'SentinelOne',
    aliases: ['sentinelone', 'sentinel one', 's1'],
    category: 'Endpoint Security',
    keywords: ['sentinelone', 'singularity', 'singularity complete', 'singularity control', 'singularity core', 'vigilance', 'identity']
  },
  {
    name: 'Acronis',
    aliases: ['acronis', 'cyber protect'],
    category: 'Acronis Backup',
    keywords: ['acronis', 'cyber protect', 'backup cloud', 'advanced backup', 'advanced security', 'advanced disaster recovery']
  },
  {
    name: 'CrowdStrike',
    aliases: ['crowdstrike', 'falcon'],
    category: 'Endpoint Security',
    keywords: ['crowdstrike', 'falcon', 'falcon pro', 'falcon enterprise', 'falcon complete', 'falcon insight', 'overwatch']
  },
  {
    name: 'Fortinet',
    aliases: ['fortinet', 'fortigate'],
    category: 'Networking & Security',
    keywords: ['fortinet', 'fortigate', 'forticlient', 'fortimail', 'forticare', 'fortiguard', 'utm']
  }
];

/**
 * Cleans a monetary or numeric string into a float
 * Handles: ₹ 1,234.50, $ 45.00, 1200, 1.200,00, etc.
 */
export function parseCleanNumber(val) {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim();
  if (!str) return 0;

  // Detect negative in parentheses: (120.00) -> -120.00
  const isParenNeg = str.startsWith('(') && str.endsWith(')');

  // Remove currency symbols, quotes, letters (except e for scientific if needed)
  let cleaned = str.replace(/[₹$€£\s]/g, '').replace(/,/g, '');
  if (isParenNeg) {
    cleaned = '-' + cleaned.replace(/[()]/g, '');
  }

  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : Math.round(num * 100) / 100;
}

/**
 * Normalizes text for matching
 */
function normalizeText(text) {
  return String(text || '').toLowerCase().trim();
}

/**
 * Detects currency from sheet cells / headers
 */
function detectCurrency(text) {
  const norm = String(text || '').toUpperCase();
  if (norm.includes('$') || norm.includes('USD')) return 'USD';
  if (norm.includes('€') || norm.includes('EUR')) return 'EUR';
  if (norm.includes('£') || norm.includes('GBP')) return 'GBP';
  return 'INR'; // Default in RMT is Indian Rupee (₹)
}

/**
 * Intelligent vendor detection from:
 * 1. File name
 * 2. Sheet names
 * 3. Text content / header cells
 * 4. Sample product names
 */
export function detectVendorFromContext(fileName, sheetNames, sampleRows, dbVendors = []) {
  const combinedContext = [
    fileName || '',
    ...(sheetNames || []),
    ...(sampleRows || []).slice(0, 25).flatMap(r => r.slice(0, 5).map(c => String(c || '')))
  ].join(' ').toLowerCase();

  // 1. Direct check against known vendor profiles
  let bestVendor = null;
  let highestScore = 0;
  let matchedKeyword = '';

  for (const v of KNOWN_VENDORS) {
    let score = 0;
    // Check aliases in file name (high weight)
    for (const alias of v.aliases) {
      const fnRe = new RegExp(`(^|[^a-z0-9])${alias}([^a-z0-9]|$)`, 'i');
      if (fnRe.test(fileName || '')) {
        score += 35;
      }
    }
    // Check sheet names
    for (const sh of sheetNames || []) {
      for (const alias of v.aliases) {
        if (sh.toLowerCase().includes(alias)) {
          score += 20;
        }
      }
    }
    // Check keyword occurrences in rows
    for (const kw of v.keywords) {
      if (combinedContext.includes(kw.toLowerCase())) {
        score += 10;
        matchedKeyword = kw;
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestVendor = v.name;
    }
  }

  // 2. Check DB vendors if no high score
  if (highestScore < 20 && dbVendors.length) {
    for (const dbv of dbVendors) {
      if (!dbv || dbv.length < 2) continue;
      const lower = dbv.toLowerCase();
      if ((fileName || '').toLowerCase().includes(lower)) {
        bestVendor = dbv;
        highestScore = 30;
        break;
      }
    }
  }

  // Determine confidence
  let confidence = 'low';
  if (highestScore >= 35) confidence = 'high';
  else if (highestScore >= 15) confidence = 'medium';

  return {
    vendor: bestVendor || 'Other Vendor',
    confidence,
    score: highestScore,
    matchedKeyword
  };
}

/**
 * Tests candidate rows to find the table Header row
 */
function findHeaderRow(rows) {
  let bestRowIndex = -1;
  let maxMatches = 0;
  let bestColMap = null;

  const productKeywords = ['product', 'item', 'description', 'offering', 'name', 'sku_name', 'license', 'part_name', 'service_name', 'software', 'edition', 'plan'];
  const skuKeywords = ['sku', 'part_number', 'part_no', 'part#', 'item_code', 'code', 'material_number'];
  const categoryKeywords = ['category', 'service', 'service_category', 'type', 'segment', 'family', 'product_line', 'department'];
  const costKeywords = ['purchase', 'partner_cost', 'cost', 'procurement', 'wholesale', 'buy_price', 'net_price', 'dealer_price', 'partner_price', 'inward', 'buy'];
  const priceKeywords = ['erp', 'erp_price', 'sales_cost', 'sale_price', 'msrp', 'retail', 'list_price', 'selling_price', 'mrp', 'end_user', 'customer_price', 'price'];

  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length < 2) continue;

    const colMap = {
      product: -1,
      sku: -1,
      category: -1,
      purchaseCost: -1,
      salesCost: -1,
      erpPrice: -1,
      listPrice: -1
    };

    let matches = 0;

    row.forEach((cell, colIdx) => {
      const text = normalizeText(cell);
      if (!text) return;

      if (colMap.product === -1 && productKeywords.some(kw => text.includes(kw))) {
        colMap.product = colIdx;
        matches += 2;
      } else if (colMap.sku === -1 && skuKeywords.some(kw => text.includes(kw))) {
        colMap.sku = colIdx;
        matches += 1;
      } else if (colMap.category === -1 && categoryKeywords.some(kw => text.includes(kw))) {
        colMap.category = colIdx;
        matches += 1;
      } else if (colMap.purchaseCost === -1 && costKeywords.some(kw => text.includes(kw))) {
        colMap.purchaseCost = colIdx;
        matches += 2;
      } else if (text.includes('erp') || text.includes('msrp')) {
        colMap.erpPrice = colIdx;
        matches += 2;
      } else if (priceKeywords.some(kw => text.includes(kw))) {
        if (colMap.salesCost === -1) {
          colMap.salesCost = colIdx;
          matches += 2;
        } else if (colMap.listPrice === -1) {
          colMap.listPrice = colIdx;
        }
      }
    });

    if (matches > maxMatches) {
      maxMatches = matches;
      bestRowIndex = r;
      bestColMap = colMap;
    }
  }

  // Fallback if no explicit header row matches well: infer from first row or search first row with text + number
  if (bestRowIndex === -1 || maxMatches < 2) {
    // Inspect rows 0-3
    for (let r = 0; r < Math.min(rows.length, 5); r++) {
      const row = rows[r] || [];
      const stringCols = [];
      const numCols = [];
      row.forEach((c, idx) => {
        const str = String(c || '').trim();
        if (!str) return;
        const num = parseCleanNumber(str);
        if (num > 0 && /^[₹$€£\d,.\s]+$/.test(str)) {
          numCols.push(idx);
        } else if (str.length > 2) {
          stringCols.push(idx);
        }
      });
      if (stringCols.length >= 1 && numCols.length >= 1) {
        bestRowIndex = r > 0 ? r - 1 : 0;
        bestColMap = {
          product: stringCols[0],
          sku: stringCols[1] !== undefined ? stringCols[1] : -1,
          category: -1,
          purchaseCost: numCols[0],
          salesCost: numCols[1] !== undefined ? numCols[1] : -1,
          erpPrice: -1,
          listPrice: -1
        };
        break;
      }
    }
  }

  return { headerRowIndex: bestRowIndex, colMap: bestColMap };
}

/**
 * Assigns an intelligent service category based on product name and vendor
 */
function inferServiceCategory(productName, vendor, categoryName) {
  if (categoryName && categoryName.trim().length > 1) {
    return categoryName.trim();
  }

  const pLower = (productName || '').toLowerCase();
  const vLower = (vendor || '').toLowerCase();

  if (vLower.includes('microsoft') || pLower.includes('m365') || pLower.includes('office 365') || pLower.includes('azure')) {
    return 'Microsoft 365';
  }
  if (vLower.includes('google') || pLower.includes('workspace') || pLower.includes('gsuite')) {
    return 'Google Workspace';
  }
  if (vLower.includes('veeam') || pLower.includes('veeam') || pLower.includes('backup')) {
    return 'Backup & Recovery';
  }
  if (vLower.includes('sophos') || pLower.includes('intercept x') || pLower.includes('antivirus') || pLower.includes('endpoint')) {
    return 'Endpoint Security';
  }
  if (vLower.includes('cisco') || pLower.includes('meraki') || pLower.includes('umbrella') || pLower.includes('firewall')) {
    return 'Networking & Security';
  }
  if (vLower.includes('aws') || pLower.includes('cloud') || pLower.includes('ec2')) {
    return 'AWS';
  }
  if (vLower.includes('adobe') || pLower.includes('creative cloud')) {
    return 'Software & Creative';
  }

  return 'Software & Services';
}

/**
 * Main Extraction Pipeline
 */
export async function extractVendorPricing({ sheets, fileName, dbVendors = [] }) {
  if (!sheets || !sheets.length) {
    throw new Error('No readable data sheets found in this file.');
  }

  // Select primary sheet (one with most rows)
  let primarySheet = sheets[0];
  for (const s of sheets) {
    if ((s.rows || []).length > (primarySheet.rows || []).length) {
      primarySheet = s;
    }
  }

  const sheetNames = sheets.map(s => s.name);
  const rows = primarySheet.rows || [];

  // Detect Vendor
  const vendorInfo = detectVendorFromContext(fileName, sheetNames, rows, dbVendors);
  let detectedVendor = vendorInfo.vendor;

  // Detect Currency
  const sampleText = rows.slice(0, 20).map(r => r.join(' ')).join(' ');
  const detectedCurrency = detectCurrency(sampleText + ' ' + fileName);

  // Find Header Row & Columns
  const { headerRowIndex, colMap } = findHeaderRow(rows);

  const startRow = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const extractedItems = [];

  for (let i = startRow; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || !r.length) continue;

    // Resolve Product Name
    let productName = '';
    if (colMap && colMap.product >= 0 && r[colMap.product] !== undefined) {
      productName = String(r[colMap.product] || '').trim();
    } else {
      // Find the first non-empty text string that looks like a product name
      for (const cell of r) {
        const s = String(cell || '').trim();
        if (s.length >= 3 && !/^[0-9.,₹$€£\s-]+$/.test(s)) {
          productName = s;
          break;
        }
      }
    }

    // Skip headers or invalid rows
    if (!productName || productName.length < 2) continue;
    const lowerP = productName.toLowerCase();
    if (['total', 'grand total', 'subtotal', 'terms', 'notes', 'confidential', 'page '].some(skip => lowerP.startsWith(skip))) {
      continue;
    }

    // Resolve Category
    let category = '';
    if (colMap && colMap.category >= 0 && r[colMap.category]) {
      category = String(r[colMap.category] || '').trim();
    }
    category = inferServiceCategory(productName, detectedVendor, category);

    // Resolve SKU / Description
    let sku = '';
    if (colMap && colMap.sku >= 0 && r[colMap.sku]) {
      sku = String(r[colMap.sku] || '').trim();
    }

    // Resolve Costs & Prices
    let purchaseCost = 0;
    let salesCost = 0;
    let erpPrice = 0;
    let listPrice = 0;

    if (colMap) {
      if (colMap.purchaseCost >= 0) purchaseCost = parseCleanNumber(r[colMap.purchaseCost]);
      if (colMap.salesCost >= 0) salesCost = parseCleanNumber(r[colMap.salesCost]);
      if (colMap.erpPrice >= 0) erpPrice = parseCleanNumber(r[colMap.erpPrice]);
      if (colMap.listPrice >= 0) listPrice = parseCleanNumber(r[colMap.listPrice]);
    }

    // Fallback if costs couldn't be mapped directly by header
    if (purchaseCost === 0 && salesCost === 0) {
      const numbers = [];
      r.forEach(c => {
        const num = parseCleanNumber(c);
        if (num > 0) numbers.push(num);
      });
      if (numbers.length === 1) {
        purchaseCost = numbers[0];
      } else if (numbers.length >= 2) {
        purchaseCost = Math.min(numbers[0], numbers[1]);
        salesCost = Math.max(numbers[0], numbers[1]);
      }
    }

    // If purchase cost exists but sales/ERP price is 0, provide smart recommended margin (+20%)
    if (purchaseCost > 0 && salesCost === 0 && erpPrice === 0) {
      salesCost = Math.round(purchaseCost * 1.25); // 20% margin on sales
      erpPrice = salesCost;
    } else if (salesCost > 0 && erpPrice === 0) {
      erpPrice = salesCost;
    } else if (erpPrice > 0 && salesCost === 0) {
      salesCost = erpPrice;
    }

    if (listPrice === 0) {
      listPrice = Math.max(salesCost, erpPrice, Math.round(purchaseCost * 1.3));
    }

    // Calculate Margin %
    let marginPercent = 0;
    if (salesCost > 0 && purchaseCost > 0) {
      marginPercent = Math.round(((salesCost - purchaseCost) / salesCost) * 1000) / 10;
    } else if (purchaseCost === 0 && salesCost > 0) {
      marginPercent = 100;
    }

    extractedItems.push({
      vendor: detectedVendor,
      product_name: productName,
      service_category: category,
      sku: sku,
      purchase_cost: purchaseCost,
      sales_cost: salesCost,
      erp_price: erpPrice,
      list_price: listPrice,
      margin_percent: marginPercent,
      description: sku ? `SKU: ${sku} (Extracted from ${fileName})` : `Extracted from ${fileName}`
    });
  }

  // AI-Assisted Vendor Refinement if low confidence and Nemotron is healthy
  if (vendorInfo.confidence === 'low' && extractedItems.length > 0) {
    try {
      const isHealthy = await checkNemotronHealth();
      if (isHealthy) {
        const sampleProducts = extractedItems.slice(0, 8).map(i => i.product_name).join(', ');
        const prompt = `Analyze these IT products and file name to determine the single primary software/hardware vendor:
File name: "${fileName}"
Sample products: ${sampleProducts}
Known vendors: Microsoft, Google, Veeam, Sophos, Cisco, Adobe, Zoom, AWS, SentinelOne, Acronis, CrowdStrike, Fortinet.
Respond ONLY with a JSON object: {"vendor": "Vendor Name", "confidence": "high"}`;

        const aiRes = await axios.post(
          `${DGX_BASE_URL}/chat/completions`,
          {
            model: DGX_MODEL,
            messages: [{ role: 'user', content: prompt }],
            max_tokens: 150,
            temperature: 0.1,
            response_format: { type: 'json_object' }
          },
          { headers: { Authorization: `Bearer ${DGX_API_KEY}` }, timeout: 5000 }
        );

        const content = aiRes.data?.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content);
          if (parsed.vendor) {
            detectedVendor = parsed.vendor;
            vendorInfo.confidence = 'high';
            // update items with the refined vendor
            extractedItems.forEach(item => {
              item.vendor = detectedVendor;
              item.service_category = inferServiceCategory(item.product_name, detectedVendor, item.service_category);
            });
          }
        }
      }
    } catch (aiErr) {
      console.warn('[vendorPricingExtractor] AI vendor refinement skipped:', aiErr.message);
    }
  }

  // Summary Metrics
  const totalCost = extractedItems.reduce((acc, i) => acc + (i.purchase_cost || 0), 0);
  const totalSales = extractedItems.reduce((acc, i) => acc + (i.sales_cost || 0), 0);
  const avgMargin = totalSales > 0 ? Math.round(((totalSales - totalCost) / totalSales) * 1000) / 10 : 20.0;

  const categoriesFound = [...new Set(extractedItems.map(i => i.service_category))];

  return {
    success: true,
    fileName,
    detectedVendor,
    confidence: vendorInfo.confidence,
    currency: detectedCurrency,
    totalItems: extractedItems.length,
    averageMargin: avgMargin,
    categoriesFound,
    items: extractedItems,
    sheetName: primarySheet.name
  };
}

