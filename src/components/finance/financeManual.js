// Finance-application connection manual: same shape as the WhatsApp / Teams / Cliq guides (badge, Docs link, numbered steps).
// Step text supports **bold** and `code`.
export const FINANCE_MANUAL = [
  {
    id: 'how', title: 'How the finance connection works', badge: '₹', color: 'bg-brand-600', wide: true,
    steps: [
      'RMT **never sends invoices**. Your finance tool creates them; RMT only reads invoice amounts and payments.',
      'A quotation sent from RMT is posted to your finance tool as an estimate / quotation carrying the RMT number (for example `QT-2026-0007`).',
      'A quotation created in the finance tool is pulled into RMT and appears on the **Quotations** page.',
      'When you raise the invoice, create it **from that quotation** (or type the QT number in the invoice reference). RMT finds the invoice through that number and shows invoice value, paid amount and balance on the matching renewals.',
      'Part payment shows **Partially paid**; full payment shows **Paid** with the payment date.',
      'RMT syncs every 15 minutes, right after a quotation is sent, and whenever you press **Sync now**. Go to the **Finance & Accounting** tab and click **Add Application** to start.',
    ],
  },
  {
    id: 'zoho_books', title: 'Zoho Books Setup', badge: 'Z', color: 'bg-red-600', docs: 'https://www.zoho.com/books/api/v3/oauth/', docsLabel: 'Docs',
    steps: [
      'Open `api-console.zoho.in` (use `.com` / `.eu` to match your data centre) > **Add Client** > **Self Client**.',
      'Copy the **Client ID** and **Client Secret**.',
      'In Self Client > **Generate Code**, scope `ZohoBooks.fullaccess.all`, duration 10 minutes. Copy the code.',
      'Exchange the code once: `POST https://accounts.zoho.in/oauth/v2/token` with `grant_type=authorization_code`, client_id, client_secret, code. Keep the **refresh_token** (it does not expire).',
      'In Zoho Books > **Settings > Organization Profile**, copy the **Organization ID**.',
      'In RMT choose **Zoho Books**, pick your region, paste the four values and click **Save & Activate**, then **Test connection**.',
      'Convert estimates to invoices inside Zoho Books; the link is kept automatically.',
    ],
  },
  {
    id: 'quickbooks', title: 'QuickBooks Online Setup', badge: 'Q', color: 'bg-emerald-600', docs: 'https://developer.intuit.com/app/developer/qbo/docs/develop/authentication-and-authorization/oauth-2.0', docsLabel: 'Docs',
    steps: [
      'Create an app at `developer.intuit.com` with scope `com.intuit.quickbooks.accounting`.',
      'Use the **OAuth 2.0 Playground** to authorise your company; copy the **Refresh Token** and the **Realm ID** (Company ID).',
      'Copy the app\'s **Client ID** and **Client Secret** (Development keys for a sandbox company, then choose *sandbox* in RMT).',
      'QuickBooks needs at least one **Service** item (for example named `Services`) before RMT can post quotations; create it first.',
      'In RMT choose **QuickBooks Online**, paste the values, **Save & Activate** and **Test connection**. QuickBooks rotates the refresh token; RMT stores the new one.',
      'Create the invoice from the estimate (**Add to invoice**) or put the QT number in the invoice message.',
    ],
  },
  {
    id: 'xero', title: 'Xero Setup', badge: 'X', color: 'bg-sky-600', docs: 'https://developer.xero.com/documentation/guides/oauth2/auth-flow/', docsLabel: 'Docs',
    steps: [
      'Create a Web app at `developer.xero.com/app/manage` with scopes `accounting.transactions`, `accounting.contacts`, `offline_access`.',
      'Authorise once to get a **Refresh Token**, and your **Xero Tenant ID** from `GET https://api.xero.com/connections`.',
      'In RMT choose **Xero**, paste Tenant ID, Client ID, Client Secret and Refresh Token, **Save & Activate** and **Test connection**.',
      'Xero rotates the refresh token; RMT stores the new one automatically.',
      'Put the QT number in the invoice **Reference** field (or copy the quote to an invoice).',
    ],
  },
  {
    id: 'erpnext', title: 'ERPNext / Frappe Setup', badge: 'E', color: 'bg-blue-600', docs: 'https://frappeframework.com/docs/user/en/api/rest', docsLabel: 'Docs',
    steps: [
      'Open the ERPNext user RMT should act as > **API Access** > **Generate Keys**. Copy the **API Key** and **API Secret**.',
      'Use your site address, for example `https://erp.yourcompany.com`, as the **Site URL**.',
      'In RMT choose **ERPNext**, paste the three values, **Save & Activate** and **Test connection**.',
      'Create the Sales Invoice from the Quotation (**Create > Sales Invoice**) so the link is kept, or put the QT number in the remarks.',
    ],
  },
  {
    id: 'tally', title: 'TallyPrime / Tally ERP, SAP & Other Tools', badge: 'T', color: 'bg-indigo-600', wide: true,
    steps: [
      'These tools do not publish a ready-made cloud REST API. RMT talks to them through a **REST bridge or API gateway** you (or your Tally / SAP partner) expose: a Tally REST connector, an SAP Service Layer / OData proxy, or your own small service.',
      'Choose **Custom REST API** (or the Tally / SAP tile), enter the bridge\'s **API Base URL** and its authentication: Bearer token, API key in a header, Basic or OAuth.',
      'Open **Advanced endpoints & field mapping** and set the paths (test, post quotation, list quotations, list invoices) and which JSON field holds the number, customer, total, paid and balance.',
      'If the bridge sits inside your office network (private IP), switch on **On-premise / private network**. Public tools must use HTTPS.',
      'Click **Test connection**, then **Sync now**. The **Sync log** shows exactly what was sent and read.',
      'Secrets are stored encrypted and never shown again; leave a secret box blank when editing to keep it. Invoices that cannot be matched are listed as **Unmatched**: click **Link** and type the QT number.',
    ],
  },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// **bold** / `code` -> HTML (used for the printable PDF)
export const inlineHtml = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>').replace(/\*(.+?)\*/g, '<em>$1</em>');

/** Sections numbered from `start`, in the same markup the WhatsApp / Teams / Cliq sections use in the PDF. */
export function financeManualPrintHtml(start = 4) {
  return FINANCE_MANUAL.map((s, i) => `
          <h2>${start + i}. ${esc(s.title)}</h2>
          <div class="box">
            ${s.steps.map((x, n) => `<div class="step"><strong>Step ${n + 1}:</strong> ${inlineHtml(x)}</div>`).join('')}
            ${s.docs ? `<div class="step"><strong>Docs:</strong> <a href="${s.docs}" target="_blank">${s.docs}</a></div>` : ''}
          </div>`).join('');
}
