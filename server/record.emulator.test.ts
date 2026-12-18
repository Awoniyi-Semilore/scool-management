/**
 * Runs recordPaystackPayment against the Firestore emulator.
 * npm run test:server-emulator
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeApp } from 'firebase-admin/app';
import { recordPaystackPayment } from './record.js';

initializeApp();
import type { PaystackTransaction } from './paystack.js';

const run = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

run('recordPaystackPayment', () => {
  const db = () => getFirestore();
  const tx = (reference: string, amount: number): PaystackTransaction => ({
    id: 1, status: 'success', reference, amount, currency: 'NGN', channel: 'dedicated_nuban', paid_at: '2026-12-17T10:00:00.000Z',
    authorization: { channel: 'dedicated_nuban', receiver_bank_account_number: '1234567890', sender_name: 'ADEBAYO OLU', sender_bank: 'GTBank' },
  });

  beforeEach(async () => {
    const host = process.env.FIRESTORE_EMULATOR_HOST;
    await fetch(`http://${host}/emulator/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await db().doc('pupils/p1').set({ firstName: 'Ada', lastName: 'Obi', admissionNumber: 'TCS/001', classId: 'c1' });
    await db().doc('counters/receipts').set({ next: 7 });
    await db().doc('classes/c1').set({ name: 'Primary 3' });
    const charge = (id: string, termId: string, amount: number, kind = 'fee') =>
      db().doc(`charges/${id}`).set({ pupilId: 'p1', sessionId: '2026-2027', termId, category: 'Tuition', description: 'Tuition', kind, amount, paidKobo: 0, createdAt: 1, createdBy: 'a', reason: null });
    await charge('t1', '2026-2027_1', 50_000_00);
    await charge('t2', '2026-2027_2', 50_000_00);
  });

  it('records the payment, receipt, child copy and fee totals together', async () => {
    const payId = await recordPaystackPayment(db(), 'p1', tx('ref-1', 70_000_00));
    expect(payId).toBe('paystack_ref-1');
    expect((await db().doc('charges/t1').get()).get('paidKobo')).toBe(50_000_00);
    expect((await db().doc('charges/t2').get()).get('paidKobo')).toBe(20_000_00);
    const receipt = (await db().doc('receipts/TCS-000007').get()).data();
    expect(receipt).toMatchObject({ pupilId: 'p1', amount: 70_000_00, outstandingAfterKobo: 30_000_00, payerName: 'ADEBAYO OLU', paymentDate: '2026-12-17', terms: 'First Term 2026/2027, Second Term 2026/2027', bankReference: 'ref-1', students: [{ name: 'Ada Obi', admissionNumber: 'TCS/001', className: 'Primary 3' }] });
    expect(receipt?.lines).toEqual([{ label: 'Tuition, First Term 2026/2027', amountKobo: 50_000_00 }, { label: 'Tuition, Second Term 2026/2027', amountKobo: 20_000_00 }]);
    expect((await db().doc('counters/receipts').get()).get('next')).toBe(8);
    expect((await db().doc(`childPayments/p1_${payId}`).get()).get('receiptNumber')).toBe('TCS-000007');
  });

  it('does nothing the second time Paystack sends the same transfer', async () => {
    await recordPaystackPayment(db(), 'p1', tx('ref-2', 10_000_00));
    expect(await recordPaystackPayment(db(), 'p1', tx('ref-2', 10_000_00))).toBeNull();
    expect((await db().doc('charges/t1').get()).get('paidKobo')).toBe(10_000_00);
    expect((await db().collection('receipts').get()).size).toBe(1);
  });

  it('holds money beyond the fees as advance for the same student', async () => {
    await recordPaystackPayment(db(), 'p1', tx('ref-3', 120_000_00));
    const credit = (await db().doc('advanceCredits/paystack_ref-3').get()).data();
    expect(credit).toMatchObject({ pupilId: 'p1', amount: 20_000_00, appliedKobo: 0 });
  });
});
