/**
 * Demo mode: shows the whole student-account flow while Paystack has not yet switched on
 * account numbers for the school. It only runs with a Paystack test key, gives a student a
 * pretend number, and records a pretend transfer through the same code a real one uses.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { HttpError } from './admin.js';
import type { PaystackTransaction } from './paystack.js';
import { recordPaystackPayment } from './record.js';
import { saveAccount, type SavedAccount } from './students.js';

export const DEMO_PAYER = 'Demo payment, not real money';
const MIN_KOBO = 100 * 100;
const MAX_KOBO = 5_000_000 * 100;

/** A pretend transfer into a student's demo number, shaped like the one Paystack would send. */
export function demoTransaction(accountNumber: string, amountKobo: number, now = new Date(), rand = Math.random): PaystackTransaction {
  return {
    id: 0, status: 'success', currency: 'NGN', channel: 'dedicated_nuban', amount: amountKobo, fees: 0,
    reference: `DEMO-${now.getTime()}-${Math.floor(rand() * 1e6)}`, paid_at: now.toISOString(),
    authorization: { channel: 'dedicated_nuban', receiver_bank_account_number: accountNumber, sender_name: DEMO_PAYER, sender_bank: 'Demo Bank', narration: 'Demo transfer' },
  };
}

export function checkDemoAmount(v: unknown): number {
  const kobo = typeof v === 'number' && Number.isInteger(v) ? v : NaN;
  if (!(kobo >= MIN_KOBO && kobo <= MAX_KOBO)) throw new HttpError(400, 'Enter an amount between ₦100 and ₦5,000,000.');
  return kobo;
}

async function pupilData(store: Firestore, pupilId: unknown) {
  if (typeof pupilId !== 'string' || !pupilId || pupilId.includes('/')) throw new HttpError(400, 'Choose a student.');
  const snap = await store.doc(`pupils/${pupilId}`).get();
  if (!snap.exists) throw new HttpError(404, 'That student could not be found.');
  return { pupilId, pupil: snap.data() as { firstName: string; lastName: string; paystackAccount?: SavedAccount | null } };
}

/** Gives a student a pretend number at "Demo Bank", unless they already have one. */
export async function demoAccount(store: Firestore, pupilIdIn: unknown, byUid: string): Promise<SavedAccount> {
  const { pupilId, pupil } = await pupilData(store, pupilIdIn);
  if (pupil.paystackAccount?.accountNumber) return pupil.paystackAccount;
  let number = '';
  for (let i = 0; i < 5 && !number; i++) {
    const n = `99${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    if (!(await store.doc(`paystackAccounts/${n}`).get()).exists) number = n;
  }
  if (!number) throw new HttpError(500, 'Could not make a demo number. Try again.');
  return saveAccount(store, pupilId, `DEMO_${pupilId}`, {
    account_number: number, account_name: `TCS/${pupil.firstName} ${pupil.lastName}`.trim(), bank: { name: 'Demo Bank (test only)', slug: 'demo-bank' },
  }, byUid, false);
}

/** Records a pretend transfer into the student's demo or test number and returns the receipt number. */
export async function demoPay(store: Firestore, pupilIdIn: unknown, amount: unknown): Promise<string> {
  const kobo = checkDemoAmount(amount);
  const { pupilId, pupil } = await pupilData(store, pupilIdIn);
  const acct = pupil.paystackAccount;
  if (!acct?.accountNumber) throw new HttpError(400, 'Give this student a demo number first.');
  if (acct.live === true) throw new HttpError(400, 'This student has a real account number, so a pretend payment is not allowed.');
  const receipt = await recordPaystackPayment(store, pupilId, demoTransaction(acct.accountNumber, kobo));
  if (!receipt) throw new HttpError(409, 'That payment was already recorded.');
  return receipt;
}
