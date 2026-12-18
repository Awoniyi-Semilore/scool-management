import { describe, expect, it } from 'vitest';
import { dragAxis, swipeDecision, swipeThreshold } from './swipe';

describe('swipe', () => {
  it('needs a longer swipe on wider cards, within limits', () => {
    expect(swipeThreshold(200)).toBe(80);
    expect(swipeThreshold(400)).toBe(120);
    expect(swipeThreshold(1200)).toBe(140);
  });
  it('approves on a long right swipe and returns on a long left swipe', () => {
    expect(swipeDecision(150, 10, 400)).toBe('right');
    expect(swipeDecision(-150, 10, 400)).toBe('left');
  });
  it('ignores short swipes and mostly-downward drags', () => {
    expect(swipeDecision(60, 0, 400)).toBeNull();
    expect(swipeDecision(150, 140, 400)).toBeNull();
  });
  it('waits for 10 pixels before deciding a drag is sideways or a scroll', () => {
    expect(dragAxis(4, 3)).toBeNull();
    expect(dragAxis(20, 5)).toBe(true);
    expect(dragAxis(5, 20)).toBe(false);
  });
});
