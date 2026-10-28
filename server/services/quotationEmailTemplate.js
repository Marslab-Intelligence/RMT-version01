/**
 * Generates the identical, pixel-perfect HTML quotation template matching
 * the application's ZohoQuotePaper interface with direct 1-click acceptance.
 */

// Helper to convert number to Indian Rupee Words
function numberToIndianWords(num) {
  if (!num || isNaN(num)) return 'Zero Rupees Only';
  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty ', 'Thirty ', 'Forty ', 'Fifty ', 'Sixty ', 'Seventy ', 'Eighty ', 'Ninety '];
  const integerPart = Math.floor(Math.abs(num));
  if (integerPart === 0) return 'Zero Rupees Only';
  const n = ('000000000' + integerPart).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return `Indian Rupee ${integerPart} Only`;
  let str = '';
  str += (Number(n[1]) !== 0) ? (Number(n[1]) < 20 ? a[Number(n[1])] : b[Number(n[1][0])] + a[Number(n[1][1])]) + 'Crore ' : '';
  str += (Number(n[2]) !== 0) ? (Number(n[2]) < 20 ? a[Number(n[2])] : b[Number(n[2][0])] + a[Number(n[2][1])]) + 'Lakh ' : '';
  str += (Number(n[3]) !== 0) ? (Number(n[3]) < 20 ? a[Number(n[3])] : b[Number(n[3][0])] + a[Number(n[3][1])]) + 'Thousand ' : '';
  str += (Number(n[4]) !== 0) ? a[Number(n[4])] + 'Hundred ' : '';
  str += (Number(n[5]) !== 0) ? ((str !== '') ? 'and ' : '') + (Number(n[5]) < 20 ? a[Number(n[5])] : b[Number(n[5][0])] + a[Number(n[5][1])]) : '';
  return 'Indian Rupee ' + str.replace(/\s+/g, ' ').trim() + ' Only';
}

