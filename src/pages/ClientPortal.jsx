import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useParams, useNavigate } from 'react-router-dom';
import { 
  CheckCircle, 
  CreditCard, 
  FileText, 
  ShieldCheck, 
  Clock, 
  AlertCircle, 
  Send,
  Building,
  Calendar,
  DollarSign,
  ChevronRight,
  Sparkles,
  Lock
} from 'lucide-react';

export default function ClientPortal() {
  const { token } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [clientInfo, setClientInfo] = useState(null);
  const [renewals, setRenewals] = useState([]);
  const [sessionToken, setSessionToken] = useState(() => sessionStorage.getItem('client_portal_session'));

  // E-Approval state
  const [approvingRenewal, setApprovingRenewal] = useState(null);
  const [signerName, setSignerName] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [approvalSuccess, setApprovalSuccess] = useState(null);

  // Change Request state
  const [changeReqRenewal, setChangeReqRenewal] = useState(null);
  const [changeMessage, setChangeMessage] = useState('');
  const [submittingChange, setSubmittingChange] = useState(false);
  const [changeSuccess, setChangeSuccess] = useState(null);

  // Pay Link state
  const [payLinkInfo, setPayLinkInfo] = useState(null);
  const [generatingPay, setGeneratingPay] = useState(false);

  // 1. Verify token if token is in URL
  useEffect(() => {
    async function verifyToken() {
      if (!token) {
        if (!sessionToken) {
          setError('Invalid or missing access link.');
          setLoading(false);
          return;
        }
        // Already have session token
        loadRenewals(sessionToken);
        return;
      }

      try {
        setLoading(true);
        const res = await fetch(`/api/portal/verify/${token}`);
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Magic link is invalid or expired.');
        }

        sessionStorage.setItem('client_portal_session', data.sessionToken);
        setSessionToken(data.sessionToken);
        setClientInfo({
          clientName: data.clientName,
          email: data.email,
          tenantId: data.tenantId,
        });

        await loadRenewals(data.sessionToken);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    verifyToken();
  }, [token]);

  // 2. Fetch renewals using session token
  async function loadRenewals(sToken) {
    try {
      const res = await fetch('/api/portal/renewals', {
        headers: {
          Authorization: `Bearer ${sToken}`,
        },
      });

      if (!res.ok) {
        if (res.status === 401) {
          sessionStorage.removeItem('client_portal_session');
          throw new Error('Your portal session has expired. Please request a new magic link.');
        }
        throw new Error('Failed to load renewals.');
      }

      const data = await res.json();
      setRenewals(data.renewals || []);
    } catch (err) {
      setError(err.message);
    }
  }

  // Handle E-Approval
  async function handleEApproval(e) {
    e.preventDefault();
    if (!signerName.trim() || !consentChecked || !approvingRenewal) return;

    try {
      setSubmittingApproval(true);
      const res = await fetch(`/api/portal/e-approval/${approvingRenewal.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          signerName,
          consentText: 'I confirm that I have reviewed and approved this quotation and contract terms.',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval failed');

      setApprovalSuccess({
        signatureId: data.signatureId,
        signedAt: data.signedAt,
      });

      // Update state locally
      setRenewals(prev =>
        prev.map(r =>
          r.id === approvingRenewal.id ? { ...r, quotationConfirmation: 'approved' } : r
        )
      );

      setTimeout(() => {
        setApprovingRenewal(null);
        setApprovalSuccess(null);
        setSignerName('');
        setConsentChecked(false);
      }, 3000);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingApproval(false);
    }
  }

  // Handle Pay Now
  async function handlePayNow(renewal) {
    try {
      setGeneratingPay(true);
      const res = await fetch(`/api/portal/pay-now/${renewal.id}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate payment link');

      setPayLinkInfo(data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setGeneratingPay(false);
    }
  }

  // Handle Change Request
  async function handleChangeRequest(e) {
    e.preventDefault();
    if (!changeMessage.trim() || !changeReqRenewal) return;

    try {
      setSubmittingChange(true);
      const res = await fetch(`/api/portal/change-request/${changeReqRenewal.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ message: changeMessage }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit change request');

      setChangeSuccess('Your change request has been submitted. Our team will contact you shortly.');
      setTimeout(() => {
        setChangeReqRenewal(null);
        setChangeSuccess(null);
        setChangeMessage('');
      }, 2500);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingChange(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <h2 className="text-lg font-medium text-slate-200">Verifying secure portal access...</h2>
          <p className="text-sm text-slate-400 mt-1">Please wait while we validate your session.</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-800 border border-slate-700 rounded-xl p-8 text-center shadow-2xl">
          <div className="w-16 h-16 bg-red-500/10 text-red-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-red-500/20">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Access Link Expired</h2>
          <p className="text-sm text-slate-300 mb-6">{error}</p>
          <div className="p-4 bg-slate-900/60 rounded-lg text-xs text-slate-400 border border-slate-800">
            For security, magic links are single-use and expire in 30 minutes. Please check your email or contact support for a new link.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Banner */}
      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Building className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
                Client Portal
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  Secure
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                {clientInfo?.clientName ? `Viewing renewals for ${clientInfo.clientName}` : 'Renewal contracts & invoices'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>256-Bit Encrypted Session</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-white mb-2">Upcoming & Active Renewals</h2>
          <p className="text-sm text-slate-400">
            Review your service subscriptions, approve quotations, and complete payments securely online.
          </p>
        </div>

        {renewals.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center">
            <FileText className="w-12 h-12 text-slate-600 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-300">No renewals found</h3>
            <p className="text-xs text-slate-500 mt-1">There are no active contracts linked to your account.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6">
            {renewals.map(renewal => (
              <div 
                key={renewal.id}
                className="bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-2xl p-6 transition-all duration-200 shadow-xl"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-5 mb-5">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-mono text-indigo-400 font-semibold bg-indigo-500/10 px-2.5 py-0.5 rounded border border-indigo-500/20">
                        {renewal.uniqueId || `RMT-${renewal.id}`}
                      </span>
                      <span className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                        renewal.paymentState === 'paid'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : renewal.paymentState === 'partially_paid'
                          ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                      }`}>
                        {renewal.paymentState === 'paid' ? 'Paid' : renewal.paymentState === 'partially_paid' ? 'Partially Paid' : 'Payment Due'}
                      </span>
                      {renewal.quotationConfirmation === 'approved' && (
                        <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" /> Quote Approved
                        </span>
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-white mt-2">{renewal.service}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">{renewal.clientName}</p>
                  </div>

                  <div className="text-right">
                    <span className="text-xs text-slate-400 block mb-1">Total Amount</span>
                    <span className="text-2xl font-black text-white tracking-tight">
                      ₹{Number(renewal.totalPrice || 0).toLocaleString('en-IN')}
                    </span>
                    <span className="text-xs text-slate-500 block">
                      (Qty: {renewal.quantity || 1} × ₹{Number(renewal.unitPrice || 0).toLocaleString('en-IN')})
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs text-slate-300 mb-6 bg-slate-950/60 p-4 rounded-xl border border-slate-800/60">
                  <div>
                    <span className="text-slate-500 block mb-1">Renewal Date</span>
                    <div className="font-semibold flex items-center gap-1.5 text-slate-200">
                      <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                      {renewal.renewalDate ? String(renewal.renewalDate).split('T')[0] : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Duration</span>
                    <div className="font-semibold text-slate-200">
                      {renewal.contractDuration || '1 Year'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Quote Status</span>
                    <div className="font-semibold capitalize text-slate-200">
                      {renewal.quotationConfirmation || 'Pending'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Status</span>
                    <div className="font-semibold capitalize text-slate-200">
                      {renewal.status || 'Active'}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    onClick={() => setChangeReqRenewal(renewal)}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Request a Change
                  </button>

                  <div className="flex items-center gap-3">
                    {renewal.quotationConfirmation !== 'approved' && (
                      <button
                        onClick={() => setApprovingRenewal(renewal)}
                        className="text-xs font-semibold px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Approve Quote
                      </button>
                    )}

                    {renewal.paymentState !== 'paid' && (
                      <button
                        onClick={() => handlePayNow(renewal)}
                        disabled={generatingPay}
                        className="text-xs font-semibold px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-lg shadow-indigo-500/20 transition-all flex items-center gap-1.5"
                      >
                        <CreditCard className="w-4 h-4" />
                        Pay Now (UPI / Card)
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* E-Approval Modal */}
        {approvingRenewal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-5">
                <div className="flex items-center gap-2 text-emerald-400">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="font-bold text-white text-base">Digital Quotation E-Approval</h3>
                </div>
                <button 
                  onClick={() => setApprovingRenewal(null)}
                  className="text-slate-400 hover:text-white text-sm"
                >
                  ✕
                </button>
              </div>

              {approvalSuccess ? (
                <div className="py-6 text-center">
                  <div className="w-14 h-14 bg-emerald-500/10 text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-3 border border-emerald-500/20">
                    <CheckCircle className="w-8 h-8" />
                  </div>
                  <h4 className="text-lg font-bold text-white">Quotation Approved!</h4>
                  <p className="text-xs text-slate-400 mt-1 mb-4">
                    Digital signature recorded with tamper-evident audit fingerprint.
                  </p>
                  <div className="p-3 bg-slate-950 rounded-lg text-left text-xs font-mono text-slate-400 border border-slate-800 space-y-1">
                    <div><span className="text-slate-600">Certificate ID:</span> {approvalSuccess.signatureId}</div>
                    <div><span className="text-slate-600">Timestamp:</span> {approvalSuccess.signedAt}</div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleEApproval} className="space-y-4">
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-xs space-y-1.5">
                    <div className="flex justify-between text-slate-400">
                      <span>Service:</span>
                      <span className="text-white font-medium">{approvingRenewal.service}</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Total Value:</span>
                      <span className="text-white font-medium">₹{Number(approvingRenewal.totalPrice || 0).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Renewal ID:</span>
                      <span className="text-indigo-400 font-mono">{approvingRenewal.uniqueId || approvingRenewal.id}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Full Legal Name (as typed signature) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Rajesh Kumar"
                      value={signerName}
                      onChange={e => setSignerName(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="flex items-start gap-2.5 pt-2">
                    <input
                      type="checkbox"
                      id="consent"
                      required
                      checked={consentChecked}
                      onChange={e => setConsentChecked(e.target.checked)}
                      className="mt-1 rounded bg-slate-950 border-slate-700 text-indigo-600 focus:ring-indigo-500"
                    />
                    <label htmlFor="consent" className="text-xs text-slate-400 leading-relaxed cursor-pointer">
                      I confirm that I am an authorized representative, have reviewed the contract quotation terms and agree to renew this service.
                    </label>
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setApprovingRenewal(null)}
                      className="px-4 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!signerName.trim() || !consentChecked || submittingApproval}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-semibold text-xs shadow-lg shadow-emerald-500/20"
                    >
                      {submittingApproval ? 'Signing & Verifying...' : 'Sign & Approve Quotation'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Change Request Modal */}
        {changeReqRenewal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800 mb-5">
                <div className="flex items-center gap-2 text-indigo-400">
                  <Send className="w-5 h-5" />
                  <h3 className="font-bold text-white text-base">Submit Change Request</h3>
                </div>
                <button 
                  onClick={() => setChangeReqRenewal(null)}
                  className="text-slate-400 hover:text-white text-sm"
                >
                  ✕
                </button>
              </div>

              {changeSuccess ? (
                <div className="py-6 text-center">
                  <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto mb-2" />
                  <p className="text-sm text-slate-200 font-medium">{changeSuccess}</p>
                </div>
              ) : (
                <form onSubmit={handleChangeRequest} className="space-y-4">
                  <p className="text-xs text-slate-400">
                    Need to change license quantity, contract duration, or discuss customized pricing for <strong className="text-white">{changeReqRenewal.service}</strong>? Let us know below:
                  </p>
                  <textarea
                    rows={4}
                    required
                    placeholder="Enter details of your change request..."
                    value={changeMessage}
                    onChange={e => setChangeMessage(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-white focus:outline-none focus:border-indigo-500 resize-none"
                  />
                  <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setChangeReqRenewal(null)}
                      className="px-4 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!changeMessage.trim() || submittingChange}
                      className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs"
                    >
                      {submittingChange ? 'Submitting...' : 'Send Request'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Pay Now Modal */}
        {payLinkInfo && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl text-center">
              <div className="w-14 h-14 bg-indigo-500/10 text-indigo-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-indigo-500/20">
                <CreditCard className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Complete Online Payment</h3>
              <p className="text-xs text-slate-400 mb-5">
                Amount payable: <strong className="text-white text-base">₹{Number(payLinkInfo.amount).toLocaleString('en-IN')}</strong>
              </p>

              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-2 mb-6 text-left">
                <div className="flex justify-between">
                  <span className="text-slate-500">Contract ID:</span>
                  <span className="font-mono text-indigo-400">{payLinkInfo.uniqueId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment Modes:</span>
                  <span className="text-white">UPI, Cards, NetBanking</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Gateway:</span>
                  <span className="text-slate-300">Razorpay (PCI-DSS Level 1)</span>
                </div>
              </div>

              <div className="space-y-3">
                <a
                  href={payLinkInfo.payUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 transition-all"
                >
                  Proceed to Payment Gateway
                  <ChevronRight className="w-4 h-4" />
                </a>

                <button
                  onClick={() => setPayLinkInfo(null)}
                  className="w-full py-2.5 text-xs text-slate-400 hover:text-slate-200"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
