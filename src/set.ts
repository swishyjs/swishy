import { controls } from './controls.js';
import { ahead, clamp, defaults, fill, OFFSCREEN, wrap } from './logic.js';
import type { Context, Module, Options } from './types.js';

const ACTIVE = 'swishy__slide--active';
const ENTER = 'swishy__slide--enter';
const LEAVE = 'swishy__slide--leave';
const BACK = 'swishy--back';
const LIVE = 'swishy__set--live';

/** A live set: what the root instance calls. */
export interface Engine {
  goTo(i: number, instant?: boolean): void;
  /** One slide forward, or back; forward stays forward when it wraps. */
  step(back: boolean): void;
  index(): number;
  /** The autoplay module's pause hook, if it runs on this set. */
  pause(reason: number, on: boolean): void;
  stop(): void;
}

/** Dispatches `swishy:{name}` on the root (a CustomEvent that doesn't bubble). */
export const emit = (root: HTMLElement, name: string, detail: object): void => {
  root.dispatchEvent(new CustomEvent(`swishy:${name}`, { detail }));
};

/**
 * Promotes a slide's lazy images (`data-src` / `data-srcset` → real attributes), once: the data attributes
 * are removed, so a banner is never requested twice. `low` marks banners loaded ahead, so they never compete
 * with the LCP banner. Video is left to the media module.
 */
export const load = (slide: HTMLElement | undefined, low?: boolean): void => {
  for (const el of slide?.querySelectorAll<HTMLImageElement>(
    'img[data-src],img[data-srcset],picture>source[data-srcset]',
  ) ?? []) {
    const { src, srcset } = el.dataset;
    if (low) el.fetchPriority = 'low';
    if (srcset) el.srcset = srcset;
    if (src) el.src = src;
    delete el.dataset.src;
    delete el.dataset.srcset;
  }
};

/**
 * Starts one set at slide `start`: marks it live, builds its controls, runs the registered modules and announces it.
 * Does no layout read.
 */
