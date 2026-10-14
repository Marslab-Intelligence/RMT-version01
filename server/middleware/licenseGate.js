import { LicenseService } from '../services/licenseService.js';

const EXEMPT_PATHS = [
  '/api/license/install',
  '/api/license/status',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/health',
  '/api/version',
  '/api/renewals/export-all' // Data export always allowed under data protection rights
];

export async function licenseGate(req, res, next) {
  // Only enforce in private / on-premise deployment mode
  const isPrivate = process.env.DEPLOYMENT_MODE === 'private';
  if (!isPrivate) {
    return next();
  }

  // Exempt routes
  if (EXEMPT_PATHS.some(p => req.path.startsWith(p))) {
    return next();
  }

  // Allow read-only operations during grace or warning, but lock completely if EXPIRED or TAMPERED
  try {
    const license = await LicenseService.checkLicense();
    if (license.isLocked) {
      return res.status(403).json({
        code: 'LICENSE_LOCKED',
        status: license.status,
        message: license.message,
        valid_until: license.valid_until,
        grace_until: license.grace_until
      });
    }

    req.license = license;
    next();
  } catch (err) {
    console.error('[licenseGate] evaluation error:', err);
    res.status(500).json({ error: 'License verification error' });
  }
}
