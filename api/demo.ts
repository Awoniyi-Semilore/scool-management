/** Demo mode for showing the student-account flow before Paystack switches it on. Test key and head teacher only. */
import { db, errorResponse, HttpError, json, paystackKey, requireAdmin } from '../server/admin.js';
import { demoAccount, demoPay } from '../server/demo.js';

export async function POST(request: Request): Promise<Response> {
  try {
    const uid = await requireAdmin(request);
    if (!paystackKey().startsWith('sk_test_')) throw new HttpError(403, 'Demo mode only works while the Paystack test key is in Vercel.');
    const body = await request.json().catch(() => ({})) as { action?: unknown; pupilId?: unknown; amountKobo?: unknown };
    if (body.action === 'account') return json(200, await demoAccount(db(), body.pupilId, uid));
    if (body.action === 'pay') return json(200, { receiptNumber: await demoPay(db(), body.pupilId, body.amountKobo) });
    throw new HttpError(400, 'Unknown demo action.');
  } catch (e) {
    return errorResponse(e);
  }
}
