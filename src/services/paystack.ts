/**
 * Student Paystack accounts. The Paystack secret key lives only in Vercel's settings and is
 * used by the server code in /api, never by the app in the browser.
 */
import { auth } from '../lib/firebase';
import type { PaystackAccount } from '../types';

async function callApi<T>(path: string, body: unknown): Promise<T> {
  const user = auth?.currentUser;
  if (!user) throw new Error('Sign in again to continue.');
  const token = await user.getIdToken();
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (res.status === 404 && !data) {
    throw new Error('Student accounts are not switched on for this website yet.');
  }
  if (!res.ok || !data) throw new Error(data?.error || 'Something went wrong. Please try again.');
  return data;
}

export function createStudentAccount(input: { pupilId: string; phone: string; email?: string }): Promise<PaystackAccount> {
  return callApi<PaystackAccount>('/api/create-student-account', input);
}

export interface SetupResult {
  mode: 'test' | 'live' | 'unknown';
  paystack: { ok: boolean; message: string };
  rules: { ok: boolean; message: string };
  webhookUrl: string;
}

/** Checks the keys in Vercel and publishes the security rules. Head teacher only. */
export function finishPaystackSetup(): Promise<SetupResult> {
  return callApi<SetupResult>('/api/paystack-setup', {});
}

/** Demo mode, while Paystack has not switched on account numbers: a pretend number for a student. Test key only. */
export function demoAccount(pupilId: string): Promise<PaystackAccount> {
  return callApi<PaystackAccount>('/api/demo', { action: 'account', pupilId });
}

/** Demo mode: records a pretend transfer into the student's demo number and issues the receipt. Test key only. */
export function demoPay(pupilId: string, amountKobo: number): Promise<{ receiptNumber: string }> {
  return callApi<{ receiptNumber: string }>('/api/demo', { action: 'pay', pupilId, amountKobo });
}
