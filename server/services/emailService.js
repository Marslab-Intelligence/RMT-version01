import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import db from '../db.js';
import { getTenantId } from '../context/tenantContext.js';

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
 * Resolves the sender for a tenant (Section 8.11, D-14).
 *
 * Every mail goes out through the platform SMTP. The From address is the tenant's *verified*
 * outbound address (proven by an emailed OTP); a pending/unverified address is never used.
 * Tenants without a verified address fall back to the platform default sender.
 */
export async function getTenantSenderConfig(targetTenantId = null) {
  const platformEmail = process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in';
  const platformFallback = {
    senderString: process.env.SMTP_FROM || `"Renewal Management" <${platformEmail}>`,
    senderName: 'Renewal Management',
    senderEmail: platformEmail,
    senderVerified: false,
    replyTo: null,
    replyToMode: 'owner',
  };

  const tenantId = targetTenantId || getTenantId();
  if (!tenantId) return platformFallback;

  try {
    const { rows: configs } = await db.query(
      `SELECT sender_name, sender_email, sender_verified_at, reply_to_mode FROM tenant_email_configs WHERE tenant_id = $1`,
      [tenantId]
    );
    const { rows: [tenant] } = await db.query(`SELECT company_name FROM tenants WHERE id = $1`, [tenantId]);
    const companyName = tenant?.company_name || 'Renewal Management';
    const cfg = configs[0];

    const senderName = cfg?.sender_name || `${companyName} Renewals`;
    const verified = Boolean(cfg?.sender_email && cfg?.sender_verified_at);
    const senderEmail = verified ? cfg.sender_email : platformEmail;

    return {
      senderString: `"${senderName.replace(/"/g, '')}" <${senderEmail}>`,
      senderName,
      senderEmail,
      senderVerified: verified,
      replyTo: null,
      replyToMode: cfg?.reply_to_mode || 'owner',
    };
  } catch (err) {
    console.error('Error fetching tenant sender config:', err.message);
    return platformFallback;
  }
}

/**
 * Direct low-level email sender supporting custom transporters and tenant branding.
 */
export async function sendEmailDirect({ to, cc, subject, html, from, replyTo, tenantId = null, attachments: customAttachments = [] }) {
  const senderConfig = await getTenantSenderConfig(tenantId);
  const fromAddress = from || senderConfig.senderString;
  const activeTransporter = systemTransporter;

  const isDemoOrLocalRecipient = (emailStr) => {
    if (!emailStr) return false;
    const emails = String(emailStr).split(',').map(s => s.trim().toLowerCase());
    return emails.every(e => e.endsWith('.demo.rmt.local') || e.endsWith('.local') || e.endsWith('.test'));
  };

  if (!EMAIL_ENABLED || !activeTransporter || isDemoOrLocalRecipient(to)) {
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

    // Attach local branding images or inline data URIs if referenced
    const attachments = [...(customAttachments || [])];
    let processedHtml = html;

    if (processedHtml && processedHtml.includes('cid:marslab_logo')) {
      const logoPath = getLogoPath('logo.png');
      if (logoPath) {
        attachments.push({ filename: 'logo.png', path: logoPath, cid: 'marslab_logo' });
      }
    }

    // Auto-convert inline base64 data URIs into CID attachments so email clients (Gmail, Outlook) render them
    if (processedHtml && processedHtml.includes('data:image/')) {
      let imgCounter = 0;
      processedHtml = processedHtml.replace(/src=["'](data:(image\/(png|jpeg|jpg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=\r\n]+))["']/gi, (match, dataUri, mimeType, ext, base64Data) => {
        const cid = `embedded_logo_${imgCounter++}`;
        const fileExt = ext.replace('+xml', '');
        attachments.push({
          filename: `company_logo_${imgCounter}.${fileExt}`,
          content: Buffer.from(base64Data, 'base64'),
          contentType: mimeType,
          cid: cid,
        });
        return `src="cid:${cid}"`;
      });
    }

    if (attachments.length > 0) {
      mailOptions.attachments = attachments;
    }
    mailOptions.html = processedHtml;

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
