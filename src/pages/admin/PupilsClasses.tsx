import { useEffect, useState, type FormEvent } from 'react';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { PageHeader, Loading, Notice, Empty, StatusBadge } from '../../components/ui';
import { addCharge, applyClassFees, createPupil, createTeacher, saveClass, decideLinkRequest, revokeLink } from '../../services/data';
import { LEVELS, className } from '../../lib/schoolLevels';
import { OUTSTANDING_FEE } from '../../lib/feeNames';
import { formatNaira, parseNairaToKobo } from '../../lib/money';
import { planPupilImport, type ImportPlan } from '../../lib/csvImport';
import { accountIsLive, type LinkRequest, type ParentPupilLink, type Pupil, type SchoolClass, type Term, type UserProfile } from '../../types';
import { createStudentAccount, demoAccount, demoPay, finishPaystackSetup, type SetupResult } from '../../services/paystack';
import { SCHOOL } from '../../lib/schoolInfo';

/** Gives a new student their own account number straight away. Before Paystack is set up this fails quietly. */
async function accountForNewStudent(pupilId: string): Promise<string> {
  try {
    const a = await createStudentAccount({ pupilId, phone: SCHOOL.phones[0] });
    return ` Account number ${a.accountNumber} (${a.bankName}).`;
  } catch {
    return '';
  }
}

