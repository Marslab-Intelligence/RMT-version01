import React, { useState, useRef } from 'react';
import { X, Upload, Check, Trash2, QrCode, PenTool, Sparkles, Building2, CreditCard, Shield, Image as ImageIcon } from 'lucide-react';
import toast from 'react-hot-toast';

export default function SignatoryQrEditModal({
  isOpen,
  onClose,
  initialTab = 'signatory', // 'signatory' | 'upi'
  branding = {},
  onSave,
  quoteAmount = 0,
  quoteNumber = '',
  apiToken
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [saving, setSaving] = useState(false);

  // Form state
  const [signatoryName, setSignatoryName] = useState(branding.signatory_name || 'Authorized Signatory');
  const [signatoryTitle, setSignatoryTitle] = useState(branding.signatory_title || 'Director / Authorized Signatory');
  const [signatureUrl, setSignatureUrl] = useState(branding.signature_url || '');

  // UPI & Banking state
  const [upiId, setUpiId] = useState(branding.upi_id || 'billing@hdfcbank');
  const [upiQrUrl, setUpiQrUrl] = useState(branding.upi_qr_url || '');
  const [qrMode, setQrMode] = useState(branding.upi_qr_url ? 'custom' : 'dynamic');
  const [bankName, setBankName] = useState(branding.bank_name || 'HDFC Bank Ltd');
  const [accountNumber, setAccountNumber] = useState(branding.account_number || '');
  const [ifsc, setIfsc] = useState(branding.ifsc || '');
  const [branch, setBranch] = useState(branding.branch || 'Main Branch');

  const signatureFileInputRef = useRef(null);
  const qrFileInputRef = useRef(null);

  if (!isOpen) return null;

  // Handle file upload -> Base64
  const handleFileUpload = (e, targetSetter) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (PNG, JPG, SVG, WebP)');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image size should be less than 2 MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result;
      if (typeof result === 'string') {
        targetSetter(result);
        toast.success('Image uploaded successfully!', { icon: '🖼️' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setSaving(true);
    const updated = {
      ...branding,
      signatory_name: signatoryName.trim() || 'Authorized Signatory',
      signatory_title: signatoryTitle.trim() || 'Director / Authorized Signatory',
      signature_url: signatureUrl,
      upi_id: upiId.trim(),
      upi_qr_url: qrMode === 'custom' ? upiQrUrl : '',
      bank_name: bankName.trim(),
      account_number: accountNumber.trim(),
      ifsc: ifsc.trim().toUpperCase(),
      branch: branch.trim()
    };

    try {
      if (apiToken) {
        await fetch('/api/quotations/branding', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`
          },
          body: JSON.stringify(updated)
        });
      }

      if (onSave) {
        onSave(updated);
      }
      toast.success('Signatory & Payment details updated!', { icon: '✅' });
      onClose();
    } catch (err) {
      console.error('Failed to save branding details:', err);
      toast.error('Failed to save details: ' + (err.message || 'Server error'));
    } finally {
      setSaving(false);
    }
  };

  // Dynamic preview QR URL
  const dynamicPayString = upiId.trim()
    ? `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(branding.company_name || 'Enterprise')}&am=${parseFloat(quoteAmount || 0).toFixed(2)}&cu=INR&tn=${encodeURIComponent(quoteNumber || 'Quotation Payment')}`
    : '';
  const dynamicQrPreviewUrl = dynamicPayString
    ? `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=4&data=${encodeURIComponent(dynamicPayString)}`
    : '';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-white dark:bg-surface-850 rounded-2xl border border-surface-200 dark:border-surface-700 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="p-4 border-b border-surface-100 dark:border-surface-750 flex items-center justify-between bg-surface-50/60 dark:bg-surface-800/60">
          <div>
            <h3 className="font-bold text-sm text-surface-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-600 dark:text-brand-400" />
              <span>Quotation Document Details</span>
            </h3>
            <p className="text-[11px] text-surface-500">
              Customize authorized signatory signature &amp; UPI payment QR code
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-surface-200 dark:border-surface-700 bg-surface-50/40 dark:bg-surface-800/40">
          <button
            type="button"
            onClick={() => setActiveTab('signatory')}
            className={`flex-1 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
              activeTab === 'signatory'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400 bg-white dark:bg-surface-850'
                : 'border-transparent text-surface-500 hover:text-surface-700 dark:hover:text-surface-300'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Authorized Signatory</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('upi')}
            className={`flex-1 py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
              activeTab === 'upi'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400 bg-white dark:bg-surface-850'
                : 'border-transparent text-surface-500 hover:text-surface-700 dark:hover:text-surface-300'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>UPI QR &amp; Bank Details</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* TAB 1: SIGNATORY */}
          {activeTab === 'signatory' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                    Signatory Full Name
                  </label>
                  <input
                    type="text"
                    value={signatoryName}
                    onChange={(e) => setSignatoryName(e.target.value)}
                    placeholder="e.g. Rajesh Kumar"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                    Signatory Title / Designation
                  </label>
                  <input
                    type="text"
                    value={signatoryTitle}
                    onChange={(e) => setSignatoryTitle(e.target.value)}
                    placeholder="e.g. Director / Authorized Signatory"
                    className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-brand-500"
                  />
                </div>
              </div>

              {/* Signature Visual Upload / Preview */}
              <div className="p-4 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-surface-800 dark:text-surface-200">
                    Official Signature Image
                  </span>
                  {signatureUrl && (
                    <button
                      type="button"
                      onClick={() => setSignatureUrl('')}
                      className="text-rose-500 hover:text-rose-600 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Use Script Font Instead</span>
                    </button>
                  )}
                </div>

                {/* Display Current Signature (Image or Cursive script) */}
                <div className="p-4 rounded-xl border-2 border-dashed border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-800 flex flex-col items-center justify-center min-h-[110px] text-center">
                  {signatureUrl ? (
                    <div className="space-y-1">
                      <img
                        src={signatureUrl}
                        alt="Uploaded Signature"
                        className="max-h-20 max-w-[240px] mx-auto object-contain"
                      />
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center justify-center gap-1">
                        <Check className="w-3 h-3" /> Digital Signature Image Loaded
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div
                        className="text-3xl text-slate-800 dark:text-slate-200 font-normal select-none"
                        style={{ fontFamily: '"Brush Script MT", "Caveat", "Dancing Script", cursive, "Times New Roman"' }}
                      >
                        {signatoryName || 'Authorized Signatory'}
                      </div>
                      <span className="text-[10px] text-surface-400">
                        Defaulting to stylized cursive script signature
                      </span>
                    </div>
                  )}
                </div>

                {/* Upload Button */}
                <div className="flex items-center gap-2">
                  <input
                    ref={signatureFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileUpload(e, setSignatureUrl)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => signatureFileInputRef.current?.click()}
                    className="w-full py-2 px-3 rounded-xl font-bold text-xs bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Transparent Signature Image (PNG / JPG)</span>
                  </button>
                </div>
                <p className="text-[10px] text-surface-400 text-center">
                  Recommended: Clean PNG with transparent background. Max 2MB.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: UPI PAYMENT QR CODE & BANKING */}
          {activeTab === 'upi' && (
            <div className="space-y-4">
              
              {/* QR Code Selection Mode */}
              <div className="space-y-2">
                <label className="block font-bold text-surface-700 dark:text-surface-300">
                  UPI Payment Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setQrMode('dynamic')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      qrMode === 'dynamic'
                        ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
                        : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'
                    }`}
                  >
                    <div className="font-bold text-xs flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Auto-Generated QR
                    </div>
                    <div className="text-[10px] text-surface-500 mt-0.5">
                      Dynamically creates scannable QR with quote amount
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setQrMode('custom')}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      qrMode === 'custom'
                        ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300'
                        : 'border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800'
                    }`}
                  >
                    <div className="font-bold text-xs flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5" /> Custom Uploaded QR
                    </div>
                    <div className="text-[10px] text-surface-500 mt-0.5">
                      Upload your bank / PhonePe / GPay QR image
                    </div>
                  </button>
                </div>
              </div>

              {/* UPI ID Field */}
              <div>
                <label className="block font-bold text-surface-700 dark:text-surface-300 mb-1">
                  UPI ID (VPA)
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g. billing@hdfcbank, company@upi"
                  className="w-full px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              {/* QR Preview or Upload Box */}
              <div className="p-3.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/50 flex flex-col sm:flex-row items-center gap-4">
                <div className="shrink-0 p-2 bg-white rounded-lg border border-surface-200 text-center">
                  {qrMode === 'custom' && upiQrUrl ? (
                    <img
                      src={upiQrUrl}
                      alt="Custom UPI QR"
                      className="w-24 h-24 object-contain mx-auto rounded"
                    />
                  ) : dynamicQrPreviewUrl ? (
                    <img
                      src={dynamicQrPreviewUrl}
                      alt="Dynamic UPI QR"
                      className="w-24 h-24 object-contain mx-auto rounded"
                    />
                  ) : (
                    <div className="w-24 h-24 flex items-center justify-center text-surface-400 font-mono text-[10px]">
                      Enter UPI ID
                    </div>
                  )}
                  <span className="text-[9px] font-bold text-surface-600 block mt-1">Instant UPI Pay</span>
                  <span className="text-[8px] font-mono text-surface-400 block truncate max-w-[100px]">{upiId}</span>
                </div>

                <div className="space-y-2 flex-1">
                  {qrMode === 'custom' ? (
                    <>
                      <input
                        ref={qrFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, setUpiQrUrl)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => qrFileInputRef.current?.click()}
                        className="w-full py-2 px-3 rounded-xl font-bold text-xs bg-brand-600 hover:bg-brand-700 text-white flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Custom QR Image</span>
                      </button>
                      {upiQrUrl && (
                        <button
                          type="button"
                          onClick={() => setUpiQrUrl('')}
                          className="w-full py-1.5 text-center text-[11px] font-bold text-rose-500 hover:text-rose-600"
                        >
                          Remove Uploaded QR
                        </button>
                      )}
                      <p className="text-[10px] text-surface-400">
                        Upload your merchant QR code sticker from HDFC, PhonePe, Google Pay or BHIM.
                      </p>
                    </>
                  ) : (
                    <div className="space-y-1">
                      <div className="font-bold text-xs text-surface-900 dark:text-white">
                        Dynamic Amount QR Code
                      </div>
                      <p className="text-[11px] text-surface-500 leading-relaxed">
                        Clients scanning this QR code in Google Pay, PhonePe, or Paytm will automatically see the exact quotation amount filled in!
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Bank Account Details */}
              <div className="pt-2 border-t border-surface-200 dark:border-surface-700 space-y-2">
                <span className="font-bold text-surface-800 dark:text-surface-200 block">
                  Bank Settlement Details (Shown in Quotation)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-surface-500 mb-0.5">Bank Name</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="e.g. HDFC Bank Ltd"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-surface-500 mb-0.5">Account Number</label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="e.g. 50200000000000"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-surface-500 mb-0.5">IFSC Code</label>
                    <input
                      type="text"
                      value={ifsc}
                      onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                      placeholder="e.g. HDFC0000001"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-surface-500 mb-0.5">Branch</label>
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="e.g. Main Branch"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs"
                    />
                  </div>
                </div>
              </div>

            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-surface-100 dark:border-surface-750 bg-surface-50/70 dark:bg-surface-800/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-surface-100 hover:bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-200 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Apply & Save Details'}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
