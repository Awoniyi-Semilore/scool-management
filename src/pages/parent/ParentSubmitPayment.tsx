import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { linkedListeners } from '../../services/parentListeners';
import { PageHeader, Loading, Notice, Empty } from '../../components/ui';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import ChildAccountCard from '../../components/ChildAccountCard';
import { formatNaira, parseNairaToKobo, sumKobo, type Kobo } from '../../lib/money';
import { validateAllocations } from '../../lib/validation';
import { availableForNewSubmission, pupilTotals } from '../../lib/ledger';
import { submitPaymentClaim } from '../../services/data';
import type { Allocation, Charge, ChildPaymentRecord, ConfirmedPayment, PaymentSubmission, Pupil } from '../../types';

type Msg = { kind: 'success' | 'error'; text: string } | null;

function localDateInputValue() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function ParentSubmitPayment() {
  const { firebaseUser } = useAuth();
  const [pupils, setPupils] = useState<Pupil[] | null>(null);
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [payments, setPayments] = useState<ConfirmedPayment[] | null>(null);
  const [pending, setPending] = useState<PaymentSubmission[] | null>(null);
  const [childPays, setChildPays] = useState<ChildPaymentRecord[] | null>(null);
  const [claimOpen, setClaimOpen] = useState(false);
  const [showAdvance, setShowAdvance] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [advancePupil, setAdvancePupil] = useState('');
  const [advanceText, setAdvanceText] = useState('');
  const [note, setNote] = useState('');
  const [payer, setPayer] = useState('');
  const [bankRef, setBankRef] = useState('');
  const [date, setDate] = useState(localDateInputValue);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    setPupils(null);
    setCharges(null);
    setPayments(null);
    setPending(null);
    setChildPays(null);
    setLoadError(null);
    if (!firebaseConfigured || !firebaseUser) return;
    const fail = (e: Error) => setLoadError(e.message);
    const unsubs: Unsubscribe[] = linkedListeners(firebaseUser.uid, {
      setPupils, setCharges, setPayments, setChildPayments: setChildPays, fail,
    });
    unsubs.push(onSnapshot(query(collection(db, 'paymentSubmissions'), where('parentUid', '==', firebaseUser.uid)),
      (s) => setPending(s.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentSubmission)), fail));
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser, retryKey]);

  // Every confirmed payment for the children, whoever paid it (another guardian, or a transfer into the child's own account).
  const confirmed: Allocation[] = useMemo(() => (childPays ?? []).flatMap((p) => p.allocations), [childPays]);
  const pendingAllocs: Allocation[] = useMemo(() => (pending ?? []).filter((p) => p.status === 'pending').flatMap((p) => p.allocations), [pending]);
  const chargesById = useMemo(() => new Map((charges ?? []).map((c) => [c.id, c])), [charges]);
  const allowedIds = useMemo(() => new Set((pupils ?? []).map((p) => p.id)), [pupils]);

  // Each fee the parent can still pay, with what is still available after confirmed and pending claims.
  const eligible = useMemo(() => {
    if (!charges || !pupils) return [];
    return charges
      .filter((c) => c.kind !== 'discount' && allowedIds.has(c.pupilId))
      .map((c) => ({ c, avail: availableForNewSubmission(c, confirmed, pendingAllocs) }))
      .filter((x) => x.avail > 0);
  }, [charges, pupils, allowedIds, confirmed, pendingAllocs]);

  const byChild = useMemo(() => {
    const m = new Map<string, typeof eligible>();
    for (const x of eligible) m.set(x.c.pupilId, [...(m.get(x.c.pupilId) ?? []), x]);
    return m;
  }, [eligible]);

  function toggle(chargeId: string, avail: Kobo, on: boolean) {
    const next = { ...picked };
    if (on) next[chargeId] = (avail / 100).toString();
    else delete next[chargeId];
    setPicked(next);
  }

  const allocations: Allocation[] = Object.entries(picked).map(([chargeId, text]) => {
    const c = chargesById.get(chargeId);
    const amount = parseNairaToKobo(text);
    if (!c || amount === null || amount <= 0) return null;
    return { pupilId: c.pupilId, sessionId: c.sessionId, termId: c.termId, category: c.category, chargeId: c.id, amount };
  }).filter((x): x is Allocation => x !== null);

  const feeTotal = sumKobo(allocations.map((a) => a.amount));
  const advance = parseNairaToKobo(advanceText) ?? 0;
  const total = feeTotal + advance;
  const badRow = Object.values(picked).some((t) => parseNairaToKobo(t) === null || (parseNairaToKobo(t) ?? 0) <= 0);

  function duplicateHint(): string | null {
    const ref = bankRef.trim().toLowerCase();
    const sameRef = ref && [...(pending ?? []), ...(payments ?? []).map((p) => ({ bankReference: p.bankReference, amount: p.amount, transferDate: p.paymentDate }))]
      .some((p) => p.bankReference.trim().toLowerCase() === ref);
    if (sameRef) return 'A payment with this reference already exists. The school will check it before counting it.';
    const sameAmount = [...(pending ?? []), ...(payments ?? []).map((p) => ({ amount: p.amount, transferDate: p.paymentDate }))]
      .some((p) => p.amount === total && p.transferDate === date);
    if (sameAmount) return 'An earlier payment has the same amount and date. This is only a warning.';
    return null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const errors: string[] = [];
    if (allocations.length === 0) errors.push('Choose at least one fee to pay. Advance money must go with a fee payment.');
    if (badRow) errors.push('Each fee you ticked needs a valid amount above zero.');
    if (!payer.trim()) errors.push('Enter the name of the person who paid.');
    if (!bankRef.trim()) errors.push('Enter the receipt or transaction reference.');
    if (!date) errors.push('Enter the date you paid.');
    else if (date > localDateInputValue()) errors.push('The payment date cannot be in the future.');
    if (advanceText.trim() && parseNairaToKobo(advanceText) === null) errors.push('The advance amount must be a number, for example 10,000.');
    if (advance > 0 && !advancePupil) errors.push('Choose the child the advance is for.');
    if (total <= 0) errors.push('The total must be more than zero.');
    if (allocations.length) {
      const v = validateAllocations({ paymentAmount: feeTotal, allocations, chargesById, confirmed, pending: pendingAllocs, allowedPupilIds: allowedIds });
      if (!v.ok) errors.push(...v.errors);
    }
    if (errors.length) { setMsg({ kind: 'error', text: errors.join(' ') }); return; }
    if (!window.confirm(`Tell the school you paid ${formatNaira(total)}? Your balance changes once the school confirms it.`)) return;

    setBusy(true);
    try {
      await submitPaymentClaim({
        payerName: payer, amount: total, transferDate: date, bankReference: bankRef, allocations,
        evidencePath: null, duplicateWarning: duplicateHint(), advanceKobo: advance, advancePupilId: advance > 0 ? advancePupil : null, note: note || null,
      });
      setPicked({}); setAdvanceText(''); setAdvancePupil(''); setNote(''); setPayer(''); setBankRef(''); setShowAdvance(false); setClaimOpen(false);
      setMsg({ kind: 'success', text: 'Sent. The school will check it and confirm. Your balance changes after that, and the receipt appears under Receipts.' });
    } catch (err) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (!firebaseUser) return <Notice kind="error">Sign in to your parent account to pay fees.</Notice>;
  if (loadError) return (
    <div className="card space-y-4">
      <Notice kind="error">We could not load your children’s fees: {loadError}</Notice>
      <button type="button" className="btn-secondary" onClick={() => setRetryKey((key) => key + 1)}>Try again</button>
    </div>
  );
  if (pupils === null || charges === null || payments === null || pending === null || childPays === null) return <Loading text="Loading your children’s fees…" />;

  const nameOf = (id: string) => { const p = pupils.find((x) => x.id === id); return p ? `${p.firstName} ${p.lastName}` : 'Child'; };
  const duplicateWarning = duplicateHint();
  const sorted = [...pupils].sort((a, b) => a.firstName.localeCompare(b.firstName));
  const anyAccount = sorted.some((p) => p.paystackAccount);
  const waiting = pending.filter((p) => p.status === 'pending');

  return (
    <div className="space-y-6">
      <PageHeader kicker="Pay fees" title="Pay school fees"
        subtitle={anyAccount
          ? 'Each child has their own account number. Send money to it from any bank app, and the school records it for you.'
          : 'See what is owed for each child and how to pay.'} />
      {msg && <div aria-live="polite"><Notice kind={msg.kind === 'error' ? 'error' : 'success'}>{msg.text}</Notice></div>}

      {sorted.length === 0 ? (
        <div className="card space-y-3">
          <Empty title="No children are linked to your account yet" hint="Ask the school to link your child. Their fees and account number will show here." />
          <div className="text-center"><Link className="btn-secondary" to="/parent">Link a child</Link></div>
        </div>
      ) : (
        <>
          {anyAccount && (
            <ol className="grid gap-2 sm:grid-cols-3" aria-label="How to pay">
              {[
                ['Copy', 'Copy your child’s account number below.'],
                ['Transfer', 'Send any amount from your bank app. Part payments are fine.'],
                ['Done', 'The receipt shows under Receipts within minutes. No proof needed.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3 rounded-2xl border border-line bg-surface p-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{i + 1}</span>
                  <span className="text-sm"><b className="block">{t}</b><span className="text-inkMuted">{d}</span></span>
                </li>
              ))}
            </ol>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            {sorted.map((p) => {
              const t = pupilTotals(charges.filter((c) => c.pupilId === p.id), confirmed.filter((a) => a.pupilId === p.id), []);
              const checking = sumKobo(waiting.flatMap((w) => w.allocations).filter((a) => a.pupilId === p.id).map((a) => a.amount));
              return (
                <section key={p.id} id={`child-${p.id}`} className="card space-y-4" aria-label={`${p.firstName} ${p.lastName}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold">{p.firstName} {p.lastName}</h2>
                      {p.admissionNumber && <p className="text-xs text-inkMuted">Admission no. {p.admissionNumber}</p>}
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-semibold uppercase tracking-wide text-inkMuted">{t.outstanding > 0 ? 'Still owed' : 'Balance'}</p>
                      <p className={`text-2xl font-bold tabular-nums ${t.outstanding > 0 ? 'text-ink' : 'text-green-700 dark:text-green-300'}`}>{t.outstanding > 0 ? formatNaira(t.outstanding) : 'All paid'}</p>
                    </div>
                  </div>
                  {checking > 0 && <p className="rounded-xl bg-marigold-100 px-3 py-2 text-sm text-marigold-900">{formatNaira(checking)} you told the school about is waiting to be checked.</p>}
                  {p.paystackAccount ? (
                    <ChildAccountCard pupil={p} />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-line p-4 text-sm">
                      <p className="font-semibold">{p.firstName}’s own account number is not ready yet.</p>
                      <p className="mt-1 text-inkMuted">Until it is, pay at the school office. If you have already paid, tell the school below so they can record it.</p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 text-sm">
                    <Link className="font-semibold text-brand-700 underline" to="/parent/fees">See the fee breakdown</Link>
                    <span className="text-inkMuted" aria-hidden>·</span>
                    <Link className="font-semibold text-brand-700 underline" to="/parent/receipts">Receipts</Link>
                  </div>
                </section>
              );
            })}
          </div>

          {waiting.length > 0 && (
            <section className="card space-y-2">
              <h2 className="text-lg font-semibold">Waiting for the school to check</h2>
              <ul className="divide-y divide-line">
                {waiting.map((w) => (
                  <li key={w.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <span>{formatNaira(w.amount)} paid on {w.transferDate}</span>
                    <span className="text-inkMuted">Not counted until the school confirms it</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={claimOpen} aria-controls="other-payment" onClick={() => setClaimOpen(!claimOpen)}>
              <span>
                <span className="block text-lg font-semibold">Paid another way?</span>
                <span className="block text-sm text-inkMuted">Paid cash at the school, or into a different account? Tell the school so they can record it.</span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${claimOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>

            {claimOpen && (
              <form id="other-payment" onSubmit={submit} className="mt-5 space-y-5 border-t border-line pt-5">
                <div className="space-y-3">
                  <h3 className="font-semibold">1. What did you pay for?</h3>
                  {byChild.size === 0 ? (
                    <Empty title="Nothing is owed right now" hint="New fees will appear here when the school adds them." />
                  ) : [...byChild.entries()].map(([pupilId, rows]) => (
                    <div key={pupilId} className="rounded-xl border border-line p-3">
                      <p className="mb-2 font-semibold">{nameOf(pupilId)}</p>
                      <ul className="space-y-2">
                        {rows.map(({ c, avail }) => (
                          <li key={c.id} className={`ftile flex-wrap ${picked[c.id] !== undefined ? 'sel' : ''}`}>
                            <input id={`pick-${c.id}`} type="checkbox" className="h-5 w-5" checked={picked[c.id] !== undefined}
                              onChange={(e) => toggle(c.id, avail, e.target.checked)} />
                            <label htmlFor={`pick-${c.id}`} className="min-w-0 flex-1 text-sm">{c.description || c.category} <span className="text-inkMuted">· {formatNaira(avail)} owed</span></label>
                            {picked[c.id] !== undefined && (
                              <input aria-label={`Amount paid for ${c.category} for ${nameOf(c.pupilId)} (up to ${formatNaira(avail)})`} inputMode="decimal" className="field w-full text-right sm:w-36"
                                value={picked[c.id]} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.value })} />
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {!showAdvance ? (
                    <button type="button" className="text-sm font-semibold text-brand-700 underline" onClick={() => setShowAdvance(true)}>Also paid ahead for next term?</button>
                  ) : (
                    <div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
                      <div>
                        <label className="label" htmlFor="adv">Amount for next term (₦)</label>
                        <input id="adv" inputMode="decimal" className="field" placeholder="e.g. 10,000" value={advanceText} onChange={(e) => setAdvanceText(e.target.value)} />
                      </div>
                      <div>
                        <label className="label" htmlFor="adv-pupil">For which child?</label>
                        <select id="adv-pupil" className="field" value={advancePupil} onChange={(e) => setAdvancePupil(e.target.value)}>
                          <option value="">Choose a child</option>
                          {sorted.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
                        </select>
                      </div>
                      <p className="text-xs text-inkMuted sm:col-span-2">The school applies it when next term begins. It does not reduce what is owed now.</p>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="font-semibold">2. Payment details</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label className="label" htmlFor="payer">Who paid?</label><input id="payer" autoComplete="name" required className="field" value={payer} onChange={(e) => setPayer(e.target.value)} /></div>
                    <div><label className="label" htmlFor="pdate">Date paid</label><input id="pdate" type="date" max={localDateInputValue()} required className="field" value={date} onChange={(e) => setDate(e.target.value)} /></div>
                    <div className="sm:col-span-2"><label className="label" htmlFor="bref">Receipt or transaction reference</label><input id="bref" autoComplete="off" required className="field" value={bankRef} onChange={(e) => setBankRef(e.target.value)} /></div>
                    <div className="sm:col-span-2"><label className="label" htmlFor="note">Note for the school (optional)</label><textarea id="note" rows={2} className="field" maxLength={500} placeholder="e.g. Paid cash to the bursar on Monday" value={note} onChange={(e) => setNote(e.target.value)} /></div>
                  </div>
                  {duplicateWarning && <Notice kind="info">{duplicateWarning}</Notice>}
                  <p className="text-sm text-inkMuted">Keep your receipt. If the school asks for it, send it to the Head Teacher on WhatsApp.</p>
                </div>

                <div className="rounded-2xl bg-brand-50 p-4">
                  {allocations.map((a) => (
                    <div key={a.chargeId} className="flex justify-between gap-3 text-sm"><span>{nameOf(a.pupilId)} · {chargesById.get(a.chargeId)?.description || a.category}</span><span className="shrink-0 tabular-nums">{formatNaira(a.amount)}</span></div>
                  ))}
                  {advance > 0 && <div className="flex justify-between text-sm"><span>For next term</span><span className="tabular-nums">{formatNaira(advance)}</span></div>}
                  <div className="mt-1 flex justify-between border-t border-line pt-2 text-lg font-bold"><span>Total</span><span className="tabular-nums">{formatNaira(total)}</span></div>
                  <button type="submit" className="btn-primary mt-3 w-full" disabled={busy || total <= 0}>
                    {busy ? 'Sending…' : 'Send to the school'}
                  </button>
                  <p className="mt-2 text-center text-xs text-inkMuted">The school checks it first. Your balance changes once they confirm.</p>
                </div>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
