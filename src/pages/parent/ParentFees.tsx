import { linkedListeners } from '../../services/parentListeners';
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, auth, firebaseConfigured } from '../../lib/firebase';
import { Link } from 'react-router-dom';
import { PageHeader, Loading, Notice, Empty } from '../../components/ui';
import { formatNaira } from '../../lib/money';
import { pupilTotals } from '../../lib/ledger';
import { termLabel } from '../../lib/receiptLines';
import { accountIsLive, type Charge, type ChildPaymentRecord, type ParentPupilLink, type Pupil, type PaymentSubmission } from '../../types';

export default function ParentFees() {
  const [links, setLinks] = useState<ParentPupilLink[] | null>(null);
  const [pupils, setPupils] = useState<Pupil[] | null>(null);
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [payments, setPayments] = useState<ChildPaymentRecord[] | null>(null);
  const [pending, setPending] = useState<PaymentSubmission[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseConfigured || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const fail = (e: Error) => setError(e.message);
    const unsubs: Unsubscribe[] = [
      onSnapshot(query(collection(db, 'parentLinks'), where('parentUid', '==', uid)), (s) => setLinks(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ParentPupilLink)), fail),
      ...linkedListeners(uid, { setPupils, setCharges, setChildPayments: setPayments, fail }),
      onSnapshot(query(collection(db, 'paymentSubmissions'), where('parentUid', '==', uid)), (s) => setPending(s.docs.map((d) => ({ id: d.id, ...d.data() }) as PaymentSubmission).filter((x) => x.status === 'pending')), fail),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (error) return <Notice kind="error">{error}</Notice>;
  const loading = !links || !pupils || !charges || !payments || !pending;
  const approvedIds = new Set((links ?? []).filter((l) => l.status === 'approved').map((l) => l.pupilId));
  const myPupils = (pupils ?? []).filter((p) => approvedIds.has(p.id));

  return (
    <>
      <PageHeader title="Fees and balances" subtitle="What each child owes, and every fee and discount behind it." actions={<Link className="btn bg-white text-[#2a1459] hover:bg-white/90" to="/parent/submit">Pay fees</Link>} />
      {loading ? <Loading /> : myPupils.length === 0 ? (
        <Empty title="No children linked yet" hint="Fees will appear here after the school links a child to your account." />
      ) : myPupils.map((p) => {
        const mine = (charges ?? []).filter((c) => c.pupilId === p.id);
        const allocs = (payments ?? []).flatMap((x) => x.allocations).filter((a) => a.pupilId === p.id);
        const pendAllocs = (pending ?? []).flatMap((s) => s.allocations).filter((a) => a.pupilId === p.id);
        const t = pupilTotals(mine, allocs, []);
        const pendingAmt = pendAllocs.reduce((s, a) => s + a.amount, 0);
        return (
          <section key={p.id} className="card mb-6">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-bold">{p.firstName} {p.lastName}</h2>
                {p.admissionNumber && <p className="text-xs text-inkMuted">Admission no. {p.admissionNumber}</p>}
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold uppercase tracking-wide text-inkMuted">Still owed</p>
                <p className="text-2xl font-bold tabular-nums">{formatNaira(t.outstanding)}</p>
              </div>
            </div>
            {p.paystackAccount && (
              <p className="mb-3 rounded-xl bg-brand-50 px-3 py-2 text-sm">
                Pay into {p.firstName}’s account <span className="font-mono font-bold">{p.paystackAccount.accountNumber}</span> ({p.paystackAccount.bankName}{accountIsLive(p.paystackAccount) ? '' : ', test only'}).{' '}
                <Link className="font-semibold text-brand-700 underline" to="/parent/submit">How to pay</Link>
              </p>
            )}
            <div className="mb-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
              <Box label="Total fees" value={formatNaira(t.totalCharges)} />
              <Box label="Discounts" value={formatNaira(t.discounts)} />
              <Box label="Paid" value={formatNaira(t.confirmedPaid)} />
              <Box label="Being checked" value={formatNaira(pendingAmt)} />
            </div>
            {mine.length === 0 ? <Empty title="No fees recorded yet" hint="Fees will appear here after the school adds them." /> : (
              <div className="table-wrap">
                <table className="table w-full">
                  <thead><tr><th>Term</th><th>Fee</th><th>Type</th><th className="text-right">Amount</th></tr></thead>
                  <tbody>
                    {[...mine].sort((a, b) => a.termId.localeCompare(b.termId)).map((c) => (
                      <tr key={c.id}>
                        <td>{termLabel(c.termId)}</td>
                        <td>{c.description}</td>
                        <td>{c.kind === 'discount' ? 'Discount' : c.kind === 'opening_balance' ? 'Brought forward' : 'Fee'}</td>
                        <td className="text-right">{c.kind === 'discount' ? `− ${formatNaira(c.amount)}` : formatNaira(c.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-brand-50 p-2">
      <p className="text-xs text-inkMuted">{label}</p>
      <p className="font-semibold">{value}</p>
    </div>
  );
}
