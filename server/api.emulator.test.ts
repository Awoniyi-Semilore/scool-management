/**
 * Runs the Vercel API routes against the Firestore emulator, with Paystack's answers faked.
 * npm run test:server-emulator
 */
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const run = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;
const SECRET = 'sk_test_fake';
const realFetch = globalThis.fetch;

run('Vercel API routes', () => {
  let webhook: typeof import('../api/paystack-webhook.js');
  let create: typeof import('../api/create-student-account.js');
  let setup: typeof import('../api/paystack-setup.js');
  let db: typeof import('./admin.js')['db'];
  let paystackAnswers: Record<string, unknown> = {};

  beforeAll(async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
      project_id: process.env.GCLOUD_PROJECT, client_email: 'test@example.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n'),
    });
    process.env.PAYSTACK_SECRET_KEY = SECRET;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith('https://api.paystack.co')) return realFetch(url, init);
      const path = String(url).replace('https://api.paystack.co', '');
      const data = paystackAnswers[path];
      return new Response(JSON.stringify(data === undefined ? { status: false, message: 'Not found' } : { status: true, data }), { status: data === undefined ? 404 : 200 });
    });
    webhook = await import('../api/paystack-webhook.js');
    create = await import('../api/create-student-account.js');
    setup = await import('../api/paystack-setup.js');
    db = (await import('./admin.js')).db;
  });
  afterAll(() => vi.unstubAllGlobals());

  beforeEach(async () => {
    await realFetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await db().doc('pupils/p1').set({ firstName: 'Ada', lastName: 'Obi', admissionNumber: 'TCS/001', classId: 'c1' });
    await db().doc('paystackAccounts/9930000001').set({ pupilId: 'p1', customerCode: 'CUS_1' });
    await db().doc('counters/receipts').set({ next: 1 });
    await db().doc('charges/t1').set({ pupilId: 'p1', sessionId: '2026-2027', termId: '2026-2027_1', category: 'Tuition', description: 'Tuition', kind: 'fee', amount: 50_000_00, paidKobo: 0, createdAt: 1, createdBy: 'a', reason: null });
    paystackAnswers = {};
  });

  const signed = (body: object, secret = SECRET) => {
    const raw = JSON.stringify(body);
    return new Request('https://tcs.example/api/paystack-webhook', {
      method: 'POST', body: raw, headers: { 'x-paystack-signature': createHmac('sha512', secret).update(raw).digest('hex') },
    });
  };
  const transfer = (reference: string, account: string, amount = 20_000_00) => ({
    id: 5, status: 'success', reference, amount, currency: 'NGN', channel: 'dedicated_nuban', paid_at: '2026-12-18T09:00:00.000Z',
    customer: { customer_code: account === '9930000001' ? 'CUS_1' : 'CUS_X' },
    authorization: { channel: 'dedicated_nuban', receiver_bank_account_number: account, sender_name: 'OBI CHINEDU', sender_bank: 'Access Bank' },
  });

  it('turns away a webhook that was not signed with the school’s key', async () => {
    const res = await webhook.POST(signed({ event: 'charge.success', data: { reference: 'r1' } }, 'sk_test_wrong'));
    expect(res.status).toBe(401);
    expect((await db().collection('payments').get()).size).toBe(0);
  });

  it('records a transfer into a student account and issues the receipt', async () => {
    paystackAnswers['/transaction/verify/r1'] = transfer('r1', '9930000001');
    const res = await webhook.POST(signed({ event: 'charge.success', data: { reference: 'r1' } }));
    expect(res.status).toBe(200);
    const receipt = (await db().doc('receipts/TCS-000001').get()).data();
    expect(receipt).toMatchObject({ pupilId: 'p1', amount: 20_000_00, outstandingAfterKobo: 30_000_00, payerName: 'OBI CHINEDU' });
    // Paystack sends the same event again: nothing is recorded twice.
    await webhook.POST(signed({ event: 'charge.success', data: { reference: 'r1' } }));
    expect((await db().collection('receipts').get()).size).toBe(1);
  });

  it('holds a transfer it cannot match for the head teacher', async () => {
    paystackAnswers['/transaction/verify/r2'] = transfer('r2', '9930000999');
    expect((await webhook.POST(signed({ event: 'charge.success', data: { reference: 'r2' } }))).status).toBe(200);
    expect((await db().doc('paystackUnmatched/r2').get()).get('status')).toBe('open');
    expect((await db().collection('receipts').get()).size).toBe(0);
  });

  it('needs a signed-in head teacher to create accounts or finish setup', async () => {
    const req = () => new Request('https://tcs.example/api/x', { method: 'POST', body: '{}' });
    expect((await create.POST(req())).status).toBe(401);
    expect((await setup.POST(req())).status).toBe(401);
  });
});
