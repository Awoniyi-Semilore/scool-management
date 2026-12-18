import { jsPDF } from 'jspdf';
import { SCHOOL } from '../lib/schoolInfo';
import { nairaInWordsFromKobo } from '../lib/words';
import { drawSchoolStamp } from './schoolStamp';

export interface ReceiptData {
  receiptNumber: string;
  date: string;                       // as shown on the receipt, e.g. 12 Oct 2026
  payerName: string;
  amountKobo: number;
  lines: { label: string; amountKobo: number }[];   // "Being payment for"
  /** What is still owed after this payment. Null for older receipts, which then leave it out. */
  outstandingKobo: number | null;
  students?: { name: string; admissionNumber?: string; className?: string }[];
  /** The terms this payment covers, e.g. "First Term 2026/2027". */
  terms?: string;
  /** How the money came, e.g. "Bank transfer into Ada's school account". */
  method?: string;
  reference?: string;
}

const PURPLE: [number, number, number] = [91, 33, 182];
const INK: [number, number, number] = [31, 20, 52];
const MUTED: [number, number, number] = [95, 85, 115];
const PAGE_W = 148;   // A5 portrait (half A4), millimetres
const PAGE_H = 210;
const LEFT = 8;
const RIGHT = PAGE_W - 8;

/** Naira with the naira sign, e.g. ₦30,000.00. Draw it with textWithNaira, not doc.text. */
export function pdfNaira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Writes text that may contain ₦. The PDF's built-in fonts have no naira sign, so each ₦ is
 * written as an N and the two strokes are drawn across it.
 */
export function textWithNaira(doc: jsPDF, text: string, x: number, y: number, opts: { align?: 'left' | 'right' | 'center' } = {}): void {
  const plain = text.replace(/₦/g, 'N');
  const width = doc.getTextWidth(plain);
  const start = opts.align === 'right' ? x - width : opts.align === 'center' ? x - width / 2 : x;
  doc.text(plain, start, y);
  if (!text.includes('₦')) return;
  const sizeMm = doc.getFontSize() * 0.3528;
  const cap = sizeMm * 0.72;
  const nWidth = doc.getTextWidth('N');
  const drawColor = doc.getDrawColor();
  const lineWidth = doc.getLineWidth();
  doc.setDrawColor(doc.getTextColor());
  doc.setLineWidth(Math.max(0.12, sizeMm * 0.06));
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '₦') continue;
    const left = start + doc.getTextWidth(plain.slice(0, i)) - 0.3;
    const right = left + nWidth + 0.6;
    doc.line(left, y - cap * 0.36, right, y - cap * 0.36);
    doc.line(left, y - cap * 0.64, right, y - cap * 0.64);
  }
  doc.setDrawColor(drawColor);
  doc.setLineWidth(lineWidth);
}

/**
 * Reads the school logo from the app so it can be drawn into the PDF, shrunk to print size so
 * each receipt stays small to download. Returns null if unavailable.
 */
export async function loadLogo(): Promise<string | null> {
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    try {
      const img = await createImageBitmap(blob);
      const width = Math.min(360, img.width);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round(img.height * (width / img.width));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.9);
      }
    } catch { /* fall back to the full-size picture */ }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Builds the official receipt. Throws if generation fails; the caller shows an honest error.
 * Layout follows the school's paper receipt: header, number and date, payer, amount in words,
 * fee lines, outstanding balance, and the school signature line.
 */
