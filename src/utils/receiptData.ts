import type { ConfirmedPayment, Pupil, Receipt, SchoolClass } from '../types';
import { receiptLines, termsCovered } from '../lib/receiptLines';
import { buildReceiptPdf, loadLogo, type ReceiptData } from './receipt';

/**
 * What to print for a receipt. Receipts store their own details from Dec 2026. Older ones are
 * rebuilt from the payment they belong to, without the balance owed, which was not kept then.
 */
export function receiptDataFor(r: Receipt, ctx: { payment?: ConfirmedPayment | null; pupils?: Pupil[] | null; classes?: SchoolClass[] | null }): ReceiptData | null {
  const date = new Date(r.issuedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const pupil = (id: string) => ctx.pupils?.find((p) => p.id === id);
  const name = (id: string) => { const p = pupil(id); return p ? `${p.firstName} ${p.lastName}` : 'Student'; };
  const method = r.source === 'paystack'
    ? `Bank transfer into ${(r.students?.[0]?.name ?? r.pupilName ?? 'the student').split(' ')[0]}’s school account`
    : undefined;

  if (r.lines) {
    return {
      receiptNumber: r.id, date, payerName: r.payerName ?? 'Bank transfer', amountKobo: r.amount, lines: r.lines,
      outstandingKobo: r.outstandingAfterKobo ?? null,
      students: r.students ?? (r.pupilName ? [{ name: r.pupilName, admissionNumber: r.admissionNumber || undefined }] : undefined),
      terms: r.terms, method, reference: r.bankReference ?? ctx.payment?.bankReference,
    };
  }

  const pay = ctx.payment;
  if (!pay) return null;
  const pupilIds = r.pupilIds?.length ? r.pupilIds : [...new Set(pay.allocations.map((a) => a.pupilId))];
  return {
    receiptNumber: r.id, date, payerName: pay.payerName, amountKobo: pay.amount,
    lines: receiptLines({ allocations: pay.allocations, advanceKobo: pay.advanceKobo, studentName: name }),
    outstandingKobo: null,
    students: pupilIds.map((id) => {
      const p = pupil(id);
      return { name: name(id), admissionNumber: p?.admissionNumber, className: p ? ctx.classes?.find((c) => c.id === p.classId)?.name : undefined };
    }),
    terms: termsCovered(pay.allocations) || undefined,
    reference: pay.bankReference || undefined,
  };
}

/** Builds the receipt PDF and saves it to the device. */
export async function downloadReceipt(data: ReceiptData): Promise<void> {
  const logo = await loadLogo();
  const blob = buildReceiptPdf(data, logo);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${data.receiptNumber}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
