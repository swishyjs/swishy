import type { Engine } from './set.js';

/** Options for one slider. Each one can also be set as a `data-swishy-{option}` attribute (kebab-case). */
export interface Options {
  /** Becomes the class `swishy--{effect}`: 'slide', 'fade', 'up', or a CSS-only effect of your own. */
  effect: string;
  /**
   * How long a move takes, in ms (sets `--swishy-speed`). Below 0, the default: not set, so the CSS decides (500 ms
   * for effects, the browser's own scroll speed for rows).
   */
  speed: number;
  /** Delay per slide in ms; 0 = off. Never starts under `prefers-reduced-motion`. */
  autoplay: number;
  /** false: autoplay pauses while keyboard focus is inside. true: it stops until the user presses play. */
  stopOnFocus: boolean;
  /** How many banners ahead load in advance; 0 = only the active one. */
  preload: number;
  /** The slide it starts on, from 0. */
  start: number;
  loop: boolean;
  arrows: boolean;
  dots: boolean;
  swipe: boolean;
  labelPrev: string;
  labelNext: string;
  labelPlay: string;
  labelPause: string;
  /** `{n}` and `{total}` are replaced. */
  labelSlide: string;
  /** `{n}` is replaced. */
  labelDot: string;
}

/** What `swishy(el)` returns. See the docs for each member. */
export interface Instance {
  /** Next slide of the live set (forward, also when it wraps). Does nothing if no set is live. */
  next(): void;
  /** Previous slide of the live set. */
  prev(): void;
  /** Goes to slide `i` of the live set: wrapped when `loop`, clamped otherwise. `instant` (rows): no animation. */
  goTo(i: number, instant?: boolean): void;
  /** Starts autoplay (also under reduced motion: the user asked). Needs the autoplay module. */
  play(): void;
  /** Stops autoplay until play(). */
  pause(): void;
  /** Active index in the live set (in a move, where it is going); -1 if none is live. */
  index(): number;
  /** Stops all sets and removes every listener, class and attribute Swishy added. */
  destroy(): void;
  /** `on('change', fn)` is `el.addEventListener('swishy:change', fn)`. */
  on(name: string, fn: (e: CustomEvent) => void): void;
  off(name: string, fn: (e: CustomEvent) => void): void;
}

/**
 * What an optional module gets when a set starts (`use(module)`). A module registers every listener with
 * `signal`, which is aborted when the set stops, and cleans up anything else on its `abort` event.
 */
export interface Context {
  root: HTMLElement;
  set: HTMLElement;
  slides: HTMLElement[];
  options: Options;
  signal: AbortSignal;
  /** The active slide's index. */
  index(): number;
  /** Goes to slide i; `dragged` means the new slide already sits where a drag left it (no start position). */
  goTo(i: number, back?: boolean, dragged?: boolean): void;
  /** Goes to slide i, on rows too (where goTo is autoplay's: one page on). `instant` (rows): no animation. */
  show(i: number, instant?: boolean): void;
  /** Loads a slide's lazy images now (`low`: at low priority). */
  load(slide: HTMLElement | undefined, low?: boolean): void;
  /** Makes a slide the leaving slide, moving out backwards or forwards; without arguments ends the current one. */
  leave(slide?: HTMLElement, back?: boolean): void;
  /**
   * Set by the autoplay module when autoplay is on: adds (`on`) or clears a pause reason. Other modules call
   * `ctx.pause?.(16, true)` (MEDIA) while, for example, a video plays, and `ctx.pause?.(16, false)` after it.
   */
  pause?: (reason: number, on: boolean) => void;
}

/**
 * An optional module, such as `swipe` from `swishy/swipe`. A module with `row` (only `swishy/row`) starts card
 * rows: roots with the class `swishy` and no `data-swishy`, whose direct children are the slides. A row runs the
 * other modules too, with `set` = `root` (autoplay works on rows; swipe skips them: rows scroll natively).
 */
export type Module = ((ctx: Context) => void) & {
  row?: (root: HTMLElement, o: Options, modules: Module[]) => Engine;
};
