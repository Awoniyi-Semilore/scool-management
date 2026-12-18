import { finalAverage, gradeFor, overallPercent, MAX_TOTAL } from './results';
import type { PublishedResult, Term } from '../types';

export type TermNo = 1 | 2 | 3;

export interface ReportSubject {
  subject: string;
  byTerm: Record<TermNo, { total: number; grade: string } | null>;
  /** Average of the three terms, out of 100. Only when all three terms are published. */
  final: { display: string; grade: string; value: number } | null;
  /** Average of the terms published so far. Same as final once all three are in. */
  soFar: { display: string; grade: string; value: number; terms: number } | null;
}

export interface Report {
  subjects: ReportSubject[];
  /** true when every subject has all three terms */
  complete: boolean;
  overall: string | null;   // e.g. "74.6667%", only when complete
}

/** term number from a term id such as "2026/2027_2" */
export function termNoOf(termId: string): TermNo | null {
  const n = Number(termId.split('_').pop());
  return n === 1 || n === 2 || n === 3 ? n : null;
}

export function buildReport(results: PublishedResult[], sessionId: string): Report {
  const mine = results.filter((r) => r.sessionId === sessionId);
  const subjects = [...new Set(mine.map((r) => r.subject))].sort((a, b) => a.localeCompare(b));
  const rows: ReportSubject[] = subjects.map((subject) => {
    const byTerm = { 1: null, 2: null, 3: null } as Record<TermNo, { total: number; grade: string } | null>;
    for (const r of mine.filter((x) => x.subject === subject)) {
      const n = termNoOf(r.termId);
      if (n) byTerm[n] = { total: r.total, grade: r.grade };
    }
    const have = ([1, 2, 3] as const).map((n) => byTerm[n]?.total).filter((t): t is number => t !== undefined);
    const avg = have.length ? finalAverage(have) : null;
    const soFar = avg ? { display: avg.display, grade: avg.grade, value: avg.value, terms: have.length } : null;
    const final = have.length === 3 && avg ? { display: avg.display, grade: avg.grade, value: avg.value } : null;
    return { subject, byTerm, final, soFar };
  });
  const complete = rows.length > 0 && rows.every((r) => r.final !== null);
  // Overall uses the UNROUNDED finals, so display rounding cannot change it.
  const overall = complete ? overallPercent(rows.map((r) => r.final!.value)) : null;
  return { subjects: rows, complete, overall };
}

export interface TermRow { subject: string; test: number; exam: number; total: number; grade: string }
export interface TermReport {
  rows: TermRow[];
  totalScore: number;
  maxScore: number;
  percent: string | null;   // e.g. "72.5000%"
  grade: string | null;
}

/** One term's card: test, exam and total for each subject, and the term's overall. */
export function buildTermReport(results: PublishedResult[], sessionId: string, term: TermNo): TermReport {
  const rows = results
    .filter((r) => r.sessionId === sessionId && termNoOf(r.termId) === term)
    .map((r) => ({ subject: r.subject, test: r.test, exam: r.exam, total: r.total, grade: r.grade }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
  const totalScore = rows.reduce((s, r) => s + r.total, 0);
  const maxScore = rows.length * MAX_TOTAL;
  const percent = rows.length ? overallPercent(rows.map((r) => r.total)) : null;
  return { rows, totalScore, maxScore, percent, grade: percent ? gradeFor(Number.parseFloat(percent)) : null };
}

/** Terms of the session that have at least one published result, in order. */
export function termsWithResults(results: PublishedResult[], sessionId: string): TermNo[] {
  const set = new Set(results.filter((r) => r.sessionId === sessionId).map((r) => termNoOf(r.termId)));
  return ([1, 2, 3] as const).filter((n) => set.has(n));
}

/** The start date of the term after this one, from the school's term dates, or null if it is not set yet. */
export function nextTermStart(terms: Term[], sessionId: string, term: TermNo): string | null {
  const current = terms.find((t) => t.sessionId === sessionId && t.ordinal === term);
  if (!current?.startDate) return null;
  const after = terms
    .filter((t) => t.startDate && t.startDate > (current.endDate || current.startDate))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return after[0]?.startDate ?? null;
}

/** "2027-01-12" -> "Tuesday 12 January 2027" */
export function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export interface Standing { position: number; outOf: number }

/** Ranks scores, highest first. Equal scores share a place, and the next place is skipped (1, 2, 2, 4). */
export function rank(scores: Map<string, number>): Map<string, Standing> {
  const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const out = new Map<string, Standing>();
  sorted.forEach(([id, v], i) => {
    const prev = i > 0 ? sorted[i - 1] : null;
    const position = prev && Math.abs(prev[1] - v) < 1e-9 ? out.get(prev[0])!.position : i + 1;
    out.set(id, { position, outOf: sorted.length });
  });
  return out;
}

/**
 * Each student's position in the class, by average score: one entry per term (key "<sessionId>_<n>") and,
 * for students with all three terms in every subject, one for the whole session (key "<sessionId>_session").
 * Students with no results in a term are left out of that term's ranking.
 */
export function classStandings(byPupil: Map<string, PublishedResult[]>, sessionId: string): Map<string, Record<string, Standing>> {
  const out = new Map<string, Record<string, Standing>>();
  const put = (pupilId: string, key: string, st: Standing) => out.set(pupilId, { ...(out.get(pupilId) ?? {}), [key]: st });
  for (const n of [1, 2, 3] as const) {
    const scores = new Map<string, number>();
    for (const [pupilId, results] of byPupil) {
      const totals = results.filter((r) => r.sessionId === sessionId && termNoOf(r.termId) === n).map((r) => r.total);
      if (totals.length) scores.set(pupilId, totals.reduce((a, b) => a + b, 0) / totals.length);
    }
    for (const [id, st] of rank(scores)) put(id, `${sessionId}_${n}`, st);
  }
  const finals = new Map<string, number>();
  for (const [pupilId, results] of byPupil) {
    const rep = buildReport(results, sessionId);
    if (rep.complete) finals.set(pupilId, rep.subjects.reduce((a, s) => a + s.final!.value, 0) / rep.subjects.length);
  }
  for (const [id, st] of rank(finals)) put(id, `${sessionId}_session`, st);
  return out;
}

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 22 -> "22nd" */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}
