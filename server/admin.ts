/**
 * Firebase Admin for the Vercel API routes.
 * The service-account key lives only in Vercel's environment settings (FIREBASE_SERVICE_ACCOUNT),
 * never in this project's code.
 */
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export class SetupError extends Error {}

export function adminApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) throw new SetupError('The Firebase key (FIREBASE_SERVICE_ACCOUNT) has not been added in Vercel yet.');
  let sa: { project_id?: string; client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    throw new SetupError('The Firebase key in Vercel is not the whole JSON file. Paste the entire file, from { to }.');
  }
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new SetupError('The Firebase key in Vercel is missing parts. Paste the entire JSON file again.');
  }
  const expected = process.env.VITE_FIREBASE_PROJECT_ID;
  if (expected && expected !== sa.project_id) {
    throw new SetupError(`The Firebase key in Vercel is for "${sa.project_id}", but the app uses "${expected}".`);
  }
  return initializeApp({
    credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key.replace(/\\n/g, '\n') }),
    projectId: sa.project_id,
  });
}

export const db = (): Firestore => getFirestore(adminApp());

export function paystackKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!key) throw new SetupError('The Paystack secret key (PAYSTACK_SECRET_KEY) has not been added in Vercel yet.');
  return key;
}

/** Test keys use Paystack's test bank. Live keys use PAYSTACK_PREFERRED_BANK, or Wema Bank. */
export function preferredBank(key: string): string {
  if (key.startsWith('sk_test_')) return 'test-bank';
  return process.env.PAYSTACK_PREFERRED_BANK?.trim() || 'wema-bank';
}

export function studentEmailBase(): string {
  return process.env.STUDENT_EMAIL_BASE?.trim() || 'treasurecornerschool1@gmail.com';
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** The signed-in head teacher making this request, from the Firebase ID token the app sends. */
export async function requireAdmin(request: Request): Promise<string> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'Sign in again to continue.');
  let uid: string;
  try {
    uid = (await getAuth(adminApp()).verifyIdToken(token)).uid;
  } catch (e) {
    if (e instanceof SetupError) throw e;
    throw new HttpError(401, 'Sign in again to continue.');
  }
  const me = await db().doc(`users/${uid}`).get();
  if (me.get('role') !== 'admin') throw new HttpError(403, 'Only the head teacher can do this.');
  return uid;
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Turns known errors into a clear answer for the app. */
export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json(e.status, { error: e.message });
  if (e instanceof SetupError) return json(503, { error: e.message, setup: true });
  console.error(e);
  return json(500, { error: 'Something went wrong. Please try again.' });
}
