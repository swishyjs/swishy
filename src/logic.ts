import type { Options } from './types.js';

/** Wraps any index into `0..n-1`, so the loop needs no cloned slides. */
export const wrap = (i: number, n: number): number => ((i % n) + n) % n;

/** Keeps an index inside `0..n-1` (used when `loop` is off). */
export const clamp = (i: number, n: number): number => Math.max(0, Math.min(i, n - 1));

/** The `count` slides after slide i that `preload` loads ahead: wrapped with `loop`, never i itself, never twice. */
export const ahead = (i: number, n: number, count: number, loop: boolean): number[] => {
  const out: number[] = [];
  for (let k = 1; k <= count; k++) {
    const j = loop ? wrap(i + k, n) : i + k;
    if (j < n && j !== i && !out.includes(j)) out.push(j);
  }
  return out;
};

export const defaults: Options = {
  effect: 'slide',
  speed: -1,
  autoplay: 0,
  stopOnFocus: false,
  preload: 1,
  start: 0,
  loop: true,
  arrows: true,
  dots: true,
  swipe: true,
  labelPrev: 'Previous',
  labelNext: 'Next',
  labelPlay: 'Play',
  labelPause: 'Pause',
  labelSlide: '{n} / {total}',
  labelDot: 'Slide {n}',
};

/** What `element.dataset` gives: `data-swishy-stop-on-focus` arrives as `swishyStopOnFocus`. */
type Data = Record<string, string | undefined>;

/**
 * Merges defaults ← root attributes ← set attributes ← programmatic options.
 * Each attribute is converted to its default's type; an invalid value keeps the earlier value.
 * Only the keys of `defaults` are read, so other `data-swishy-*` attributes are ignored.
 */
export const parseOptions = (given: Partial<Options>, root: Data, set: Data): Options => {
  const o: Record<string, unknown> = { ...defaults };
  for (const data of [root, set]) {
    for (const [key, def] of Object.entries(defaults)) {
      const v = data[`swishy${key[0]?.toUpperCase()}${key.slice(1)}`];
      if (v === undefined) continue;
      if (typeof def === 'number') {
        if (v.trim() && !Number.isNaN(+v)) o[key] = +v;
      } else if (typeof def === 'boolean') {
        if (v === 'true' || v === 'false') o[key] = v === 'true';
      } else {
        o[key] = v;
      }
    }
  }
  return { ...(o as unknown as Options), ...given };
};

/** Fills a label: `{n}` is the 1-based slide number, `{total}` the slide count (i18n text, never HTML). */
export const fill = (label: string, n: number, total: number): string =>
  label.replace('{n}', `${n}`).replace('{total}', `${total}`);

/** A set's media query: its `data-swishy-media`, then the `--desktop` / `--mobile` class (768 px), then all screens. */
export const mediaFor = (attr: string | undefined, className: string): string =>
  attr ||
  (/--desktop\b/.test(className)
    ? '(min-width: 768px)'
    : /--mobile\b/.test(className)
      ? '(max-width: 767.98px)'
      : 'all');

// Autoplay's pause reasons, one bit each: the timer runs only while the mask is 0.
export const HOVER = 1;
export const FOCUS = 2;
export const HIDDEN = 4;
export const OFFSCREEN = 8;
/** For other modules, such as a playing video (`ctx.pause?.(MEDIA, true)`). */
export const MEDIA = 16;
export const USER = 32;
export const MOTION = 64;
/** A card row is scrolling: the timer waits for the move to end, then runs its full delay. */
export const MOVING = 128;
/**
 * The user's state, which the toggle shows and play() clears: USER | MOTION (paused by the user, or reduced
 * motion). A literal, because an expression here can't be tree-shaken from files that don't use it.
 */
export const STOPPED = 96;

/** Adds (`on`) or clears one or more pause reasons. */
export const mask = (m: number, reason: number, on: boolean): number => (on ? m | reason : m & ~reason);
