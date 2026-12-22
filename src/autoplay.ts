import { FOCUS, HIDDEN, HOVER, MOTION, mask, OFFSCREEN, STOPPED, USER } from './logic.js';
import type { Module } from './types.js';

const PAUSED = 'swishy__toggle--paused';

/**
 * Optional module `swishy/autoplay`. One `setTimeout` and a mask of pause reasons:
 * the timer runs only while the mask is 0, and it is cleared the moment any reason is added, so nothing runs in
 * a hidden tab, off screen or for a stopped set. Every change of slide (by the timer or the user) restarts the
 * full delay. Without loop, after the last slide it goes back to the first (backwards).
 *
 * Automatic reasons: mouse hover, keyboard focus inside (`:focus-visible`, so a mouse click on an arrow doesn't
 * count), a hidden tab, off screen (core's IntersectionObserver), and other modules through `ctx.pause` (MEDIA).
 * The user's state (USER, and MOTION under `prefers-reduced-motion`) is what the toggle shows and what fires the
 * `play` / `pause` events. With `stopOnFocus`, keyboard focus sets USER, so autoplay stays stopped until play.
 *
 * The toggle is always rendered while autoplay is on (WCAG 2.2.2) and comes first in the set, so it is first
 * in the tab order (WAI-ARIA APG carousel). Its label says what it does: "Pause" while playing, "Play" when not.
 */
export const autoplay: Module = (ctx) => {
  const { root, set, slides, options: o, signal, index, goTo } = ctx;
  if (!o.autoplay || slides.length < 2) return;
  let m =
    OFFSCREEN |
    (document.hidden ? HIDDEN : 0) |
    (matchMedia('(prefers-reduced-motion: reduce)').matches ? MOTION : 0);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'swishy__toggle';
  const paint = () => {
    toggle.setAttribute('aria-label', m & STOPPED ? o.labelPlay : o.labelPause);
    toggle.classList.toggle(PAUSED, !!(m & STOPPED));
  };

  const run = () => {
    clearTimeout(timer);
    // The live region is off while it rotates, so a screen reader isn't interrupted every few seconds.
    set.setAttribute('aria-live', m ? 'polite' : 'off');
    if (!m && !signal.aborted)
      timer = setTimeout(() => {
        const i = index() + 1;
        const end = !o.loop && i >= slides.length;
        goTo(end ? 0 : i, end);
      }, o.autoplay);
  };
  // A call that changes nothing (play() while playing, focus leaving after a mouse click) keeps the timer as is.
  const pause = (reason: number, on: boolean) => {
    const was = m;
    m = mask(m, reason, on);
    if (m === was) return;
    if (!(was & STOPPED) !== !(m & STOPPED)) {
      paint();
      root.dispatchEvent(new CustomEvent(`swishy:${was & STOPPED ? 'play' : 'pause'}`, { detail: { set } }));
    }
    run();
  };
  ctx.pause = pause;
  paint();
  set.prepend(toggle);

  const on = <E extends Event>(target: EventTarget, type: string, fn: (e: E) => void) =>
    target.addEventListener(type, fn as EventListener, { signal });
  const hover = (e: PointerEvent) => e.pointerType === 'mouse' && pause(HOVER, e.type === 'pointerenter');
  on(toggle, 'click', () => (m & STOPPED ? pause(STOPPED, false) : pause(USER, true)));
  on(set, 'pointerenter', hover);
  on(set, 'pointerleave', hover);
  on(set, 'focusin', (e) => {
    // Safari 15.0-15.3 throws on :focus-visible; there, any focus counts as keyboard focus (pausing is the safe side).
    let keyboard = true;
    try {
      keyboard = (e.target as Element).matches(':focus-visible');
    } catch {}
    if (keyboard) pause(o.stopOnFocus ? USER : FOCUS, true);
  });
  on(set, 'focusout', (e: FocusEvent) => set.contains(e.relatedTarget as Node) || pause(FOCUS, false));
  on(document, 'visibilitychange', () => pause(HIDDEN, document.hidden));
  on<CustomEvent>(root, 'swishy:change', (e) => e.detail.set === set && run());
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    toggle.remove();
    set.removeAttribute('aria-live');
  });
};
