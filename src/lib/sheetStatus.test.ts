import { describe, expect, it } from 'vitest';
import { latestSheets, sheetState, termChecklist } from './sheetStatus';
import type { ResultSheet } from '../types';

const sheet = (p: Partial<ResultSheet>): ResultSheet => ({
  id: 'x', teacherUid: 't', teacherName: 'T', classId: 'c1', className: 'JSS 1', subject: 'Maths', sessionId: 's',
  termId: 's_1', termName: 'First term', version: 1, status: 'draft', rows: [], reason: null, createdAt: 0, submittedAt: null, decidedAt: null, ...p,
});

describe('results sheet status', () => {
  it('keeps the newest version of each sheet for the term', () => {
    const m = latestSheets([sheet({ id: 'a', version: 1, status: 'approved' }), sheet({ id: 'b', version: 2 }), sheet({ id: 'c', termId: 's_2', version: 5 })], 's_1');
    expect(m.size).toBe(1);
    expect(m.get('c1|Maths')?.id).toBe('b');
  });
  it('says a correction is not sent, and that nothing is started', () => {
    expect(sheetState(sheet({ version: 2 })).label).toBe('Correction not sent');
    expect(sheetState(undefined)).toMatchObject({ label: 'Not started', todo: true });
    expect(sheetState(sheet({ status: 'pending' })).todo).toBe(false);
  });
  it('lists returned sheets first, approved ones last', () => {
    const list = termChecklist([{ id: 'c1', name: 'JSS 1' }], ['English', 'Maths', 'Science'],
      [sheet({ subject: 'Maths', status: 'approved' }), sheet({ subject: 'Science', status: 'rejected' })], 's_1');
    expect(list.map((x) => `${x.subject}:${x.label}`)).toEqual(['Science:Returned to fix', 'English:Not started', 'Maths:Approved']);
  });
});
