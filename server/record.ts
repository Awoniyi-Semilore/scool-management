/** Recording a verified Paystack transfer for one student. No Cloud Functions triggers live here. */
import type { Firestore } from 'firebase-admin/firestore';
import { allocatePayment, type ChargeLine } from './allocate.js';
import { lagosDate, receiverAccountNumber, type PaystackTransaction } from './paystack.js';
import { receiptLines, termsCovered } from '../src/lib/receiptLines.js';

interface PupilDoc {
  firstName: string;
  lastName: string;
  admissionNumber?: string;
  classId?: string;
}

/** Firestore document id for a Paystack reference. */
export const docId = (reference: string) => reference.replace(/[/\s]/g, '_');

/**
 * Record one verified transfer for one student, all in one transaction:
 * the payment, each fee's paid total, the receipt, the child's copy, any advance, and an audit line.
 * Running it twice for the same reference changes nothing the second time.
 */
export async function recordPaystackPayment(store: Firestore, pupilId: string, tx: PaystackTransaction): Promise<string | null> {
  const payId = `paystack_${docId(tx.reference)}`;
  return store.runTransaction(async (t) => {
    const payRef = store.doc(`payments/${payId}`);
    const counterRef = store.doc('counters/receipts');
    const pupilRef = store.doc(`pupils/${pupilId}`);
    const [paySnap, counterSnap, pupilSnap, chargeSnap] = await Promise.all([
      t.get(payRef), t.get(counterRef), t.get(pupilRef), t.get(store.collection('charges').where('pupilId', '==', pupilId)),
    ]);
    if (paySnap.exists) return null; // Already recorded.

    const pupil = (pupilSnap.data() ?? { firstName: '', lastName: '' }) as PupilDoc;
    const pupilName = `${pupil.firstName} ${pupil.lastName}`.trim() || 'Student';
    const charges = chargeSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as ChargeLine);
    const byId = new Map(charges.map((c) => [c.id, c]));
    const { allocations, advanceKobo, outstandingAfterKobo } = allocatePayment(tx.amount, charges);

    const nextNo: number = counterSnap.exists ? Number(counterSnap.get('next')) || 1 : 1;
    const receiptNumber = `TCS-${String(nextNo).padStart(6, '0')}`;
    const at = Date.now();
    const payerName = (tx.authorization?.sender_name ?? '').trim() || 'Bank transfer';
    const paymentDate = lagosDate(tx.paid_at ?? tx.paidAt);
    const lines = receiptLines({
      allocations, advanceKobo, studentName: () => pupilName,
      isOpeningBalance: (id) => byId.get(id)?.kind === 'opening_balance',
    });
    const className = pupil.classId ? ((await t.get(store.doc(`classes/${pupil.classId}`))).get('name') as string | undefined) : undefined;
    const student = { name: pupilName, admissionNumber: pupil.admissionNumber || undefined, className: className || undefined };

    t.set(counterRef, { next: nextNo + 1 });
    t.set(payRef, {
      id: payId, submissionId: null, payerUid: null, payerName, amount: tx.amount, paymentDate,
      bankReference: tx.reference, allocations, advanceKobo, kind: 'payment', recordedBy: 'paystack',
      recordedAt: at, receiptNumber, source: 'paystack', pupilId,
      paystack: {
        reference: tx.reference, transactionId: tx.id, fees: tx.fees ?? null, paidAt: tx.paid_at ?? tx.paidAt ?? null,
        senderBank: tx.authorization?.sender_bank ?? null, narration: tx.authorization?.narration ?? null,
        receiverAccount: receiverAccountNumber(tx),
      },
    });
    for (const a of allocations) {
      const c = byId.get(a.chargeId);
      t.update(store.doc(`charges/${a.chargeId}`), { paidKobo: (c?.paidKobo ?? 0) + a.amount });
    }
    t.set(store.doc(`receipts/${receiptNumber}`), {
      id: receiptNumber, paymentId: payId, payerUid: null, pupilIds: [pupilId], pupilId, amount: tx.amount,
      issuedAt: at, voided: false, replacesReceiptId: null, source: 'paystack',
      payerName, pupilName, admissionNumber: pupil.admissionNumber ?? '', paymentDate, lines, outstandingAfterKobo,
      students: [Object.fromEntries(Object.entries(student).filter(([, v]) => v !== undefined))],
      ...(termsCovered(allocations) ? { terms: termsCovered(allocations) } : {}), bankReference: tx.reference,
    });
    t.set(store.doc(`childPayments/${pupilId}_${payId}`), {
      id: `${pupilId}_${payId}`, pupilId, paymentId: payId, kind: 'payment', payerName, paymentDate,
      bankReference: tx.reference, receiptNumber, allocations, advanceKobo,
    });
    if (advanceKobo > 0) {
      t.set(store.doc(`advanceCredits/${payId}`), {
        id: payId, paymentId: payId, pupilId, payerUid: null, payerName, amount: advanceKobo, appliedKobo: 0, createdAt: at,
      });
    }
    t.set(store.collection('auditEvents').doc(), {
      action: 'payment.paystack', actorUid: 'paystack', actorEmail: '', at, targetId: payId,
      details: `${receiptNumber} for ${pupilName}, ${tx.amount} kobo`,
    });
    return payId;
  });
}
