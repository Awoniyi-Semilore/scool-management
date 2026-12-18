import { describe, expect, it } from 'vitest';
import { accountIsLive } from '../types';
import { accountIsLive as serverIsLive } from '../../server/students';

describe('student account numbers: test or live', () => {
  for (const [name, fn] of [['app', accountIsLive], ['server', serverIsLive]] as const) {
    it(`${name}: goes by the saved mark first, then by the test bank`, () => {
      expect(fn({ live: true, bankSlug: 'test-bank', bankName: 'Test Bank' })).toBe(true);
      expect(fn({ live: false, bankSlug: 'wema-bank', bankName: 'Wema Bank' })).toBe(false);
      expect(fn({ bankSlug: 'test-bank', bankName: 'Test Bank' })).toBe(false);
      expect(fn({ bankSlug: 'wema-bank', bankName: 'Wema Bank' })).toBe(true);
    });
  }
});
