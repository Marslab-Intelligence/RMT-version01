import React, { useState, useEffect } from 'react';
import PaymentCard3D from './PaymentCard3D';
import { X, ShieldCheck, CheckCircle2, Sparkles, CreditCard } from 'lucide-react';

/* Reverso · Moxen — Payment Card Modal */

// Quick card brand detection
function detectNetwork(number = '') {
  const clean = number.replace(/\D/g, '');
  if (!clean) return 'Visa';
  if (/^4/.test(clean)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(clean)) return 'MasterCard';
  if (/^(60|65|81|82)/.test(clean)) return 'RuPay';
  if (/^3[47]/.test(clean)) return 'Amex';
  return 'Card';
}

export default function PaymentCardModal({
  isOpen,
  onClose,
  onSave,
  initialNetwork = 'Visa',
  initialLastFour = '4242',
  initialHolder = 'COMPANY ACCOUNT',
}) {
  const [cardNumber, setCardNumber] = useState(`4242 4242 4242 ${initialLastFour || '4242'}`);
  const [cardHolder, setCardHolder] = useState(initialHolder || 'COMPANY ACCOUNT');
  const [expiry, setExpiry] = useState('12/28');
  const [cvc, setCvc] = useState('123');
  const [network, setNetwork] = useState(initialNetwork || 'Visa');
  const [focusedField, setFocusedField] = useState(null);
  const [sweepTrigger, setSweepTrigger] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setCardNumber(`4242 4242 4242 ${initialLastFour || '4242'}`);
      setNetwork(initialNetwork || 'Visa');
      setIsSuccess(false);
      setIsSubmitting(false);
    }
  }, [isOpen, initialLastFour, initialNetwork]);

  if (!isOpen) return null;

  const handleNumberChange = (e) => {
    const raw = e.target.value.replace(/\D/g, '').slice(0, 16);
    const formatted = raw.replace(/(\d{4})(?=\d)/g, '$1 ');
    setCardNumber(formatted);
    setNetwork(detectNetwork(raw));
  };

  const handleExpiryChange = (e) => {
    const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
    if (raw.length > 2) {
      setExpiry(`${raw.slice(0, 2)}/${raw.slice(2)}`);
    } else {
      setExpiry(raw);
    }
  };

  const handleCvcChange = (e) => {
    const raw = e.target.value.replace(/\D/g, '').slice(0, 4);
    setCvc(raw);
  };

  const applyDemoCard = (demoNum, demoNet) => {
    setCardNumber(demoNum);
    setNetwork(demoNet);
    setExpiry('12/29');
    setCvc('888');
    setSweepTrigger((prev) => prev + 1);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || isSuccess) return;

    const rawNum = cardNumber.replace(/\D/g, '');
    const lastFour = rawNum.slice(-4) || '4242';

    setIsSubmitting(true);
    setFocusedField(null);

    try {
      setSweepTrigger((prev) => prev + 1);
      await Promise.resolve(
        onSave?.({
          network,
          last_four: lastFour,
          card_holder: cardHolder,
          expiry,
        })
      );

      setIsSuccess(true);
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-750 rounded-3xl shadow-2xl overflow-hidden my-6 transition-all"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Update Payment Card"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-850 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-500 to-purple-600 text-white flex items-center justify-center shadow-sm">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-surface-900 dark:text-white flex items-center gap-2">
                <span>Update Payment Card</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-purple-300 border border-brand-200/60 dark:border-brand-800/60">
                  Interactive 3D
                </span>
              </h2>
              <p className="text-xs text-surface-500 dark:text-surface-400">
                Secured by Razorpay Subscriptions (Zero-CVV Tokenization)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-surface-400 hover:text-surface-800 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: Left 3D Card Stage, Right Form */}
        <div className="p-6 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-white/60 dark:bg-surface-900/60">
          {/* Left: 3D Interactive Physical Card */}
          <div className="lg:col-span-6 flex flex-col items-center justify-center py-4">
            <PaymentCard3D
              number={cardNumber}
              name={cardHolder}
              expiry={expiry}
              cvc={cvc}
              network={network}
              focusedField={focusedField}
              sweepTrigger={sweepTrigger}
              width={380}
            />

            <div className="mt-6 flex items-center gap-2 text-[11px] text-surface-500 dark:text-surface-400 font-medium select-none text-center">
              <Sparkles className="w-3.5 h-3.5 text-brand-500 shrink-0" />
              <span>Hover &amp; tilt 3D card. Focus CVV to view back signature strip.</span>
            </div>
          </div>

          {/* Right: Form Controls */}
          <div className="lg:col-span-6">
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {/* Quick Preset Test Cards */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-surface-400 uppercase tracking-wider block">
                  Quick Test Cards:
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyDemoCard('4242 4242 4242 4242', 'Visa')}
                    className="px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-brand-500 hover:text-white dark:hover:bg-brand-600 text-surface-700 dark:text-surface-300 font-medium transition cursor-pointer"
                  >
                    Visa 4242
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDemoCard('5555 5555 5555 5555', 'MasterCard')}
                    className="px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-brand-500 hover:text-white dark:hover:bg-brand-600 text-surface-700 dark:text-surface-300 font-medium transition cursor-pointer"
                  >
                    MasterCard 5555
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDemoCard('6070 1234 5678 9012', 'RuPay')}
                    className="px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-brand-500 hover:text-white dark:hover:bg-brand-600 text-surface-700 dark:text-surface-300 font-medium transition cursor-pointer"
                  >
                    RuPay
                  </button>
                </div>
              </div>

              {/* Card Number */}
              <div className="rv-campo">
                <label className="font-semibold text-surface-600 dark:text-surface-300 block mb-1">
                  Card Number
                </label>
                <input
                  type="text"
                  required
                  value={cardNumber}
                  onChange={handleNumberChange}
                  onFocus={() => setFocusedField('number')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="4242 4242 4242 4242"
                  className="font-mono text-sm"
                  maxLength={19}
                />
              </div>

              {/* Cardholder Name */}
              <div className="rv-campo">
                <label className="font-semibold text-surface-600 dark:text-surface-300 block mb-1">
                  Cardholder Name
                </label>
                <input
                  type="text"
                  required
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value.toUpperCase().slice(0, 24))}
                  onFocus={() => setFocusedField('name')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="NAME SURNAME"
                />
              </div>

              {/* Row: Expiry & CVV */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rv-campo">
                  <label className="font-semibold text-surface-600 dark:text-surface-300 block mb-1">
                    Expiration
                  </label>
                  <input
                    type="text"
                    required
                    value={expiry}
                    onChange={handleExpiryChange}
                    onFocus={() => setFocusedField('expiry')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="MM/YY"
                    maxLength={5}
                  />
                </div>

                <div className="rv-campo">
                  <label className="font-semibold text-surface-600 dark:text-surface-300 block mb-1">
                    CVV / CVC
                  </label>
                  <input
                    type="password"
                    required
                    value={cvc}
                    onChange={handleCvcChange}
                    onFocus={() => setFocusedField('cvc')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="123"
                    maxLength={4}
                  />
                </div>
              </div>

              {/* Security Compliance Notice */}
              <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-850 border border-surface-200/80 dark:border-surface-800 text-[11px] text-surface-500 dark:text-surface-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  RBI compliant tokenized card payment. CVVs are processed in real-time and never retained on servers.
                </span>
              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-3 px-4 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 font-bold hover:bg-surface-100 dark:hover:bg-surface-800 transition cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || isSuccess}
                  className={`flex-[2] py-3 px-5 rounded-xl font-bold flex items-center justify-center gap-2 text-white shadow-lg transition-all cursor-pointer ${
                    isSuccess
                      ? 'bg-emerald-600'
                      : 'bg-gradient-to-r from-brand-600 via-purple-600 to-indigo-600 hover:brightness-110 active:scale-98'
                  }`}
                >
                  {isSuccess ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Card Saved Successfully!</span>
                    </>
                  ) : isSubmitting ? (
                    <span>Saving Card...</span>
                  ) : (
                    <span>Save Payment Method</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
