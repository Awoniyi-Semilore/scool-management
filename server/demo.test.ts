import { describe, expect, it } from 'vitest';
import { checkDemoAmount, demoTransaction, DEMO_PAYER } from './demo';
import { receiverAccountNumber } from './paystack';

describe('demo mode', () => {
  it('builds a transfer the payment code reads like a real one', () => {
    const tx = demoTransaction('9912345678', 500000, new Date('2026-12-18T13:00:00Z'), () => 0.5);
    expect(tx).toMatchObject({ status: 'success', currency: 'NGN', channel: 'dedicated_nuban', amount: 500000, reference: 'DEMO-1797598800000-500000' });
    expect(receiverAccountNumber(tx)).toBe('9912345678');
    expect(tx.authorization?.sender_name).toBe(DEMO_PAYER);
  });
  it('accepts whole kobo between ₦100 and ₦5,000,000 only', () => {
    expect(checkDemoAmount(10000)).toBe(10000);
    expect(() => checkDemoAmount(9999)).toThrow();
    expect(() => checkDemoAmount(100.5)).toThrow();
    expect(() => checkDemoAmount('5000')).toThrow();
    expect(() => checkDemoAmount(500_000_001)).toThrow();
  });
});
