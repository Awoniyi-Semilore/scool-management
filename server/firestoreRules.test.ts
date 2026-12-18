import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FIRESTORE_RULES } from './firestoreRules.js';

it('the rules the setup button publishes match firestore.rules (run npm run embed-rules if not)', () => {
  expect(FIRESTORE_RULES).toBe(readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'));
});
