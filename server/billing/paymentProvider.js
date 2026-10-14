/**
 * paymentProvider.js — Milestone M8 Payment Provider Interface & Razorpay Adapter
 *
 * Implements:
 *   1. PaymentProvider abstract base class (interface)
 *   2. RazorpayPaymentProvider implementation
 *   3. Security: NEVER stores full credit card numbers or CVVs.
 *      Only stores provider customer/subscription IDs, card network, and last 4 digits.
 *   4. HMAC-SHA256 webhook signature verification with timingSafeEqual.
 */

import crypto from 'crypto';

/**
 * PaymentProvider — Abstract Interface
 */
export class PaymentProvider {
  /**
   * @param {Object} params
   * @param {string} params.name
   * @param {string} params.email
   * @param {string} [params.contact]
   * @param {string} [params.gstin]
   * @param {Object} [params.notes]
   * @returns {Promise<{ id: string, name: string, email: string }>}
   */
  async createCustomer(params) {
    throw new Error('createCustomer() must be implemented by payment provider');
  }

  /**
   * @param {Object} params
   * @param {string} params.planId
   * @param {string} params.customerId
   * @param {number} [params.totalCount=12]
   * @param {number} [params.startAt]
   * @param {Object} [params.notes]
   * @returns {Promise<{ id: string, planId: string, status: string, shortUrl?: string }>}
   */
  async createSubscription(params) {
    throw new Error('createSubscription() must be implemented by payment provider');
  }

  /**
   * @param {string} subscriptionId
   * @returns {Promise<Object>}
   */
  async getSubscription(subscriptionId) {
    throw new Error('getSubscription() must be implemented by payment provider');
  }

  /**
   * @param {string} subscriptionId
   * @param {Object} [options]
   * @param {boolean} [options.cancelAtCycleEnd=false]
   * @returns {Promise<Object>}
   */
  async cancelSubscription(subscriptionId, options) {
    throw new Error('cancelSubscription() must be implemented by payment provider');
  }

  /**
   * @param {string} subscriptionId
   * @param {Object} params
   * @param {string} params.planId
   * @returns {Promise<Object>}
   */
  async updateSubscription(subscriptionId, params) {
    throw new Error('updateSubscription() must be implemented by payment provider');
  }

  /**
   * @param {string|Buffer} rawBody
   * @param {string} signature
   * @param {string} secret
   * @returns {boolean}
   */
  verifyWebhookSignature(rawBody, signature, secret) {
    throw new Error('verifyWebhookSignature() must be implemented by payment provider');
  }
}

/**
 * RazorpayPaymentProvider — Concrete Implementation for Razorpay Subscriptions
 */
export class RazorpayPaymentProvider extends PaymentProvider {
  constructor(options = {}) {
    super();
    this.keyId = options.keyId || process.env.RAZORPAY_KEY_ID || 'rzp_test_placeholder';
    this.keySecret = options.keySecret || process.env.RAZORPAY_KEY_SECRET || 'test_secret_placeholder';
    this.webhookSecret = options.webhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || 'whsec_test_placeholder';
    this.baseUrl = options.baseUrl || 'https://api.razorpay.com/v1';
    this.testMode = options.testMode !== undefined
      ? options.testMode
      : (!process.env.RAZORPAY_KEY_ID || this.keyId.startsWith('rzp_test_'));
  }

  getAuthHeader() {
    return 'Basic ' + Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64');
  }

