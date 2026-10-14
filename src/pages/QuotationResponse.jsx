import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { CheckCircle2, XCircle, FileText, ArrowRight, ShieldCheck, RefreshCw, Send, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';

export default function QuotationResponse() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const initialAction = searchParams.get('action') || 'agree';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quote, setQuote] = useState(null);

  const [action, setAction] = useState(initialAction);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [resultMessage, setResultMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setError('Quotation security token is missing from the link.');
      setLoading(false);
      return;
    }

    const fetchQuote = async () => {
      try {
        const res = await fetch(`/api/quotations/verify-token/${token}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load quotation.');
        setQuote(data.quote);
        if (data.quote.status === 'agreed' || data.quote.status === 'disagreed') {
          setSubmitted(true);
          setResultMessage(
            data.quote.status === 'agreed'
              ? `You previously accepted this quotation on ${new Date(data.quote.responded_at || data.quote.created_at).toLocaleDateString()}.`
              : `You previously requested revisions on this quotation. Our team is actively reviewing your feedback.`
          );
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchQuote();
  }, [token]);

  const handleSubmitResponse = async (chosenAction) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/quotations/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          action: chosenAction,
          feedback: chosenAction === 'disagree' ? feedback : ''
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record response.');

      setSubmitted(true);
      setAction(chosenAction);
      setResultMessage(data.message);
      toast.success(chosenAction === 'agree' ? 'Quotation accepted!' : 'Feedback submitted.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-4">
        <RefreshCw className="w-10 h-10 text-indigo-400 animate-spin mb-4" />
        <p className="text-slate-400 text-sm">Verifying quotation details securely...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-rose-900/50 rounded-2xl p-8 text-center shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Invalid or Expired Link</h2>
          <p className="text-slate-400 text-sm mb-6">{error}</p>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors"
          >
            Go to Portal <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  const items = quote?.items || [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6 lg:p-8">
      {/* Background glow effects */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-indigo-600/15 rounded-full blur-3xl" />
        <div className="absolute top-1/2 -right-40 w-96 h-96 bg-purple-600/15 rounded-full blur-3xl" />
      </div>

      {/* Top Brand Header */}
      <header className="relative max-w-3xl w-full mx-auto flex items-center justify-between py-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/30">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight text-white">SIDCORP TECHNOLOGIES</h1>
            <p className="text-[10px] uppercase tracking-wider text-indigo-400 font-semibold">Commercial Operations</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-400 bg-slate-900/80 border border-slate-800 px-3 py-1.5 rounded-full">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Verified Secure Link</span>
        </div>
      </header>

      {/* Main Content Card */}
      <main className="relative max-w-3xl w-full mx-auto my-6 bg-slate-900/90 border border-slate-800/80 rounded-3xl p-6 sm:p-8 backdrop-blur-xl shadow-2xl">
        {submitted ? (
          /* Thank You / Result State */
          <div className="text-center py-6">
            <div className={`w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center ${
              action === 'agree' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
            }`}>
              {action === 'agree' ? <CheckCircle2 className="w-9 h-9" /> : <XCircle className="w-9 h-9" />}
            </div>
            <h2 className="text-2xl font-bold text-white mb-2">
              {action === 'agree' ? 'Quotation Accepted!' : 'Feedback Received'}
            </h2>
            <p className="text-slate-300 text-sm max-w-md mx-auto mb-6 leading-relaxed">
              {resultMessage}
            </p>
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 max-w-md mx-auto text-left mb-6">
              <div className="flex justify-between items-center text-xs text-slate-400 mb-2">
                <span>Quotation Number:</span>
                <span className="font-bold text-white">#{quote.quotation_number}</span>
              </div>
              <div className="flex justify-between items-center text-xs text-slate-400 mb-2">
                <span>Client Name:</span>
                <span className="text-slate-200">{quote.client_name}</span>
              </div>
              <div className="flex justify-between items-center text-xs text-slate-400">
                <span>Total Amount:</span>
                <span className="font-bold text-emerald-400 text-sm">₹{Number(quote.grand_total).toLocaleString('en-IN')}</span>
              </div>
            </div>
            <p className="text-xs text-slate-500">You may close this browser tab safely.</p>
          </div>
        ) : (
          /* Active Review State */
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-slate-800">
              <div>
                <span className="text-[11px] font-bold text-indigo-400 uppercase tracking-wider">Commercial Renewal Proposal</span>
                <h2 className="text-2xl font-extrabold text-white mt-1">Quotation #{quote.quotation_number}</h2>
                <p className="text-xs text-slate-400 mt-1">Prepared for <strong className="text-slate-200">{quote.client_name}</strong></p>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-slate-400 block">Total Investment</span>
                <span className="text-2xl font-black text-indigo-400 tracking-tight">₹{Number(quote.grand_total).toLocaleString('en-IN')}</span>
                <span className="text-[10px] text-slate-500 block">incl. 18% GST</span>
              </div>
            </div>

            {/* Executive Message / Pitch */}
            {quote.ai_pitch && (
              <div className="my-6 p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/20 text-xs text-indigo-200/90 leading-relaxed">
                <p className="font-semibold text-indigo-300 uppercase tracking-wider text-[10px] mb-1.5">Executive Summary</p>
                <div className="whitespace-pre-line">{quote.ai_pitch}</div>
              </div>
            )}

            {/* Line Items Table */}
            <div className="my-6 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/40">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 text-[11px] font-semibold border-b border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Service & Product</th>
                      <th className="py-3 px-4">Duration</th>
                      <th className="py-3 px-4 text-center">Qty</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300">
                    {items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-medium text-white">
                          <div>{item.service}</div>
                          {item.product && <span className="text-[10px] text-slate-500">{item.product}</span>}
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-400">{item.period ? item.period.replace('_', ' ') : '1 Year'}</td>
                        <td className="py-3 px-4 text-center">{item.quantity || 1}</td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-200">
                          ₹{Number(item.totalPrice || item.unitPrice || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Response Section */}
            <div className="mt-8 pt-6 border-t border-slate-800">
              {action === 'agree' ? (
                <div className="text-center">
                  <p className="text-sm font-semibold text-white mb-2">Accept Quotation #{quote.quotation_number}</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto mb-6">
                    By clicking below, you confirm acceptance of the commercial proposal. Our team will proceed with formal service continuation and invoice processing.
                  </p>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmitResponse('agree')}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg shadow-emerald-600/30 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>Confirm &amp; Accept Quotation</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAction('disagree')}
                      className="text-xs text-slate-400 hover:text-rose-400 py-2 px-3 transition-colors cursor-pointer"
                    >
                      Need changes or decline?
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <p className="text-sm font-semibold text-rose-400">Request Revision or Decline</p>
                    <button
                      type="button"
                      onClick={() => setAction('agree')}
                      className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
                    >
                      ← Back to Accept Quote
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 mb-3">
                    Please share your feedback or requested adjustments (e.g. pricing preference, terms, licensing quantity):
                  </p>
                  <textarea
                    rows={4}
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="E.g. We require a 5% discount on AWS to match our budget, or we would prefer a 2-year commitment..."
                    className="w-full rounded-xl bg-slate-950 border border-slate-700/80 p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500 mb-4"
                  />
                  <div className="flex justify-end gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmitResponse('disagree')}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs shadow-lg shadow-rose-600/20 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Submit Revision Request</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="relative max-w-3xl w-full mx-auto text-center text-xs text-slate-500 py-4">
        <p>© {new Date().getFullYear()} Sidcorp Technologies Pvt Ltd • Enterprise Renewal Management System</p>
      </footer>
    </div>
  );
}
