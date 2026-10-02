/**
 * Generates high-converting, professional HTML email templates for client renewal quotations
 * with embedded interactive "Agree" and "Disagree / Request Changes" response buttons.
 */

export function generateQuotationEmailHtml({
  quoteNumber,
  clientName,
  clientEmail,
  salesEmail,
  salesName,
  items,
  subtotal,
  taxPercent = 18,
  taxAmount,
  grandTotal,
  validUntil,
  aiPitch,
  responseToken,
  frontendUrl,
  version = 1,
  previousGrandTotal = null,
}) {
  const baseAppUrl = frontendUrl || process.env.FRONTEND_URL || 'http://localhost:3001';
  const agreeUrl = `${baseAppUrl}/quotation-response?token=${encodeURIComponent(responseToken)}&action=agree`;
  const disagreeUrl = `${baseAppUrl}/quotation-response?token=${encodeURIComponent(responseToken)}&action=disagree`;

  const formattedSubtotal = Number(subtotal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formattedTax = Number(taxAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formattedGrandTotal = Number(grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formattedDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const formattedValidUntil = validUntil ? new Date(validUntil).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }) : '15 days from issue';

  // Difference notice if this is a revision
  let revisionBannerHtml = '';
  if (version > 1) {
    let diffText = '';
    if (previousGrandTotal && previousGrandTotal !== grandTotal) {
      const diff = grandTotal - previousGrandTotal;
      const pct = Math.abs((diff / previousGrandTotal) * 100).toFixed(1);
      if (diff < 0) {
        diffText = ` | ₹${Math.abs(diff).toLocaleString('en-IN')} (${pct}%) savings compared to previous quotation`;
      } else {
        diffText = ` | Revised scope adjustments (+₹${diff.toLocaleString('en-IN')})`;
      }
    }
    revisionBannerHtml = `
      <div style="background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border: 1px solid #86efac; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px;">
        <span style="display: inline-block; background-color: #16a34a; color: #ffffff; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 12px; margin-right: 8px; text-transform: uppercase;">
          Revision #${version}
        </span>
        <span style="font-size: 13px; color: #15803d; font-weight: 600;">
          Updated quotation as per your recent feedback and discussion${diffText}.
        </span>
      </div>
    `;
  }

  // Generate table rows for items
  const itemRowsHtml = (items || []).map((item, idx) => {
    const itemTotal = Number(item.totalPrice || (item.unitPrice * (item.quantity || 1))).toLocaleString('en-IN', { minimumFractionDigits: 2 });
    const unitPrice = Number(item.unitPrice || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
    const period = (item.period || 'Yearly').replace('_', ' ');

    return `
      <tr style="border-bottom: 1px solid #e2e8f0; background-color: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
        <td style="padding: 14px 16px; font-size: 13px; color: #1e293b; font-weight: 600;">
          ${item.service || 'Service'}<br/>
          <span style="font-size: 11px; color: #64748b; font-weight: normal;">${item.product || ''} ${item.description ? `— ${item.description}` : ''}</span>
        </td>
        <td style="padding: 14px 16px; font-size: 12px; color: #475569; text-transform: capitalize;">
          ${period}
        </td>
        <td style="padding: 14px 16px; font-size: 13px; color: #475569; text-align: center;">
          ${item.quantity || 1}
        </td>
        <td style="padding: 14px 16px; font-size: 13px; color: #475569; text-align: right;">
          ₹${unitPrice}
        </td>
        <td style="padding: 14px 16px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right;">
          ₹${itemTotal}
        </td>
      </tr>
    `;
  }).join('');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Service Renewal Quotation #${quoteNumber}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 650px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04);">
          
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%); padding: 32px 36px; color: #ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <div style="font-size: 22px; font-weight: 800; letter-spacing: -0.5px; color: #ffffff;">
                      SIDCORP <span style="color: #a5b4fc;">TECHNOLOGIES</span>
                    </div>
                    <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #c7d2fe; margin-top: 4px;">
                      Enterprise Renewal & Cloud Solutions
                    </div>
                  </td>
                  <td align="right" valign="top">
                    <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.15); border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 8px; padding: 6px 14px; font-size: 13px; font-weight: 700; color: #ffffff; backdrop-filter: blur(8px);">
                      #${quoteNumber}
                    </span>
                  </td>
                </tr>
              </table>
              
              <div style="margin-top: 24px; padding-top: 20px; border-top: 1px solid rgba(255, 255, 255, 0.15);">
                <div style="font-size: 18px; font-weight: 700; color: #ffffff;">
                  Commercial Renewal Proposal
                </div>
                <div style="font-size: 12px; color: #e0e7ff; margin-top: 4px;">
                  Issued on ${formattedDate} • Valid until ${formattedValidUntil}
                </div>
              </div>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 32px 36px;">
              ${revisionBannerHtml}

              <!-- Recipient & Manager Details -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 24px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px;">
                <tr>
                  <td width="55%" valign="top" style="padding-right: 12px;">
                    <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Quotation Prepared For</div>
                    <div style="font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 4px;">${clientName}</div>
                    <div style="font-size: 12px; color: #475569; margin-top: 2px;">${clientEmail}</div>
                  </td>
                  <td width="45%" valign="top" style="border-left: 1px solid #e2e8f0; padding-left: 16px;">
                    <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Account Manager</div>
                    <div style="font-size: 13px; font-weight: 600; color: #0f172a; margin-top: 4px;">${salesName || 'Renewal Operations'}</div>
                    <div style="font-size: 12px; color: #475569; margin-top: 2px;">${salesEmail || 'renewals@sidcorptech.net'}</div>
                  </td>
                </tr>
              </table>

              <!-- Executive Message / AI Pitch -->
              ${aiPitch ? `
              <div style="margin-bottom: 24px; padding: 16px 20px; background-color: #faf5ff; border-left: 4px solid #9333ea; border-radius: 0 10px 10px 0;">
                <div style="font-size: 11px; font-weight: 700; color: #7e22ce; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px;">
                  Executive Renewal Summary
                </div>
                <div style="font-size: 13px; line-height: 1.6; color: #3b0764;">
                  ${aiPitch.replace(/\n/g, '<br/>')}
                </div>
              </div>
              ` : ''}

              <!-- Items Table -->
              <div style="margin-bottom: 24px; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse;">
                  <thead>
                    <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1;">
                      <th align="left" style="padding: 12px 16px; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Service / Product</th>
                      <th align="left" style="padding: 12px 16px; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Period</th>
                      <th align="center" style="padding: 12px 16px; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Qty</th>
                      <th align="right" style="padding: 12px 16px; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Rate</th>
                      <th align="right" style="padding: 12px 16px; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemRowsHtml}
                  </tbody>
                </table>
              </div>

              <!-- Totals Breakdown -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 32px;">
                <tr>
                  <td width="50%" valign="top" style="padding-right: 16px;">
                    <div style="font-size: 12px; color: #64748b; line-height: 1.5;">
                      <strong>Note:</strong> Renewal guarantees SLA continuity and licenses protection. Pricing is fixed for the duration of the plan period upon confirmation.
                    </div>
                  </td>
                  <td width="50%" valign="top">
                    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px;">
                      <tr>
                        <td style="font-size: 13px; color: #64748b; padding-bottom: 8px;">Subtotal:</td>
                        <td style="font-size: 13px; color: #1e293b; font-weight: 600; text-align: right; padding-bottom: 8px;">₹${formattedSubtotal}</td>
                      </tr>
                      <tr>
                        <td style="font-size: 13px; color: #64748b; padding-bottom: 12px;">GST (${taxPercent}%):</td>
                        <td style="font-size: 13px; color: #1e293b; font-weight: 600; text-align: right; padding-bottom: 12px;">₹${formattedTax}</td>
                      </tr>
                      <tr style="border-top: 2px dashed #cbd5e1;">
                        <td style="font-size: 15px; color: #0f172a; font-weight: 800; padding-top: 12px;">Grand Total:</td>
                        <td style="font-size: 18px; color: #4338ca; font-weight: 800; text-align: right; padding-top: 12px;">₹${formattedGrandTotal}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- INTERACTIVE DECISION CALL-TO-ACTION BUTTONS -->
              <div style="background: linear-gradient(135deg, #f8fafc 0%, #eef2ff 100%); border: 1.5px solid #c7d2fe; border-radius: 14px; padding: 24px; text-align: center; margin-bottom: 24px;">
                <div style="font-size: 15px; font-weight: 700; color: #1e1b4b; margin-bottom: 6px;">
                  Please Confirm Your Renewal Decision
                </div>
                <div style="font-size: 12px; color: #64748b; margin-bottom: 20px; max-width: 440px; margin-left: auto; margin-right: auto;">
                  Click one of the response options below to instantly notify our account executive team:
                </div>

                <table align="center" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <!-- AGREE BUTTON -->
                    <td style="padding: 0 8px;">
                      <a href="${agreeUrl}" style="display: inline-block; background-color: #16a34a; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 700; padding: 14px 28px; border-radius: 10px; box-shadow: 0 4px 12px rgba(22, 163, 74, 0.35); text-align: center;">
                        ✓ Agree &amp; Accept Quotation
                      </a>
                    </td>
                    <!-- DISAGREE / REQUEST CHANGES BUTTON -->
                    <td style="padding: 0 8px;">
                      <a href="${disagreeUrl}" style="display: inline-block; background-color: #ffffff; color: #dc2626; border: 1.5px solid #f87171; text-decoration: none; font-size: 14px; font-weight: 700; padding: 13px 24px; border-radius: 10px; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05); text-align: center;">
                        ✕ Decline / Request Revision
                      </a>
                    </td>
                  </tr>
                </table>

                <div style="margin-top: 16px; font-size: 11px; color: #94a3b8;">
                  Your response is authenticated securely via token. No login required.
                </div>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 36px; text-align: center; color: #94a3b8; font-size: 11px;">
              <div style="font-weight: 600; color: #64748b; margin-bottom: 4px;">
                Sidcorp Technologies Pvt Ltd • Marslab Intelligence RMT
              </div>
              <div>
                Confidential business proposal for ${clientName}. For inquiries, contact ${salesEmail || 'support@sidcorptech.net'}.
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}
