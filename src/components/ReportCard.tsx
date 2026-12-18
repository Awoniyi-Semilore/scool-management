import { useMemo, useState } from 'react';
import { buildReport, buildTermReport, longDate, nextTermStart, ordinal, termsWithResults, type Report, type Standing, type TermNo, type TermReport } from '../lib/reportCard';
import { gradeFor } from '../lib/results';
import type { Attendance, ReportExtras } from '../services/data';
import type { CardExtras } from '../services/reportCards';
import type { PublishedResult, Term } from '../types';

export function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span role="img" aria-label={`${label}: ${value} out of 5 stars`} className="text-lg tracking-wider">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden="true" className={i <= value ? 'text-amber-400' : 'text-line'}>★</span>
      ))}
    </span>
  );
}

const BEHAVIOUR: { key: keyof ReportExtras['behaviour']; label: string }[] = [
  { key: 'punctuality', label: 'Punctuality' },
  { key: 'neatness', label: 'Neatness' },
  { key: 'cooperation', label: 'Cooperation' },
  { key: 'participation', label: 'Participation' },
];

const TERM_LABEL: Record<TermNo, string> = { 1: 'First term', 2: 'Second term', 3: 'Third term' };

type View = 'session' | TermNo;

/** The report card. Figures come from published results only. Printing uses the browser's print dialog.
 * It shows one term, or the whole session with the average of the three terms. */
