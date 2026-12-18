/** What happens when Paystack tells the school that something happened. */
import type { Firestore } from 'firebase-admin/firestore';
import { docId, recordPaystackPayment } from './record.js';
import { accountIsLive, saveAccount, type SavedAccount } from './students.js';
import { Paystack, receiverAccountNumber, type DedicatedAccount, type PaystackTransaction } from './paystack.js';

/** live is true when the Paystack key in Vercel is a live key. */
export async function handleEvent(store: Firestore, paystack: Paystack, event: { event?: string; data?: Record<string, unknown> }, live = true) {
  if (event.event === 'charge.success' && typeof event.data?.reference === 'string') {
    await handleCharge(store, paystack, event.data.reference);
  } else if (event.event === 'dedicatedaccount.assign.success' && event.data) {
    await handleAssigned(store, event.data, live);
  }
}

async function handleCharge(store: Firestore, paystack: Paystack, reference: string) {
  // Never trust the webhook body for money: ask Paystack for the transaction itself.
  const tx = await paystack.verifyTransaction(reference);
  if (tx.status !== 'success') return;
  const channel = tx.authorization?.channel ?? tx.channel;
  if (channel !== 'dedicated_nuban') return; // Not a transfer into a student account.

  const account = receiverAccountNumber(tx);
  const code = tx.customer?.customer_code ?? null;
  let pupilId: string | null = null;
  if (account) pupilId = ((await store.doc(`paystackAccounts/${account}`).get()).get('pupilId') as string | undefined) ?? null;
  if (!pupilId && code) pupilId = ((await store.doc(`paystackCustomers/${code}`).get()).get('pupilId') as string | undefined) ?? null;

  if (tx.currency !== 'NGN') return holdUnmatched(store, tx, account, code, `Paid in ${tx.currency}, not naira.`);
  if (!pupilId) return holdUnmatched(store, tx, account, code, 'No student has this account number.');
  await recordPaystackPayment(store, pupilId, tx);
}

async function holdUnmatched(store: Firestore, tx: PaystackTransaction, account: string | null, code: string | null, reason: string) {
  await store.doc(`paystackUnmatched/${docId(tx.reference)}`).set({
    reference: tx.reference, amount: tx.amount, currency: tx.currency, paidAt: tx.paid_at ?? tx.paidAt ?? null,
    senderName: tx.authorization?.sender_name ?? null, senderBank: tx.authorization?.sender_bank ?? null,
    receiverAccount: account, customerCode: code, reason, status: 'open', createdAt: Date.now(),
  }, { merge: true });
  console.warn('Transfer held for the head teacher', tx.reference, reason);
}

async function handleAssigned(store: Firestore, data: Record<string, unknown>, live: boolean) {
  const customer = data.customer as { customer_code?: string } | undefined;
  const account = data.dedicated_account as DedicatedAccount | undefined;
  if (!customer?.customer_code || !account?.account_number) return;
  const pupilId = (await store.doc(`paystackCustomers/${customer.customer_code}`).get()).get('pupilId') as string | undefined;
  if (!pupilId) return;
  const pupil = await store.doc(`pupils/${pupilId}`).get();
  const existing = pupil.get('paystackAccount') as SavedAccount | undefined;
  if (existing?.accountNumber && accountIsLive(existing) === live) return;
  await saveAccount(store, pupilId, customer.customer_code, account, 'paystack', live);
}
