/* The renewal fields the export panel offers, in the table's order. `width` is the spreadsheet width in characters. */
const daysLeft = (r) => {
  if (!r.renewal_date) return '';
  const d = new Date(r.renewal_date), today = new Date();
  if (Number.isNaN(d.getTime())) return '';
  const day = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  return Math.round((day(d) - day(today)) / 86400000);
};

export const RENEWAL_EXPORT_COLUMNS = [
  { id: 'unique_id', key: 'unique_id', title: 'Unique ID', type: 'text', width: 14 },
  { id: 'client_name', key: 'client_name', title: 'Client', type: 'text', width: 28 },
  { id: 'service', key: 'service', title: 'Service', type: 'text', width: 24 },
  { id: 'quotation_number', key: 'quotation_number', title: 'Quotation No', type: 'text', width: 16 },
  { id: 'renewal_date', key: 'renewal_date', title: 'Renewal Date', type: 'date', width: 13 },
  { id: 'value', key: 'value', title: 'Value', type: 'decimal', width: 13 },
  { id: 'status', key: 'status', title: 'Status', type: 'text', width: 12 },
  { id: 'days_left', key: 'days_left', title: 'Days Left', type: 'int', width: 10, get: daysLeft },
  { id: 'product', key: 'product', title: 'Product', type: 'text', width: 20 },
  { id: 'quantity', key: 'quantity', title: 'Quantity', type: 'int', width: 10 },
  { id: 'vendor', key: 'vendor', title: 'Vendor', type: 'text', width: 18 },
  { id: 'description', key: 'description', title: 'Description', type: 'text', width: 36 },
  { id: 'entity', key: 'entity', title: 'Entity', type: 'text', width: 16 },
  { id: 'plan_period', key: 'plan_period', title: 'Plan Period', type: 'text', width: 12 },
  { id: 'purchase_cost', key: 'purchase_cost', title: 'Purchase Cost', type: 'decimal', width: 14 },
  { id: 'total_purchase_cost', key: 'total_purchase_cost', title: 'Total Purchase Cost', type: 'decimal', width: 18 },
  { id: 'sales_cost', key: 'sales_cost', title: 'Sales Cost', type: 'decimal', width: 13 },
  { id: 'total_sales_cost', key: 'total_sales_cost', title: 'Total Sales Cost', type: 'decimal', width: 16 },
  { id: 'profit', key: 'profit', title: 'Profit', type: 'decimal', width: 13 },
  { id: 'owner', key: 'contact_person', title: 'Contact Person', type: 'text', width: 20 },
  { id: 'contact_number', key: 'phone', title: 'Phone', type: 'text', width: 15 },
  { id: 'client_email', key: 'client_email', title: 'Client Email', type: 'text', width: 26 },
  { id: 'sales_email', key: 'secondary_email', title: 'Secondary Email', type: 'text', width: 26 },
  { id: 'reference_id', key: 'reference_id', title: 'Reference ID', type: 'text', width: 15 },
  { id: 'invoice_number', key: 'invoice_number', title: 'Invoice No', type: 'text', width: 15 },
  { id: 'renewal_confirmation', key: 'confirmation', title: 'Confirmation', type: 'text', width: 14 },
  { id: 'invoice_status', key: 'invoice_status', title: 'Invoice Status', type: 'text', width: 14 },
  { id: 'payment_status', key: 'payment_status', title: 'Payment Status', type: 'text', width: 14 },
];

/* the renewals table's column keys → the export columns they show */
export const TABLE_TO_EXPORT = {
  id: ['unique_id'], client: ['client_name'], service: ['service'], quotation: ['quotation_number'], date: ['renewal_date'],
  value: ['value'], status: ['status'], timeline: ['days_left'], product: ['product'], quantity: ['quantity'], vendor: ['vendor'],
  description: ['description'], entity: ['entity'], plan_period: ['plan_period'], purchase_cost: ['purchase_cost'],
  total_purchase_cost: ['total_purchase_cost'], sales_cost: ['sales_cost'], total_sales_cost: ['total_sales_cost'], profit: ['profit'],
  owner: ['owner'], contact_number: ['contact_number'], client_email: ['client_email'], sales_email: ['sales_email'],
  reference_id: ['reference_id'], invoice_number: ['invoice_number'], renewed: ['renewal_confirmation'],
  invoice: ['invoice_status'], payment: ['payment_status'],
};