export const startSet = (
  root: HTMLElement,
  set: HTMLElement,
  o: Options,
  modules: Module[],
  slides = [...set.querySelectorAll<HTMLElement>(':scope>.swishy__slide')],
): Engine => {
  const total = slides.length;
  let index = o.loop ? wrap(o.start, total) : clamp(o.start, total);
  let leaving: HTMLElement | undefined;

  // The effect is a root class, so CSS-only effects need no JS. A name that isn't a valid class fragment
  // ("fade zoom") falls back to slide: classList.add would throw and stop every slider on the page.
  // Speed is set only when given, so a --swishy-speed from the site's own CSS keeps working.
  const effect = `swishy--${/^[\w-]+$/.test(o.effect) ? o.effect : defaults.effect}`;
  const speed = o.speed >= 0;
  root.classList.add(effect);
  if (speed) set.style.setProperty('--swishy-speed', `${o.speed}ms`);
  slides[index]?.classList.add(ACTIVE);
  set.classList.add(LIVE);
  load(slides[index]);

  // One AbortController per live set: aborting it removes every listener the set and its modules added.
  const ac = new AbortController();

  // WAI-ARIA APG carousel. The root is a labelled region (a role the site set is kept); with 2+ slides it is
  // announced as a carousel, each slide is a labelled group, and the set is a polite live region (autoplay turns
  // it off while it rotates). One slide is a plain region (one slide isn't a carousel).
  const region = !root.hasAttribute('role');
  if (region) root.setAttribute('role', 'region');
  if (total > 1) {
    root.setAttribute('aria-roledescription', 'carousel');
    set.setAttribute('aria-live', 'polite');
    for (const [i, slide] of slides.entries()) {
      slide.setAttribute('role', 'group');
      slide.setAttribute('aria-roledescription', 'slide');
      slide.setAttribute('aria-label', fill(o.labelSlide, i + 1, total));
    }
  }

  /** Makes `slide` the leaving slide (moving out in direction `back`), or just ends the current one. */
  const leave = (slide?: HTMLElement, back?: boolean): void => {
    leaving?.classList.remove(LEAVE);
    if (slide) {
      root.classList.toggle(BACK, !!back);
      slide.classList.add(LEAVE);
    }
    leaving = slide;
  };

  /**
   * The transition: end the last leaving slide, set the direction, put the
   * new slide at its start position, commit that position with ONE style-only flush (no layout: a forced layout would
   * also run the page's own pending layout inside the click), then swap the classes so
   * CSS animates both slides. `back` defaults to "going to a lower index"; next() passes false even when it wraps.
   * After a drag (`dragged`), the new slide already sits where the finger left it: no start position, no flush,
   * and both slides animate on from there.
   */
  const goTo = (i: number, back = i < index, dragged?: boolean): void => {
    const to = o.loop ? wrap(i, total) : clamp(i, total);
    const from = slides[index];
    const next = slides[to];
    if (to === index || !from || !next) return;
    // The target loads now; the ones ahead and the one before it load at low priority.
    load(next);
    for (const i of [...ahead(to, total, o.preload, o.loop), o.loop ? wrap(to - 1, total) : to - 1]) {
      load(slides[i], true);
    }
    leave();
    root.classList.toggle(BACK, back);
    if (!dragged) {
      next.classList.add(ENTER);
      void getComputedStyle(next).opacity;
    }
    next.classList.replace(ENTER, ACTIVE) || next.classList.add(ACTIVE);
    from.classList.remove(ACTIVE);
    leave(from, back);
    // WAI-ARIA APG: focus inside the leaving slide would fall to <body> once it hides, so it moves to
    // the new slide. Focus anywhere else is never touched.
    if (from.contains(document.activeElement)) {
      next.tabIndex = -1;
      next.focus({ preventScroll: true });
    }
    const prev = index;
    index = to;
    sync?.(to);
    emit(root, 'change', { set, index: to, prev, total });
  };

  const step = (back: boolean) => goTo(index + (back ? -1 : 1), back);
  const [nav, sync] = controls(set, total, o, goTo, step, ac.signal) ?? [];
  sync?.(index);
  if (total > 1) {
    // ← / → while focus is inside the set, but not while typing in a form field in a slide.
    set.addEventListener(
      'keydown',
      (e) => {
        // :read-write covers text inputs, textareas and contenteditable elements; `input`, radios and sliders too.
        if ((e.target as Element).matches(':read-write,select,input')) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') step(e.key === 'ArrowLeft');
      },
      { signal: ac.signal },
    );
  }
  const ctx: Context = {
    root,
    set,
    slides,
    options: o,
    signal: ac.signal,
    index: () => index,
    goTo,
    // The short way round: from the last slide to the first is forward.
    show: (i) => goTo(i, wrap(i - index, total) > total / 2),
    load,
    leave,
  };
  for (const module of modules) module(ctx);
  emit(root, 'init', { set, total });

  // Banners ahead load after the page's load event, and only once the set is near the viewport. The same
  // observer pauses autoplay off screen; without autoplay it is disconnected as soon as the banners are loaded,
  // so nothing keeps running.
  let pageLoaded = document.readyState === 'complete';
  let near = false;
  const preload = () => {
    if (!pageLoaded || !near) return;
    if (!ctx.pause) io.disconnect();
    for (const i of ahead(index, total, o.preload, o.loop)) load(slides[i], true);
  };
  const io = new IntersectionObserver(
    ([entry]) => {
      near = !!entry?.isIntersecting;
      ctx.pause?.(OFFSCREEN, !near);
      preload();
    },
    { rootMargin: '200px' },
  );
  io.observe(set);
  if (!pageLoaded)
    addEventListener(
      'load',
      () => {
        pageLoaded = true;
        preload();
      },
      { signal: ac.signal, once: true },
    );

  return {
    goTo: (i) => goTo(i),
    step,
    index: () => index,
    pause: (reason, on) => ctx.pause?.(reason, on),
    stop() {
      ac.abort();
      io.disconnect();
      nav?.remove();
      for (const slide of slides) {
        slide.classList.remove(ACTIVE, ENTER, LEAVE);
        for (const name of ['role', 'aria-roledescription', 'aria-label', 'tabindex'])
          slide.removeAttribute(name);
      }
      root.classList.remove(BACK, effect);
      root.removeAttribute('aria-roledescription');
      if (region) root.removeAttribute('role');
      set.removeAttribute('aria-live');
      if (speed) set.style.removeProperty('--swishy-speed');
      set.classList.remove(LIVE);
      emit(root, 'destroy', { set });
    },
  };
};
