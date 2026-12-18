import { describe, it, expect } from 'vitest';
import { buildReport, buildTermReport, classStandings, nextTermStart, ordinal, rank, termNoOf, termsWithResults } from './reportCard';
import type { PublishedResult, Term } from '../types';

const r = (subject: string, termId: string, total: number, grade = 'x', sessionId = 's1'): PublishedResult => ({
  id: `${subject}-${termId}`, pupilId: 'p1', classId: 'c', sessionId, termId, subject,
  test: 0, exam: 0, total, grade, sheetId: 'sh', version: 1, approvedAt: 1,
});

describe('report card', () => {
  it('reads the term number from the term id', () => {
    expect(termNoOf('2026/2027_2')).toBe(2);
    expect(termNoOf('bad')).toBeNull();
  });
  it('gives final averages and overall percentage when every term is published', () => {
    const res = [
      r('English', 's1_1', 90), r('English', 's1_2', 74), r('English', 's1_3', 80),
      r('Mathematics', 's1_1', 70), r('Mathematics', 's1_2', 95), r('Mathematics', 's1_3', 88),
      r('Basic Science', 's1_1', 55), r('Basic Science', 's1_2', 62), r('Basic Science', 's1_3', 58),
    ];
    const rep = buildReport(res, 's1');
    expect(rep.complete).toBe(true);
    expect(rep.subjects.find((s) => s.subject === 'English')?.final?.display).toBe('81.3333');
    expect(rep.subjects.find((s) => s.subject === 'Mathematics')?.final?.display).toBe('84.3333');
    expect(rep.subjects.find((s) => s.subject === 'Basic Science')?.final?.grade).toBe('Good');
    expect(rep.overall).toBe('74.6667%');
  });
  it('shows no final and no overall while a term is missing', () => {
    const rep = buildReport([r('English', 's1_1', 90), r('English', 's1_2', 74)], 's1');
    expect(rep.complete).toBe(false);
    expect(rep.subjects[0].final).toBeNull();
    expect(rep.overall).toBeNull();
    expect(rep.subjects[0].byTerm[1]?.total).toBe(90);
  });
  it('only uses the chosen session', () => {
    const rep = buildReport([r('English', 's2_1', 50, 'Good', 's2')], 's1');
    expect(rep.subjects).toHaveLength(0);
  });
  it('gives the average so far while terms are missing', () => {
    const rep = buildReport([r('English', 's1_1', 90), r('English', 's1_2', 75)], 's1');
    expect(rep.subjects[0].soFar?.display).toBe('82.5000');
    expect(rep.subjects[0].soFar?.terms).toBe(2);
  });
  it('builds one term with test, exam and the term percentage', () => {
    const x = (subject: string, test: number, exam: number): PublishedResult => ({ ...r(subject, 's1_2', test + exam), test, exam });
    const t = buildTermReport([x('Mathematics', 30, 50), x('English', 20, 35), r('English', 's1_1', 99)], 's1', 2);
    expect(t.rows.map((a) => a.subject)).toEqual(['English', 'Mathematics']);
    expect(t.totalScore).toBe(135);
    expect(t.maxScore).toBe(200);
    expect(t.percent).toBe('67.5000%');
    expect(t.grade).toBe('Very Good');
    expect(termsWithResults([x('English', 1, 1), r('English', 's1_1', 50)], 's1')).toEqual([1, 2]);
  });
  it('finds when the next term begins, across sessions too', () => {
    const t = (sessionId: string, ordinal: 1 | 2 | 3, startDate: string, endDate: string): Term =>
      ({ id: `${sessionId}_${ordinal}`, sessionId, name: 'First Term', ordinal, startDate, endDate, active: false });
    const terms = [t('s1', 1, '2026-09-14', '2026-12-18'), t('s1', 2, '2027-01-11', '2027-04-02'), t('s1', 3, '2027-04-26', '2027-07-23'), t('s2', 1, '2027-09-13', '2027-12-17')];
    expect(nextTermStart(terms, 's1', 1)).toBe('2027-01-11');
    expect(nextTermStart(terms, 's1', 3)).toBe('2027-09-13');
    expect(nextTermStart(terms.slice(0, 3), 's1', 3)).toBeNull();
  });
  it('ranks with shared places for equal scores', () => {
    const out = rank(new Map([['a', 80], ['b', 90], ['c', 80], ['d', 50]]));
    expect(out.get('b')).toEqual({ position: 1, outOf: 4 });
    expect(out.get('a')?.position).toBe(2);
    expect(out.get('c')?.position).toBe(2);
    expect(out.get('d')?.position).toBe(4);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
  });
  it('gives term positions, and a session position only to students with every term', () => {
    const p = (pupilId: string, list: PublishedResult[]) => [pupilId, list.map((x) => ({ ...x, pupilId }))] as const;
    const by = new Map([
      p('ada', [r('English', 's1_1', 90), r('Maths', 's1_1', 70), r('English', 's1_2', 60), r('Maths', 's1_2', 60), r('English', 's1_3', 80), r('Maths', 's1_3', 80)]),
      p('bayo', [r('English', 's1_1', 50), r('Maths', 's1_1', 60), r('English', 's1_2', 90), r('Maths', 's1_2', 90), r('English', 's1_3', 70), r('Maths', 's1_3', 70)]),
      p('chi', [r('English', 's1_1', 99)]),
    ]);
    const s = classStandings(by, 's1');
    expect(s.get('chi')).toEqual({ s1_1: { position: 1, outOf: 3 } });
    expect(s.get('ada')?.s1_1).toEqual({ position: 2, outOf: 3 });
    expect(s.get('bayo')?.s1_2).toEqual({ position: 1, outOf: 2 });
    expect(s.get('ada')?.s1_session).toEqual({ position: 1, outOf: 2 });
    expect(s.get('bayo')?.s1_session).toEqual({ position: 2, outOf: 2 });
  });
});
