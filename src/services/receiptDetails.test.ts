import { describe, expect, it } from 'vitest';
import { receiptDetails } from './data';
import type { Allocation, Charge, Pupil, SchoolClass } from '../types';

const charge = (id: string, termId: string, amount: number, paidKobo = 0, kind: Charge['kind'] = 'fee'): Charge & { paidKobo: number } =>
  ({ id, pupilId: 'p1', sessionId: '2026-2027', termId, category: 'Tuition', description: 'Tuition', kind, amount, createdAt: 1, createdBy: 'a', reason: null, paidKobo } as Charge & { paidKobo: number });

describe('receipt details saved with a confirmed payment', () => {
  it('records the student, class, term, lines and what is still owed', () => {
    const charges = [charge('t1', '2026-2027_1', 50_000_00, 10_000_00), charge('t2', '2026-2027_2', 50_000_00), charge('d2', '2026-2027_2', 5_000_00, 0, 'discount')];
    const allocations: Allocation[] = [{ pupilId: 'p1', sessionId: '2026-2027', termId: '2026-2027_1', category: 'Tuition', chargeId: 't1', amount: 40_000_00 }];
    const d = receiptDetails({
      context: {
        pupils: new Map([['p1', { id: 'p1', firstName: 'Ada', lastName: 'Obi', admissionNumber: 'TCS/001', classId: 'c1', createdAt: 1 } as Pupil]]),
        classes: new Map([['c1', { id: 'c1', name: 'Primary 3' } as SchoolClass]]),
        charges,
      },
      pupilIds: ['p1'], allocations, advanceKobo: 0, advancePupilId: null,
      paidById: new Map([['t1', 10_000_00]]), payerName: 'Mrs Obi', paymentDate: '2026-12-18', bankReference: 'GT123',
    });
    expect(d.students).toEqual([{ name: 'Ada Obi', admissionNumber: 'TCS/001', className: 'Primary 3' }]);
    expect(d.terms).toBe('First Term 2026/2027');
    expect(d.lines).toEqual([{ label: 'Tuition, First Term 2026/2027', amountKobo: 40_000_00 }]);
    // Second term: 50,000 less a 5,000 discount, nothing paid yet.
    expect(d.outstandingAfterKobo).toBe(45_000_00);
  });
});
