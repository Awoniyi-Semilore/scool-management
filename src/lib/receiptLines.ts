/**
 * The words on a receipt. Shared by the web app and the Paystack server code, so it has no
 * runtime imports.
 */

export interface ReceiptStudent {
  name: string;
  admissionNumber?: string;
  className?: string;
}

export interface ReceiptLine {
  label: string;
  amountKobo: number;
}

interface LineAllocation {
  pupilId: string;
  termId: string;
  category: string;
  chargeId: string;
  amount: number;
}

const TERMS = ['First Term', 'Second Term', 'Third Term'];

/** "2026-2027_1" → "First Term 2026/2027". Unknown ids are returned as they are. */
export function termLabel(termId: string): string {
  const m = /^(\d{4})-(\d{4})_([123])$/.exec(termId);
  if (!m) return termId;
  return `${TERMS[Number(m[3]) - 1]} ${m[1]}/${m[2]}`;
}

/**
 * One line for each fee paid, oldest term first. The student's name leads each line only when
 * the payment covers more than one student.
 */
export function receiptLines(args: {
  allocations: LineAllocation[];
  advanceKobo?: number;
  studentName: (pupilId: string) => string;
  isOpeningBalance?: (chargeId: string) => boolean;
  advancePupilId?: string | null;
}): ReceiptLine[] {
  const pupils = new Set(args.allocations.map((a) => a.pupilId));
  if (args.advancePupilId) pupils.add(args.advancePupilId);
  const many = pupils.size > 1;
  const grouped = new Map<string, ReceiptLine & { order: string }>();
  for (const a of args.allocations) {
    const opening = args.isOpeningBalance?.(a.chargeId) ?? false;
    const what = opening ? 'Balance brought forward' : `${a.category}, ${termLabel(a.termId)}`;
    const label = many ? `${args.studentName(a.pupilId)}: ${what}` : what;
    const key = `${a.pupilId}|${label}`;
    const order = `${a.pupilId}|${opening ? '0' : '1'}|${a.termId}|${a.category}`;
    const line = grouped.get(key);
    if (line) line.amountKobo += a.amount;
    else grouped.set(key, { label, amountKobo: a.amount, order });
  }
  const lines: ReceiptLine[] = [...grouped.values()]
    .sort((x, y) => x.order.localeCompare(y.order))
    .map(({ label, amountKobo }) => ({ label, amountKobo }));
  if (args.advanceKobo && args.advanceKobo > 0) {
    const what = 'Paid ahead for next term';
    lines.push({ label: many && args.advancePupilId ? `${args.studentName(args.advancePupilId)}: ${what}` : what, amountKobo: args.advanceKobo });
  }
  return lines;
}

/** The terms a payment covers, in order, for the receipt's heading. */
export function termsCovered(allocations: { termId: string }[]): string {
  const ids = [...new Set(allocations.map((a) => a.termId))].sort();
  return ids.map(termLabel).join(', ');
}
