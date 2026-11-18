import { fill } from './logic.js';
import type { Options } from './types.js';

/** A `<button type="button">` with a class and an accessible name (createElement/setAttribute only, never HTML). */
const button = (className: string, label: string): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.setAttribute('aria-label', label);
  return b;
};

/**
 * Builds the arrows and dots of a live set, first in the set so they come first in the tab order. `.swishy__nav`
 * is `display: contents`, so each control is a grid item in the slides' cell: an overlay that shifts nothing.
 * One click listener serves all buttons and goes away with `signal`. Returns the nav (to remove on stop) and a
 * function that marks the current dot and, without loop, disables the arrow at each end. Nothing for 1 slide.
 */
export const controls = (
  set: HTMLElement,
  total: number,
  o: Options,
  go: (i: number) => void,
  step: (back: boolean) => void,
  signal: AbortSignal,
): [HTMLElement, (i: number) => void] | undefined => {
  if (total < 2 || !(o.arrows || o.dots)) return;
  const nav = document.createElement('div');
  nav.className = 'swishy__nav';
  const arrows = o.arrows
    ? [
        button('swishy__arrow swishy__arrow--prev', o.labelPrev),
        button('swishy__arrow swishy__arrow--next', o.labelNext),
      ]
    : [];
  const dots = o.dots
    ? Array.from({ length: total }, (_, i) => button('swishy__dot', fill(o.labelDot, i + 1, total)))
    : [];
  nav.append(...arrows);
  if (dots.length) {
    const box = document.createElement('div');
    box.className = 'swishy__dots';
    box.append(...dots);
    nav.append(box);
  }
  nav.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element).closest('button');
      if (b === arrows[0]) step(true);
      else if (b === arrows[1]) step(false);
      else if (b) go(dots.indexOf(b as HTMLButtonElement));
    },
    { signal },
  );
  set.prepend(nav);
  return [
    nav,
    (i) => {
      for (const [j, dot] of dots.entries()) {
        if (j === i) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      }
      const [prev, next] = arrows;
      if (prev && next && !o.loop) {
        prev.disabled = i === 0;
        next.disabled = i === total - 1;
      }
    },
  ];
};
