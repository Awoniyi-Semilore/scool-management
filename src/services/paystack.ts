/** Student Paystack accounts. The secret key lives only in Cloud Functions, never in the app. */
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import type { PaystackAccount } from '../types';

export async function createStudentAccount(input: { pupilId: string; phone: string; email?: string }): Promise<PaystackAccount> {
  try {
    const call = httpsCallable<typeof input, PaystackAccount>(functions, 'createStudentAccount');
    const res = await call(input);
    return res.data;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === 'functions/not-found') {
      throw new Error('Student accounts are not switched on yet. Follow the Paystack setup steps first.');
    }
    throw new Error(err.message || 'The account could not be created. Please try again.');
  }
}
