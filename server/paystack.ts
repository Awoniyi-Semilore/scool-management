/**
 * Small Paystack helpers. The secret key is passed in by the caller and never logged.
 * API reference: https://paystack.com/docs/api/dedicated-virtual-account/
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE = 'https://api.paystack.co';

/** True when the x-paystack-signature header matches the raw request body. */
export function signatureIsValid(rawBody: Buffer | string, header: string | undefined, secretKey: string): boolean {
  if (!header || !secretKey) return false;
  const expected = createHmac('sha512', secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(header.trim().toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nigerian phone number in the +234 form Paystack expects, or null when it isn't one. */
export function normalisePhone(input: string): string | null {
  const digits = (input ?? '').replace(/\D/g, '');
  if (/^0[789][01]\d{8}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(digits)) return `+${digits}`;
  return null;
}

/**
 * The email Paystack keeps for a student. Paystack needs one per customer, and most young
 * students have none, so by default it is the school's own inbox with a tag for the student,
 * e.g. school+tcs-adm0042@gmail.com. Mail to it reaches the school.
 */
export function studentEmail(base: string, tag: string): string {
  const [local, domain] = base.trim().toLowerCase().split('@');
  if (!local || !domain) throw new Error('The school email for student accounts is not set correctly.');
  const clean = tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30) || 'student';
  return `${local.split('+')[0]}+tcs-${clean}@${domain}`;
}

export class PaystackError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface DedicatedAccount {
  account_number: string;
  account_name: string;
  active?: boolean;
  bank: { name: string; slug?: string; id?: number };
  customer?: { id?: number; customer_code?: string; email?: string };
}

export interface PaystackTransaction {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  channel?: string;
  paid_at?: string | null;
  paidAt?: string | null;
  fees?: number | null;
  customer?: { id?: number; customer_code?: string; email?: string; first_name?: string | null; last_name?: string | null };
  authorization?: {
    channel?: string;
    receiver_bank_account_number?: string | null;
    receiver_bank?: string | null;
    sender_name?: string | null;
    sender_bank?: string | null;
    narration?: string | null;
  } | null;
  metadata?: unknown;
}

export class Paystack {
  constructor(private readonly secretKey: string, private readonly fetchFn: typeof fetch = fetch) {}

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await this.fetchFn(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.secretKey}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json: { status?: boolean; message?: string; data?: T } = {};
    try { json = await res.json() as typeof json; } catch { /* empty body */ }
    if (!res.ok || json.status !== true) {
      throw new PaystackError(json.message || `Paystack answered ${res.status}.`, res.status);
    }
    return json.data as T;
  }

  /** The customer with this email, or null when Paystack has none. */
  async findCustomer(email: string) {
    try {
      return await this.call<{ id: number; customer_code: string; email: string }>('GET', `/customer/${encodeURIComponent(email)}`);
    } catch (e) {
      if (e instanceof PaystackError && e.status === 404) return null;
      throw e;
    }
  }

  createCustomer(input: { email: string; first_name: string; last_name: string; phone: string; metadata?: Record<string, string> }) {
    return this.call<{ id: number; customer_code: string; email: string }>('POST', '/customer', input);
  }

  listDedicatedAccounts(customerId: number) {
    return this.call<DedicatedAccount[]>('GET', `/dedicated_account?customer=${encodeURIComponent(String(customerId))}&active=true`);
  }

  createDedicatedAccount(customer: string, preferredBank: string) {
    return this.call<DedicatedAccount>('POST', '/dedicated_account', { customer, preferred_bank: preferredBank });
  }

  availableProviders() {
    return this.call<{ provider_slug: string; bank_name?: string }[]>('GET', '/dedicated_account/available_providers');
  }

  verifyTransaction(reference: string) {
    return this.call<PaystackTransaction>('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
  }
}

/** The student account a transfer was paid into, from the fields Paystack sends. */
export function receiverAccountNumber(tx: PaystackTransaction): string | null {
  const fromAuth = tx.authorization?.receiver_bank_account_number;
  if (fromAuth) return String(fromAuth);
  const meta = tx.metadata;
  if (meta && typeof meta === 'object' && 'receiver_account_number' in meta) {
    const v = (meta as Record<string, unknown>).receiver_account_number;
    if (typeof v === 'string' || typeof v === 'number') return String(v);
  }
  return null;
}

/** Calendar date in Lagos (YYYY-MM-DD) for a Paystack timestamp. */
export function lagosDate(iso: string | null | undefined, fallback = new Date()): string {
  const d = iso ? new Date(iso) : fallback;
  const when = Number.isNaN(d.getTime()) ? fallback : d;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(when);
}
