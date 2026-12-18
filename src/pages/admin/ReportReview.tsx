import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { db, firebaseConfigured } from '../../lib/firebase';
import { PageHeader, Loading, Notice, Empty } from '../../components/ui';
import ReportCard from '../../components/ReportCard';
import SwipeCard from '../../components/SwipeCard';
import { StatusTag } from '../teacher/TeacherComments';
import { editReportExtras, reviewReportExtras, updateClassPositions, type ReportExtras } from '../../services/data';
import { groupCards, loadResults } from '../../services/reportCards';
import type { Standing } from '../../lib/reportCard';
import type { AcademicSession, PublishedResult, Pupil, SchoolClass, Term } from '../../types';

type Msg = { kind: 'success' | 'error'; text: string } | null;
/** An approval waits this long before it is saved, so a swipe by mistake can be undone before parents see the card. */
const UNDO_MS = 6000;

/** Head teacher review: filter by class, open a child's card (as the parent will see it), then approve, download, edit, or reject. */
export default function ReportReview() {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [pupils, setPupils] = useState<Pupil[] | null>(null);
  const [cards, setCards] = useState<ReportExtras[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [classId, setClassId] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [items, setItems] = useState<Record<string, PublishedResult> | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [draft, setDraft] = useState({ punctuality: 5, neatness: 5, cooperation: 5, participation: 5, opened: '', present: '', teacherComment: '', headComment: '' });
  const [standing, setStanding] = useState<Record<string, Standing>>({});
  const [returning, setReturning] = useState(false);
  const [held, setHeld] = useState<{ pupilId: string; name: string } | null>(null);
  const heldRef = useRef<{ card: ReportExtras; name: string; timer: number } | null>(null);

  useEffect(() => {
    if (!firebaseConfigured) return;
    const fail = (e: Error) => setMsg({ kind: 'error', text: e.message });
    const unsubs: Unsubscribe[] = [
      onSnapshot(collection(db, 'classes'), (s) => setClasses(s.docs.map((d) => ({ id: d.id, ...d.data() }) as SchoolClass)), fail),
      onSnapshot(collection(db, 'pupils'), (s) => setPupils(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Pupil)), fail),
      onSnapshot(collection(db, 'reportExtras'), (s) => setCards(s.docs.map((d) => d.data() as ReportExtras)), fail),
      onSnapshot(collection(db, 'terms'), (s) => setTerms(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Term)), fail),
      onSnapshot(collection(db, 'sessions'), (s) => setSessions(s.docs.map((d) => ({ id: d.id, ...d.data() }) as AcademicSession)), fail),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => { if (!classId && classes.length) setClassId([...classes].sort((a, b) => a.name.localeCompare(b.name))[0].id); }, [classes, classId]);
  const activeTerm = terms.find((t) => t.active) ?? null;
  const sessionId = activeTerm?.sessionId ?? sessions.find((s) => s.active)?.id ?? '';

  const classPupils = useMemo(() => (pupils ?? []).filter((p) => p.classId === classId).sort((a, b) => a.lastName.localeCompare(b.lastName)), [pupils, classId]);
  // The card under review is the current term's. Older cards covered the whole session.
  const cardFor = (pupilId: string) => (activeTerm ? cards.find((c) => c.pupilId === pupilId && c.termId === activeTerm.id) : undefined)
    ?? cards.find((c) => c.pupilId === pupilId && c.sessionId === sessionId && !c.termId) ?? null;
  const waitingIn = (cid: string) => (pupils ?? []).filter((p) => p.classId === cid && cardFor(p.id)?.status === 'pending').length;
  const waitingHere = classPupils.filter((p) => cardFor(p.id)?.status === 'pending' && p.id !== held?.pupilId);
  const open = classPupils.find((p) => p.id === openId) ?? null;
  const openCard = open ? cardFor(open.id) : null;

  useEffect(() => {
    if (!open || !sessionId) return;
    setItems(undefined); setEditing(false); setReason('');
    loadResults(open.id).then((r) => { setItems(r.items); setStanding(r.standing); }).catch((e) => setMsg({ kind: 'error', text: (e as Error).message }));
  }, [openId, sessionId]);

  const results = useMemo(() => Object.values(items ?? {}), [items]);
  // On a phone the card opens below the list, so bring it into view.
  useEffect(() => { if (openId) document.getElementById('card-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [openId]);
  const className = classes.find((c) => c.id === classId)?.name ?? '';

  /** Saves an approval that was waiting out its undo time. */
  function save(h: { card: ReportExtras; name: string }) {
    reviewReportExtras(h.card, true).catch((e) => setMsg({ kind: 'error', text: `${h.name}’s card could not be approved: ${(e as Error).message} Open it and try again.` }));
  }
  /** Saves the waiting approval now, before another action. */
  function flush() {
    const h = heldRef.current;
    if (!h) return;
    window.clearTimeout(h.timer);
    heldRef.current = null; setHeld(null);
    save(h);
  }
  // Leaving the page saves a waiting approval, and closing the tab asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (heldRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); const h = heldRef.current; if (h) { window.clearTimeout(h.timer); heldRef.current = null; save(h); } };
  }, []);

  /** Approves the open card after a few seconds, unless the head teacher presses Undo, and moves on to the next waiting card. */
  function approveOpen() {
    if (!openCard || !open) return;
    flush();
    const card = openCard;
    const name = `${open.firstName} ${open.lastName}`;
    const timer = window.setTimeout(() => {
      if (heldRef.current?.card.id !== card.id) return;
      heldRef.current = null; setHeld(null);
      save({ card, name });
    }, UNDO_MS);
    heldRef.current = { card, name, timer };
    setHeld({ pupilId: card.pupilId, name });
    setReturning(false); setMsg(null);
    const next = waitingHere.find((p) => p.id !== card.pupilId);
    setOpenId(next?.id ?? null);
  }

  function undo() {
    const h = heldRef.current;
    if (!h) return;
    window.clearTimeout(h.timer);
    heldRef.current = null; setHeld(null);
    setOpenId(h.card.pupilId);
    setMsg({ kind: 'success', text: `Undone. ${h.name}’s card is still waiting for you.` });
  }

  async function sendBack() {
    if (!openCard) return;
    setBusy(true); setMsg(null);
    try {
      flush();
      await reviewReportExtras(openCard, false, reason);
      // Go straight to the next card waiting in this class, so the head teacher can work down the list.
      const next = waitingHere.find((p) => p.id !== openCard.pupilId);
      setReturning(false);
      setMsg({ kind: 'success', text: 'Sent back to the teacher with your note.' + (next ? ` Now showing ${next.firstName} ${next.lastName}.` : '') });
      setOpenId(next?.id ?? null);
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  /** Approves every card waiting in this class at once, for when the head teacher has read them on paper or trusts the teacher. */
  async function approveClass() {
    const list = waitingHere.map((p) => cardFor(p.id)).filter((c): c is ReportExtras => !!c);
    if (!list.length) return;
    if (!window.confirm(`Approve all ${list.length} waiting cards in ${className}? Parents will see them straight away.`)) return;
    flush();
    setBusy(true); setMsg(null);
    let failed = 0;
    for (const c of list) {
      try { await reviewReportExtras(c, true); } catch { failed += 1; }
    }
    setBusy(false);
    setOpenId(null);
    setMsg(failed ? { kind: 'error', text: `${list.length - failed} approved; ${failed} could not be approved. Try those again.` } : { kind: 'success', text: `All ${list.length} cards in ${className} approved.` });
  }

  async function saveEdit() {
    if (!openCard) return;
    if (!window.confirm(`Save your changes to ${open?.firstName} ${open?.lastName}'s card? The change is recorded with the old comments in the activity log.`)) return;
    if (!window.confirm('Please confirm once more. The parent will see the changed card.')) return;
    setBusy(true); setMsg(null);
    try {
      const attendance = draft.opened.trim() && draft.present.trim() ? { opened: Number(draft.opened), present: Number(draft.present) } : null;
      await editReportExtras(openCard, { behaviour: { punctuality: draft.punctuality, neatness: draft.neatness, cooperation: draft.cooperation, participation: draft.participation }, attendance, teacherComment: draft.teacherComment, headComment: draft.headComment });
      setMsg({ kind: 'success', text: 'Card changed and approved.' });
      setEditing(false);
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  async function refreshPositions() {
    setBusy(true); setMsg(null);
    try {
      const n = await updateClassPositions(classId, sessionId);
      setMsg({ kind: 'success', text: n === 1 ? 'Class position updated for 1 student.' : `Class positions updated for ${n} students.` });
      if (open) loadResults(open.id).then((r) => setStanding(r.standing)).catch(() => undefined);
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  function startEdit() {
    if (!openCard) return;
    setDraft({ ...openCard.behaviour, opened: openCard.attendance ? String(openCard.attendance.opened) : '', present: openCard.attendance ? String(openCard.attendance.present) : '', teacherComment: openCard.teacherComment ?? '', headComment: openCard.headComment ?? '' });
    setEditing(true);
  }

  if (!pupils) return <Loading />;

  return (
    <div className="space-y-6">
      <PageHeader title="Approve report cards" subtitle="Choose a class, then open a student’s card to review it as the parent will see it." />
      {msg && <Notice kind={msg.kind === 'error' ? 'error' : 'success'}>{msg.text}</Notice>}
      {!sessionId && <Notice kind="info">There is no current term. Choose one in Settings before reviewing report cards.</Notice>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by class">
        {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
          <button key={c.id} className={classId === c.id ? 'btn-primary' : 'btn-secondary'} aria-pressed={classId === c.id}
            onClick={() => { setClassId(c.id); setOpenId(null); }}>{c.name}{waitingIn(c.id) ? ` (${waitingIn(c.id)} waiting)` : ''}</button>
        ))}
      </div>

      {classId && sessionId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-3 text-sm">
          <p className="text-inkMuted">Class positions update by themselves when you approve results. Use this if results were approved before positions existed.</p>
          <button className="btn-secondary" disabled={busy} onClick={refreshPositions}>Update class positions</button>
        </div>
      )}

      {waitingHere.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">{waitingHere.length} cards in {className} are waiting for you.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" disabled={busy} onClick={() => setOpenId(waitingHere[0].id)}>Review one by one</button>
            <button className="btn-primary" disabled={busy} onClick={approveClass}>Approve all {waitingHere.length}</button>
          </div>
        </div>
      )}

      {classPupils.length === 0 ? <Empty title="No students in this class" hint="Choose another class or add students to this class." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="table w-full">
            <thead><tr><th>Student</th><th>Admission no.</th><th>Card</th><th></th></tr></thead>
            <tbody>
              {classPupils.map((p) => (
                <tr key={p.id}>
                  <td className="font-medium">{p.firstName} {p.lastName}</td>
                  <td>{p.admissionNumber || '—'}</td>
                  <td><StatusTag status={cardFor(p.id)?.status ?? null} /></td>
                  <td><button className="btn-secondary px-3 py-1.5" onClick={() => setOpenId(p.id)}>Open card</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <section id="card-view" className="scroll-mt-4 space-y-4">
          {openCard && openCard.status !== 'approved' && !editing && (
            <p className="text-sm text-inkMuted">On a phone, swipe the card right to approve it or left to send it back. The buttons under the card do the same.</p>
          )}
          {items === undefined ? <Loading /> : (
            <SwipeCard key={open.id} onRight={approveOpen} onLeft={() => setReturning(true)} rightLabel="Approve" leftLabel="Send back"
              disabled={!openCard || openCard.status === 'approved' || editing || busy || returning}>
              <ReportCard pupilName={`${open.firstName} ${open.lastName}`} admissionNumber={open.admissionNumber || '—'} className={className}
                sessionLabel={sessions.find((s) => s.id === sessionId)?.label ?? ''} sessionId={sessionId}
                results={results} terms={terms} extrasByTerm={groupCards(cards, open.id, sessionId)} standing={standing} />
            </SwipeCard>
          )}

          {!openCard ? (
            <Notice kind="info">The teacher has not submitted report card comments for this student yet.</Notice>
          ) : editing ? (
            <div className="card space-y-4">
              <h2 className="text-lg font-semibold">Edit the card</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(['punctuality', 'neatness', 'cooperation', 'participation'] as const).map((k) => (
                  <div key={k}><label className="label" htmlFor={`e-${k}`}>{k.charAt(0).toUpperCase() + k.slice(1)} (0 to 5)</label>
                    <input id={`e-${k}`} type="number" min={0} max={5} className="field" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })} /></div>
                ))}
                <div><label className="label" htmlFor="e-opened">Times school opened</label>
                  <input id="e-opened" type="number" min={0} className="field" value={draft.opened} onChange={(e) => setDraft({ ...draft, opened: e.target.value })} /></div>
                <div><label className="label" htmlFor="e-present">Times present</label>
                  <input id="e-present" type="number" min={0} className="field" value={draft.present} onChange={(e) => setDraft({ ...draft, present: e.target.value })} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="e-tc">Teacher’s comment</label>
                  <textarea id="e-tc" rows={2} className="field" value={draft.teacherComment} onChange={(e) => setDraft({ ...draft, teacherComment: e.target.value })} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="e-hc">Head teacher’s comment</label>
                  <textarea id="e-hc" rows={2} className="field" value={draft.headComment} onChange={(e) => setDraft({ ...draft, headComment: e.target.value })} /></div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-secondary" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
                <button className="btn-primary" onClick={saveEdit} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
              </div>
            </div>
          ) : (
            <div className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-inkMuted">Submitted by {openCard.teacherName}. Approve the card to make it visible to the parent.</p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secondary" onClick={() => window.print()}>Print or save PDF</button>
                  <button className="btn-secondary" onClick={startEdit}>Edit</button>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button className="btn-secondary" onClick={() => setReturning(true)} disabled={busy}>Send back to teacher</button>
                <button className="btn-primary" onClick={approveOpen} disabled={busy || openCard.status === 'approved'}>{busy ? 'Saving…' : 'Approve'}</button>
              </div>
            </div>
          )}
        </section>
      )}

      {returning && open && openCard && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setReturning(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="return-title" className="card w-full max-w-md space-y-4" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Escape') setReturning(false); }}>
            <h2 id="return-title" className="text-lg font-semibold">Why are you sending {open.firstName}’s card back?</h2>
            <p className="text-sm text-inkMuted">{openCard.teacherName} will see your note and can fix the card.</p>
            <div>
              <label className="label" htmlFor="rv-reason">Note to the teacher</label>
              <textarea id="rv-reason" rows={3} autoFocus className="field" placeholder="e.g. Please check the neatness stars" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-secondary" onClick={() => setReturning(false)} disabled={busy}>Look again</button>
              <button className="btn-secondary" onClick={approveOpen} disabled={busy}>Approve instead</button>
              <button className="btn-primary" onClick={sendBack} disabled={busy || !reason.trim()}>{busy ? 'Sending…' : 'Send back'}</button>
            </div>
          </div>
        </div>
      )}

      {held && (
        <div role="status" className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-[calc(100%-2rem)] max-w-md items-center justify-between gap-3 rounded-xl bg-gray-900 px-4 py-3 text-sm text-white shadow-lg">
          <span>Approved {held.name}. Parents see it in a few seconds.</span>
          <button className="rounded-lg border border-white/60 px-3 py-1 font-medium" onClick={undo}>Undo</button>
        </div>
      )}
    </div>
  );
}
