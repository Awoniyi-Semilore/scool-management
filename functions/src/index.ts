/**
 * Cloud Functions for Treasure Corner Schools.
 *
 * createStudentAccount  The head teacher gives a student their own Paystack account number.
 * paystackWebhook       Paystack calls this when money lands in a student's account. It records
 *                       the payment against that student's oldest fees, issues the receipt and
 *                       holds anything extra as advance money. Nobody has to confirm it by hand.
 *
 * Setup steps are in PAYSTACK_SETUP.md at the root of the project.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { onCall, onRequest, HttpsError } from 'firebase-functions/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/options';
import * as logger from 'firebase-functions/logger';
import { docId, recordPaystackPayment } from './record';
import {
  Paystack, PaystackError, normalisePhone, receiverAccountNumber, signatureIsValid, studentEmail,
  type DedicatedAccount, type PaystackTransaction,
} from './paystack';

initializeApp();
setGlobalOptions({ region: 'europe-west1', maxInstances: 5 });

const PAYSTACK_SECRET_KEY = defineSecret('PAYSTACK_SECRET_KEY');
/** 'wema-bank' or 'titan-paystack' when live. 'test-bank' with a test secret key. */
const PAYSTACK_PREFERRED_BANK = defineString('PAYSTACK_PREFERRED_BANK', { default: 'wema-bank' });
/** Inbox that student accounts are registered under (tagged per student). */
const STUDENT_EMAIL_BASE = defineString('STUDENT_EMAIL_BASE', { default: 'treasurecornerschool1@gmail.com' });

const db = (): Firestore => getFirestore();

interface PupilDoc {
  firstName: string;
  lastName: string;
  admissionNumber?: string;
  paystackAccount?: { accountNumber: string; accountName: string; bankName: string } | null;
}

/* ------------------------------------------------------------------ */
/* Give a student an account number                                    */
/* ------------------------------------------------------------------ */

export const createStudentAccount = onCall({ secrets: [PAYSTACK_SECRET_KEY] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in again to continue.');
  const me = await db().doc(`users/${uid}`).get();
  if (me.get('role') !== 'admin') throw new HttpsError('permission-denied', 'Only the head teacher can create student account numbers.');

  const { pupilId, phone, email } = (request.data ?? {}) as { pupilId?: unknown; phone?: unknown; email?: unknown };
  if (typeof pupilId !== 'string' || !pupilId) throw new HttpsError('invalid-argument', 'Choose a student.');
  const pupilRef = db().doc(`pupils/${pupilId}`);
  const pupilSnap = await pupilRef.get();
  if (!pupilSnap.exists) throw new HttpsError('not-found', 'That student could not be found.');
  const pupil = pupilSnap.data() as PupilDoc;
  if (pupil.paystackAccount?.accountNumber) return pupil.paystackAccount;

  const phoneE164 = normalisePhone(typeof phone === 'string' ? phone : '');
  if (!phoneE164) throw new HttpsError('invalid-argument', 'Enter a Nigerian phone number, for example 08031234567.');
  let customerEmail: string;
  if (typeof email === 'string' && email.trim()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new HttpsError('invalid-argument', 'That email address does not look right.');
    customerEmail = email.trim().toLowerCase();
  } else {
    customerEmail = studentEmail(STUDENT_EMAIL_BASE.value(), pupil.admissionNumber || pupilId);
  }

  const paystack = new Paystack(PAYSTACK_SECRET_KEY.value());
  try {
    // Two students must never share one Paystack customer, or one account would pay both.
    const found = await paystack.findCustomer(customerEmail);
    if (found) {
      const owner = await db().doc(`paystackCustomers/${found.customer_code}`).get();
      if (owner.exists && owner.get('pupilId') !== pupilId) {
        throw new HttpsError('already-exists', 'That email is already used for another student’s account. Use a different email, or leave it empty.');
      }
    }
    const customer = found ?? await paystack.createCustomer({
      email: customerEmail,
      first_name: pupil.firstName,
      last_name: pupil.lastName,
      phone: phoneE164,
      metadata: { pupilId },
    });
    const existing = await paystack.listDedicatedAccounts(customer.id);
    const account: DedicatedAccount = existing[0] ?? await paystack.createDedicatedAccount(customer.customer_code, PAYSTACK_PREFERRED_BANK.value());
    const saved = await saveAccount(pupilId, customer.customer_code, account, uid);
    logger.info('Student account created', { pupilId, bank: saved.bankName });
    return saved;
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    if (e instanceof PaystackError) throw new HttpsError('failed-precondition', `Paystack could not create the account: ${e.message}`);
    logger.error('createStudentAccount failed', e);
    throw new HttpsError('internal', 'The account could not be created. Please try again.');
  }
});

