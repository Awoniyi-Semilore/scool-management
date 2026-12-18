import type { ResultSheet, SheetStatus } from '../types';

/** The newest version of each results sheet (class and subject) for one term. */
export function latestSheets(sheets: ResultSheet[], termId: string): Map<string, ResultSheet> {
  const out = new Map<string, ResultSheet>();
  for (const s of sheets) {
    if (s.termId !== termId) continue;
    const key = sheetKey(s.classId, s.subject);
    const had = out.get(key);
    if (!had || s.version > had.version) out.set(key, s);
  }
  return out;
}

export const sheetKey = (classId: string, subject: string) => `${classId}|${subject}`;

/** What a teacher needs to know about a sheet, in plain words, and how urgent it is. */
export function sheetState(s: ResultSheet | undefined): { label: string; tone: 't-good' | 't-warn' | 't-bad' | 't-info' | 't-muted'; todo: boolean } {
  const status: SheetStatus | 'none' = s?.status ?? 'none';
  switch (status) {
    case 'approved': return { label: 'Approved', tone: 't-good', todo: false };
    case 'pending': return { label: 'Waiting for approval', tone: 't-info', todo: false };
    case 'rejected': return { label: 'Returned to fix', tone: 't-bad', todo: true };
    case 'draft': return { label: s && s.version > 1 ? 'Correction not sent' : 'Draft, not sent', tone: 't-warn', todo: true };
    default: return { label: 'Not started', tone: 't-muted', todo: true };
  }
}

/** Every class and subject a teacher has, with where each sheet stands this term. Things to fix come first. */
export function termChecklist(classes: { id: string; name: string }[], subjects: string[], sheets: ResultSheet[], termId: string) {
  const latest = latestSheets(sheets, termId);
  const order = { 'Returned to fix': 0, 'Correction not sent': 1, 'Draft, not sent': 1, 'Not started': 2, 'Waiting for approval': 3, 'Approved': 4 } as Record<string, number>;
  const items = classes.flatMap((c) => subjects.map((subject) => {
    const sheet = latest.get(sheetKey(c.id, subject));
    return { classId: c.id, className: c.name, subject, sheet, ...sheetState(sheet) };
  }));
  return items.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9) || a.className.localeCompare(b.className) || a.subject.localeCompare(b.subject));
}
