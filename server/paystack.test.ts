import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Paystack, PaystackError, lagosDate, normalisePhone, receiverAccountNumber, signatureIsValid, studentEmail } from './paystack.js';

describe('signatureIsValid', () => {
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'abc' } });
  const sig = createHmac('sha512', 'sk_test_x').update(body).digest('hex');
  it('accepts the right signature', () => expect(signatureIsValid(Buffer.from(body), sig, 'sk_test_x')).toBe(true));
  it('rejects a wrong key, a changed body or no header', () => {
    expect(signatureIsValid(Buffer.from(body), sig, 'sk_test_y')).toBe(false);
    expect(signatureIsValid(Buffer.from(body + ' '), sig, 'sk_test_x')).toBe(false);
    expect(signatureIsValid(Buffer.from(body), undefined, 'sk_test_x')).toBe(false);
  });
});

describe('normalisePhone', () => {
  it('turns local numbers into +234 form', () => {
    expect(normalisePhone('0806 302 7727')).toBe('+2348063027727');
    expect(normalisePhone('+234 909 998 0901')).toBe('+2349099980901');
  });
  it('rejects numbers that are not Nigerian mobiles', () => {
    expect(normalisePhone('12345')).toBeNull();
    expect(normalisePhone('')).toBeNull();
  });
});

describe('studentEmail', () => {
  it('tags the school inbox with the admission number', () => {
    expect(studentEmail('TreasureCornerSchool1@gmail.com', 'ADM/0042')).toBe('treasurecornerschool1+tcs-adm0042@gmail.com');
  });
});

describe('receiverAccountNumber', () => {
  it('reads the account from the authorization or the metadata', () => {
    const t = { id: 1, status: 'success', reference: 'r', amount: 1, currency: 'NGN' };
    expect(receiverAccountNumber({ ...t, authorization: { receiver_bank_account_number: '1234567890' } })).toBe('1234567890');
    expect(receiverAccountNumber({ ...t, metadata: { receiver_account_number: '9876543210' } })).toBe('9876543210');
    expect(receiverAccountNumber(t)).toBeNull();
  });
});

describe('lagosDate', () => {
  it('uses the Lagos calendar day', () => expect(lagosDate('2026-12-17T23:30:00.000Z')).toBe('2026-12-18'));
});

describe('Paystack client', () => {
  const fake = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it('returns data on success', async () => {
    const p = new Paystack('sk', fake(200, { status: true, data: { account_number: '1', account_name: 'X', bank: { name: 'Wema Bank' } } }));
    await expect(p.createDedicatedAccount('CUS_1', 'wema-bank')).resolves.toMatchObject({ account_number: '1' });
  });
  it('throws Paystack’s own message on failure', async () => {
    const p = new Paystack('sk', fake(400, { status: false, message: 'Customer phone is required' }));
    await expect(p.createDedicatedAccount('CUS_1', 'wema-bank')).rejects.toThrow(PaystackError);
  });
  it('treats an unknown customer as none', async () => {
    const p = new Paystack('sk', fake(404, { status: false, message: 'Customer not found' }));
    await expect(p.findCustomer('a@b.com')).resolves.toBeNull();
  });
});
