/** Giving a student their own Paystack account number. */
import type { Firestore } from 'firebase-admin/firestore';
import { HttpError } from './admin.js';
import { Paystack, PaystackError, normalisePhone, studentEmail, type DedicatedAccount } from './paystack.js';

interface PupilDoc {
  firstName: string;
  lastName: string;
  admissionNumber?: string;
  paystackAccount?: SavedAccount | null;
}

export interface SavedAccount {
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankSlug: string | null;
  customerCode: string;
  createdAt: number;
  /** False for a number made with a Paystack test key. Those take no real money and are replaced when the school goes live. */
  live: boolean;
}

/** Whether a saved number takes real money. Numbers saved before this was recorded are judged by their test bank. */
export function accountIsLive(a: { live?: unknown; bankSlug?: string | null; bankName?: string }): boolean {
  if (typeof a.live === 'boolean') return a.live;
  return !/test|demo/i.test(`${a.bankSlug ?? ''} ${a.bankName ?? ''}`);
}

export async function createStudentAccount(args: {
  store: Firestore;
  paystack: Paystack;
  preferredBank: string;
  emailBase: string;
  byUid: string;
  pupilId: unknown;
  phone: unknown;
  email?: unknown;
}): Promise<SavedAccount> {
  const { store, paystack, pupilId } = args;
  if (typeof pupilId !== 'string' || !pupilId || pupilId.includes('/')) throw new HttpError(400, 'Choose a student.');
  const pupilSnap = await store.doc(`pupils/${pupilId}`).get();
  if (!pupilSnap.exists) throw new HttpError(404, 'That student could not be found.');
  const pupil = pupilSnap.data() as PupilDoc;
  // Test keys always use Paystack's test bank, so the bank tells us which mode this is.
  const live = args.preferredBank !== 'test-bank';
  // A test number is replaced once the school uses a live key, so parents never see a number that takes no real money.
  if (pupil.paystackAccount?.accountNumber && accountIsLive(pupil.paystackAccount) === live) return pupil.paystackAccount;

  const phone = normalisePhone(typeof args.phone === 'string' ? args.phone : '');
  if (!phone) throw new HttpError(400, 'Enter a Nigerian phone number, for example 08031234567.');
  let email: string;
  if (typeof args.email === 'string' && args.email.trim()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email.trim())) throw new HttpError(400, 'That email address does not look right.');
    email = args.email.trim().toLowerCase();
  } else {
    email = studentEmail(args.emailBase, pupil.admissionNumber || pupilId);
  }

  try {
    // Two students must never share one Paystack customer, or one account would pay both.
    const found = await paystack.findCustomer(email);
    if (found) {
      const owner = await store.doc(`paystackCustomers/${found.customer_code}`).get();
      if (owner.exists && owner.get('pupilId') !== pupilId) {
        throw new HttpError(409, 'That email is already used for another student’s account. Use a different email, or leave it empty.');
      }
    }
    const customer = found ?? await paystack.createCustomer({
      email, first_name: pupil.firstName, last_name: pupil.lastName, phone, metadata: { pupilId },
    });
    const existing = await paystack.listDedicatedAccounts(customer.id);
    const account = existing[0] ?? await paystack.createDedicatedAccount(customer.customer_code, args.preferredBank);
    return await saveAccount(store, pupilId, customer.customer_code, account, args.byUid, live);
  } catch (e) {
    if (e instanceof PaystackError) throw new HttpError(502, `Paystack could not create the account: ${e.message}`);
    throw e;
  }
}

export async function saveAccount(store: Firestore, pupilId: string, customerCode: string, account: DedicatedAccount, by: string, live: boolean): Promise<SavedAccount> {
  const saved: SavedAccount = {
    accountNumber: String(account.account_number),
    accountName: account.account_name,
    bankName: account.bank?.name ?? '',
    bankSlug: account.bank?.slug ?? null,
    customerCode,
    createdAt: Date.now(),
    live,
  };
  const batch = store.batch();
  batch.update(store.doc(`pupils/${pupilId}`), { paystackAccount: saved });
  batch.set(store.doc(`paystackAccounts/${saved.accountNumber}`), { pupilId, customerCode, accountName: saved.accountName, bankName: saved.bankName, createdAt: saved.createdAt });
  batch.set(store.doc(`paystackCustomers/${customerCode}`), { pupilId, accountNumber: saved.accountNumber });
  batch.create(store.collection('auditEvents').doc(), {
    action: 'paystack.account_created', actorUid: by, actorEmail: '', at: saved.createdAt, targetId: pupilId,
    details: `${saved.bankName} ${saved.accountNumber}`,
  });
  await batch.commit();
  return saved;
}
