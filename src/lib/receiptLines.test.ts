import { describe, expect, it } from 'vitest';
import { receiptLines, termLabel, termsCovered } from './receiptLines';

const a = (pupilId: string, termId: string, category: string, amount: number, chargeId = `${pupilId}${termId}${category}`) =>
  ({ pupilId, termId, category, amount, chargeId });

describe('receipt wording', () => {
  it('names terms in plain words', () => {
    expect(termLabel('2026-2027_2')).toBe('Second Term 2026/2027');
    expect(termLabel('odd')).toBe('odd');
  });

  it('lists one student’s fees without repeating the name, oldest first', () => {
    const lines = receiptLines({
      allocations: [a('p1', '2026-2027_2', 'Tuition', 100), a('p1', '2026-2027_1', 'Tuition', 50), a('p1', '2025-2026_3', 'Old debt', 30, 'ob')],
      studentName: () => 'Ada Obi',
      isOpeningBalance: (id) => id === 'ob',
      advanceKobo: 20,
    });
    expect(lines).toEqual([
      { label: 'Balance brought forward', amountKobo: 30 },
      { label: 'Tuition, First Term 2026/2027', amountKobo: 50 },
      { label: 'Tuition, Second Term 2026/2027', amountKobo: 100 },
      { label: 'Paid ahead for next term', amountKobo: 20 },
    ]);
  });

  it('names each student when one payment covers two', () => {
    const lines = receiptLines({
      allocations: [a('p1', '2026-2027_1', 'Tuition', 100), a('p2', '2026-2027_1', 'Tuition', 80)],
      studentName: (id) => (id === 'p1' ? 'Ada Obi' : 'Tolu Obi'),
    });
    expect(lines.map((l) => l.label)).toEqual(['Ada Obi: Tuition, First Term 2026/2027', 'Tolu Obi: Tuition, First Term 2026/2027']);
  });

  it('joins split lines for the same fee', () => {
    const lines = receiptLines({ allocations: [a('p1', '2026-2027_1', 'Bus', 10, 'c1'), a('p1', '2026-2027_1', 'Bus', 15, 'c2')], studentName: () => 'A' });
    expect(lines).toEqual([{ label: 'Bus, First Term 2026/2027', amountKobo: 25 }]);
  });

  it('lists the terms covered', () => {
    expect(termsCovered([{ termId: '2026-2027_2' }, { termId: '2026-2027_1' }, { termId: '2026-2027_1' }])).toBe('First Term 2026/2027, Second Term 2026/2027');
  });
});
