/** registry.js — the finance tools RMT can connect to, and the form each one needs. */
import zoho from './providers/zoho.js';
import quickbooks from './providers/quickbooks.js';
import xero from './providers/xero.js';
import erpnext from './providers/erpnext.js';
import customRest, { DEFAULT_ENDPOINTS, DEFAULT_QUOTATION_MAP, DEFAULT_INVOICE_MAP, DEFAULT_PUSH_BODY } from './providers/customRest.js';

// where: 'cred' (encrypted), 'config' (plain JSON setting), 'column' (base_url / org_id)
const f = (key, label, where, extra = {}) => ({ key, label, where, type: 'text', required: false, ...extra });

export const PROVIDERS = {
  zoho_books: {
    label: 'Zoho Books', auth: 'OAuth 2.0', adapter: zoho, authType: 'oauth',
    fields: [
      f('region', 'Data centre / region', 'config', { type: 'select', required: true, options: ['in', 'com', 'eu', 'com.au', 'jp', 'ca', 'sa'], default: 'in', help: 'The domain you log in to Zoho on: .in, .com, .eu ...' }),
      f('org_id', 'Organization ID', 'column', { required: true, placeholder: '60012345678' }),
      f('client_id', 'Client ID', 'cred', { required: true }),
      f('client_secret', 'Client Secret', 'cred', { type: 'password', required: true }),
      f('refresh_token', 'Refresh Token', 'cred', { type: 'password', required: true }),
    ],
  },
  quickbooks: {
    label: 'QuickBooks Online', auth: 'OAuth 2.0', adapter: quickbooks, authType: 'oauth',
    fields: [
      f('environment', 'Environment', 'config', { type: 'select', options: ['production', 'sandbox'], default: 'production' }),
      f('org_id', 'Company (Realm) ID', 'column', { required: true }),
      f('client_id', 'Client ID', 'cred', { required: true }),
      f('client_secret', 'Client Secret', 'cred', { type: 'password', required: true }),
      f('refresh_token', 'Refresh Token', 'cred', { type: 'password', required: true }),
    ],
  },
  xero: {
    label: 'Xero', auth: 'OAuth 2.0', adapter: xero, authType: 'oauth',
    fields: [
      f('org_id', 'Xero Tenant ID', 'column', { required: true }),
      f('client_id', 'Client ID', 'cred', { required: true }),
      f('client_secret', 'Client Secret', 'cred', { type: 'password', required: true }),
      f('refresh_token', 'Refresh Token', 'cred', { type: 'password', required: true }),
    ],
  },
  erpnext: {
    label: 'ERPNext / Frappe', auth: 'API key + secret', adapter: erpnext, authType: 'token',
    fields: [
      f('base_url', 'Site URL', 'column', { required: true, placeholder: 'https://erp.yourcompany.com' }),
      f('api_key', 'API Key', 'cred', { required: true }),
      f('api_secret', 'API Secret', 'cred', { type: 'password', required: true }),
      f('item_code', 'Item used on quotation lines', 'config', { default: 'Services', help: 'Created automatically if it does not exist.' }),
    ],
  },
  custom_rest: {
    label: 'Custom REST API', auth: 'Bearer / API key / Basic / OAuth', adapter: customRest, authType: 'bearer',
    authTypes: ['bearer', 'api_key', 'basic', 'oauth'],
    fields: [
      f('base_url', 'API Base URL', 'column', { required: true, placeholder: 'https://api.mycompany.com/v1' }),
    ],
    credFieldsByAuth: {
      bearer: [f('token', 'Bearer token', 'cred', { type: 'password', required: true })],
      api_key: [f('header_name', 'Header name', 'config', { required: true, default: 'X-API-Key' }), f('api_key', 'API key', 'cred', { type: 'password', required: true })],
      basic: [f('username', 'Username', 'cred', { required: true }), f('password', 'Password', 'cred', { type: 'password', required: true })],
      oauth: [
        f('token_url', 'Token URL', 'config', { required: true, placeholder: 'https://auth.example.com/oauth/token' }),
        f('client_id', 'Client ID', 'cred', { required: true }), f('client_secret', 'Client secret', 'cred', { type: 'password', required: true }),
        f('refresh_token', 'Refresh token (optional)', 'cred', { type: 'password' }),
      ],
    },
    defaults: { endpoints: DEFAULT_ENDPOINTS, quotationMap: DEFAULT_QUOTATION_MAP, invoiceMap: DEFAULT_INVOICE_MAP, pushBody: DEFAULT_PUSH_BODY },
  },
};

/** UI tiles. Tally and SAP are reached through a REST bridge, so they use the Custom REST engine. */
export const PRESETS = [
  { id: 'zoho_books', provider: 'zoho_books', label: 'Zoho Books', auth: 'OAuth' },
  { id: 'quickbooks', provider: 'quickbooks', label: 'QuickBooks Online', auth: 'OAuth' },
  { id: 'xero', provider: 'xero', label: 'Xero', auth: 'OAuth' },
  { id: 'erpnext', provider: 'erpnext', label: 'ERPNext', auth: 'API key' },
  { id: 'tally', provider: 'custom_rest', label: 'Tally / TallyPrime', auth: 'via REST bridge', note: 'Tally has no REST API of its own. Point this at a Tally REST bridge / gateway.' },
  { id: 'sap', provider: 'custom_rest', label: 'SAP S/4HANA / Business One', auth: 'via REST gateway', note: 'Use your SAP API gateway (OData / Service Layer proxy) and map its fields below.' },
  { id: 'custom', provider: 'custom_rest', label: 'Custom REST API / Webhook', auth: 'Bearer / API key / Basic / OAuth' },
];

export function adapterFor(provider) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown finance provider "${provider}".`);
  return p.adapter;
}

/** The list of fields (by where) a given provider + auth method needs. */
export function fieldsFor(provider, authType) {
  const p = PROVIDERS[provider];
  if (!p) return [];
  return [...p.fields, ...(p.credFieldsByAuth?.[authType] || [])];
}

export function publicProviders() {
  return {
    presets: PRESETS,
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, {
      label: p.label, auth: p.auth, authType: p.authType, authTypes: p.authTypes || null,
      fields: p.fields, credFieldsByAuth: p.credFieldsByAuth || null, defaults: p.defaults || null,
    }])),
  };
}