export function buildReceiptPdf(d: ReceiptData, logo: string | null = null): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });

  if (logo) doc.addImage(logo, logo.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG', LEFT, 6, 26, 14.6);

  // Header: logo on the left, school details to its right, receipt number and date at the top right.
  const TEXT_LEFT = 40;
  const TEXT_W = RIGHT - TEXT_LEFT - 34;   // leave room for the receipt number on the right
  doc.setTextColor(...PURPLE);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(SCHOOL.name, TEXT_LEFT, 10);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(SCHOOL.tagline, TEXT_LEFT, 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...INK);
  doc.setFontSize(6.8);
  const addr = doc.splitTextToSize(SCHOOL.addresses.join('  •  '), TEXT_W);
  doc.text(addr, TEXT_LEFT, 19);
  const tel = doc.splitTextToSize(`Tel: ${SCHOOL.phones.join(', ')}`, TEXT_W);
  doc.text(tel, TEXT_LEFT, 19 + addr.length * 3.2);
  doc.text(`${SCHOOL.email}  ${SCHOOL.website}`, TEXT_LEFT, 19 + (addr.length + tel.length) * 3.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...PURPLE);
  doc.text(`No. ${d.receiptNumber}`, RIGHT, 10, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(`Date: ${d.date}`, RIGHT, 15.5, { align: 'right' });

  // Banner
  doc.setFillColor(...PURPLE);
  doc.rect(LEFT, 36, 68, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('PAYMENT RECEIPT', LEFT + 34, 41.5, { align: 'center' });

  let y = 54;
  const VALUE_X = 50;
  const label = (text: string) => {
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(text, LEFT, y);
  };
  const ruled = (lines = 1) => { doc.setDrawColor(...PURPLE); doc.setLineWidth(0.2); doc.line(VALUE_X - 2, y + 1 + (lines - 1) * 4.3, RIGHT, y + 1 + (lines - 1) * 4.3); };
  const value = (text: string, bold = true) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(9.5);
    const wrapped: string[] = doc.splitTextToSize(text, RIGHT - VALUE_X);
    wrapped.forEach((w, i) => textWithNaira(doc, w, VALUE_X, y + i * 4.3));
    ruled(wrapped.length);
    y += 5 + wrapped.length * 4.3;
  };

  label('Received from');
  value(d.payerName);

  for (const [i, st] of (d.students ?? []).entries()) {
    label(i === 0 ? ((d.students?.length ?? 0) > 1 ? 'Students' : 'Student') : '');
    const extra = [st.admissionNumber && `Adm. no. ${st.admissionNumber}`, st.className].filter(Boolean).join(' · ');
    value(extra ? `${st.name}  (${extra})` : st.name);
  }

  if (d.terms) { label('For'); value(d.terms, false); }

  label('The sum of');
  value(nairaInWordsFromKobo(d.amountKobo));

  label('Amount');
  value(pdfNaira(d.amountKobo));

  if (d.method || d.reference) {
    label('Paid by');
    value([d.method, d.reference && `Ref. ${d.reference}`].filter(Boolean).join(' · '), false);
  }

  y += 1;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...PURPLE);
  doc.text('Being payment for', LEFT, y);
  y += 6;
  doc.setFontSize(9);
  for (const line of d.lines) {
    if (y > PAGE_H - 36) { doc.addPage('a5', 'portrait'); y = 20; }
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    const wrapped: string[] = doc.splitTextToSize(line.label, RIGHT - LEFT - 34);
    doc.text(wrapped, LEFT + 2, y);
    doc.setFont('helvetica', 'bold');
    textWithNaira(doc, pdfNaira(line.amountKobo), RIGHT, y, { align: 'right' });
    y += (wrapped.length - 1) * 4;
    doc.setDrawColor(...PURPLE);
    doc.setLineWidth(0.15);
    doc.line(LEFT, y + 1.5, RIGHT, y + 1.5);
    y += 6;
  }

  // What is still owed, then the school's stamp and signature.
  if (y > PAGE_H - 34) { doc.addPage('a5', 'portrait'); y = 20; }
  const boxY = PAGE_H - 33;
  if (d.outstandingKobo !== null) {
    doc.setDrawColor(...PURPLE);
    doc.setLineWidth(0.3);
    doc.rect(RIGHT - 84, boxY, 84, 9);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    textWithNaira(doc, d.outstandingKobo === 0 ? 'All fees paid. Nothing is owed.' : `Still owed after this payment: ${pdfNaira(d.outstandingKobo)}`, RIGHT - 82, boxY + 6);
  }

  drawSchoolStamp(doc, LEFT + 19, PAGE_H - 21, 9);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.2);
  doc.line(RIGHT - 64, PAGE_H - 15, RIGHT, PAGE_H - 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(`Bursar / Head Teacher, for ${SCHOOL.name}`, RIGHT, PAGE_H - 11.5, { align: 'right' });
  doc.setFontSize(7);
  doc.text('This receipt is issued only for money the school has received. Keep it for your records.', LEFT, PAGE_H - 6);

  return doc.output('blob');
}
