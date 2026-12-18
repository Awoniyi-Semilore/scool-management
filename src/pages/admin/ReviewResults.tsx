import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { Loading, Notice, PageHeader, Empty } from '../../components/ui';
import { decideResultSheet } from '../../services/data';
import { gradeFor, markProblem, termTotal } from '../../lib/results';
import type { ResultSheet, SchoolClass } from '../../types';

type Msg = { kind: 'success' | 'error'; text: string } | null;

export default function ReviewResults() {
  const [sheets, setSheets] = useState<ResultSheet[] | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [open, setOpen] = useState<ResultSheet | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  // For a correction: the marks parents see now, so the changes stand out.
  const [before, setBefore] = useState<ResultSheet | null>(null);

  useEffect(() => {
    setBefore(null);
    if (!firebaseConfigured || !open || open.version < 2) return;
    let live = true;
    getDocs(query(collection(db, 'resultSheets'), where('classId', '==', open.classId), where('subject', '==', open.subject),
      where('termId', '==', open.termId), where('status', '==', 'approved')))
      .then((s) => {
        const prev = s.docs.map((d) => d.data() as ResultSheet).filter((x) => x.version < open.version).sort((a, b) => b.version - a.version)[0];
        if (live) setBefore(prev ?? null);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [open]);

  useEffect(() => {
    if (!firebaseConfigured) return;
    const fail = (e: Error) => setMsg({ kind: 'error', text: e.message });
    const unsubs: Unsubscribe[] = [
      onSnapshot(query(collection(db, 'resultSheets'), where('status', '==', 'pending')),
        (s) => setSheets(s.docs.map((d) => d.data() as ResultSheet).sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0))), fail),
      onSnapshot(collection(db, 'classes'), (s) => setClasses(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolClass)), fail),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const shown = useMemo(() => (sheets ?? []).filter((s) => filter === 'all' || s.classId === filter), [sheets, filter]);

  async function decide(approve: boolean) {
    if (!open) return;
    setBusy(true); setMsg(null);
    try {
      await decideResultSheet(open, approve, reason);
      setMsg({ kind: 'success', text: approve ? 'Approved. Parents can now see these results.' : 'Sent back to the teacher with your reason.' });
      setOpen(null); setReason('');
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally { setBusy(false); }
  }

  if (sheets === null) return <Loading />;

  return (
    <div className="space-y-5">
      <PageHeader title="Approve results" subtitle="Open a results sheet to check the marks. Approve it or return it to the teacher with a reason." />
      {msg && <Notice kind={msg.kind === 'error' ? 'error' : 'success'}>{msg.text}</Notice>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by class">
        <button className={filter === 'all' ? 'btn-primary' : 'btn-secondary'} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All classes</button>
        {classes.filter((c) => (sheets ?? []).some((s) => s.classId === c.id)).map((c) => (
          <button key={c.id} className={filter === c.id ? 'btn-primary' : 'btn-secondary'} aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>{c.name}</button>
        ))}
      </div>

      {shown.length === 0 ? (
        <Empty title="No results to review" hint="Results submitted by teachers will appear here." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((s) => {
            const bad = s.rows.filter((r) => markProblem(r.test, r.exam)).length;
            return (
              <button key={s.id} className="card text-left hover:border-brand-600" onClick={() => { setOpen(s); setReason(''); }}>
                <p className="text-sm text-inkMuted">{s.className}</p>
                <p className="text-lg font-semibold">{s.subject}</p>
                <p className="text-sm text-inkMuted">Sent by {s.teacherName} · {s.rows.length} students{s.version > 1 ? ' · correction' : ''}</p>
                <p className={`mt-2 text-sm font-medium ${bad ? 'text-red-700' : 'text-ocean-700'}`}>{bad ? `${bad} ${bad === 1 ? 'row needs' : 'rows need'} attention` : 'All marks are within the allowed ranges'}</p>
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Review sheet">
          <div className="card max-h-[90vh] w-full max-w-3xl overflow-auto">
            <h2 className="text-lg font-semibold">{open.className} · {open.subject}</h2>
            <p className="mb-3 text-sm text-inkMuted">{open.termName} · sent by {open.teacherName}</p>
            {before && <div className="mb-3"><Notice kind="info">This is a correction. Changed marks are highlighted, with the marks parents see now in brackets. Parents keep seeing the old marks until you approve.</Notice></div>}
            <table className="w-full text-sm">
              <thead className="bg-brand-50 text-left"><tr><th className="px-2 py-2">Student</th><th className="px-2 py-2">Test /40</th><th className="px-2 py-2">Exam /60</th><th className="px-2 py-2">Total</th><th className="px-2 py-2">Grade</th></tr></thead>
              <tbody>
                {open.rows.map((r) => {
                  const p = markProblem(r.test, r.exam);
                  const total = r.test !== null && r.exam !== null && !p ? termTotal(r.test, r.exam) : null;
                  const old = before?.rows.find((x) => x.pupilId === r.pupilId);
                  const changed = (k: 'test' | 'exam') => before !== null && (old?.[k] ?? null) !== r[k];
                  const cell = (k: 'test' | 'exam') => (
                    <td className={`px-2 py-2 ${changed(k) ? 'bg-amber-100 font-semibold' : ''}`}>
                      {r[k] ?? '–'}{changed(k) && <span className="ml-1 font-normal text-inkMuted">({old?.[k] ?? '–'})</span>}
                    </td>
                  );
                  return (
                    <tr key={r.pupilId} className={`border-t border-line ${p ? 'bg-red-50' : ''}`}>
                      <td className="px-2 py-2">{r.name}</td>
                      {cell('test')}
                      {cell('exam')}
                      <td className="px-2 py-2 font-semibold">{total ?? '–'}</td>
                      <td className="px-2 py-2">{total !== null ? gradeFor(total) : <span className="text-red-700">{p}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-4">
              <label className="label" htmlFor="rv-reason">Reason, if you return it to the teacher</label>
              <input id="rv-reason" className="field" placeholder="e.g. Check the test mark for this student" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className="btn-secondary" onClick={() => setOpen(null)} disabled={busy}>Close</button>
              <button className="btn-secondary" onClick={() => decide(false)} disabled={busy}>Return to teacher</button>
              <button className="btn-primary" onClick={() => decide(true)} disabled={busy || open.rows.some((r) => markProblem(r.test, r.exam))}
                title={open.rows.some((r) => markProblem(r.test, r.exam)) ? 'Some marks are wrong or missing, so this sheet can only be returned' : undefined}>{busy ? 'Saving…' : 'Approve'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
