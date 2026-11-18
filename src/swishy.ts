import { mediaFor, parseOptions, STOPPED, USER } from './logic.js';
import { type Engine, startSet } from './set.js';
import type { Instance, Module, Options } from './types.js';

const instances = new WeakMap<HTMLElement, Instance>();
const modules: Module[] = [];

/** Registers an optional module (for example `swipe`) for every set that starts after this call. */
export const use = (module: Module): void => {
  modules.push(module);
};

/**
 * Creates the slider on `root`, or returns the existing one. Each set gets one `matchMedia` listener (no resize
 * listener): it fires only when the set's query flips, and then starts or stops that set. Options are merged when
 * a set starts: defaults ← root attributes ← set attributes ← `options`.
 */
export const swishy = (root: HTMLElement, options: Partial<Options> = {}): Instance => {
  const existing = instances.get(root);
  if (existing) return existing;

  const ac = new AbortController();
  let live: Engine | undefined;
  // A set with 0 slides never starts: no classes, listener, observer or events.
  const sets = [...root.querySelectorAll<HTMLElement>(':scope>.swishy__set')];
  const stops = sets
    .filter((set) => set.querySelector(':scope>.swishy__slide'))
    .map((set) => {
      const mql = matchMedia(mediaFor(set.dataset.swishyMedia, set.className));
      let engine: Engine | undefined;
      const stop = () => {
        engine?.stop();
        if (live === engine) live = undefined;
        engine = undefined;
      };
      const update = () => {
        stop();
        if (mql.matches)
          live = engine = startSet(root, set, parseOptions(options, root.dataset, set.dataset), modules);
      };
      update();
      mql.addEventListener('change', update, { signal: ac.signal });
      return stop;
    });

  const instance: Instance = {
    next: () => live?.step(false),
    prev: () => live?.step(true),
    goTo: (i) => live?.goTo(i),
    index: () => (live ? live.index() : -1),
    play: () => live?.pause(STOPPED, false),
    pause: () => live?.pause(USER, true),
    destroy() {
      ac.abort();
      for (const stop of stops) stop();
      instances.delete(root);
    },
    on: (name, fn) => root.addEventListener(`swishy:${name}`, fn as EventListener),
    off: (name, fn) => root.removeEventListener(`swishy:${name}`, fn as EventListener),
  };
  instances.set(root, instance);
  return instance;
};

/** Starts every `[data-swishy]` inside `container` (for markup injected later) and returns their instances. */
export const init = (container: ParentNode = document): Instance[] =>
  [...container.querySelectorAll<HTMLElement>('[data-swishy]')].map((el) => swishy(el));
