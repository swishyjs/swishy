import { fill, wrap } from './logic.js';
import type { Context, Module } from './types.js';

/** Every slider running on the page, by its root. */
const live = new Map<HTMLElement, Context>();

/**
 * Optional module `swishy/sync`: thumbnails, preview strips and counters, linked in HTML only.
 *
 * `data-swishy-for="id"` on a slider makes it a strip of the slider with that id. A click on one of its slides takes
 * the big slider there; when the big slider moves, the strip marks its slide (`aria-current`) and moves along to it.
 * `data-swishy-offset="1"` shows the slide one ahead. Browsing the strip (drag, arrows)
 * moves nothing else. `data-swishy-count="id"` on any element is a counter; slides with `data-swishy-extra` (a form
 * after the photos) don't count, and hide it.
 *
 * Either slider may start first (one can be in a dialog): whichever starts last links them.
 */
export const sync: Module = (ctx) => {
  const { root, slides, signal } = ctx;
  live.set(root, ctx);
  signal.addEventListener('abort', () => {
    if (live.get(root) === ctx) live.delete(root);
    for (const s of slides) s.removeAttribute('aria-current');
  });
  /** The slider this one is a strip of, if it runs. A strip of a strip isn't linked, so two can't chase each other. */
  const big = (strip: HTMLElement) => {
    const el = document.getElementById(strip.dataset.swishyFor as string);
    return el && !el.dataset.swishyFor ? live.get(el) : undefined;
  };

  root.addEventListener(
    'click',
    (e) => {
      // A preview goes to the slide it shows (mid-move, the click can land on the one leaving).
      const i = root.dataset.swishyOffset
        ? ctx.index()
        : slides.findIndex((s) => s.contains(e.target as Node));
      const b = big(root);
      if (i < 0 || !b) return;
      e.preventDefault();
      b.show(i);
    },
    { signal },
  );

  const follow = (strip: Context, instant?: boolean) => {
    const b = big(strip.root);
    if (!b) return;
    const at = wrap(b.index() + +(strip.root.dataset.swishyOffset ?? 0), strip.slides.length);
    for (const [j, s] of strip.slides.entries()) {
      if (j === at) s.setAttribute('aria-current', 'true');
      else s.removeAttribute('aria-current');
    }
    strip.show(at, instant);
  };
  const paint = (instant?: boolean) => {
    for (const s of live.values()) if (big(s.root) === ctx) follow(s, instant);
    const real = slides.filter((s) => s.dataset.swishyExtra === undefined);
    const n = real.indexOf(slides[ctx.index()] as HTMLElement);
    for (const c of document.querySelectorAll<HTMLElement>('[data-swishy-count]'))
      if (c.dataset.swishyCount === root.id) {
        c.style.visibility = n < 0 ? 'hidden' : '';
        c.textContent = fill(c.dataset.swishyLabel ?? '{n} / {total}', n + 1, real.length);
      }
  };
  // Rows say `move` when a move starts; one-slide-at-a-time sliders change at once.
  for (const type of ['move', 'change']) root.addEventListener(`swishy:${type}`, () => paint(), { signal });
  paint(true);
  follow(ctx, true);
};
