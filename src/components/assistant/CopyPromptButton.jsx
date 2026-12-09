import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import './RemiResponse.css';

export default function CopyPromptButton({ text }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error('Could not copy the message.');
    }
  };

  const Icon = copied ? Check : Copy;
  return (
    <button type="button" className="remi-copy-prompt" onClick={copy} aria-label="Copy message" title={copied ? 'Copied' : 'Copy message'}>
      <Icon aria-hidden="true" />
      <span className="sr-only" role="status">{copied ? 'Message copied' : ''}</span>
    </button>
  );
}
