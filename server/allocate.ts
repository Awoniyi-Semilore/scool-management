/**
 * Where a bank transfer into a student's Paystack account goes.
 *
 * Pure logic, no Firebase. It follows the same ledger rules as the web app
 * (src/lib/ledger.ts): a discount reduces the fee lines in its own
 * pupil/session/term/category group, and a fee is owed up to its amount
 * after discount, less what has already been paid against it.
 *
 * Money is applied to the oldest debt first: opening balances, then fees by
 * term (oldest term first), then by the date the fee was added. Anything left
 * after every fee is paid is held as advance money for the same student.
 */

/** Integer kobo. */
export type Kobo = number;

export interface ChargeLine {
  id: string;
  pupilId: string;
  sessionId: string;
  termId: string;
  category: string;
  description?: string;
  kind: 'fee' | 'discount' | 'opening_balance';
  amount: Kobo;
  createdAt: number;
  paidKobo?: Kobo;
}

export interface Allocation {
  pupilId: string;
  sessionId: string;
  termId: string;
  category: string;
  chargeId: string;
  amount: Kobo;
}

export interface AllocationResult {
  allocations: Allocation[];
  advanceKobo: Kobo;
  /** What the student still owes after this payment. */
  outstandingAfterKobo: Kobo;
}

/** What each fee line still owes, with discounts and earlier payments taken off. */
export function outstandingByCharge(charges: ChargeLine[]): Map<string, Kobo> {
  const groupKey = (c: ChargeLine) => `${c.pupilId}|${c.sessionId}|${c.termId}|${c.category}`;
  const discountLeft = new Map<string, Kobo>();
  for (const c of charges) {
    if (c.kind === 'discount') discountLeft.set(groupKey(c), (discountLeft.get(groupKey(c)) ?? 0) + c.amount);
  }
  const out = new Map<string, Kobo>();
  for (const c of charges) {
    if (c.kind !== 'fee' && c.kind !== 'opening_balance') continue;
    const key = groupKey(c);
    const pool = discountLeft.get(key) ?? 0;
    const take = Math.min(pool, c.amount);
    discountLeft.set(key, pool - take);
    out.set(c.id, Math.max(0, c.amount - take - (c.paidKobo ?? 0)));
  }
  return out;
}

/** Oldest debt first: opening balances, then by term, then by when the fee was added. */
export function payOrder(a: ChargeLine, b: ChargeLine): number {
  const rank = (c: ChargeLine) => (c.kind === 'opening_balance' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.termId !== b.termId) return a.termId < b.termId ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function allocatePayment(amount: Kobo, charges: ChargeLine[]): AllocationResult {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('The payment amount must be a positive whole number of kobo.');
  const owed = outstandingByCharge(charges);
  const lines = charges.filter((c) => (owed.get(c.id) ?? 0) > 0).sort(payOrder);
  let left = amount;
  const allocations: Allocation[] = [];
  for (const c of lines) {
    if (left === 0) break;
    const take = Math.min(left, owed.get(c.id) ?? 0);
    allocations.push({ pupilId: c.pupilId, sessionId: c.sessionId, termId: c.termId, category: c.category, chargeId: c.id, amount: take });
    owed.set(c.id, (owed.get(c.id) ?? 0) - take);
    left -= take;
  }
  let outstandingAfterKobo = 0;
  for (const v of owed.values()) outstandingAfterKobo += v;
  return { allocations, advanceKobo: left, outstandingAfterKobo };
}
