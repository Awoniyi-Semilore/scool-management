/** The head teacher gives a student their own Paystack account number. */
import { db, errorResponse, json, paystackKey, preferredBank, requireAdmin, studentEmailBase } from '../server/admin.js';
import { Paystack } from '../server/paystack.js';
import { createStudentAccount } from '../server/students.js';

export async function POST(request: Request): Promise<Response> {
  try {
    const key = paystackKey();
    const uid = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as { pupilId?: unknown; phone?: unknown; email?: unknown };
    const saved = await createStudentAccount({
      store: db(), paystack: new Paystack(key), preferredBank: preferredBank(key), emailBase: studentEmailBase(),
      byUid: uid, pupilId: body.pupilId, phone: body.phone, email: body.email,
    });
    return json(200, saved);
  } catch (e) {
    return errorResponse(e);
  }
}
