import type { jsPDF } from 'jspdf';

const STAMP: [number, number, number] = [91, 33, 182];

/** Draws a lightweight, print-friendly school stamp without an image asset or extra package. */
export function drawSchoolStamp(doc: jsPDF, x: number, y: number, radius = 10): void {
  doc.setDrawColor(...STAMP);
  doc.setTextColor(...STAMP);
  doc.setLineWidth(0.45);
  doc.circle(x, y, radius, 'S');
  doc.setLineWidth(0.2);
  doc.circle(x, y, radius - 1.4, 'S');
  // Text scales with the stamp so it always fits inside the inner ring.
  const k = (radius / 10) * 0.9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.4 * k);
  doc.text('TREASURE CORNER', x, y - 3 * k, { align: 'center' });
  doc.setFontSize(5.1 * k);
  doc.text('SCHOOLS', x, y + 0.5 * k, { align: 'center' });
  doc.setFontSize(4 * k);
  doc.text('SCHOOL VERIFIED', x, y + 4 * k, { align: 'center' });
}
