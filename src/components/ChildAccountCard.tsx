import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { accountIsLive, type Pupil } from '../types';

/** Copies text and shows "Copied" for a moment. */
export function CopyButton({ text, label, className = '' }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older phones: fall back to a hidden text box.
      const t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } finally { document.body.removeChild(t); }
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 2000);
  }
  return (
    <button type="button" onClick={copy} aria-label={label}
      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/20 px-3 py-2 text-sm font-bold text-white hover:bg-white/30 ${className}`}>
      {done ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      <span aria-live="polite">{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

/** A child's own account number, to transfer fees into. */
export default function ChildAccountCard({ pupil }: { pupil: Pupil }) {
  const a = pupil.paystackAccount;
  if (!a) return null;
  const live = accountIsLive(a);
  return (
    <div className="bankcard">
      <p className="lab">{pupil.firstName}’s fee account</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="acc">{a.accountNumber}</p>
        <CopyButton text={a.accountNumber} label={`Copy ${pupil.firstName}’s account number`} />
      </div>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="lab">Bank</dt><dd className="mt-0.5 font-bold">{a.bankName}</dd></div>
        <div><dt className="lab">Account name</dt><dd className="mt-0.5 break-words font-bold">{a.accountName}</dd></div>
      </dl>
      {!live && <p className="mt-3 rounded-xl bg-black/25 p-2 text-sm font-bold">This is a test number for trying the app. Do not send real money to it.</p>}
    </div>
  );
}
