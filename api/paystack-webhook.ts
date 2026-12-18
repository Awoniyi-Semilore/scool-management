/**
 * Paystack calls this address when money lands in a student's account.
 * Set it in Paystack: Settings → API Keys & Webhooks → Webhook URL:
 *   https://<your Vercel address>/api/paystack-webhook
 */
import { db, paystackKey } from '../server/admin.js';
import { Paystack, signatureIsValid } from '../server/paystack.js';
import { handleEvent } from '../server/webhook.js';

export async function POST(request: Request): Promise<Response> {
  let key: string;
  try { key = paystackKey(); } catch { return new Response('Not set up', { status: 503 }); }
  const raw = Buffer.from(await request.arrayBuffer());
  if (!signatureIsValid(raw, request.headers.get('x-paystack-signature') ?? undefined, key)) {
    console.warn('Rejected a webhook with a bad signature');
    return new Response('Bad signature', { status: 401 });
  }
  let event: { event?: string; data?: Record<string, unknown> };
  try { event = JSON.parse(raw.toString('utf8')); } catch { return new Response('Bad body', { status: 400 }); }
  try {
    await handleEvent(db(), new Paystack(key), event, key.startsWith('sk_live_'));
    return new Response('ok', { status: 200 });
  } catch (e) {
    // A non-200 answer makes Paystack send the event again later. Recording is safe to repeat.
    console.error('Webhook failed', event.event, (e as Error).message);
    return new Response('Try again', { status: 500 });
  }
}

export function GET(): Response {
  return new Response('The Paystack webhook is here. Paystack sends payments to this address with POST.', { status: 200 });
}
