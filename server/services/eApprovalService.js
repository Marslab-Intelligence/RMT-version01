/**
 * eApprovalService.js — Milestone M9 E-Approval & Digital Signature Engine
 *
 * Implements:
 *   1. SignatureProvider abstract interface
 *   2. LocalSignatureProvider: click-to-accept digital signature with document hashing
 *   3. Tamper-evident audit certificate with SHA-256 document fingerprint, IP, UA, and timestamp
 *   4. Updates quotation_confirmation = 'approved' on renewal
 */

import crypto from 'crypto';
import db from '../db.js';

export class SignatureProvider {
  /**
   * @param {Object} params
   * @returns {Promise<Object>}
   */
  async signDocument(params) {
    throw new Error('signDocument must be implemented');
  }

  /**
   * @param {string} signatureId
   * @returns {Promise<Object>}
   */
  async verifySignature(signatureId) {
    throw new Error('verifySignature must be implemented');
  }
}

export class LocalSignatureProvider extends SignatureProvider {
  /**
   * Sign a renewal quotation digitally
   *
   * @param {Object} params
   * @param {string} params.tenantId
   * @param {number} params.renewalId
   * @param {string} [params.quotationId]
   * @param {string|Object} params.documentContent — quotation data to hash
   * @param {string} params.signerName
   * @param {string} params.signerEmail
   * @param {string} [params.consentText]
   * @param {string} [params.ipAddress]
   * @param {string} [params.userAgent]
   * @returns {Promise<Object>}
   */
  async signDocument({
    tenantId,
    renewalId,
    quotationId = null,
    documentContent,
    signerName,
    signerEmail,
    consentText = 'I confirm that I have reviewed and approved this quotation and contract terms.',
    ipAddress = '127.0.0.1',
    userAgent = 'Mozilla/5.0',
  }) {
    if (!signerName || !signerName.trim()) {
      throw new Error('Signer full name is required for digital approval');
    }
    if (!signerEmail || !signerEmail.trim()) {
      throw new Error('Signer email is required for digital approval');
    }

    // Compute cryptographic SHA-256 hash of the quotation document content
    const contentString = typeof documentContent === 'string'
      ? documentContent
      : JSON.stringify(documentContent);
    const documentHash = crypto.createHash('sha256').update(contentString).digest('hex');

    const signedAt = new Date();

    // Generate digital certificate fingerprint
    const certificatePayload = {
      tenantId,
      renewalId,
      quotationId,
      documentHash,
      signerName: signerName.trim(),
      signerEmail: signerEmail.trim().toLowerCase(),
      signedAt: signedAt.toISOString(),
      ipAddress,
      userAgent,
      version: '1.0-eApproval',
    };

    const signatureDigest = crypto
      .createHash('sha256')
      .update(JSON.stringify(certificatePayload))
      .digest('hex');

    const certificateData = {
      ...certificatePayload,
      signatureDigest,
      tamperCheckPassed: true,
    };

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Record e-signature
      const { rows: sigRows } = await client.query(
        `INSERT INTO marslab_schema.e_signatures (
           tenant_id, renewal_id, quotation_id, document_hash,
           signer_name, signer_email, consent_text, ip_address,
           user_agent, signed_at, certificate_data
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8,
           $9, $10, $11
         ) RETURNING *`,
        [
          tenantId,
          renewalId,
          quotationId,
          documentHash,
          signerName.trim(),
          signerEmail.trim().toLowerCase(),
          consentText,
          ipAddress,
          userAgent,
          signedAt,
          JSON.stringify(certificateData),
        ]
      );

      // Update renewal confirmation status
      if (renewalId) {
        await client.query(
          `UPDATE marslab_schema.renewals
           SET quotation_confirmation = 'approved',
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND tenant_id = $2`,
          [renewalId, tenantId]
        );
      }

      await client.query('COMMIT');
      return sigRows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Verify an existing signature and its cryptographic certificate
   */
  async verifySignature(signatureId) {
    const { rows } = await db.query(
      `SELECT * FROM marslab_schema.e_signatures WHERE id = $1`,
      [signatureId]
    );
    if (rows.length === 0) return null;

    const sig = rows[0];
    const cert = sig.certificate_data || {};
    const expectedDigest = cert.signatureDigest;

    // Recompute payload digest
    const checkPayload = {
      tenantId: cert.tenantId,
      renewalId: cert.renewalId,
      quotationId: cert.quotationId,
      documentHash: cert.documentHash,
      signerName: cert.signerName,
      signerEmail: cert.signerEmail,
      signedAt: cert.signedAt,
      ipAddress: cert.ipAddress,
      userAgent: cert.userAgent,
      version: cert.version,
    };

    const recomputed = crypto
      .createHash('sha256')
      .update(JSON.stringify(checkPayload))
      .digest('hex');

    const isValid = expectedDigest === recomputed;
    return {
      isValid,
      tamperCheckPassed: isValid,
      signature: sig,
      certificate: cert,
    };
  }
}

export const defaultSignatureProvider = new LocalSignatureProvider();
