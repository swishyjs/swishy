import { wrap } from './logic.js';
import type { Module } from './types.js';

const DRAG = 'swishy__set--drag';
const PEEK = 'swishy__slide--peek';

/**
 * Optional module `swishy/swipe`: swipe and drag-follow.
 *
 * Pressing adds a pointermove listener that lives only until release, cancel or leaving the set; there is no
 * touch or wheel listener, so nothing needs to be passive. CSS `touch-action: pan-y pinch-zoom` leaves vertical
 * scrolling and zooming to the browser, which sends pointercancel when it takes over. Only the primary pointer
 * and button count. After a visible drag or a swipe, the click that follows is cancelled (a drag never follows a
 * link), and native image/link dragging is prevented.
 *
 * Drag-follow (slide effect only): once a drag is clearly horizontal (6 px), the active slide moves with the
 * pointer and the neighbour on that side "peeks" in beside it at calc(±100% + dx), so nothing is measured. At an
 * end without loop there is no neighbour and the slide resists (dx / 4). `.swishy__set--drag` turns transitions
 * off while dragging. On release the inline positions are dropped in the same update as the class change, so CSS
 * animates on from where the finger left: past 40 px to the neighbour, otherwise back, with the neighbour leaving.
 */
export const swipe: Module = ({ root, set, slides, options: o, signal, index, goTo, load, leave }) => {
  const total = slides.length;
  if (!o.swipe || total < 2 || !set.classList.contains('swishy__set--live')) return;
  let x: number | undefined;
  let y = 0;
  let moved = false;
  let swiped = false;
  let peek: HTMLElement | undefined;

  const clear = () => {
    set.classList.remove(DRAG);
    for (const slide of slides) {
      slide.classList.remove(PEEK);
      slide.style.transform = '';
    }
  };

  /** Moves the slides by dx while dragging; with `done`, settles them (dx 0 = vertical or cancelled). */
  const drag = (dx: number, done?: boolean): void => {
    const back = dx > 0;
    const i = index() + (back ? -1 : 1);
    const to = o.loop ? wrap(i, total) : i;
    const near = slides[to];
    if (done) {
      clear();
      if (Math.abs(dx) > 40 && near) goTo(to, back, !!peek);
      else if (peek) leave(peek, !back);
      peek = undefined;
      return;
    }
    if (!root.classList.contains('swishy--slide')) return;
    if (peek !== near) {
      peek?.classList.remove(PEEK);
      if (peek) peek.style.transform = '';
    }
    leave();
    set.classList.add(DRAG);
    (slides[index()] as HTMLElement).style.transform = `translateX(${near ? dx : dx / 4}px)`;
    if (near) {
      load(near);
      near.classList.add(PEEK);
      near.style.transform = `translateX(calc(${back ? -100 : 100}% + ${dx}px))`;
    }
    peek = near;
  };

  const on = (type: string, fn: (e: PointerEvent) => void, capture = false) =>
    set.addEventListener(type, fn as EventListener, { signal, capture });
  const move = (e: PointerEvent) => {
    const dx = e.clientX - (x ?? 0);
    if (!moved && (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(e.clientY - y))) return;
    moved = true;
    drag(dx);
  };
  const end = (e: PointerEvent, cancel?: boolean) => {
    if (x === undefined) return;
    const dx = e.clientX - x;
    const horizontal = !cancel && Math.abs(dx) > Math.abs(e.clientY - y);
    x = undefined;
    set.removeEventListener('pointermove', move as EventListener);
    swiped = moved || (horizontal && Math.abs(dx) > 40);
    drag(horizontal ? dx : 0, true);
  };
  on('pointerdown', (e) => {
    swiped = moved = false;
    // Not from a form field: selecting text there must not move the slide.
    if (!e.isPrimary || e.button || (e.target as Element).closest('input,select,textarea,[contenteditable]'))
      return;
    x = e.clientX;
    y = e.clientY;
    on('pointermove', move);
  });
  on('pointerup', (e) => end(e));
  // A release outside the set is never seen here: leaving drops the drag, so a later release inside starts nothing.
  on('pointercancel', (e) => end(e, true));
  on('pointerleave', (e) => end(e, true));
  on(
    'click',
    (e) => {
      if (!swiped) return;
      swiped = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  on('dragstart', (e) => e.preventDefault());
  // If the set stops mid-drag (breakpoint switch, destroy), no inline position or drag class may stay behind.
  signal.addEventListener('abort', clear);
};
