import { describe, expect, it } from 'vitest';
import { allocatePayment, outstandingByCharge, type ChargeLine } from './allocate.js';
// The web app's own ledger, to check both sides agree on what is owed.
import { computeChargeBalances } from '../src/lib/ledger';

const base = { pupilId: 'p1', sessionId: '2026-2027', category: 'Tuition', description: '' };
const fee = (id: string, termId: string, amount: number, createdAt = 1, paidKobo = 0): ChargeLine =>
  ({ ...base, id, termId, kind: 'fee', amount, createdAt, paidKobo });

describe('allocatePayment', () => {
  it('pays the opening balance first, then the oldest term', () => {
    const charges: ChargeLine[] = [
      fee('t2', '2026-2027_2', 50_000_00, 5),
      fee('t1', '2026-2027_1', 40_000_00, 9),
      { ...base, id: 'ob', termId: '2026-2027_3', kind: 'opening_balance', amount: 10_000_00, createdAt: 1, paidKobo: 0 },
    ];
    const r = allocatePayment(60_000_00, charges);
    expect(r.allocations.map((a) => [a.chargeId, a.amount])).toEqual([['ob', 10_000_00], ['t1', 40_000_00], ['t2', 10_000_00]]);
    expect(r.advanceKobo).toBe(0);
    expect(r.outstandingAfterKobo).toBe(40_000_00);
  });

  it('counts discounts and earlier payments', () => {
    const charges: ChargeLine[] = [
      fee('f', '2026-2027_1', 100_000_00, 1, 30_000_00),
      { ...base, id: 'd', termId: '2026-2027_1', kind: 'discount', amount: 20_000_00, createdAt: 2 },
    ];
    const r = allocatePayment(60_000_00, charges);
    expect(r.allocations).toEqual([{ pupilId: 'p1', sessionId: '2026-2027', termId: '2026-2027_1', category: 'Tuition', chargeId: 'f', amount: 50_000_00 }]);
    expect(r.advanceKobo).toBe(10_000_00);
    expect(r.outstandingAfterKobo).toBe(0);
  });

  it('holds everything as advance when nothing is owed', () => {
    const r = allocatePayment(5_000_00, [fee('f', '2026-2027_1', 1_000_00, 1, 1_000_00)]);
    expect(r).toEqual({ allocations: [], advanceKobo: 5_000_00, outstandingAfterKobo: 0 });
  });

  it('never splits kobo or loses money', () => {
    const charges = [fee('a', '2026-2027_1', 333), fee('b', '2026-2027_1', 777, 2)];
    const r = allocatePayment(1_000, charges);
    const total = r.allocations.reduce((s, a) => s + a.amount, 0) + r.advanceKobo;
    expect(total).toBe(1_000);
    expect(r.allocations.every((a) => Number.isInteger(a.amount) && a.amount > 0)).toBe(true);
  });

  it('refuses a bad amount', () => {
    expect(() => allocatePayment(0, [])).toThrow();
    expect(() => allocatePayment(10.5, [])).toThrow();
  });

  it('agrees with the web app on what each fee still owes', () => {
    const charges: ChargeLine[] = [
      fee('f1', '2026-2027_1', 90_000_00, 1, 10_000_00),
      fee('f2', '2026-2027_1', 15_000_00, 2),
      { ...base, id: 'd1', termId: '2026-2027_1', kind: 'discount', amount: 95_000_00, createdAt: 3 },
      { ...base, id: 'o1', termId: '2025-2026_3', category: 'Arrears', kind: 'opening_balance', amount: 7_000_00, createdAt: 0, paidKobo: 2_000_00 },
    ];
    const confirmed = charges.filter((c) => c.paidKobo).map((c) => ({ pupilId: c.pupilId, sessionId: c.sessionId, termId: c.termId, category: c.category, chargeId: c.id, amount: c.paidKobo ?? 0 }));
    const app = computeChargeBalances(charges.map((c) => ({ ...c, description: '', createdBy: 'x', reason: null })), confirmed, []);
    const ours = outstandingByCharge(charges);
    for (const b of app.filter((x) => x.kind !== 'discount')) expect(ours.get(b.chargeId)).toBe(b.outstanding);
  });
});
