import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { dragAxis, swipeDecision, swipeThreshold } from '../lib/swipe';

/** True when the drag started inside something that scrolls sideways itself, like a wide table. */
function startsInSideScroller(target: EventTarget | null, stop: HTMLElement | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== stop) {
    if (el.matches('input, textarea, select, button, a')) return true;
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') return true;
    el = el.parentElement;
  }
  return false;
}

/**
 * A card that can be swiped with a finger: right calls onRight, left calls onLeft.
 * Up and down still scroll the page, and mouse drags do nothing, so the buttons stay the way in on a computer.
 */
export default function SwipeCard({ children, onRight, onLeft, disabled, rightLabel, leftLabel }: {
  children: ReactNode; onRight: () => void; onLeft: () => void; disabled?: boolean; rightLabel: string; leftLabel: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; id: number; sideways: boolean | null } | null>(null);
  const [dx, setDx] = useState(0);
  const [flying, setFlying] = useState(false);
  const width = box.current?.offsetWidth ?? 360;
  const reach = Math.min(1, Math.abs(dx) / swipeThreshold(width));

  function down(e: PointerEvent<HTMLDivElement>) {
    if (disabled || flying || e.pointerType === 'mouse') return;
    if (startsInSideScroller(e.target, box.current)) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, sideways: null };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (s.sideways === null) {
      s.sideways = dragAxis(mx, my);
      if (s.sideways === false) { start.current = null; return; }
      if (s.sideways) box.current?.setPointerCapture(e.pointerId);
    }
    if (s.sideways) setDx(mx);
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId || !s.sideways) { setDx(0); return; }
    const choice = swipeDecision(e.clientX - s.x, e.clientY - s.y, width);
    if (choice === 'right') {
      setFlying(true); setDx(width * 1.2);
      window.setTimeout(() => { setFlying(false); setDx(0); onRight(); }, 200);
    } else {
      setDx(0);
      if (choice === 'left') onLeft();
    }
  }
  function cancel() { start.current = null; setDx(0); }

  const moving = dx !== 0 && !flying;
  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div aria-hidden className={`pointer-events-none absolute inset-0 z-10 flex items-start p-4 ${dx > 0 ? 'justify-start' : 'justify-end'}`} style={{ opacity: dx === 0 ? 0 : reach }}>
        <span className={`rounded-lg border-2 px-3 py-1 text-lg font-bold uppercase ${dx > 0 ? 'border-green-600 bg-green-50 text-green-700' : 'border-red-600 bg-red-50 text-red-700'}`}>
          {dx > 0 ? rightLabel : leftLabel}
        </span>
      </div>
      <div ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
        style={{ touchAction: 'pan-y', transform: dx ? `translateX(${dx}px) rotate(${dx / 40}deg)` : undefined, transition: moving ? 'none' : 'transform 200ms ease-out' }}>
        {children}
      </div>
    </div>
  );
}