  /**
   * Create or fetch customer in Razorpay
   */
  async createCustomer({ name, email, contact, gstin, notes = {} }) {
    if (this.testMode && (!process.env.RAZORPAY_KEY_ID || this.keyId === 'rzp_test_placeholder')) {
      const mockId = `cust_${crypto.randomBytes(8).toString('hex')}`;
      return {
        id: mockId,
        name,
        email,
        contact: contact || '',
        gstin: gstin || '',
        notes,
      };
    }

    const response = await fetch(`${this.baseUrl}/customers`, {
      method: 'POST',
      headers: {
        'Authorization': this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        email,
        contact,
        notes: { ...notes, gstin },
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Razorpay createCustomer failed: ${errorData.error?.description || response.statusText}`);
    }

    return response.json();
  }

  /**
   * Create subscription in Razorpay
   */
  async createSubscription({ planId, customerId, totalCount = 12, startAt, notes = {} }) {
    if (this.testMode && (!process.env.RAZORPAY_KEY_ID || this.keyId === 'rzp_test_placeholder')) {
      const mockId = `sub_${crypto.randomBytes(8).toString('hex')}`;
      return {
        id: mockId,
        plan_id: planId,
        customer_id: customerId,
        status: 'created',
        total_count: totalCount,
        short_url: `https://rzp.io/i/sub_${mockId}`,
        notes,
      };
    }

    const body = {
      plan_id: planId,
      customer_id: customerId,
      total_count: totalCount,
      customer_notify: 1,
      notes,
    };
    if (startAt) body.start_at = startAt;

    const response = await fetch(`${this.baseUrl}/subscriptions`, {
      method: 'POST',
      headers: {
        'Authorization': this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Razorpay createSubscription failed: ${errorData.error?.description || response.statusText}`);
    }

    return response.json();
  }

  /**
   * Get subscription status
   */
  async getSubscription(subscriptionId) {
    if (this.testMode && (!process.env.RAZORPAY_KEY_ID || this.keyId === 'rzp_test_placeholder')) {
      return {
        id: subscriptionId,
        status: 'active',
        current_start: Math.floor(Date.now() / 1000),
        current_end: Math.floor(Date.now() / 1000) + 30 * 86400,
        paid_count: 1,
      };
    }

    const response = await fetch(`${this.baseUrl}/subscriptions/${subscriptionId}`, {
      headers: { 'Authorization': this.getAuthHeader() },
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Razorpay getSubscription failed: ${errorData.error?.description || response.statusText}`);
    }

    return response.json();
  }

  /**
   * Cancel subscription
   */
  async cancelSubscription(subscriptionId, { cancelAtCycleEnd = false } = {}) {
    if (this.testMode && (!process.env.RAZORPAY_KEY_ID || this.keyId === 'rzp_test_placeholder')) {
      return {
        id: subscriptionId,
        status: cancelAtCycleEnd ? 'active' : 'cancelled',
        cancel_at_cycle_end: cancelAtCycleEnd,
      };
    }

    const response = await fetch(`${this.baseUrl}/subscriptions/${subscriptionId}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Razorpay cancelSubscription failed: ${errorData.error?.description || response.statusText}`);
    }

    return response.json();
  }

  /**
   * Update subscription (plan change)
   */
  async updateSubscription(subscriptionId, { planId, quantity = 1 }) {
    if (this.testMode && (!process.env.RAZORPAY_KEY_ID || this.keyId === 'rzp_test_placeholder')) {
      return {
        id: subscriptionId,
        plan_id: planId,
        quantity,
        status: 'active',
      };
    }

    const response = await fetch(`${this.baseUrl}/subscriptions/${subscriptionId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ plan_id: planId, quantity }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(`Razorpay updateSubscription failed: ${errorData.error?.description || response.statusText}`);
    }

    return response.json();
  }

  /**
   * Verify HMAC-SHA256 signature on incoming webhooks
   * Uses crypto.timingSafeEqual to prevent timing attacks.
   */
  verifyWebhookSignature(rawBody, signature, secret = null) {
    const key = secret || this.webhookSecret;
    if (!key || !signature) return false;

    try {
      const bodyBuffer = Buffer.isBuffer(rawBody)
        ? rawBody
        : Buffer.from(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody));

      const expectedSignature = crypto
        .createHmac('sha256', key)
        .update(bodyBuffer)
        .digest('hex');

      const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
      const providedBuffer = Buffer.from(String(signature).trim(), 'utf8');

      if (expectedBuffer.length !== providedBuffer.length) {
        return false;
      }

      return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
    } catch (err) {
      console.error('[verifyWebhookSignature error]', err);
      return false;
    }
  }

  /**
   * Generate signature for test webhooks
   */
  generateTestSignature(payload, secret = null) {
    const key = secret || this.webhookSecret;
    const bodyStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return crypto.createHmac('sha256', key).update(bodyStr).digest('hex');
  }
}

// Singleton default instance
export const defaultPaymentProvider = new RazorpayPaymentProvider();
