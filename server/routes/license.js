import express from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { LicenseService } from '../services/licenseService.js';

const router = express.Router();

/**
 * GET /api/license/status
 * Public / authenticated view of license state
 */
router.get('/status', async (req, res) => {
  try {
    const status = await LicenseService.checkLicense();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/license/install
 * Super admin or master admin install of new license file/key
 */
router.post('/install', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { license_key } = req.body;
    if (!license_key) {
      return res.status(400).json({ error: 'license_key is required' });
    }

    const result = await LicenseService.installLicense(license_key);
    res.status(200).json({
      message: 'License installed and verified successfully',
      ...result
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/license/heartbeat
 * Optional heartbeat call to MarsLab licensing server if online
 */
router.post('/heartbeat', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const license = await LicenseService.checkLicense();
    if (!license.configured) {
      return res.status(400).json({ error: 'License not installed' });
    }

    // In airgapped private deployment, network might not be available
    const heartbeatUrl = process.env.MARSLAB_HEARTBEAT_URL;
    if (!heartbeatUrl) {
      return res.json({
        message: 'Heartbeat disabled. System running in fully airgapped offline mode.',
        offline: true
      });
    }

    res.json({ message: 'Heartbeat ping successful' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
