import React from 'react';
import { formatCurrency } from '../../utils/formatters';
import { CheckCircle2, ShieldCheck, Zap } from 'lucide-react';

// Format date strictly as DD/MM/YYYY matching standard Indian billing format
function formatIndianDate(d) {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

// Standard Indian Rupee Number to Words Formatter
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

export default function ZohoQuotePaper({
  quote,
  isInvoice: forcedIsInvoice = false,
  onConvertToInvoice = null,
  showConvertToInvoiceBtn = false
}) {
  if (!quote) return null;

  const items = Array.isArray(quote.items)
    ? quote.items
    : typeof quote.items === 'string'
      ? (() => { try { return JSON.parse(quote.items); } catch { return []; } })()
      : [];

  const subtotal = parseFloat(quote.subtotal) || 0;
  const taxAmount = parseFloat(quote.tax_amount) || 0;
  const taxPercent = parseFloat(quote.tax_percent) || 18;
  const grandTotal = parseFloat(quote.grand_total) || 0;
  const roundOff = parseFloat(quote.round_off) || 0;
  const adjustment = parseFloat(quote.adjustment) || 0;
  const discountAmount = parseFloat(quote.discount_amount) || 0;

  const isInterstate = false;
  const halfTax = Math.round((taxAmount / 2) * 100) / 100;

  const isExpired = String(quote.status).toLowerCase() === 'expired';
  const isDraft = String(quote.status).toLowerCase() === 'draft';
  const isInvoice = forcedIsInvoice || Boolean(quote.invoice_number) || String(quote.status).toLowerCase() === 'invoiced' || String(quote.status).toLowerCase() === 'paid';
  const amountPaid = parseFloat(quote.amount_paid) || 0;
  const balanceDue = Math.max(0, grandTotal - amountPaid);
  const paymentStatus = String(quote.payment_status || (amountPaid >= grandTotal ? 'paid' : (amountPaid > 0 ? 'partially_paid' : 'unpaid'))).toLowerCase();

  // Branding coordinates strictly from quote or user settings (no hardcoded confidential info)
  const branding = quote.branding || {};
  const companyName = branding.company_name || quote.sender_company || 'Your Company Name';
  const companyGstin = branding.gstin || quote.company_gstin || '';
  const companyPan = branding.pan || quote.company_pan || '';
  const bankName = branding.bank_name || '';
  const bankAccNo = branding.account_number || '';
  const bankIfsc = branding.ifsc || '';
  const bankBranch = branding.branch || '';
  const bankSwift = branding.swift_code || '';
  const bankUpi = branding.upi_id || '';
  const signatoryName = branding.signatory_name || quote.salesperson || 'Authorized Signatory';
  const signatoryTitle = branding.signatory_title || 'Authorized Signature';
  const includeBanking = branding.include_banking !== false && (Boolean(bankName) || Boolean(bankAccNo));
  const includeMsme = Boolean(branding.include_msme) && Boolean(branding.msme_udyam);
  const registeredOffice = branding.registered_office || branding.address || '';

  // Ribbon Label and Color
  let ribbonText = '';
  let ribbonBg = '#475569';
  if (isExpired) {
    ribbonText = 'Expired';
    ribbonBg = '#4b5563';
  } else if (isInvoice) {
    ribbonText = paymentStatus === 'paid' ? 'PAID' : paymentStatus === 'partially_paid' ? 'PARTIAL' : 'INVOICED';
    ribbonBg = paymentStatus === 'paid' ? '#16a34a' : '#0284c7';
  } else if (isDraft) {
    ribbonText = 'Draft';
    ribbonBg = '#d97706';
  } else if (String(quote.status).toLowerCase() === 'sent') {
    ribbonText = 'Sent';
    ribbonBg = '#2563eb';
  } else if (String(quote.status).toLowerCase() === 'accepted' || String(quote.status).toLowerCase() === 'agreed') {
    ribbonText = 'Accepted';
    ribbonBg = '#0d9488';
  }

  // Pre-generate UPI QR string for instant payment if UPI ID is configured
  const upiPayString = bankUpi ? `upi://pay?pa=${encodeURIComponent(bankUpi)}&pn=${encodeURIComponent(companyName)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(quote.quotation_number || 'Quotation Payment')}` : '';
  const upiQrUrl = upiPayString ? `https://api.qrserver.com/v1/create-qr-code/?size=140x140&margin=4&data=${encodeURIComponent(upiPayString)}` : null;

  return (
    <div className="relative bg-white text-slate-800 rounded-sm shadow-xl border border-slate-200 w-full max-w-4xl mx-auto font-sans overflow-hidden print:shadow-none print:border-none print:p-0 print:max-w-none print:w-full">
      
      {/* ──────────────────────────────────────────────────────────
          1. TOP-LEFT CORNER WATERMARK RIBBON
          ────────────────────────────────────────────────────────── */}
      {ribbonText && (
        <div className="absolute top-0 left-0 w-36 h-36 overflow-hidden pointer-events-none z-20 print:hidden">
          <div
            className="absolute top-7 -left-11 w-44 text-center py-1 text-xs font-bold tracking-widest uppercase shadow-md -rotate-45"
            style={{ backgroundColor: ribbonBg, color: '#ffffff' }}
          >
            {ribbonText}
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────
          2. TOP-RIGHT ANGULAR GEOMETRIC ACCENT BANNER
          ────────────────────────────────────────────────────────── */}
      <div className="absolute top-0 right-0 pointer-events-none z-10 w-48 h-20 overflow-hidden">
        <svg viewBox="0 0 180 80" className="w-full h-full" preserveAspectRatio="none">
          <polygon points="180,0 40,0 180,75" fill="#0284c7" />
          <polygon points="180,0 90,0 180,45" fill="#38bdf8" />
        </svg>
      </div>

      <div className="p-8 sm:p-12 relative z-10">

        {/* ──────────────────────────────────────────────────────────
            3. TOP LETTERHEAD HEADER
            ────────────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pb-5 border-b border-slate-100">
          <div>
            {/* Logo Image or Company Name Header */}
            <div className="flex items-center gap-2">
              {branding.logo_url ? (
                <img
                  src={branding.logo_url}
                  alt={companyName}
                  className="h-10 max-w-[180px] object-contain"
                />
              ) : (
                <span className="text-3xl font-black tracking-wider text-[#ea3a3a] uppercase font-sans">
                  {companyName}
                </span>
              )}
            </div>

            {/* GSTIN & PAN below logo */}
            <div className="mt-2 text-xs text-slate-600 font-sans space-y-0.5">
              <p className="font-semibold text-slate-800 tracking-wide uppercase">
                {companyName}
              </p>
              {companyGstin && (
                <p className="font-medium text-slate-700">
                  GSTIN <span className="font-mono">{companyGstin}</span>
                </p>
              )}
              {companyPan && (
                <p className="font-medium text-slate-700">
                  PAN <span className="font-mono">{companyPan}</span>
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right pt-2 sm:pt-4">
            <h1 className="text-3xl font-normal text-[#a32a2a] tracking-normal font-serif" style={{ fontFamily: 'Georgia, Cambria, "Times New Roman", serif' }}>
              {isInvoice ? 'Tax Invoice' : 'Quotation'}
            </h1>
            <div className="mt-1">
              <p className="text-sm font-semibold text-slate-800">
                {isInvoice ? 'Invoice#' : 'Quote#'}{' '}
                <span className="font-mono text-slate-900 font-bold">
                  {isInvoice ? (quote.invoice_number || 'INV-0001') : (quote.quotation_number || 'QT-0001')}
                </span>
              </p>
              {quote.branch && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Branch: <span className="text-slate-700">{quote.branch}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* ──────────────────────────────────────────────────────────
            4. CUSTOMER / BILLED TO BLOCK
            ────────────────────────────────────────────────────────── */}
        <div className="mt-6 mb-6">
          <h2 className="text-base font-bold text-[#1d4ed8]">
            {quote.client_name || 'Client Name / Enterprise'}
          </h2>
          {quote.billing_address && (
            <div className="text-xs text-slate-700 mt-1 whitespace-pre-line leading-relaxed max-w-lg">
              {quote.billing_address}
            </div>
          )}
          {quote.client_gstin && (
            <p className="text-xs text-slate-800 mt-1 font-medium">
              GSTIN <span className="font-mono font-semibold">{quote.client_gstin}</span>
            </p>
          )}
          {quote.client_email && (
            <p className="text-xs text-slate-500 mt-0.5">Email: {quote.client_email}</p>
          )}
        </div>

        {/* ──────────────────────────────────────────────────────────
            5. SUBJECT LINE
            ────────────────────────────────────────────────────────── */}
        {quote.subject && (
          <div className="mb-6 text-xs text-slate-800">
            <span className="font-bold text-slate-800">Subject : </span>
            <span className="font-medium text-slate-900">{quote.subject}</span>
          </div>
        )}

        {/* ──────────────────────────────────────────────────────────
            6. DATES & SALESPERSON BAR (Dark Terracotta Red Header)
            ────────────────────────────────────────────────────────── */}
        <div className="mb-6 rounded-sm overflow-hidden border border-slate-200">
          <div className="bg-[#a32a2a] text-white px-4 py-2 grid grid-cols-3 text-xs font-semibold tracking-wide">
            <div>{isInvoice ? 'Invoice Date' : 'Quote Date'}</div>
            <div>{isInvoice ? 'Due Date' : 'Expiry Date'}</div>
            <div>{isInvoice ? 'Payment Status' : 'Partner / Sales Person Name'}</div>
          </div>
          <div className="px-4 py-2.5 grid grid-cols-3 text-xs text-slate-800 bg-white font-medium divide-x divide-slate-100">
            <div>
              {isInvoice
                ? (quote.invoiced_at ? formatIndianDate(quote.invoiced_at) : (quote.quote_date ? formatIndianDate(quote.quote_date) : formatIndianDate(quote.created_at)))
                : (quote.quote_date ? formatIndianDate(quote.quote_date) : formatIndianDate(quote.created_at))}
            </div>
            <div>
              {isInvoice
                ? (quote.due_date ? formatIndianDate(quote.due_date) : formatIndianDate(new Date(Date.now() + 15 * 86400000)))
                : (quote.valid_until ? formatIndianDate(quote.valid_until) : '-')}
            </div>
            <div>
              {isInvoice ? (
                <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                  paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-800' :
                  paymentStatus === 'partially_paid' ? 'bg-blue-100 text-blue-800' :
                  'bg-amber-100 text-amber-800'
                }`}>
                  {paymentStatus.replace('_', ' ')}
                </span>
              ) : (
                quote.salesperson || quote.sender_name || 'Authorized Representative'
              )}
            </div>
          </div>
        </div>

        {/* ──────────────────────────────────────────────────────────
            7. ITEMS SCHEDULE TABLE (Dark Terracotta Red Header)
            ────────────────────────────────────────────────────────── */}
        <div className="border border-slate-200 rounded-sm overflow-hidden mb-6">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#a32a2a] text-white text-xs font-semibold tracking-wide">
                <th className="py-2.5 px-3 w-12 text-center">Sl. No.</th>
                <th className="py-2.5 px-3">Service Details &amp; Description</th>
                <th className="py-2.5 px-3 w-20 text-center">HSN/SAC</th>
                <th className="py-2.5 px-3 w-20 text-center">Qty</th>
                <th className="py-2.5 px-3 w-28 text-right">Rate</th>
                <th className="py-2.5 px-3 w-28 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs text-slate-800">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-400 italic">No line items</td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const qty = parseFloat(item.quantity) || 1;
                  const rate = parseFloat(item.rate || item.unitPrice) || 0;
                  const amt = parseFloat(item.amount || item.totalPrice) || (qty * rate - (parseFloat(item.discount) || 0));
                  return (
                    <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3 px-3 text-center align-top font-medium text-slate-600">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <p className="font-bold text-slate-900 text-xs">
                          {item.service || item.product || item.name || 'Service Item'}
                        </p>
                        {item.description && (
                          <div className="text-[11px] text-slate-600 mt-1 whitespace-pre-line leading-relaxed font-sans">
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center align-top font-mono text-slate-600">
                        {item.hsnSac || '998315'}
                      </td>
                      <td className="py-3 px-3 text-center align-top whitespace-nowrap text-slate-700">
                        {qty.toFixed(2)}<br />
                        <span className="text-[10px] text-slate-400 lowercase">{item.unit || 'nos'}</span>
                      </td>
                      <td className="py-3 px-3 text-right align-top font-mono text-slate-700">
                        {rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right align-top font-mono font-medium text-slate-900">
                        {amt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ──────────────────────────────────────────────────────────
            8. TOTALS & AMOUNTS IN WORDS BREAKDOWN
            ────────────────────────────────────────────────────────── */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-8 mt-4">
          {/* Left Side: Custom Customer Notes */}
          <div className="flex-1 text-xs text-slate-600">
            {quote.customer_notes && (
              <div className="mb-4">
                <p className="font-semibold text-slate-700 uppercase tracking-wider text-[11px]">Notes:</p>
                <p className="mt-0.5 text-slate-600 whitespace-pre-line leading-relaxed">{quote.customer_notes}</p>
              </div>
            )}
          </div>

          {/* Right Side: Totals Breakdown Box */}
          <div className="w-full sm:w-80 text-xs">
            <div className="flex justify-between py-1.5 text-slate-600">
              <span>Sub Total</span>
              <span className="font-mono font-medium text-slate-900">
                {subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between py-1.5 text-slate-600">
                <span>Discount</span>
                <span className="font-mono font-medium text-emerald-600">
                  - {discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}

            {!isInterstate ? (
              <>
                <div className="flex justify-between py-1.5 text-slate-600">
                  <span>CGST9 (9%)</span>
                  <span className="font-mono font-medium text-slate-900">
                    {halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-slate-600">
                  <span>SGST9 (9%)</span>
                  <span className="font-mono font-medium text-slate-900">
                    {halfTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex justify-between py-1.5 text-slate-600">
                <span>IGST ({taxPercent}%)</span>
                <span className="font-mono font-medium text-slate-900">
                  {taxAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}

            {adjustment !== 0 && (
              <div className="flex justify-between py-1.5 text-slate-600">
                <span>Adjustment</span>
                <span className="font-mono font-medium text-slate-900">
                  {adjustment > 0 ? `+ ${adjustment.toFixed(2)}` : `- ${Math.abs(adjustment).toFixed(2)}`}
                </span>
              </div>
            )}

            {roundOff !== 0 && (
              <div className="flex justify-between py-1.5 text-slate-600">
                <span>Rounding</span>
                <span className="font-mono font-medium text-slate-900">
                  {roundOff > 0 ? `+ ${roundOff.toFixed(2)}` : roundOff.toFixed(2)}
                </span>
              </div>
            )}

            {/* Shaded Total Bar */}
            <div className="flex justify-between py-2.5 px-3 text-sm font-bold text-slate-900 bg-slate-100/90 rounded-sm mt-1">
              <span>Total</span>
              <span className="font-mono text-base text-slate-950 font-bold">
                ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>

            {isInvoice && (
              <>
                <div className="flex justify-between py-2 text-xs text-slate-700 font-semibold px-2">
                  <span>Payment Received</span>
                  <span className="font-mono text-emerald-600">
                    (-) ₹{amountPaid.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className={`flex justify-between py-2.5 text-sm font-bold px-3 rounded-sm mt-1 ${
                  balanceDue <= 0 
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                    : 'bg-brand-50 text-brand-900 border border-brand-200'
                }`}>
                  <span>Balance Due</span>
                  <span className="font-mono text-base font-black">
                    ₹{balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Total In Words */}
        <div className="mt-4 text-right text-xs text-slate-700">
          <p className="text-[11px] font-normal text-slate-600">
            <span className="font-medium text-slate-700">Total In Words: </span>
            <span className="italic font-semibold text-slate-800">
              {numberToIndianWords(grandTotal)}
            </span>
          </p>
        </div>

        {/* ──────────────────────────────────────────────────────────
            9. SERVICE LEVEL COMMITMENT BADGE
            ────────────────────────────────────────────────────────── */}
        <div className="mt-8 p-3 rounded-md bg-gradient-to-r from-sky-50 via-slate-50 to-brand-50/50 border border-sky-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-sky-900 font-semibold">
            <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Service SLA Commitment: 99.9% Uptime Guarantee • Priority 1-Hour Severity-1 Response • Co-Termed Alignment</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>Official Vendor Certified Partner</span>
          </div>
        </div>

        {/* ──────────────────────────────────────────────────────────
            10. AUTHORIZED SIGNATURE SECTION
            ────────────────────────────────────────────────────────── */}
        <div className="mt-10 flex flex-col items-start text-xs text-slate-700">
          <div
            className="text-2xl text-slate-800 font-normal tracking-wide pb-1 select-none"
            style={{ fontFamily: '"Brush Script MT", "Caveat", "Dancing Script", cursive, "Times New Roman"' }}
          >
            {signatoryName}
          </div>
          <p className="font-bold text-slate-900 text-xs tracking-wider uppercase">
            {signatoryName}
          </p>
          <p className="text-[11px] text-slate-500">{signatoryTitle}</p>
        </div>

        {/* ──────────────────────────────────────────────────────────
            11. DASHED SEPARATOR LINE & IMPORTANT INFORMATION
            ────────────────────────────────────────────────────────── */}
        {(includeBanking || includeMsme) && (
          <>
            <div className="my-8 border-t border-dashed border-slate-400 w-full" />

            <div className="text-xs text-slate-700 space-y-5">
              <h3 className="font-bold text-slate-900 text-xs tracking-wide">
                Important Information
              </h3>

              {/* Banking Details with Optional UPI QR Code */}
              {includeBanking && (
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                  <div className="space-y-1.5 max-w-xl">
                    <p className="font-bold text-slate-800 text-xs">Banking Details:</p>
                    <p className="font-semibold text-slate-900 text-xs">{companyName}</p>
                    
                    <div className="pl-2 space-y-1 text-[11px] text-slate-700">
                      <p className="font-medium text-slate-800">• Domestic Transaction</p>
                      <p className="pl-4 font-mono text-slate-700">
                        {bankName} {bankAccNo && `| A/C: ${bankAccNo}`} {bankBranch && `| ${bankBranch}`} {bankIfsc && `| IFSC: ${bankIfsc}`}
                      </p>
                      
                      {bankSwift && (
                        <>
                          <p className="font-medium text-slate-800 pt-0.5">• International Transaction</p>
                          <p className="pl-4 font-mono text-slate-700">
                            {bankName} | A/C: {bankAccNo} | Swift Code: {bankSwift}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {upiQrUrl && (
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-center shrink-0 hidden sm:block">
                      <img
                        src={upiQrUrl}
                        alt="UPI Payment QR Code"
                        className="w-20 h-20 mx-auto rounded border border-slate-200"
                      />
                      <p className="text-[9px] font-bold text-slate-700 mt-1 uppercase tracking-wider">Instant UPI Pay</p>
                      <p className="text-[8px] font-mono text-slate-500">{bankUpi}</p>
                    </div>
                  )}
                </div>
              )}

              {/* MSME Compliance Details (Rendered only if MSME Udyam is configured) */}
              {includeMsme && (
                <div className="space-y-1.5 pt-2">
                  <p className="font-bold text-slate-800 text-xs">MSME Details:</p>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Here are the details relevant to our MSME status based on government regulations:
                  </p>
                  
                  <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-slate-700 font-normal pl-1">
                    <li>Name of the Enterprise: <strong className="text-slate-900 font-semibold">{companyName}</strong></li>
                    <li>Type of Enterprise: <span className="font-medium">{branding.msme_type || 'Micro'}</span></li>
                    {companyPan && <li>PAN (Permanent Account Number): <span className="font-mono font-semibold">{companyPan}</span></li>}
                    {companyGstin && <li>GSTIN (Goods and Services Tax Identification Number): <span className="font-mono font-semibold">{companyGstin}</span></li>}
                    <li>Udyog Aadhaar / Udyam Number: <span className="font-mono font-semibold">{branding.msme_udyam}</span></li>
                    <li>Nature of Business: <span className="font-medium">Services</span></li>
                  </ol>

                  <p className="text-[10px] text-slate-500 leading-relaxed pt-1">
                    By providing this information, we confirm our compliance with statutory guidelines. All details are accurate and up-to-date.
                  </p>
                </div>
              )}
            </div>
          </>
        )}

        {/* Terms and Conditions if present */}
        {quote.terms_conditions && (
          <div className="mt-6 pt-4 border-t border-slate-200 text-xs text-slate-600">
            <p className="font-bold text-slate-800 mb-1">Commercial Terms &amp; Conditions:</p>
            <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-600">{quote.terms_conditions}</p>
          </div>
        )}

      </div>

      {/* ──────────────────────────────────────────────────────────
          12. BOTTOM CURVED TEAL WAVE ACCENT & REGISTERED OFFICE FOOTER
          ────────────────────────────────────────────────────────── */}
      <div className="mt-8 relative overflow-hidden bg-white">
        <svg viewBox="0 0 1200 40" className="w-full h-8" preserveAspectRatio="none">
          <path d="M 0,40 Q 600,0 1200,40 L 1200,40 L 0,40 Z" fill="#06b6d4" opacity="0.8" />
          <path d="M 0,40 Q 550,10 1200,40 L 1200,40 L 0,40 Z" fill="#0284c7" />
        </svg>
        <div className="bg-slate-50 border-t border-slate-100 py-3 px-6 text-center text-[10px] text-slate-500">
          <p className="font-semibold text-slate-700">{companyName}</p>
          {registeredOffice && (
            <p className="mt-0.5">
              Registered Office: {registeredOffice}
            </p>
          )}
        </div>
      </div>

      {/* Floating Convert to Invoice Action if enabled */}
      {showConvertToInvoiceBtn && onConvertToInvoice && !isInvoice && (
        <div className="p-4 bg-brand-50 border-t border-brand-200 flex items-center justify-between print:hidden">
          <div className="text-xs text-brand-900 font-medium">
            Ready to bill the client? Instantly convert this proposal into a formal GST Tax Invoice.
          </div>
          <button
            onClick={onConvertToInvoice}
            className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl shadow-sm text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" /> Convert to Invoice
          </button>
        </div>
      )}

    </div>
  );
}
