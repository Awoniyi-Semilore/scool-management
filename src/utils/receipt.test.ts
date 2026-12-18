import { describe, it, expect } from 'vitest';
import { buildReceiptPdf, pdfNaira } from './receipt';

const base = {
  receiptNumber: 'TCS-000123',
  date: '12 Oct 2026',
  payerName: 'Mrs Okafor',
  amountKobo: 3_000_000,
  lines: [
    { label: 'Ada Okafor: Tuition', amountKobo: 2_500_000 },
    { label: 'Ada Okafor: Books', amountKobo: 500_000 },
  ],
  outstandingKobo: 0,
};

describe('receipt PDF', () => {
  it('produces a real PDF document', async () => {
    const bytes = new Uint8Array(await buildReceiptPdf(base).arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
  });
  it('contains the receipt number, payer, words and fee lines', async () => {
    const text = Buffer.from(await buildReceiptPdf(base).arrayBuffer()).toString('latin1');
    expect(text).toContain('TCS-000123');
    expect(text).toContain('Mrs Okafor');
    expect(text).toContain('Thirty thousand naira only');
    expect(text).toContain('Ada Okafor: Tuition');
  });
  it('shows the outstanding balance when known', async () => {
    const text = Buffer.from(await buildReceiptPdf({ ...base, outstandingKobo: 500_000 }).arrayBuffer()).toString('latin1');
    expect(text).toContain('Still owed after this payment: N5,000.00');
  });
  it('says plainly when nothing is owed, and leaves the box out when unknown', async () => {
    expect(Buffer.from(await buildReceiptPdf(base).arrayBuffer()).toString('latin1')).toContain('All fees paid');
    expect(Buffer.from(await buildReceiptPdf({ ...base, outstandingKobo: null }).arrayBuffer()).toString('latin1')).not.toContain('Still owed');
  });
  it('shows the student, class and term', async () => {
    const text = Buffer.from(await buildReceiptPdf({
      ...base, students: [{ name: 'Ada Okafor', admissionNumber: 'TCS/001', className: 'Primary 3' }], terms: 'First Term 2026/2027',
    }).arrayBuffer()).toString('latin1');
    expect(text).toContain('Ada Okafor  \\(Adm. no. TCS/001 · Primary 3\\)');
    expect(text).toContain('First Term 2026/2027');
  });
  it('formats naira with the naira sign', () => {
    expect(pdfNaira(3_000_000)).toBe('₦30,000.00');
  });
});
