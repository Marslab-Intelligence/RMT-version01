import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import db from '../db.js';
import { getTenantId } from '../context/tenantContext.js';
import { decryptSecret } from '../utils/crypto.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EMAIL_ENABLED = process.env.EMAIL_ENABLED === 'true';

let systemTransporter = null;

if (EMAIL_ENABLED) {
  systemTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.zoho.in',
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: false, // STARTTLS on port 587
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    tls: {
      rejectUnauthorized: process.env.SMTP_REJECT_UNAUTHORIZED === 'true',
      minVersion: 'TLSv1.2',
    },
  });

  systemTransporter.verify((error) => {
    if (error) {
      console.error('❌ System SMTP connection failed:', error.message);
      console.error('   → Emails will be simulated until SMTP is fixed.');
    } else {
      console.log('✅ System SMTP connection verified — real emails enabled.');
    }
  });
}

// Dynamic logo path helper
const getLogoPath = (filename) => {
  const paths = [
    path.join(__dirname, '../../public', filename),
    path.join(__dirname, '../../dist', filename),
    path.join(__dirname, '../public', filename),
    path.join(__dirname, '../dist', filename),
  ];
  for (const p of paths) {
    if (fs.existsSync(p)) return p;
  }
  return null;
};

/**
 * Resolves the tenant's email sender configuration and display branding (Section 8.11, D-14).
 * Eliminates hard-coded 'renewals@sidcorptech.net' fallback.
 */
export async function getTenantSenderConfig(targetTenantId = null) {
  const tenantId = targetTenantId || getTenantId();
  if (!tenantId) {
    const defaultSender = process.env.SMTP_FROM || '"Renewal Management" <renewals@marslab.in>';
    return {
      senderString: defaultSender,
      senderName: 'Renewal Management',
      senderEmail: process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in',
      replyTo: null,
      customTransporter: null,
    };
  }

  // 1. Check for custom verified SMTP configuration
  try {
    const { rows: configs } = await db.query(
      `SELECT * FROM tenant_email_configs WHERE tenant_id = $1`,
      [tenantId]
    );

    const { rows: [tenant] } = await db.query(
      `SELECT company_name FROM tenants WHERE id = $1`,
      [tenantId]
    );

    const companyName = tenant?.company_name || 'Renewal Management';

    if (configs.length > 0) {
      const cfg = configs[0];
      const senderName = cfg.sender_name || `${companyName} Renewals`;
      const senderEmail = cfg.sender_email || process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in';
      const senderString = `"${senderName}" <${senderEmail}>`;

      let customTransporter = null;
      if (cfg.is_verified && cfg.smtp_host && cfg.smtp_user && cfg.smtp_pass_encrypted) {
        try {
          const pass = decryptSecret(cfg.smtp_pass_encrypted);
          customTransporter = nodemailer.createTransport({
            host: cfg.smtp_host,
            port: cfg.smtp_port || 587,
            secure: cfg.smtp_secure || false,
            auth: {
              user: cfg.smtp_user,
              pass,
            },
            tls: {
              rejectUnauthorized: process.env.SMTP_REJECT_UNAUTHORIZED === 'true',
              minVersion: 'TLSv1.2',
            },
          });
        } catch (decErr) {
          console.error(`Failed to decrypt SMTP credentials for tenant ${tenantId}:`, decErr.message);
        }
      }

      return {
        senderString,
        senderName,
        senderEmail,
        replyToMode: cfg.reply_to_mode || 'owner',
        customTransporter,
      };
    }

    // Default tenant branding without custom SMTP
    const defaultSenderEmail = process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in';
    const senderName = `${companyName} Renewals`;
    return {
      senderString: `"${senderName}" <${defaultSenderEmail}>`,
      senderName,
      senderEmail: defaultSenderEmail,
      replyTo: null,
      customTransporter: null,
    };
  } catch (err) {
    console.error('Error fetching tenant sender config:', err.message);
    return {
      senderString: process.env.SMTP_FROM || '"Renewal Management" <renewals@marslab.in>',
      senderName: 'Renewal Management',
      senderEmail: process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in',
      replyTo: null,
      customTransporter: null,
    };
  }
}

/**
 * Direct low-level email sender supporting custom transporters and tenant branding.
 */
export async function sendEmailDirect({ to, cc, subject, html, from, replyTo, tenantId = null }) {
  const senderConfig = await getTenantSenderConfig(tenantId);
  const fromAddress = from || senderConfig.senderString;
  const activeTransporter = senderConfig.customTransporter || systemTransporter;

  if (!EMAIL_ENABLED || !activeTransporter) {
    console.log(`📧 [EMAIL SIMULATION] From: ${fromAddress} | To: ${to}${cc ? ` | CC: ${cc}` : ''}${replyTo ? ` | Reply-To: ${replyTo}` : ''} | Subject: ${subject}`);
    return { success: true, simulated: true, from: fromAddress };
  }

  try {
    const mailOptions = {
      from: fromAddress,
      to,
      subject,
      html,
    };
    if (cc) mailOptions.cc = cc;
    if (replyTo) mailOptions.replyTo = replyTo;

    // Attach local branding images if referenced
    const attachments = [];
    if (html && html.includes('cid:marslab_logo')) {
      const logoPath = getLogoPath('logo.png');
      if (logoPath) {
        attachments.push({ filename: 'logo.png', path: logoPath, cid: 'marslab_logo' });
      }
    }
    if (attachments.length > 0) {
      mailOptions.attachments = attachments;
    }

    const info = await activeTransporter.sendMail(mailOptions);
    console.log(`✅ Email sent to ${to}${cc ? ` (CC: ${cc})` : ''}: ${info.messageId}`);
    return { success: true, messageId: info.messageId, from: fromAddress };
  } catch (error) {
    console.error(`❌ Email failed to ${to}:`, error.message);
    return { success: false, error: error.message, from: fromAddress };
  }
}

/**
 * Standard email dispatch function.
 */
export async function sendEmail(options) {
  return await sendEmailDirect(options);
}