export default function PupilsClasses({ mode }: { mode: 'pupils' | 'classes' }) {
  const [pupils, setPupils] = useState<Pupil[] | null>(null);
  const [classes, setClasses] = useState<SchoolClass[] | null>(null);
  const [links, setLinks] = useState<ParentPupilLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [accountPhone, setAccountPhone] = useState<string>(SCHOOL.phones[0]);
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [liveKey, setLiveKey] = useState(false);
  const [parents, setParents] = useState<Map<string, UserProfile>>(new Map());
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!firebaseConfigured) return;
    const fail = (e: Error) => setError(e.message);
    const unsubs: Unsubscribe[] = [
      onSnapshot(collection(db, 'pupils'), (s) => setPupils(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Pupil)), fail),
      onSnapshot(collection(db, 'classes'), (s) => setClasses(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolClass)), fail),
      onSnapshot(collection(db, 'parentLinks'), (s) => setLinks(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ParentPupilLink)), fail),
      onSnapshot(collection(db, 'terms'), (s) => setTerms(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Term))),
      onSnapshot(query(collection(db, 'users'), where('role', '==', 'parent')),
        (s) => setParents(new Map(s.docs.map((d) => [d.id, { uid: d.id, ...d.data() } as UserProfile]))), () => setParents(new Map())),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  if (!firebaseConfigured) return <Notice kind="error">The portal is not ready yet. Contact the school administrator for help.</Notice>;
  if (error) return <Notice kind="error">{error}</Notice>;

  const className = (id: string) => classes?.find((c) => c.id === id)?.name ?? 'No class';

  return (
    <>
      <PageHeader title={mode === 'pupils' ? 'Students' : 'Classes'} subtitle={mode === 'pupils' ? 'Add students individually or import them from a CSV file. Admission numbers are optional.' : 'Create classes by level, with an optional arm such as Gold or Science. Manage teachers on the Teachers page.'} />
      {message && <div className="mb-4"><Notice kind={message.kind}>{message.text}</Notice></div>}

      {mode === 'classes' && <div className="grid gap-5 lg:grid-cols-2"><ClassForm onMessage={setMessage} /></div>}

      {mode === 'pupils' && pupils !== null && (
        <details className="group" open={pupils.length === 0}>
          <summary className="btn-secondary cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Add or import students</span><span className="hidden group-open:inline">Hide the add and import forms</span>
          </summary>
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            <PupilForm classes={classes ?? []} activeTerm={terms.find((t) => t.active) ?? null} onMessage={setMessage} />
            <ImportPanel classes={classes ?? []} existing={new Set((pupils ?? []).map((p) => p.admissionNumber).filter(Boolean))} onMessage={setMessage} />
          </div>
        </details>
      )}

      {mode === 'pupils' && (
      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Students{pupils && pupils.length > 0 ? ` (${pupils.length})` : ''}</h2>
          {pupils && pupils.length > 5 && (
            <div className="w-full sm:w-72">
              <label className="sr-only" htmlFor="student-search">Search students</label>
              <input id="student-search" type="search" className="field" placeholder="Search by name, class or parent" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          )}
        </div>
        {pupils === null ? <Loading /> : pupils.length === 0 ? (
          <Empty title="No students yet" hint="Add a student above, import a list, or approve a parent’s request to link a child." />
        ) : (
          <div className="table-wrap">
            <table className="table w-full">
              <thead><tr><th>Name</th><th>Admission no.</th><th>Class</th><th>Account number</th><th>Linked parents</th></tr></thead>
              <tbody>
                {[...pupils].sort((a, b) => a.lastName.localeCompare(b.lastName)).map((p) => {
                  const pl = (links ?? []).filter((l) => l.pupilId === p.id && l.status === 'approved');
                  const q = search.trim().toLowerCase();
                  if (q) {
                    const hay = [p.firstName, p.lastName, p.admissionNumber, className(p.classId),
                      ...pl.flatMap((l) => [parents.get(l.parentUid)?.displayName ?? '', parents.get(l.parentUid)?.email ?? ''])].join(' ').toLowerCase();
                    if (!hay.includes(q)) return null;
                  }
                  return (
                    <tr key={p.id}>
                      <td>{p.lastName} {p.firstName}</td>
                      <td>{p.admissionNumber}</td>
                      <td>{className(p.classId)}</td>
                      <td>
                        {p.paystackAccount && (accountIsLive(p.paystackAccount) || !liveKey) ? (
                          <span className="whitespace-nowrap"><span className="font-mono">{p.paystackAccount.accountNumber}</span> <span className="text-xs text-inkMuted">{p.paystackAccount.bankName}{accountIsLive(p.paystackAccount) ? '' : ' (test)'}</span></span>
                        ) : (
                          <button className="btn-secondary px-3 py-1" disabled={creatingFor === p.id} onClick={async () => {
                            setCreatingFor(p.id);
                            try {
                              const a = await createStudentAccount({ pupilId: p.id, phone: accountPhone });
                              setMessage({ kind: 'success', text: `${p.firstName} ${p.lastName} now has account ${a.accountNumber} at ${a.bankName}.` });
                            } catch (e) { setMessage({ kind: 'error', text: (e as Error).message }); }
                            finally { setCreatingFor(null); }
                          }}>{creatingFor === p.id ? 'Creating…' : 'Create'}</button>
                        )}
                      </td>
                      <td className="min-w-[14rem]">
                        {pl.length === 0 ? <span className="text-inkMuted">No parent linked</span> : (
                          <ul className="space-y-2">
                            {pl.map((l) => {
                              const who = parents.get(l.parentUid);
                              const name = who?.displayName?.trim() || 'Parent';
                              return (
                                <li key={l.id} className="flex items-start justify-between gap-3">
                                  <span className="min-w-0">
                                    <span className="block font-medium">{name}</span>
                                    <span className="block break-all text-xs text-inkMuted">{who?.email ?? 'Email not available'}</span>
                                  </span>
                                  <button className="shrink-0 text-xs font-semibold text-red-700 underline dark:text-red-300" onClick={async () => {
                                    if (!window.confirm(`Remove ${name}'s access to ${p.firstName} ${p.lastName}? They will no longer see this student's fees or report cards.`)) return;
                                    try { await revokeLink(l.id); setMessage({ kind: 'success', text: `${name} no longer has access to ${p.firstName}.` }); }
                                    catch (e) { setMessage({ kind: 'error', text: (e as Error).message }); }
                                  }}>Remove</button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
      {mode === 'pupils' && pupils && pupils.length > 0 && (
        <StudentAccountsPanel pupils={pupils} className={className} phone={accountPhone} setPhone={setAccountPhone} onMessage={setMessage} onLiveKey={setLiveKey} />
      )}
      {mode === 'classes' && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Classes</h2>
          {classes === null ? <Loading /> : classes.length === 0 ? (
            <Empty title="No classes yet" hint="Create your first class using the form below." />
          ) : (
            <div className="overflow-x-auto">
              <table className="table w-full">
                <thead><tr><th>Class</th><th>Students</th></tr></thead>
                <tbody>
                  {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
                    <tr key={c.id}><td className="font-medium">{c.name}</td><td>{(pupils ?? []).filter((p) => p.classId === c.id).length}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}

function ClassForm({ onMessage }: { onMessage: (m: { kind: 'success' | 'error'; text: string } | null) => void }) {
  const [level, setLevel] = useState<string>(LEVELS[3]);
  const [arm, setArm] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [workType, setWorkType] = useState<'full' | 'part'>('full');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const name = className(level, arm);
    try {
      const id = await saveClass(name, undefined, { level, colour: arm.trim() });
      if (teacherName.trim()) {
        await createTeacher({ fullName: teacherName, email: teacherEmail, workType, classIds: [id], subjects: [] });
      }
      setTeacherName(''); setTeacherEmail(''); setArm('');
      onMessage({ kind: 'success', text: `Class ${name} added.` + (teacherName.trim() ? ' Its teacher was added too.' : '') });
    } catch (err) {
      onMessage({ kind: 'error', text: (err as Error).message });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Add a class</h2>
        <p className="text-sm text-inkMuted">Choose the level. The arm is optional: leave it empty for a class with no arm (for example JSS 2). Add an arm such as Science, Commercial, A or Gold when the school splits a level.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="cls-level">Level</label>
          <select id="cls-level" className="field" value={level} onChange={(e) => setLevel(e.target.value)}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select></div>
        <div><label className="label" htmlFor="cls-arm">Arm (optional)</label>
          <input id="cls-arm" className="field" placeholder="e.g. Science, Commercial, A" value={arm} onChange={(e) => setArm(e.target.value)} /></div>
      </div>
      <p className="text-sm font-medium">This class will be called: <span className="text-brand-900">{className(level, arm)}</span></p>

      <details className="rounded-xl border border-line p-3">
        <summary className="cursor-pointer font-medium">Add the class teacher now (optional)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="ct-name">Teacher’s full name</label>
            <input id="ct-name" className="field" value={teacherName} onChange={(e) => setTeacherName(e.target.value)} /></div>
          <div><label className="label" htmlFor="ct-email">Teacher’s email (for sign-in)</label>
            <input id="ct-email" type="email" className="field" value={teacherEmail} onChange={(e) => setTeacherEmail(e.target.value)} /></div>
          <div><label className="label" htmlFor="ct-work">Work type</label>
            <select id="ct-work" className="field" value={workType} onChange={(e) => setWorkType(e.target.value as 'full' | 'part')}>
              <option value="full">Full time</option><option value="part">Part time</option>
            </select></div>
        </div>
        <p className="mt-2 text-xs text-inkMuted">Add subjects and more classes later in Teachers.</p>
      </details>

      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Add class'}</button>
    </form>
  );
}

function PupilForm({ classes, activeTerm, onMessage }: { classes: SchoolClass[]; activeTerm: Term | null; onMessage: (m: { kind: 'success' | 'error'; text: string } | null) => void }) {
  const [form, setForm] = useState({ admissionNumber: '', firstName: '', lastName: '', classId: '' });
  const [outstandingText, setOutstandingText] = useState('');
  const [outstandingNote, setOutstandingNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const outstanding = outstandingText.trim() ? parseNairaToKobo(outstandingText) : 0;
      if (outstanding === null || outstanding < 0) throw new Error('Outstanding fee must be a valid amount in naira, e.g. 5,000.');
      if (outstanding > 0 && !activeTerm) throw new Error('Choose the current term in Settings first, then add the outstanding fee.');
      const pupilId = await createPupil(form);
      if (activeTerm) await applyClassFees(pupilId, form.classId, activeTerm.sessionId, activeTerm.id);
      if (outstanding > 0 && activeTerm) {
        await addCharge({
          pupilId, sessionId: activeTerm.sessionId, termId: activeTerm.id, category: OUTSTANDING_FEE,
          kind: 'opening_balance', amount: outstanding,
          description: outstandingNote.trim() ? `Outstanding fee: ${outstandingNote.trim()}` : 'Outstanding fee from earlier terms',
          reason: outstandingNote.trim() || null,
        });
      }
      const account = await accountForNewStudent(pupilId);
      setForm({ admissionNumber: '', firstName: '', lastName: '', classId: '' });
      setOutstandingText(''); setOutstandingNote('');
      onMessage({ kind: 'success', text: (outstanding > 0 ? 'Student added with outstanding fee.' : 'Student added.') + account });
    } catch (err) {
      onMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card space-y-3" onSubmit={submit}>
      <h2 className="font-semibold">Add a student</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="adm">Admission number</label><input id="adm" className="field" value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} /></div>
        <div><label className="label" htmlFor="pcls">Class</label>
          <select id="pcls" className="field" value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })}>
            <option value="">Choose a class</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div><label className="label" htmlFor="fn">First name</label><input id="fn" className="field" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
        <div><label className="label" htmlFor="ln">Last name</label><input id="ln" className="field" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="outst">Outstanding fee from earlier terms (₦, optional)</label><input id="outst" inputMode="decimal" className="field" placeholder="e.g. 5,000" value={outstandingText} onChange={(e) => setOutstandingText(e.target.value)} /></div>
        <div><label className="label" htmlFor="outstNote">Reason for the outstanding fee (optional)</label><input id="outstNote" className="field" placeholder="e.g. unpaid tuition from last term" value={outstandingNote} onChange={(e) => setOutstandingNote(e.target.value)} /></div>
      </div>
      {activeTerm ? <p className="text-xs text-inkMuted">Outstanding fee is recorded against the current term: {activeTerm.name}.</p> : <p className="text-xs text-inkMuted">No current term yet. Choose one in Settings before adding an outstanding fee.</p>}
      <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add student'}</button>
    </form>
  );
}

export function RequestCard({ req, pupils, classes, className, onMessage }: {
  req: LinkRequest; pupils: Pupil[]; classes: SchoolClass[]; className: (id: string) => string;
  onMessage: (m: { kind: 'success' | 'error'; text: string } | null) => void;
}) {
  const [mode, setMode] = useState<'existing' | 'new' | 'reject'>('existing');
  const [pupilId, setPupilId] = useState('');
  const [newClassId, setNewClassId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const matches = pupils.filter((p) => p.admissionNumber === req.admissionNumber.trim().toUpperCase() || (p.lastName.toLowerCase() === req.pupilLastName.toLowerCase() && p.firstName.toLowerCase() === req.pupilFirstName.toLowerCase()));

  async function approveExisting() {
    if (!pupilId) return onMessage({ kind: 'error', text: 'Choose the student to link.' });
    if (!window.confirm('Link this parent to the selected student?')) return;
    setBusy(true);
    try { await decideLinkRequest(req, 'approved', { pupilId }); onMessage({ kind: 'success', text: 'Parent linked to student.' }); }
    catch (e) { onMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  async function createAndLink() {
    setBusy(true);
    try {
      if (!newClassId) throw new Error('Choose the class for this new student.');
      const newId = await createPupil({ admissionNumber: req.admissionNumber, firstName: req.pupilFirstName, lastName: req.pupilLastName, classId: newClassId });
      await decideLinkRequest(req, 'approved', { pupilId: newId });
      const account = await accountForNewStudent(newId);
      onMessage({ kind: 'success', text: 'New student created and linked.' + account });
    } catch (e) { onMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  async function reject() {
    setBusy(true);
    try { await decideLinkRequest(req, 'rejected', { rejectionReason: reason }); onMessage({ kind: 'success', text: 'Request rejected.' }); }
    catch (e) { onMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{req.pupilFirstName} {req.pupilLastName} · {req.admissionNumber || 'no admission no.'}</p>
          <p className="text-sm text-inkMuted">From {req.parentEmail} · {req.classHint || 'class not given'}</p>
        </div>
        <StatusBadge status={req.status} />
      </div>
      {matches.length > 0 && (
        <div className="mt-3"><Notice kind="info">We found a student with similar details: {matches.map((m) => `${m.firstName} ${m.lastName}${m.admissionNumber ? ` (${m.admissionNumber})` : ''}`).join('; ')}. Check that this is not the same child before continuing.</Notice></div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={mode === 'existing' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode('existing')}>Link existing student</button>
        <button className={mode === 'new' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode('new')}>Create new student</button>
        <button className={mode === 'reject' ? 'btn-danger' : 'btn-secondary'} onClick={() => setMode('reject')}>Reject</button>
      </div>
      <div className="mt-3">
        {mode === 'existing' && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <label className="label" htmlFor={`pick-${req.id}`}>Student</label>
              <select id={`pick-${req.id}`} className="field" value={pupilId} onChange={(e) => setPupilId(e.target.value)}>
                <option value="">Choose a student</option>
                {pupils.map((p) => <option key={p.id} value={p.id}>{p.lastName} {p.firstName} · {p.admissionNumber} · {className(p.classId)}</option>)}
              </select>
            </div>
            <button className="btn-primary" disabled={busy} onClick={approveExisting}>Link to this student</button>
          </div>
        )}
        {mode === 'new' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[200px]">
              <label className="label" htmlFor={`nc-${req.id}`}>Class</label>
              <select id={`nc-${req.id}`} className="field" value={newClassId} onChange={(e) => setNewClassId(e.target.value)}>
                <option value="">Choose a class</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <p className="text-sm text-inkMuted">This adds the student to the selected class and links them to the parent who made this request.</p>
            <button className="btn-primary" disabled={busy} onClick={createAndLink}>Create and link</button>
          </div>
        )}
        {mode === 'reject' && (
          <div className="space-y-2">
            <label className="label" htmlFor={`rr-${req.id}`}>Reason for declining (the parent will see this)</label>
            <textarea id={`rr-${req.id}`} className="field" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="btn-danger" disabled={busy || !reason.trim()} onClick={reject}>Reject request</button>
          </div>
        )}
      </div>
    </div>
  );
}


function ImportPanel({ classes, existing, onMessage }: {
  classes: SchoolClass[]; existing: Set<string>;
  onMessage: (m: { kind: 'success' | 'error'; text: string } | null) => void;
}) {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setPlan(planPupilImport(text, classes, existing));
  }

  async function importValid() {
    if (!plan || plan.validRows.length === 0) return;
    if (!window.confirm(`Import ${plan.validRows.length} student(s)? Rows with errors will be skipped.`)) return;
    setBusy(true);
    let ok = 0; const failed: string[] = [];
    for (const [i, r] of plan.validRows.entries()) {
      try {
        await createPupil({ admissionNumber: r.admissionNumber, firstName: r.firstName, lastName: r.lastName, classId: r.classId! });
        ok++;
      } catch (e) {
        failed.push(`Row ${r.line}: ${(e as Error).message}`);
      }
      setProgress(i + 1);
    }
    setBusy(false);
    setPlan(null);
    onMessage(failed.length
      ? { kind: 'error', text: `Imported ${ok}. ${failed.length} failed: ${failed.slice(0, 3).join(' ')}` }
      : { kind: 'success', text: `Imported ${ok} student(s).` });
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Import students from a CSV file</h2>
      <p className="text-sm text-inkMuted">
        Download the <a className="underline" href="/sample-pupils.csv" download>sample CSV file</a> and use it as a template. Include these columns: admission_number, first_name, last_name and class. Create the classes before importing students.
      </p>
      <div>
        <label className="label" htmlFor="csv-file">Choose a CSV file</label>
        <input id="csv-file" type="file" accept=".csv,text/csv" className="field" disabled={busy}
          onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {plan?.fatalError && <Notice kind="error">{plan.fatalError}</Notice>}
      {plan && !plan.fatalError && (
        <div className="space-y-3">
          <p className="text-sm">
            <strong>{fileName}</strong>: {plan.validRows.length} ready, {plan.rows.length - plan.validRows.length} with errors.
          </p>
          <div className="table-wrap">
            <table className="table w-full">
              <thead><tr><th>Row</th><th>Admission no.</th><th>Name</th><th>Class</th><th>Status</th></tr></thead>
              <tbody>
                {plan.rows.map((r) => (
                  <tr key={r.line}>
                    <td>{r.line}</td><td>{r.admissionNumber}</td><td>{r.lastName} {r.firstName}</td><td>{r.className}</td>
                    <td>{r.errors.length === 0 ? <span className="text-brand-900">Ready</span> : <span>Error: {r.errors.join(' ')}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" type="button" disabled={busy || plan.validRows.length === 0} onClick={importValid}>
              {busy ? `Importing… ${progress}/${plan.validRows.length}` : `Import ${plan.validRows.length} ready row(s)`}
            </button>
            <button className="btn-secondary" type="button" disabled={busy} onClick={() => setPlan(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Paystack account numbers. Each student gets their own number; money paid into it is
 * recorded against that student's oldest fees and receipted with no one confirming it.
 */
function StudentAccountsPanel({ pupils, className, phone, setPhone, onMessage, onLiveKey }: {
  pupils: Pupil[];
  className: (classId: string) => string;
  phone: string;
  setPhone: (v: string) => void;
  onMessage: (m: { kind: 'success' | 'error'; text: string }) => void;
  onLiveKey: (live: boolean) => void;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [setup, setSetup] = useState<SetupResult | null>(null);
  // Once the key is live, test numbers count as missing, so Create for all replaces them with real ones.
  const without = pupils.filter((p) => !p.paystackAccount || (setup?.mode === 'live' && !accountIsLive(p.paystackAccount)));
  useEffect(() => { onLiveKey(setup?.mode === 'live'); }, [setup?.mode]);

  async function checkSetup() {
    setChecking(true);
    try { setSetup(await finishPaystackSetup()); }
    catch (e) { onMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setChecking(false); }
  }

  /** A list the school can print or send to parents: each student's own account number. */
  function downloadList() {
    const rows = pupils.filter((p) => p.paystackAccount)
      .sort((a, b) => className(a.classId).localeCompare(className(b.classId)) || a.lastName.localeCompare(b.lastName))
      .map((p) => [`${p.firstName} ${p.lastName}`, p.admissionNumber ?? '', className(p.classId), p.paystackAccount!.accountNumber, p.paystackAccount!.bankName, p.paystackAccount!.accountName]);
    const csv = [['Student', 'Admission no.', 'Class', 'Account number', 'Bank', 'Account name'], ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'student-account-numbers.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  async function createAll() {
    if (!window.confirm(`Create account numbers for ${without.length} student${without.length === 1 ? '' : 's'}? Paystack allows 1,000 accounts unless the school asks for more.`)) return;
    const failed: string[] = [];
    setProgress({ done: 0, total: without.length });
    for (const [i, p] of without.entries()) {
      try { await createStudentAccount({ pupilId: p.id, phone }); }
      catch (e) { failed.push(`${p.firstName} ${p.lastName}: ${(e as Error).message}`); }
      setProgress({ done: i + 1, total: without.length });
    }
    setProgress(null);
    onMessage(failed.length === 0
      ? { kind: 'success', text: setup?.mode === 'live' ? 'Every student now has a live account number.' : 'Every student now has an account number.' }
      : { kind: 'error', text: `${failed.length} could not be created. ${failed.slice(0, 3).join(' ')}` });
  }

  return (
    <section className="card mt-5">
      <h2 className="text-lg font-semibold">Student account numbers</h2>
      <p className="mt-1 text-sm text-inkMuted">
        Each student can have their own bank account number from Paystack. When a parent pays into it, the payment is
        recorded against that student’s fees and the receipt is issued straight away. {pupils.length - without.length} of {pupils.length} students have one.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="acct-phone">Phone number Paystack keeps for the students</label>
          <input id="acct-phone" className="field" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <button className="btn-secondary" disabled={checking} onClick={checkSetup}>
          {checking ? 'Checking…' : 'Check setup'}
        </button>
        {pupils.length > without.length && (
          <button className="btn-secondary" onClick={downloadList}>Download the list</button>
        )}
        {without.length > 0 && (
          <button className="btn-primary" disabled={progress !== null} onClick={createAll}>
            {progress ? `Creating ${progress.done} of ${progress.total}…` : setup?.mode === 'live' ? `Create live numbers for ${without.length}` : `Create for all ${without.length} without one`}
          </button>
        )}
      </div>
      {setup && (
        <div className="mt-3 rounded-lg border border-line p-3 text-sm">
          <p className="font-medium">{setup.mode === 'live' ? 'Live mode: real money' : setup.mode === 'test' ? 'Test mode: no real money moves' : 'The Paystack key does not look like a secret key'}</p>
          <p className={setup.paystack.ok ? 'text-green-700' : 'text-red-700'}>{setup.paystack.ok ? '✓' : '✗'} {setup.paystack.message}</p>
          <p className={setup.rules.ok ? 'text-green-700' : 'text-red-700'}>{setup.rules.ok ? '✓' : '✗'} {setup.rules.message}</p>
          <p className="mt-1 break-all text-inkMuted">Webhook URL for Paystack: {setup.webhookUrl}</p>
        </div>
      )}
      {setup?.mode === 'test' && <DemoPanel pupils={pupils} onMessage={onMessage} />}
      <p className="mt-2 text-xs text-inkMuted">Download the list to print or send each family their child’s account number. The school’s number is used unless you change it. Paystack needs a phone number for each account; it does not have to be the student’s own.</p>
    </section>
  );
}

/**
 * Demo mode, shown only while the Paystack test key is in Vercel. Paystack may not switch on account numbers until
 * the business is approved, so this gives a student a pretend number and records a pretend transfer the same way a
 * real one is recorded, receipt and all. Pretend payments are named "Demo payment, not real money" on the receipt.
 */
function DemoPanel({ pupils, onMessage }: { pupils: Pupil[]; onMessage: (m: { kind: 'success' | 'error'; text: string }) => void }) {
  const [pupilId, setPupilId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const pupil = pupils.find((p) => p.id === pupilId) ?? null;
  const sorted = [...pupils].sort((a, b) => a.lastName.localeCompare(b.lastName));

  async function run(step: () => Promise<string>) {
    setBusy(true);
    try { onMessage({ kind: 'success', text: await step() }); }
    catch (e) { onMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }
  const giveNumber = () => run(async () => {
    const a = await demoAccount(pupilId);
    return `${pupil?.firstName} now has the demo number ${a.accountNumber}. Parents linked to ${pupil?.firstName} see it on their Fees page, marked as a test number.`;
  });
  const pay = () => run(async () => {
    const kobo = parseNairaToKobo(amount);
    if (!kobo) throw new Error('Enter the amount in naira, for example 25000.');
    const r = await demoPay(pupilId, kobo);
    setAmount('');
    return `${formatNaira(kobo)} recorded for ${pupil?.firstName} with receipt ${r.receiptNumber}. It shows in Review payments and under the parent’s Receipts.`;
  });

  return (
    <div className="mt-4 rounded-xl border-2 border-dashed border-amber-500 p-3 text-sm">
      <h3 className="font-semibold">Demo mode (test key only)</h3>
      <p className="mt-1 text-inkMuted">Use this to show how it works before Paystack switches on account numbers. Give a student a pretend number, then pretend a parent paid into it. The receipt is issued straight away, just as with a real transfer, and says “Demo payment, not real money”. Use a test student, because the payment counts against that student’s fees. You can undo it later with Correct on the fee register.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="demo-pupil">Student</label>
          <select id="demo-pupil" className="field" value={pupilId} onChange={(e) => setPupilId(e.target.value)}>
            <option value="">Choose a student</option>
            {sorted.map((p) => <option key={p.id} value={p.id}>{p.lastName} {p.firstName}{p.paystackAccount ? ` · ${p.paystackAccount.accountNumber}` : ''}</option>)}
          </select>
        </div>
        {pupil && !pupil.paystackAccount && (
          <button className="btn-secondary" disabled={busy} onClick={giveNumber}>{busy ? 'Working…' : 'Give a demo number'}</button>
        )}
        {pupil?.paystackAccount && (
          <>
            <div>
              <label className="label" htmlFor="demo-amount">Amount the parent sends (₦)</label>
              <input id="demo-amount" className="field" inputMode="decimal" placeholder="25000" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <button className="btn-primary" disabled={busy || !amount.trim()} onClick={pay}>{busy ? 'Recording…' : 'Pretend a parent paid'}</button>
          </>
        )}
      </div>
    </div>
  );
}