function formatIndianDate(d) {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function generateQuotationEmailHtml({
  quoteNumber,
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
  quoteDate = null,
  branch = 'Head Office',
  companyName = 'MarsLab Technologies Pvt Ltd',
  companyGstin = '33AABCM8291M1Z5',
  companyPan = 'AABCM8291M',
  billingAddress = '',
  clientGstin = '',
  termsConditions = '',
  responseToken,
  frontendUrl,
  version = 1,
  status = 'sent',
  previousGrandTotal = null,
  forPdf = false,
}) {
  const baseAppUrl = frontendUrl || process.env.FRONTEND_URL || 'http://localhost:3001';
  
  // 1-Click Instant Action Endpoints
  const agreeUrl = `${baseAppUrl}/api/quotations/one-click-respond?token=${encodeURIComponent(responseToken)}&action=agree`;
  const disagreeUrl = `${baseAppUrl}/api/quotations/one-click-respond?token=${encodeURIComponent(responseToken)}&action=disagree`;

  const numSubtotal = parseFloat(subtotal) || 0;
  const numTax = parseFloat(taxAmount) || (numSubtotal * 0.18);
  const numGrandTotal = parseFloat(grandTotal) || (numSubtotal + numTax);
  const halfTax = Math.round((numTax / 2) * 100) / 100;

  const formattedSubtotal = numSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formattedCgst = halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formattedSgst = halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formattedGrandTotal = numGrandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const wordsTotal = numberToIndianWords(numGrandTotal);

  const formattedQuoteDate = formatIndianDate(quoteDate || new Date());
  const formattedValidUntil = formatIndianDate(validUntil || new Date(Date.now() + 15 * 86400000));

  // Determine Ribbon text & color
  let ribbonText = 'Sent';
  let ribbonBg = '#2563eb';
  if (status === 'agreed' || status === 'accepted') {
    ribbonText = 'Accepted';
    ribbonBg = '#0d9488';
  } else if (status === 'disagreed' || status === 'rejected') {
    ribbonText = 'Revision Req.';
    ribbonBg = '#e11d48';
  } else if (status === 'invoiced' || status === 'paid') {
    ribbonText = 'Invoiced';
    ribbonBg = '#16a34a';
  }

  // Revision comparison banner
  let revisionBannerHtml = '';
  if (version > 1) {
    let diffText = '';
    if (previousGrandTotal && previousGrandTotal !== numGrandTotal) {
      const diff = numGrandTotal - previousGrandTotal;
      const pct = Math.abs((diff / previousGrandTotal) * 100).toFixed(1);
      if (diff < 0) {
        diffText = ` (₹${Math.abs(diff).toLocaleString('en-IN')} / ${pct}% savings compared to previous quotation)`;
      } else {
        diffText = ` (+₹${diff.toLocaleString('en-IN')} scope adjustments)`;
      }
    }
    revisionBannerHtml = `
      <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 8px; padding: 12px 18px; margin-bottom: 24px;">
        <span style="display: inline-block; background-color: #16a34a; color: #ffffff; font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 12px; margin-right: 8px; text-transform: uppercase;">
          Revision #${version}
        </span>
        <span style="font-size: 13px; color: #15803d; font-weight: 600;">
          Updated quotation revised as per your feedback and commercial discussion${diffText}.
        </span>
      </div>
    `;
  }

  // Render items rows matching ZohoQuotePaper table exactly
  const itemsHtml = (items || []).map((it, idx) => {
    const qty = it.quantity || 1;
    const rate = parseFloat(it.rate || it.unitPrice || 0);
    const amount = parseFloat(it.amount || it.totalPrice || (qty * rate));
    const hsnSac = it.hsn_sac || it.hsnSac || '998315';
    const sName = it.service_name || it.service || 'Cloud & Enterprise Licensing';
    const sDesc = it.description ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;">${it.description}</div>` : '';

    return `
      <tr style="border-bottom: 1px solid #e2e8f0; background-color: ${idx % 2 === 0 ? '#ffffff' : '#fafafa'};">
        <td style="padding: 10px 12px; font-size: 12px; color: #64748b; text-align: center;">${idx + 1}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #1e293b; font-weight: 600;">
          ${sName}
          ${sDesc}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #64748b; text-align: center; font-family: monospace;">${hsnSac}</td>
        <td style="padding: 10px 12px; font-size: 12px; color: #334155; text-align: center; font-weight: 600;">${qty}</td>
        <td style="padding: 10px 12px; font-size: 12px; color: #334155; text-align: right; font-family: -apple-system, sans-serif;">₹${rate.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #0f172a; text-align: right; font-weight: 700; font-family: -apple-system, sans-serif;">₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
      </tr>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Quotation #${quoteNumber}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <!-- Main Paper Container matching ZohoQuotePaper -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:760px;background-color:#ffffff;border-radius:4px;overflow:hidden;box-shadow:0 10px 25px rgba(0,0,0,0.06);border:1px solid #e2e8f0;position:relative;">
          
          <!-- Top Watermark Live Status Ribbon -->
          <tr>
            <td style="padding:0;line-height:0;background-color:#ffffff;position:relative;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="padding:12px 24px;background-color:${ribbonBg};color:#ffffff;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;">
                    ${ribbonText} • QUOTATION #${quoteNumber}
                  </td>
                  <td align="right" style="padding:12px 24px;background-color:${ribbonBg};color:#ffffff;font-size:11px;font-weight:600;opacity:0.9;">
                    Issued: ${formattedQuoteDate}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Letterhead Header -->
          <tr>
            <td style="padding:32px 36px 20px 36px;border-bottom:1px solid #f1f5f9;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="top" style="padding-right:16px;">
                    <div style="font-size:24px;font-weight:900;letter-spacing:0.5px;color:#a32a2a;text-transform:uppercase;font-family:sans-serif;">
                      ${companyName}
                    </div>
                    <div style="font-size:12px;color:#475569;margin-top:6px;line-height:1.5;">
                      <strong>${companyName}</strong><br/>
                      ${companyGstin ? `GSTIN: <span style="font-family:monospace;font-weight:600;color:#1e293b;">${companyGstin}</span><br/>` : ''}
                      ${companyPan ? `PAN: <span style="font-family:monospace;font-weight:600;color:#1e293b;">${companyPan}</span>` : ''}
                    </div>
                  </td>
                  <td valign="top" align="right">
                    <div style="font-size:28px;font-weight:normal;color:#a32a2a;font-family:Georgia,Cambria,'Times New Roman',serif;letter-spacing:0.5px;">
                      Quotation
                    </div>
                    <div style="margin-top:4px;font-size:13px;color:#1e293b;font-weight:700;">
                      Quote# <span style="font-family:monospace;color:#0f172a;">${quoteNumber}</span>
                    </div>
                    <div style="font-size:12px;color:#64748b;margin-top:2px;">
                      Branch: <span style="color:#334155;">${branch}</span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Customer / Billed To Block -->
          <tr>
            <td style="padding:24px 36px 16px 36px;">
              ${revisionBannerHtml}
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="top">
                    <div style="font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">
                      Billed To
                    </div>
                    <div style="font-size:16px;font-weight:800;color:#1d4ed8;margin-top:4px;">
                      ${clientName}
                    </div>
                    ${billingAddress ? `<div style="font-size:12px;color:#475569;margin-top:4px;line-height:1.4;">${billingAddress}</div>` : ''}
                    ${clientGstin ? `<div style="font-size:12px;color:#334155;margin-top:3px;font-weight:600;">GSTIN: <span style="font-family:monospace;">${clientGstin}</span></div>` : ''}
                    <div style="font-size:12px;color:#64748b;margin-top:2px;">
                      Email: <span style="color:#334155;">${clientEmail}</span>
                    </div>
                  </td>
                  <td valign="top" align="right" style="padding-left:16px;">
                    <div style="font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">
                      Commercial Advisor
                    </div>
                    <div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:4px;">
                      ${salesName || 'Account Executive'}
                    </div>
                    <div style="font-size:12px;color:#64748b;margin-top:2px;">
                      ${salesEmail || 'operations@marslab.work'}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Terracotta 3-Column Dates & Salesperson Bar -->
          <tr>
            <td style="padding:0 36px 20px 36px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:3px;overflow:hidden;">
                <tr style="background-color:#a32a2a;color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.5px;">
                  <td width="33%" style="padding:8px 14px;">Quote Date</td>
                  <td width="33%" style="padding:8px 14px;">Expiry Date</td>
                  <td width="34%" style="padding:8px 14px;">Sales Representative</td>
                </tr>
                <tr style="background-color:#ffffff;font-size:12px;color:#1e293b;font-weight:600;">
                  <td style="padding:8px 14px;border-right:1px solid #f1f5f9;">${formattedQuoteDate}</td>
                  <td style="padding:8px 14px;border-right:1px solid #f1f5f9;color:#b91c1c;">${formattedValidUntil}</td>
                  <td style="padding:8px 14px;">${salesName || 'Authorized Specialist'}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Items Schedule Table matching ZohoQuotePaper -->
          <tr>
            <td style="padding:0 36px 24px 36px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:3px;overflow:hidden;border-collapse:collapse;">
                <thead>
                  <tr style="background-color:#a32a2a;color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.5px;">
                    <th style="padding:10px 12px;width:38px;text-align:center;">Sl.</th>
                    <th style="padding:10px 12px;text-align:left;">Service Details &amp; Description</th>
                    <th style="padding:10px 12px;width:75px;text-align:center;">HSN/SAC</th>
                    <th style="padding:10px 12px;width:50px;text-align:center;">Qty</th>
                    <th style="padding:10px 12px;width:95px;text-align:right;">Rate</th>
                    <th style="padding:10px 12px;width:105px;text-align:right;">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsHtml}
                </tbody>
              </table>
            </td>
          </tr>

          <!-- Totals, GST Breakdown & Indian Rupee Words -->
          <tr>
            <td style="padding:0 36px 28px 36px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="50%" valign="top" style="padding-right:20px;">
                    <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">
                      Total in Words:
                    </div>
                    <div style="font-size:12px;font-weight:700;color:#0f172a;line-height:1.4;background-color:#f8fafc;padding:10px 14px;border-radius:4px;border:1px solid #e2e8f0;">
                      ${wordsTotal}
                    </div>

                    <div style="margin-top:16px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:12px 14px;">
                      <div style="font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:6px;">
                        Bank Transfer Details
                      </div>
                      <div style="font-size:11px;color:#475569;line-height:1.5;">
                        <strong>Bank:</strong> HDFC Bank Ltd<br/>
                        <strong>Account No:</strong> 50200081531173<br/>
                        <strong>IFSC Code:</strong> HDFC0000128 (Ayanavaram Branch)<br/>
                        <strong>UPI ID:</strong> marslab@hdfcbank
                      </div>
                    </div>
                  </td>
                  <td width="50%" valign="top">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:4px;overflow:hidden;background-color:#ffffff;">
                      <tr>
                        <td style="padding:8px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #f1f5f9;">Subtotal:</td>
                        <td align="right" style="padding:8px 14px;font-size:12px;color:#1e293b;font-weight:600;border-bottom:1px solid #f1f5f9;">₹${formattedSubtotal}</td>
                      </tr>
                      <tr>
                        <td style="padding:8px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #f1f5f9;">CGST (9%):</td>
                        <td align="right" style="padding:8px 14px;font-size:12px;color:#1e293b;font-weight:600;border-bottom:1px solid #f1f5f9;">₹${formattedCgst}</td>
                      </tr>
                      <tr>
                        <td style="padding:8px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #f1f5f9;">SGST (9%):</td>
                        <td align="right" style="padding:8px 14px;font-size:12px;color:#1e293b;font-weight:600;border-bottom:1px solid #f1f5f9;">₹${formattedSgst}</td>
                      </tr>
                      <tr style="background-color:#fef2f2;">
                        <td style="padding:10px 14px;font-size:14px;color:#a32a2a;font-weight:800;">Total (INR):</td>
                        <td align="right" style="padding:10px 14px;font-size:16px;color:#a32a2a;font-weight:800;">₹${formattedGrandTotal}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${!forPdf ? `
          <!-- 1-CLICK INSTANT DECISION ACTIONS IN EMAIL -->
          <tr>
            <td style="padding:24px 36px;background:linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);border-top:1.5px solid #e2e8f0;text-align:center;">
              <div style="font-size:16px;font-weight:800;color:#0f172a;margin-bottom:6px;">
                Direct 1-Click Quotation Confirmation
              </div>
              <div style="font-size:12px;color:#64748b;margin-bottom:20px;max-width:500px;margin-left:auto;margin-right:auto;">
                Click below to instantly accept or decline directly from this email. No new login or multi-step navigation required.
              </div>

              <table align="center" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <!-- INSTANT AGREE BUTTON -->
                  <td style="padding:0 8px;">
                    <a href="${agreeUrl}" target="_self" style="display:inline-block;background-color:#16a34a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800;padding:14px 28px;border-radius:8px;box-shadow:0 4px 12px rgba(22,163,74,0.35);text-align:center;">
                      ✓ Accept &amp; Confirm Quotation
                    </a>
                  </td>
                  <!-- INSTANT DECLINE BUTTON -->
                  <td style="padding:0 8px;">
                    <a href="${disagreeUrl}" target="_self" style="display:inline-block;background-color:#ffffff;color:#dc2626;border:1.5px solid #ef4444;text-decoration:none;font-size:14px;font-weight:800;padding:13px 22px;border-radius:8px;box-shadow:0 2px 6px rgba(0,0,0,0.05);text-align:center;">
                      ✕ Request Revision
                    </a>
                  </td>
                </tr>
              </table>

              <div style="margin-top:16px;font-size:11px;color:#94a3b8;">
                🔒 Secured with 1-click token validation. Quotation PDF is attached for your records.
              </div>
            </td>
          </tr>
          ` : ''}

          <!-- Footer & Signatory Block -->
          <tr>
            <td style="padding:20px 36px;border-top:1px solid #f1f5f9;background-color:#ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="top" style="font-size:11px;color:#64748b;line-height:1.5;max-width:380px;">
                    <strong>Terms &amp; Conditions:</strong><br/>
                    1. Quotation is valid for 15 days from the date of issue.<br/>
                    2. Payment terms: Net 30 days from invoice issuance.<br/>
                    3. Continuous SLA coverage activates immediately upon acceptance.
                  </td>
                  <td valign="bottom" align="right" style="padding-left:16px;">
                    <div style="font-size:11px;color:#64748b;margin-bottom:24px;">
                      For <strong>${companyName}</strong>
                    </div>
                    <div style="font-size:12px;font-weight:800;color:#0f172a;border-top:1px solid #cbd5e1;display:inline-block;padding-top:4px;min-width:140px;text-align:center;">
                      Authorized Signatory
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
