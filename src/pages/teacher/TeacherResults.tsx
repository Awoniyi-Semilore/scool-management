import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { Loading, Notice, PageHeader, Empty } from '../../components/ui';
import { createResultSheet, saveResultRows } from '../../services/data';
import { MAX_EXAM, MAX_TEST, gradeFor, markProblem, parseMark, termTotal } from '../../lib/results';
import { termChecklist } from '../../lib/sheetStatus';
import type { ClassRoster, ResultRow, ResultSheet, SchoolClass, Teacher, Term } from '../../types';

type Msg = { kind: 'success' | 'error'; text: string } | null;
type Marks = Record<string, { test: string; exam: string }>;

export default function TeacherResults() {
  const { firebaseUser, profile } = useAuth();
  const [teacher, setTeacher] = useState<Teacher | null | undefined>(undefined);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [roster, setRoster] = useState<ClassRoster | null | undefined>(undefined);
  const [sheets, setSheets] = useState<ResultSheet[] | null>(null);
  const [classId, setClassId] = useState('');
  const [subject, setSubject] = useState('');
  const [marks, setMarks] = useState<Marks>({});
  const [loadedKey, setLoadedKey] = useState('');
  const [saved, setSaved] = useState<Marks>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!firebaseConfigured || !profile?.email || !firebaseUser) return;
    const fail = (e: Error) => setMsg({ kind: 'error', text: e.message });
    const unsubs: Unsubscribe[] = [
      onSnapshot(query(collection(db, 'teachers'), where('email', '==', profile.email.toLowerCase())),
        (s) => setTeacher(s.docs.length ? ({ id: s.docs[0].id, ...s.docs[0].data() } as Teacher) : null), fail),
      onSnapshot(collection(db, 'classes'), (s) => setClasses(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolClass)), fail),
      onSnapshot(query(collection(db, 'terms'), where('active', '==', true)), (s) => setTerms(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Term)), fail),
      onSnapshot(query(collection(db, 'resultSheets'), where('teacherUid', '==', firebaseUser.uid)),
        (s) => setSheets(s.docs.map((d) => d.data() as ResultSheet)), fail),
    ];
    return () => unsubs.forEach((u) => u());
  }, [profile?.email, firebaseUser]);

  const myClasses = useMemo(() => (teacher ? classes.filter((c) => teacher.classIds.includes(c.id)) : []), [teacher, classes]);
  const mySubjects = teacher?.subjects ?? [];
  const term = terms[0] ?? null;

  // Default selections: first class and first subject the teacher has.
  useEffect(() => {
    if (!classId && myClasses.length) setClassId(myClasses[0].id);
    if (!subject && mySubjects.length) setSubject(mySubjects[0]);
  }, [myClasses, mySubjects, classId, subject]);

  // Roster for the chosen class.
  useEffect(() => {
    if (!firebaseConfigured || !classId) return;
    setRoster(undefined);
    return onSnapshot(doc(db, 'classRosters', classId),
      (s) => setRoster(s.exists() ? (s.data() as ClassRoster) : null),
      (e) => setMsg({ kind: 'error', text: e.message }));
  }, [classId]);

  // The latest version of this sheet (class, subject, term).
  const latest = useMemo(() => {
    if (!sheets || !term || !classId || !subject) return null;
    return sheets
      .filter((s) => s.classId === classId && s.subject === subject && s.termId === term.id)
      .sort((a, b) => b.version - a.version)[0] ?? null;
  }, [sheets, classId, subject, term]);

  // Fill the table from the latest version, once per selection.
  const key = `${classId}|${subject}|${term?.id ?? ''}|${latest?.id ?? 'none'}`;
  useEffect(() => {
    if (key === loadedKey || !roster) return;
    const next: Marks = {};
    for (const p of roster.pupils ?? []) {
      const r = latest?.rows.find((x) => x.pupilId === p.id);
      next[p.id] = { test: r?.test == null ? '' : String(r.test), exam: r?.exam == null ? '' : String(r.exam) };
    }
    setMarks(next);
    setSaved(next);
    setLoadedKey(key);
  }, [key, roster, latest, loadedKey]);

  const rows: ResultRow[] = (roster?.pupils ?? []).map((p) => ({
    pupilId: p.id, name: p.name, admissionNumber: p.admissionNumber,
    test: parseMark(marks[p.id]?.test ?? ''), exam: parseMark(marks[p.id]?.exam ?? ''),
  }));
  const problems = rows.map((r) => ({ r, p: markProblem(r.test, r.exam) })).filter((x) => x.p);
  // Rows with nothing typed yet are not mistakes; they are just not done.
  const blank = problems.filter((x) => x.r.test === null && x.r.exam === null);
  const wrong = problems.filter((x) => !(x.r.test === null && x.r.exam === null));
  const dirty = loadedKey === key && JSON.stringify(marks) !== JSON.stringify(saved);
  const checklist = useMemo(() => (term && sheets ? termChecklist(myClasses, mySubjects, sheets, term.id) : []), [term, sheets, myClasses, mySubjects]);
  const hadApproved = !!sheets?.some((s) => s.classId === classId && s.subject === subject && s.termId === term?.id && s.status === 'approved');

  /** Moving to another class or subject drops marks that are not saved, so ask first. */
  function choose(nextClass: string, nextSubject: string) {
    if (nextClass === classId && nextSubject === subject) return;
    if (dirty && !window.confirm('You have marks that are not saved. Leave them and open the other sheet?')) return;
    setMsg(null);
    setClassId(nextClass);
    setSubject(nextSubject);
  }
  const locked = latest?.status === 'pending';
  const approved = latest?.status === 'approved';
  const rejected = latest?.status === 'rejected';

  async function saveDraft(send: boolean) {
    if (!teacher || !term || !roster) return;
    setBusy(true); setMsg(null);
    try {
      if (send && problems.length) throw new Error(problems.length === 1 ? 'One student’s marks are wrong or missing. Fix that row first.' : `${problems.length} students’ marks are wrong or missing. Fix those rows first.`);
      let sheetId = latest && latest.status === 'draft' ? latest.id : null;
      if (!sheetId) {
        if (latest?.status === 'pending') throw new Error('This sheet is waiting for the Head Teacher. You cannot change it now.');
        const cls = classes.find((c) => c.id === classId);
        sheetId = await createResultSheet({
          teacherUid: firebaseUser!.uid, teacherName: teacher.fullName, classId, className: cls?.name ?? '',
          subject, sessionId: term.sessionId, termId: term.id, termName: term.name,
          version: (latest?.version ?? 0) + 1, rows,
        });
      } else {
        await saveResultRows(sheetId, rows, send);
      }
      if (sheetId && !(latest?.status === 'draft')) {
        // a new version was created above with the rows already; send it now if asked
        if (send) await saveResultRows(sheetId, rows, true);
      }
      setSaved(marks);
      setMsg({ kind: 'success', text: send ? 'Sent to the Head Teacher for approval.' : 'Draft saved. Send it for approval when every mark is in.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally { setBusy(false); }
  }

  if (teacher === undefined || sheets === null) return <Loading />;
  if (teacher === null) return <Notice kind="info">No classes are assigned to your account yet. Ask the Head Teacher to assign your classes and subjects.</Notice>;

  return (
    <div className="space-y-5">
      <PageHeader title="Enter results" subtitle="Enter each test mark out of 40 and exam mark out of 60. The portal calculates the total and grade." />
      {msg && <Notice kind={msg.kind === 'error' ? 'error' : 'success'}>{msg.text}</Notice>}
      {!term && <Notice kind="info">There is no current term. Ask the Head Teacher to set the current term before entering results.</Notice>}

      {term && checklist.length > 1 && (
        <details className="card" open={checklist.some((x) => x.todo)}>
          <summary className="cursor-pointer font-semibold">
            This term: {checklist.filter((x) => x.label === 'Approved').length} of {checklist.length} sheets approved
            {checklist.some((x) => x.label === 'Returned to fix') ? `, ${checklist.filter((x) => x.label === 'Returned to fix').length} returned to fix` : ''}
          </summary>
          <p className="mt-2 text-sm text-inkMuted">Tap a sheet to open it. Skip any subject you do not teach in that class.</p>
          <ul className="mt-2 divide-y divide-line">
            {checklist.map((x) => (
              <li key={`${x.classId}|${x.subject}`}>
                <button type="button" onClick={() => choose(x.classId, x.subject)}
                  className={`flex w-full items-center justify-between gap-2 py-2 text-left text-sm ${x.classId === classId && x.subject === subject ? 'font-semibold' : ''}`}>
                  <span>{x.className}, {x.subject}</span>
                  <span className={`tag ${x.tone}`}>{x.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="card grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="tr-class">Class</label>
          <select id="tr-class" className="field" value={classId} onChange={(e) => choose(e.target.value, subject)}>
            {myClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div><label className="label" htmlFor="tr-subject">Subject</label>
          <select id="tr-subject" className="field" value={subject} onChange={(e) => choose(classId, e.target.value)}>
            {mySubjects.map((s) => <option key={s} value={s}>{s}</option>)}
          </select></div>
        <div><label className="label">Term</label><p className="field flex items-center">{term?.name ?? '—'}</p></div>
      </div>

      {myClasses.length === 0 || mySubjects.length === 0 ? (
        <Empty title="No results to enter yet" hint="You need an assigned class and subject. Ask the Head Teacher or send a request from My home." />
      ) : roster === undefined ? <Loading /> : roster === null || rows.length === 0 ? (
        <Empty title="No students in this class yet" hint="Students will appear here after they are added to the class." />
      ) : (
        <>
          {locked && <Notice kind="info">This results sheet is under review. You can edit it after the Head Teacher approves or returns it.</Notice>}
          {approved && <Notice kind="success">Approved results are visible to parents. To change them, submit a correction. Parents will continue to see the approved results until the correction is approved.</Notice>}
          {rejected && <Notice kind="error">The Head Teacher returned this sheet: {latest?.reason}. Update the marks and send it again.</Notice>}
          {latest?.status === 'draft' && hadApproved && <Notice kind="info">This is a correction. Parents see the approved marks until you send it and the Head Teacher approves it.</Notice>}

          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-brand-50 text-left">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Admission no.</th>
                  <th className="px-3 py-2">Test /40</th>
                  <th className="px-3 py-2">Exam /60</th>
                  <th className="px-3 py-2">Total /100</th>
                  <th className="px-3 py-2">Grade</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = markProblem(r.test, r.exam);
                  const total = r.test !== null && r.exam !== null && !p ? termTotal(r.test, r.exam) : null;
                  return (
                    <tr key={r.pupilId} className="border-t border-line">
                      <td className="px-3 py-2 font-medium">{r.name}</td>
                      <td className="px-3 py-2 text-inkMuted">{r.admissionNumber}</td>
                      <td className="px-3 py-2">
                        <input aria-label={`Test for ${r.name}, out of ${MAX_TEST}`} inputMode="numeric" disabled={locked}
                          className={`field w-24 text-right ${marks[r.pupilId]?.test && r.test !== null && (r.test < 0 || r.test > MAX_TEST) ? 'border-red-500' : ''}`}
                          value={marks[r.pupilId]?.test ?? ''}
                          onChange={(e) => setMarks({ ...marks, [r.pupilId]: { test: e.target.value, exam: marks[r.pupilId]?.exam ?? '' } })} />
                      </td>
                      <td className="px-3 py-2">
                        <input aria-label={`Exam for ${r.name}, out of ${MAX_EXAM}`} inputMode="numeric" disabled={locked}
                          className={`field w-24 text-right ${marks[r.pupilId]?.exam && r.exam !== null && (r.exam < 0 || r.exam > MAX_EXAM) ? 'border-red-500' : ''}`}
                          value={marks[r.pupilId]?.exam ?? ''}
                          onChange={(e) => setMarks({ ...marks, [r.pupilId]: { test: marks[r.pupilId]?.test ?? '', exam: e.target.value } })} />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{total ?? '–'}</td>
                      <td className="px-3 py-2">{total !== null ? gradeFor(total) : <span className="text-inkMuted">{p && (r.test !== null || r.exam !== null) ? 'Check this row' : '–'}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {wrong.length > 0 && !locked && (
            <Notice kind="error">{wrong.length === 1 ? '1 row needs' : `${wrong.length} rows need`} attention: {wrong.slice(0, 3).map((x) => `${x.r.name}: ${x.p}`).join(' ')}</Notice>
          )}
          {blank.length > 0 && wrong.length === 0 && !locked && !approved && (
            <p className="text-sm text-inkMuted">{blank.length === 1 ? '1 student has' : `${blank.length} students have`} no marks yet. You can save a draft now and send the sheet when every mark is in.</p>
          )}

          {!locked && (
            <div className="flex flex-wrap gap-2">
              {approved ? (
                <button className="btn-primary" disabled={busy || !term} onClick={() => saveDraft(false)}>Make a correction</button>
              ) : (
                <>
                  <button className="btn-secondary" disabled={busy || !term} onClick={() => saveDraft(false)}>Save draft</button>
                  <button className="btn-primary" disabled={busy || !term || problems.length > 0} onClick={() => saveDraft(true)}>
                    {busy ? 'Sending…' : rejected ? 'Correct and send again' : 'Send for approval'}
                  </button>
                </>
              )}
            </div>
          )}
          {dirty && !locked && <p className="text-sm text-inkMuted">You have changes that are not saved yet.</p>}
          <p className="sr-only" aria-live="polite">{loadedKey === key ? 'Marks loaded.' : ''}</p>
        </>
      )}
    </div>
  );
}