export default function ReportCard({ pupilName, admissionNumber, className, sessionLabel, sessionId, results, terms, extrasByTerm, standing }: {
  pupilName: string; admissionNumber: string; className: string; sessionLabel: string;
  sessionId: string; results: PublishedResult[]; terms: Term[];
  /** Stars, comments and attendance for each term. 'legacy' is an older card that covered the whole session. */
  extrasByTerm: CardExtras;
  /** Positions in class, keyed "<sessionId>_<term>" or "<sessionId>_session". */
  standing?: Record<string, Standing>;
}) {
  const report = useMemo(() => buildReport(results, sessionId), [results, sessionId]);
  const available = useMemo(() => termsWithResults(results, sessionId), [results, sessionId]);
  const defaultView: View = report.complete || available.length === 0 ? 'session' : available[available.length - 1];
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked !== null && (picked === 'session' || available.includes(picked)) ? picked : defaultView;
  const termReport = view === 'session' ? null : buildTermReport(results, sessionId, view);
  const nextStart = view === 'session' ? nextTermStart(terms, sessionId, 3) : nextTermStart(terms, sessionId, view);
  const extras = view === 'session'
    ? extrasByTerm[3] ?? extrasByTerm[2] ?? extrasByTerm[1] ?? extrasByTerm.legacy ?? null
    : extrasByTerm[view] ?? extrasByTerm.legacy ?? null;
  const place = standing?.[`${sessionId}_${view}`] ?? null;
  const attendance: Attendance | null = view === 'session'
    ? sumAttendance(([1, 2, 3] as const).map((n) => extrasByTerm[n]?.attendance ?? null))
    : extrasByTerm[view]?.attendance ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <label className="label" htmlFor="rc-view">Show</label>
          <select id="rc-view" className="field" value={String(view)} onChange={(e) => { const v: View = e.target.value === 'session' ? 'session' : (Number(e.target.value) as TermNo); setPicked(v); }}>
            {available.map((n) => <option key={n} value={n}>{TERM_LABEL[n]}</option>)}
            <option value="session">Whole session</option>
          </select>
        </div>
        <button className="btn-secondary" onClick={() => window.print()}>Print report card</button>
      </div>
      <article id="report-print" className="card mx-auto max-w-3xl space-y-5 bg-white text-ink">
        <header className="report-band -mx-6 -mt-6 rounded-t-[22px]">
          <img src="/Treasure Corner Community Crest.svg" alt="" className="h-16 w-auto rounded-xl bg-white p-1.5" />
          <div className="flex-1">
            <h2 className="font-serif text-2xl font-bold">TREASURE CORNER SCHOOLS</h2>
            <p>Report card · {view === 'session' ? 'Whole session' : TERM_LABEL[view]} · {sessionLabel}</p>
          </div>
        </header>

        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div><dt className="text-inkMuted">Name</dt><dd className="font-semibold">{pupilName}</dd></div>
          <div><dt className="text-inkMuted">Admission no.</dt><dd className="font-semibold">{admissionNumber || '–'}</dd></div>
          <div><dt className="text-inkMuted">Class</dt><dd className="font-semibold">{className || '–'}</dd></div>
          <div><dt className="text-inkMuted">Class teacher</dt><dd className="font-semibold">{extras?.teacherName || '–'}</dd></div>
          {place && <div><dt className="text-inkMuted">Position in class</dt><dd className="font-semibold">{ordinal(place.position)} of {place.outOf}</dd></div>}
          {attendance && <div><dt className="text-inkMuted">Times school opened</dt><dd className="font-semibold tabular-nums">{attendance.opened}</dd></div>}
          {attendance && <div><dt className="text-inkMuted">Times present</dt><dd className="font-semibold tabular-nums">{attendance.present}</dd></div>}
          {attendance && <div><dt className="text-inkMuted">Times absent</dt><dd className="font-semibold tabular-nums">{attendance.opened - attendance.present}</dd></div>}
        </dl>

        {termReport ? <TermTable t={termReport} /> : <SessionTable report={report} />}

        <section>
          <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-inkMuted">Personal development · stars out of 5</h3>
          {extras ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {BEHAVIOUR.map((b) => (
                <li key={b.key} className="flex items-center justify-between text-sm">
                  <span>{b.label}</span>
                  <Stars value={extras.behaviour[b.key]} label={b.label} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-inkMuted">Not entered yet.</p>}
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div><h3 className="text-sm font-semibold">Teacher’s comment</h3><p className="mt-1 min-h-12 border-b border-dashed border-line text-sm">{extras?.teacherComment ?? ''}</p></div>
          <div><h3 className="text-sm font-semibold">Head teacher’s comment</h3><p className="mt-1 min-h-12 border-b border-dashed border-line text-sm">{extras?.headComment ?? ''}</p></div>
        </section>

        <div className="flex justify-end pt-1">
          <div className="school-stamp" role="img" aria-label="Treasure Corner Schools stamp">
            <span>TREASURE CORNER</span>
            <strong>SCHOOLS</strong>
            <small>MODEL FOR EXCELLENCE</small>
          </div>
        </div>

        {nextStart && (
          <p className="rounded-2xl bg-brand-50 p-3 text-sm"><span className="font-semibold">Next term begins:</span> {longDate(nextStart)}</p>
        )}

        <footer className="pt-2 text-xs text-inkMuted">
          {view === 'session' ? 'Final = average of the three terms, shown to 4 decimal places. Grades use the unrounded average. ' : 'Test is out of 40 and exam out of 60, so each total is out of 100. '}
          Grades: Excellent 70–100 · Very Good 60–69 · Good 50–59 · Average 45–49 · Below Average 40–44 · Fair below 40.
        </footer>
      </article>
    </div>
  );
}

function Summary({ total, max, percent, grade }: { total: number; max: number; percent: string; grade: string | null }) {
  return (
    <section className="space-y-1">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line bg-brand-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-inkMuted">Total score</p><p className="mt-1 font-serif text-2xl font-bold text-brand-900 tabular-nums">{total} <span className="text-base font-medium">/ {max}</span></p></div>
        <div className="rounded-2xl border border-line bg-brand-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-inkMuted">Overall percentage</p><p className="mt-1 font-serif text-2xl font-bold text-brand-900 tabular-nums">{percent}</p></div>
        <div className="rounded-2xl border border-line bg-brand-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-inkMuted">Overall grade</p><p className="mt-1 font-serif text-2xl font-bold text-brand-900">{grade}</p></div>
      </div>
    </section>
  );
}

function TermTable({ t }: { t: TermReport }) {
  if (t.rows.length === 0) return <p className="text-sm text-inkMuted">No published results yet for this term.</p>;
  return (
    <>
      {t.percent && <Summary total={t.totalScore} max={t.maxScore} percent={t.percent} grade={t.grade} />}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-brand-50 text-left text-brand-900">
            <tr>
              <th className="px-2 py-2">Subject</th>
              <th className="px-2 py-2 text-center">Test /40</th>
              <th className="px-2 py-2 text-center">Exam /60</th>
              <th className="px-2 py-2 text-center">Total /100</th>
              <th className="px-2 py-2">Grade</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={r.subject} className="border-t border-line">
                <td className="px-2 py-2 font-semibold">{r.subject}</td>
                <td className="px-2 py-2 text-center tabular-nums">{r.test}</td>
                <td className="px-2 py-2 text-center tabular-nums">{r.exam}</td>
                <td className="px-2 py-2 text-center font-bold tabular-nums text-brand-900">{r.total}</td>
                <td className="px-2 py-2">{r.grade}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SessionTable({ report }: { report: Report }) {
  if (report.subjects.length === 0) return <p className="text-sm text-inkMuted">No published results yet for this session.</p>;
  const totalScore = report.subjects.reduce((sum, s) => sum + (s.byTerm[1]?.total ?? 0) + (s.byTerm[2]?.total ?? 0) + (s.byTerm[3]?.total ?? 0), 0);
  const termsDone = Math.max(...report.subjects.map((s) => s.soFar?.terms ?? 0));
  return (
    <>
      {report.complete && report.overall && (
        <Summary total={totalScore} max={report.subjects.length * 300} percent={report.overall} grade={gradeFor(Number.parseFloat(report.overall))} />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-brand-50 text-left text-brand-900">
            <tr>
              <th className="px-2 py-2">Subject</th>
              <th className="px-2 py-2 text-center">1st term /100</th>
              <th className="px-2 py-2 text-center">2nd term /100</th>
              <th className="px-2 py-2 text-center">3rd term /100</th>
              <th className="px-2 py-2 text-center">{report.complete ? 'Final /100' : 'Average so far'}</th>
              <th className="px-2 py-2">Grade</th>
            </tr>
          </thead>
          <tbody>
            {report.subjects.map((s) => (
              <tr key={s.subject} className="border-t border-line">
                <td className="px-2 py-2 font-semibold">{s.subject}</td>
                {([1, 2, 3] as const).map((n) => (
                  <td key={n} className="px-2 py-2 text-center tabular-nums">{s.byTerm[n] ? s.byTerm[n]!.total : '–'}</td>
                ))}
                <td className="px-2 py-2 text-center font-bold tabular-nums text-brand-900">{s.soFar ? s.soFar.display : '–'}</td>
                <td className="px-2 py-2">{s.soFar ? s.soFar.grade : '–'}</td>
              </tr>
            ))}
          </tbody>
          {report.overall && (
            <tfoot>
              <tr className="bg-brand-50 font-semibold">
                <td className="px-2 py-2" colSpan={4}>Overall percentage</td>
                <td className="px-2 py-2 text-center tabular-nums">{report.overall}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {!report.complete && (
        <p className="text-xs text-inkMuted">
          {termsDone < 3 ? 'The final average and overall percentage come after the third term’s results are published.' : 'Some subjects are still missing a term, so there is no final average yet.'}
        </p>
      )}
    </>
  );
}

function sumAttendance(list: (Attendance | null)[]): Attendance | null {
  const have = list.filter((a): a is Attendance => !!a);
  if (!have.length) return null;
  return { opened: have.reduce((x, a) => x + a.opened, 0), present: have.reduce((x, a) => x + a.present, 0) };
}
