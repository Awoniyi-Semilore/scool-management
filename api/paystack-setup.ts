/**
 * Checks the Paystack and Firebase keys in Vercel, and publishes the security rules in
 * firestore.rules to Firebase, so the school never needs a computer for setup.
 * Head teacher only.
 */
import { getSecurityRules } from 'firebase-admin/security-rules';
import { adminApp, errorResponse, json, paystackKey, preferredBank, requireAdmin } from '../server/admin.js';
import { Paystack, PaystackError } from '../server/paystack.js';
import { FIRESTORE_RULES } from '../server/firestoreRules.js';

export async function POST(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);
    const key = paystackKey();
    const mode = key.startsWith('sk_live_') ? 'live' : key.startsWith('sk_test_') ? 'test' : 'unknown';

    let paystack: { ok: boolean; message: string };
    try {
      const providers = await new Paystack(key).availableProviders();
      const bank = preferredBank(key);
      paystack = providers.some((p) => p.provider_slug === bank) || bank === 'test-bank'
        ? { ok: true, message: `Paystack is ready to give account numbers (${mode} mode).` }
        : { ok: false, message: `Paystack does not offer the bank "${bank}" for this business. Available: ${providers.map((p) => p.provider_slug).join(', ') || 'none'}.` };
    } catch (e) {
      paystack = { ok: false, message: e instanceof PaystackError
        ? `Paystack refused: ${e.message}. Dedicated accounts may not be switched on for this business yet.`
        : 'Paystack could not be reached. Try again in a minute.' };
    }

    let rules: { ok: boolean; message: string };
    try {
      await getSecurityRules(adminApp()).releaseFirestoreRulesetFromSource(FIRESTORE_RULES);
      rules = { ok: true, message: 'The latest security rules are published.' };
    } catch (e) {
      console.error('Publishing rules failed', e);
      rules = { ok: false, message: 'The security rules could not be published with this Firebase key. Paste firestore.rules into Firebase console → Firestore → Rules instead.' };
    }

    return json(200, { mode, paystack, rules, webhookUrl: new URL('/api/paystack-webhook', request.url).toString() });
  } catch (e) {
    return errorResponse(e);
  }
}
