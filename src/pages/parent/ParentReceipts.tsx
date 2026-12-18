import { linkedListeners } from '../../services/parentListeners';
import { useEffect, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, auth, firebaseConfigured } from '../../lib/firebase';
import { PageHeader, Loading, Notice, Empty } from '../../components/ui';
import { formatNaira } from '../../lib/money';
import { downloadReceipt, receiptDataFor } from '../../utils/receiptData';
import type { ChildPaymentRecord, ConfirmedPayment, Pupil, Receipt } from '../../types';

export default function ParentReceipts() {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [childReceipts, setChildReceipts] = useState<Record<string, Receipt[]>>({});
  const [childPays, setChildPays] = useState<Record<string, ChildPaymentRecord[]>>({});
  const [handReceipts, setHandReceipts] = useState<Record<string, Receipt>>({});
  const [payments, setPayments] = useState<ConfirmedPayment[] | null>(null);
  const [pupils, setPupils] = useState<Pupil[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseConfigured || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const fail = (e: Error) => setError(e.message);
    const unsubs: Unsubscribe[] = [
      onSnapshot(query(collection(db, 'receipts'), where('payerUid', '==', uid)), (s) => setReceipts(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Receipt)), fail),
      onSnapshot(query(collection(db, 'payments'), where('payerUid', '==', uid)), (s) => setPayments(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ConfirmedPayment)), fail),
      ...linkedListeners(uid, { setPupils, fail }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  // Receipts for money paid into a child's own account belong to the child, so every linked guardian sees them.
  const pupilKey = (pupils ?? []).map((p) => p.id).sort().join(',');
  useEffect(() => {
    if (!firebaseConfigured || !pupilKey) return;
    const ids = pupilKey.split(',');
    const unsubs = ids.map((pid) => onSnapshot(query(collection(db, 'receipts'), where('pupilId', '==', pid)),
      (s) => setChildReceipts((prev) => ({ ...prev, [pid]: s.docs.map((d) => ({ id: d.id, ...d.data() }) as Receipt) })),
      // Until the new security rules are published this read is refused; the parent's own receipts still show.
      () => setChildReceipts((prev) => ({ ...prev, [pid]: [] }))));
    // Payments the school entered by hand: each child's copy names the receipt, which every linked guardian can open.
    const payUnsubs = ids.map((pid) => onSnapshot(query(collection(db, 'childPayments'), where('pupilId', '==', pid)),
      (s) => setChildPays((prev) => ({ ...prev, [pid]: s.docs.map((d) => ({ id: d.id, ...d.data() }) as ChildPaymentRecord) })),
      () => setChildPays((prev) => ({ ...prev, [pid]: [] }))));
    setChildReceipts((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => ids.includes(k))));
    setChildPays((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => ids.includes(k))));
    return () => [...unsubs, ...payUnsubs].forEach((u) => u());
  }, [pupilKey]);

  const known = new Set([...(receipts ?? []), ...Object.values(childReceipts).flat()].map((r) => r.id));
  const missingKey = [...new Set(Object.values(childPays).flat()
    .filter((c) => c.kind === 'payment' && c.receiptNumber && !known.has(c.receiptNumber))
    .map((c) => c.receiptNumber as string))].sort().join(',');
  useEffect(() => {
    if (!firebaseConfigured || !missingKey) return;
    let live = true;
    // Until the new security rules are published these reads are refused, and only the parent's own receipts show.
    Promise.all(missingKey.split(',').map((no) => getDoc(doc(db, 'receipts', no)).then((d) => (d.exists() ? ({ id: d.id, ...d.data() } as Receipt) : null)).catch(() => null)))
      .then((found) => {
        if (!live) return;
        setHandReceipts((prev) => ({ ...prev, ...Object.fromEntries(found.filter((r): r is Receipt => r !== null).map((r) => [r.id, r])) }));
      });
    return () => { live = false; };
  }, [missingKey]);

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (error) return <Notice kind="error">{error}</Notice>;

  const allReceipts = receipts === null ? null
    : [...new Map([...receipts, ...Object.values(childReceipts).flat(), ...Object.values(handReceipts)].map((r) => [r.id, r])).values()];

  /** For older receipts that do not carry their own lines: rebuild the payment from each child's copy of it. */
  function paymentFromChildren(r: Receipt): ConfirmedPayment | undefined {
    const parts = Object.values(childPays).flat().filter((c) => c.paymentId === r.paymentId);
    if (parts.length === 0) return undefined;
    return {
      id: r.paymentId, submissionId: null, payerName: parts[0].payerName, amount: r.amount,
      paymentDate: parts[0].paymentDate, bankReference: parts[0].bankReference,
      allocations: parts.flatMap((c) => c.allocations), advanceKobo: parts.reduce((t, c) => t + (c.advanceKobo || 0), 0),
      recordedBy: '', recordedAt: r.issuedAt, receiptNumber: r.id,
    };
  }

  async function download(r: Receipt) {
    const data = receiptDataFor(r, { payment: payments?.find((p) => p.id === r.paymentId) ?? paymentFromChildren(r), pupils });
    if (!data) return setMessage({ kind: 'error', text: 'The payment record for this receipt could not be found.' });
    setBusy(r.id);
    setMessage(null);
    try {
      await downloadReceipt(data);
      setMessage({ kind: 'success', text: 'Receipt downloaded.' });
    } catch {
      setMessage({ kind: 'error', text: 'The receipt could not be made. Please try again.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader title="Receipts" subtitle="Download receipts for payments the school has confirmed." />
      {message && <div className="mb-4"><Notice kind={message.kind}>{message.text}</Notice></div>}
      {allReceipts === null || payments === null ? <Loading /> : allReceipts.length === 0 ? (
        <Empty title="No receipts yet" hint="A receipt will be available here after the school confirms a payment." />
      ) : (
        <div className="table-wrap">
          <table className="table w-full">
            <thead><tr><th>Receipt no.</th><th>Issued</th><th>For</th><th className="text-right">Amount</th><th></th></tr></thead>
            <tbody>
              {[...allReceipts].sort((a, b) => b.issuedAt - a.issuedAt).map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.id}</td>
                  <td>{new Date(r.issuedAt).toLocaleDateString('en-NG')}</td>
                  <td>{r.pupilIds.map((id) => { const p = pupils?.find((x) => x.id === id); return p ? `${p.firstName} ${p.lastName}` : null; }).filter(Boolean).join(', ') || r.pupilName || ''}</td>
                  <td className="text-right">{formatNaira(r.amount)}</td>
                  <td className="text-right"><button className="btn-secondary px-3 py-1" disabled={busy === r.id} onClick={() => download(r)}>{busy === r.id ? 'Preparing…' : 'Download PDF'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
