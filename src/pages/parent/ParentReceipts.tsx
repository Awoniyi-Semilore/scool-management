import { linkedListeners } from '../../services/parentListeners';
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, auth, firebaseConfigured } from '../../lib/firebase';
import { PageHeader, Loading, Notice, Empty } from '../../components/ui';
import { formatNaira } from '../../lib/money';
import { downloadReceipt, receiptDataFor } from '../../utils/receiptData';
import type { ConfirmedPayment, Pupil, Receipt } from '../../types';

export default function ParentReceipts() {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [childReceipts, setChildReceipts] = useState<Record<string, Receipt[]>>({});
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
    setChildReceipts((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => ids.includes(k))));
    return () => unsubs.forEach((u) => u());
  }, [pupilKey]);

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (error) return <Notice kind="error">{error}</Notice>;

  const allReceipts = receipts === null ? null
    : [...new Map([...receipts, ...Object.values(childReceipts).flat()].map((r) => [r.id, r])).values()];

  async function download(r: Receipt) {
    const data = receiptDataFor(r, { payment: payments?.find((p) => p.id === r.paymentId), pupils });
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
