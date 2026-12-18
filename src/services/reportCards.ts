import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { ReportExtras } from './data';
import type { Standing } from '../lib/reportCard';
import type { PublishedResult } from '../types';

export type CardExtras = Partial<Record<1 | 2 | 3 | 'legacy', ReportExtras>>;

/** Groups a student's cards for one session by term. Cards made before per-term cards go under 'legacy'. */
export function groupCards(cards: ReportExtras[], pupilId: string, sessionId: string): CardExtras {
  const out: CardExtras = {};
  for (const c of cards) {
    if (c.pupilId !== pupilId || c.sessionId !== sessionId) continue;
    const n = c.termId ? Number(c.termId.split('_').pop()) : null;
    if (n === 1 || n === 2 || n === 3) out[n] = c;
    else out.legacy = c;
  }
  return out;
}

/** Reads the approved cards a parent may see. A card that is missing or not yet approved is simply left out. */
export async function loadCards(pupilId: string, sessionId: string): Promise<CardExtras> {
  const ids = [`${pupilId}_${sessionId}_1`, `${pupilId}_${sessionId}_2`, `${pupilId}_${sessionId}_3`, `${pupilId}_${sessionId}`];
  const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, 'reportExtras', id)).catch(() => null)));
  return groupCards(snaps.filter((s) => s?.exists()).map((s) => s!.data() as ReportExtras), pupilId, sessionId);
}

/** A student's published results and class positions. */
export async function loadResults(pupilId: string): Promise<{ items: Record<string, PublishedResult> | null; standing: Record<string, Standing> }> {
  const s = await getDoc(doc(db, 'pupilResults', pupilId));
  if (!s.exists()) return { items: null, standing: {} };
  return { items: (s.data().items ?? {}) as Record<string, PublishedResult>, standing: (s.data().standing ?? {}) as Record<string, Standing> };
}
