import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { termLabel } from '../../lib/receiptLines';
import { collection, doc, onSnapshot, query, updateDoc, where, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { PageHeader, Loading, Notice, Empty, StatusBadge } from '../../components/ui';
import { formatNaira, sumKobo } from '../../lib/money';
import { confirmPayment, rejectSubmission } from '../../services/data';
import type { ConfirmedPayment, PaymentSubmission, PaystackUnmatched, Pupil } from '../../types';

export default function VerifyPayments() {
  const [subs, setSubs] = useState<PaymentSubmission[] | null>(null);
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [unmatched, setUnmatched] = useState<PaystackUnmatched[]>([]);
  const [automatic, setAutomatic] = useState<(ConfirmedPayment & { pupilId?: string })[]>([]);

  useEffect(() => {
    if (!firebaseConfigured) return;
    const fail = (e: Error) => setError(e.message);
    const unsubs: Unsubscribe[] = [
      onSnapshot(query(collection(db, 'paymentSubmissions'), where('status', '==', 'pending')), (s) => setSubs(s.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentSubmission)), fail),
      onSnapshot(collection(db, 'pupils'), (s) => setPupils(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Pupil)), fail),
      // Transfers into a Paystack account that no student owns. Rare; the list stays empty until Paystack is set up.
      onSnapshot(query(collection(db, 'paystackUnmatched'), where('status', '==', 'open')),
        (s) => setUnmatched(s.docs.map((d) => ({ id: d.id, ...d.data() }) as PaystackUnmatched)), () => setUnmatched([])),
      // Transfers into students' own accounts are recorded and receipted without anyone; listed here so the school can see them.
      onSnapshot(query(collection(db, 'payments'), where('recordedBy', '==', 'paystack')),
        (s) => setAutomatic(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ConfirmedPayment & { pupilId?: string }).sort((a, b) => b.recordedAt - a.recordedAt).slice(0, 10)), () => setAutomatic([])),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (error) return <Notice kind="error">{error}</Notice>;

  const nameOf = (id: string) => {
    const p = pupils.find((x) => x.id === id);
    return p ? `${p.firstName} ${p.lastName} (${p.admissionNumber})` : 'Unknown student';
  };

  async function approve(s: PaymentSubmission) {
    if (!window.confirm(`Confirm ${formatNaira(s.amount)} from ${s.payerName}? This records the payment and issues a receipt.`)) return;
    setBusyId(s.id);
    setMessage(null);
    try {
      const allowed = new Set(s.allocations.map((a) => a.pupilId));
      await confirmPayment({
        submission: s,
        payerName: s.payerName,
        payerUid: s.parentUid,
        amount: s.amount,
        paymentDate: s.transferDate,
        bankReference: s.bankReference,
        allocations: s.allocations,
        allowedPupilIds: allowed,
        advanceKobo: s.advanceKobo ?? 0,
        advancePupilId: s.advancePupilId ?? null,
      });
      setMessage({ kind: 'success', text: `Confirmed ${formatNaira(s.amount)}. Receipt issued.` });
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  async function reject(s: PaymentSubmission) {
    setBusyId(s.id);
    try {
      await rejectSubmission(s.id, reason);
      setMessage({ kind: 'success', text: 'Submission rejected. The parent can see the reason and resubmit.' });
      setRejecting(null);
      setReason('');
    } catch (e) {
      setMessage({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader title="Review payments" subtitle="Payments parents told you about, such as cash at the office. Check each one against your records, then confirm it or send it back with a reason." />
      {message && <div className="mb-4"><Notice kind={message.kind}>{message.text}</Notice></div>}
      {unmatched.length > 0 && (
        <section className="card mb-6">
          <h2 className="text-lg font-semibold">Transfers Paystack could not match to a student</h2>
          <p className="mt-1 text-sm text-inkMuted">The money is in the school’s Paystack balance, but no fee was marked paid. Find out who it was for, record it for that student in the <Link className="underline" to="/admin/register">fee register</Link>, then mark it handled here.</p>
          <ul className="mt-3 space-y-2">
            {unmatched.sort((a, b) => b.createdAt - a.createdAt).map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <span>
                  <b>{formatNaira(u.amount)}</b> from {u.senderName || 'an unknown sender'}{u.senderBank ? ` (${u.senderBank})` : ''}
                  <span className="block text-xs text-inkMuted">Into account {u.receiverAccount ?? 'not given'} · Reference {u.reference} · {u.reason}</span>
                </span>
                <button className="btn-secondary px-3 py-1" onClick={async () => {
                  if (!window.confirm('Mark this transfer as handled? Do this only after you have recorded it for the right student.')) return;
                  try { await updateDoc(doc(db, 'paystackUnmatched', u.id), { status: 'resolved' }); }
                  catch (e) { setMessage({ kind: 'error', text: (e as Error).message }); }
                }}>Mark handled</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {subs === null ? <Loading /> : subs.length === 0 ? (
        <Empty title="No payments to review" hint="Transfers that parents tell you about will appear here. Money paid into a student’s own account is confirmed without you." />
      ) : (
        <div className="space-y-4">
          {subs.map((s) => (
            <div key={s.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{formatNaira(s.amount)} from {s.payerName}</p>
                  <p className="text-sm text-inkMuted">Transfer date {s.transferDate} · Reference {s.bankReference || 'not given'}</p>
                  <p className="text-xs text-inkMuted">Submitted {new Date(s.createdAt).toLocaleString('en-NG')}</p>
                </div>
                <StatusBadge status={s.status} />
              </div>

              {s.duplicateWarning && (
                <div className="mt-3"><Notice kind="info">This transfer may be a duplicate: {s.duplicateWarning}. Check the bank record before confirming it.</Notice></div>
              )}

              <div className="mt-4 table-wrap">
                <table className="table w-full">
                  <thead><tr><th>Student</th><th>Term</th><th>Fee</th><th className="text-right">Allocated</th></tr></thead>
                  <tbody>
                    {s.allocations.map((a, i) => (
                      <tr key={i}>
                        <td>{nameOf(a.pupilId)}</td><td>{termLabel(a.termId)}</td><td className="capitalize">{a.category}</td>
                        <td className="text-right">{formatNaira(a.amount)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={3} className="font-semibold">Total allocated</td>
                      <td className="text-right font-semibold">{formatNaira(sumKobo(s.allocations.map((a) => a.amount)))}</td>
                    </tr>
                    {(s.advanceKobo ?? 0) > 0 && (
                      <tr>
                        <td colSpan={3}>Kept as credit for {s.advancePupilId ? nameOf(s.advancePupilId) : 'a later fee'}</td>
                        <td className="text-right">{formatNaira(s.advanceKobo ?? 0)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {rejecting === s.id ? (
                <div className="mt-4 space-y-2">
                  <label className="label" htmlFor={`reason-${s.id}`}>Reason for rejecting this payment (the parent will see this)</label>
                  <textarea id={`reason-${s.id}`} className="field" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button className="btn-danger" disabled={busyId === s.id || !reason.trim()} onClick={() => reject(s)}>Reject payment</button>
                    <button className="btn-secondary" onClick={() => { setRejecting(null); setReason(''); }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="btn-primary" disabled={busyId === s.id} onClick={() => approve(s)}>{busyId === s.id ? 'Working…' : 'Confirm payment'}</button>
                  <button className="btn-secondary" disabled={busyId === s.id} onClick={() => setRejecting(s.id)}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {automatic.length > 0 && (
        <section className="card mt-6">
          <h2 className="text-lg font-semibold">Paid into students’ own accounts</h2>
          <p className="mt-1 text-sm text-inkMuted">These were confirmed and receipted as soon as the money arrived. Nothing to do; the latest ten are shown.</p>
          <ul className="mt-3 divide-y divide-line">
            {automatic.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><b>{formatNaira(p.amount)}</b> for {p.pupilId ? nameOf(p.pupilId) : 'a student'}<span className="block text-xs text-inkMuted">{p.paymentDate} · from {p.payerName} · receipt {p.receiptNumber}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