async function saveAccount(pupilId: string, customerCode: string, account: DedicatedAccount, by: string) {
  const saved = {
    accountNumber: String(account.account_number),
    accountName: account.account_name,
    bankName: account.bank?.name ?? '',
    bankSlug: account.bank?.slug ?? null,
    customerCode,
    createdAt: Date.now(),
  };
  const batch = db().batch();
  batch.update(db().doc(`pupils/${pupilId}`), { paystackAccount: saved });
  batch.set(db().doc(`paystackAccounts/${saved.accountNumber}`), { pupilId, customerCode, accountName: saved.accountName, bankName: saved.bankName, createdAt: saved.createdAt });
  batch.set(db().doc(`paystackCustomers/${customerCode}`), { pupilId, accountNumber: saved.accountNumber });
  batch.create(db().collection('auditEvents').doc(), {
    action: 'paystack.account_created', actorUid: by, actorEmail: '', at: saved.createdAt, targetId: pupilId,
    details: `${saved.bankName} ${saved.accountNumber}`,
  });
  await batch.commit();
  return saved;
}

/* ------------------------------------------------------------------ */
/* Money arrives                                                       */
/* ------------------------------------------------------------------ */

export const paystackWebhook = onRequest({ secrets: [PAYSTACK_SECRET_KEY] }, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('Method not allowed'); return; }
  const key = PAYSTACK_SECRET_KEY.value();
  if (!signatureIsValid(req.rawBody, req.get('x-paystack-signature'), key)) {
    logger.warn('Rejected a webhook with a bad signature');
    res.status(401).send('Bad signature');
    return;
  }
  const event = req.body as { event?: string; data?: Record<string, unknown> };
  try {
    if (event.event === 'charge.success' && typeof event.data?.reference === 'string') {
      await handleCharge(new Paystack(key), event.data.reference);
    } else if (event.event === 'dedicatedaccount.assign.success' && event.data) {
      await handleAssigned(event.data);
    }
    res.status(200).send('ok');
  } catch (e) {
    // A non-200 answer makes Paystack send the event again later. Recording is safe to repeat.
    logger.error('Webhook failed', { event: event.event, error: (e as Error).message });
    res.status(500).send('Try again');
  }
});

async function handleCharge(paystack: Paystack, reference: string) {
  // Never trust the webhook body for money: ask Paystack for the transaction itself.
  const tx = await paystack.verifyTransaction(reference);
  if (tx.status !== 'success') return;
  const channel = tx.authorization?.channel ?? tx.channel;
  if (channel !== 'dedicated_nuban') return; // Not a transfer into a student account.

  const account = receiverAccountNumber(tx);
  const code = tx.customer?.customer_code ?? null;
  let pupilId: string | null = null;
  if (account) pupilId = ((await db().doc(`paystackAccounts/${account}`).get()).get('pupilId') as string | undefined) ?? null;
  if (!pupilId && code) pupilId = ((await db().doc(`paystackCustomers/${code}`).get()).get('pupilId') as string | undefined) ?? null;

  if (tx.currency !== 'NGN') return holdUnmatched(tx, account, code, `Paid in ${tx.currency}, not naira.`);
  if (!pupilId) return holdUnmatched(tx, account, code, 'No student has this account number.');
  await recordPaystackPayment(db(), pupilId, tx);
}

async function holdUnmatched(tx: PaystackTransaction, account: string | null, code: string | null, reason: string) {
  await db().doc(`paystackUnmatched/${docId(tx.reference)}`).set({
    reference: tx.reference, amount: tx.amount, currency: tx.currency, paidAt: tx.paid_at ?? tx.paidAt ?? null,
    senderName: tx.authorization?.sender_name ?? null, senderBank: tx.authorization?.sender_bank ?? null,
    receiverAccount: account, customerCode: code, reason, status: 'open', createdAt: Date.now(),
  }, { merge: true });
  logger.warn('Transfer held for the head teacher', { reference: tx.reference, reason });
}

async function handleAssigned(data: Record<string, unknown>) {
  const customer = data.customer as { customer_code?: string } | undefined;
  const account = data.dedicated_account as DedicatedAccount | undefined;
  if (!customer?.customer_code || !account?.account_number) return;
  const owner = await db().doc(`paystackCustomers/${customer.customer_code}`).get();
  const pupilId = owner.get('pupilId') as string | undefined;
  if (!pupilId) return;
  const pupil = await db().doc(`pupils/${pupilId}`).get();
  if ((pupil.data() as PupilDoc | undefined)?.paystackAccount?.accountNumber) return;
  await saveAccount(pupilId, customer.customer_code, account, 'paystack');
}

