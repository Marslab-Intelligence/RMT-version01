// Catalogue of the renewal fields the Smart Import can fill, with the header words people use for each.
// Synonyms are matched on normalised text (lower-case, punctuation removed).
export const FIELDS = [
  { key: 'client_name', label: 'Client Name', type: 'text', syn: ['client name', 'client', 'customer name', 'customer', 'company', 'company name', 'organisation', 'organization', 'account', 'account name', 'party', 'party name', 'buyer', 'end user', 'institution', 'name of client', 'business name', 'firm'] },
  { key: 'service', label: 'Service', type: 'text', syn: ['service', 'services', 'service name', 'subscription', 'plan name', 'package', 'category', 'service type', 'solution', 'contract type', 'license type', 'licence type', 'item', 'offering'] },
  { key: 'renewal_date', label: 'Renewal Date', type: 'date', syn: ['renewal date', 'expiry date', 'expiry', 'expires on', 'expiration date', 'expiration', 'due date', 'renewal due', 'renewal due date', 'next renewal', 'next renewal date', 'end date', 'contract end', 'contract end date', 'valid till', 'valid until', 'valid upto', 'validity', 'term end', 'renew on', 'renewal on', 'date of renewal', 'subscription end', 'amc end date', 'expiring on', 'exp date'] },
  { key: 'client_email', label: 'Client Email', type: 'email', syn: ['client email', 'email', 'email id', 'email address', 'e mail', 'customer email', 'contact email', 'primary email', 'mail', 'mail id', 'emailid', 'client mail'] },
  { key: 'value', label: 'Contract Value', type: 'money', syn: ['value', 'contract value', 'amount', 'total amount', 'renewal value', 'renewal amount', 'price', 'total', 'annual value', 'arr', 'revenue', 'deal value', 'order value', 'invoice amount', 'total value', 'cost to client', 'billing amount', 'acv', 'tcv', 'amt', 'amt inr', 'amount inr', 'amount in inr', 'value inr', 'inr', 'rs', 'net amount', 'grand total', 'fee', 'charges', 'annual fee', 'contract amount'] },
  { key: 'owner', label: 'Contact Person', type: 'text', syn: ['owner', 'contact person', 'contact', 'contact name', 'person', 'point of contact', 'poc', 'spoc', 'account manager', 'account owner', 'relationship manager', 'rm', 'sales person', 'salesperson', 'sales rep', 'handled by', 'assigned to', 'responsible'] },
  { key: 'contact_number', label: 'Phone', type: 'phone', syn: ['phone', 'phone number', 'contact number', 'mobile', 'mobile number', 'mobile no', 'cell', 'telephone', 'tel', 'contact no', 'phone no', 'whatsapp', 'whatsapp number', 'contact phone'] },
  { key: 'sales_email', label: 'Secondary Email', type: 'email', syn: ['sales email', 'secondary email', 'alternate email', 'alt email', 'cc email', 'cc', 'second email', 'email 2', 'other email', 'account manager email', 'owner email', 'sales mail'] },
  { key: 'product', label: 'Product', type: 'text', syn: ['product', 'product name', 'sku', 'license', 'licence', 'software', 'application', 'solution name', 'model', 'asset'] },
  { key: 'vendor', label: 'Vendor', type: 'text', syn: ['vendor', 'supplier', 'oem', 'principal', 'brand', 'manufacturer', 'distributor', 'publisher', 'partner'] },
  { key: 'description', label: 'Description', type: 'text', syn: ['description', 'details', 'notes', 'remarks', 'comment', 'comments', 'scope', 'particulars', 'narration'] },
  { key: 'quantity', label: 'Quantity', type: 'int', syn: ['quantity', 'qty', 'units', 'seats', 'licenses', 'licences', 'users', 'no of users', 'count', 'nos', 'number of licenses'] },
  { key: 'purchase_cost', label: 'Purchase Cost', type: 'money', syn: ['purchase cost', 'purchase price', 'cost price', 'cost', 'buying price', 'buy price', 'vendor price', 'unit cost', 'procurement cost', 'cogs', 'landed cost'] },
  { key: 'sales_cost', label: 'Sales Cost', type: 'money', syn: ['sales cost', 'selling price', 'sale price', 'sales price', 'unit price', 'rate', 'list price', 'selling cost', 'sell price'] },
  { key: 'plan_period', label: 'Plan Period', type: 'plan', syn: ['plan period', 'billing cycle', 'billing frequency', 'frequency', 'period', 'term', 'plan', 'subscription period', 'tenure', 'duration', 'billing period', 'cycle', 'payment cycle'] },
  { key: 'reference_id', label: 'Reference ID', type: 'text', syn: ['reference id', 'reference', 'ref', 'ref no', 'ref id', 'po number', 'po no', 'po', 'purchase order', 'contract id', 'contract number', 'contract no', 'subscription id', 'customer id', 'account id', 'client id', 'agreement no', 'order id', 'order no', 'serial number'] },
  { key: 'invoice_number', label: 'Invoice No.', type: 'text', syn: ['invoice number', 'invoice no', 'invoice', 'invoice id', 'inv no', 'bill no', 'bill number'] },
  { key: 'quotation_number', label: 'Quotation No.', type: 'text', syn: ['quotation number', 'quotation no', 'quote number', 'quote no', 'quotation', 'quote', 'quote id', 'proposal no', 'estimate no'] },
  { key: 'entity', label: 'Entity', type: 'text', syn: ['entity', 'branch', 'legal entity', 'business unit', 'unit', 'region', 'location', 'office'] },
  { key: 'renewal_confirmation', label: 'Renewal Status', type: 'status', syn: ['status', 'renewal status', 'confirmation', 'renewed', 'state', 'stage', 'follow up status', 'outcome', 'renewal confirmation'] },
  { key: 'client_address', label: 'Client Address', type: 'text', syn: ['address', 'client address', 'billing address', 'customer address', 'location address', 'registered address'] },
];

export const FIELD_BY_KEY = Object.fromEntries(FIELDS.map(f => [f.key, f]));

// Headers that look date-like but are NOT the renewal date.
export const NOT_RENEWAL_DATE = ['start', 'begin', 'created', 'purchase date', 'order date', 'invoice date', 'issue', 'issued', 'booking', 'signed', 'activation', 'effective', 'modified', 'updated', 'dob', 'birth'];

export const DEFAULT_REQUIRED = ['client_name', 'service', 'renewal_date', 'client_email'];

export const normHeader = (s) => String(s ?? '').toLowerCase().replace(/[_\-./\\()[\]{}:#*]+/g, ' ').replace(/[^a-z0-9@ ]+/g, '').replace(/\s+/g, ' ').trim();
