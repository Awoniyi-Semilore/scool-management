/** How far a card must travel sideways before a swipe counts, given the card's width. */
export function swipeThreshold(width: number): number {
  return Math.max(80, Math.min(140, width * 0.3));
}

/**
 * Decides what a finished swipe means. A swipe only counts when it moved mostly sideways and far enough,
 * so scrolling down a long report card never approves or returns it by accident.
 */
export function swipeDecision(dx: number, dy: number, width: number): 'right' | 'left' | null {
  if (Math.abs(dx) < swipeThreshold(width)) return null;
  if (Math.abs(dy) > Math.abs(dx) * 0.6) return null;
  return dx > 0 ? 'right' : 'left';
}

/** Whether a drag has settled on sideways movement (true), on scrolling (false), or not yet (null). */
export function dragAxis(dx: number, dy: number): boolean | null {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return null;
  return Math.abs(dx) > Math.abs(dy);
}
