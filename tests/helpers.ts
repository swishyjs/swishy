// Shared by the Playwright specs (not a spec itself: Playwright only runs *.e2e.ts).
import type { Page } from '@playwright/test';
import type { init, swishy, use } from '../src/index.js';

// Every fixture image is answered with this tiny SVG, so no binary files are needed.
const IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>';

/** Slides per set in the fixtures, used in the expected "init:set:total" events. */
export const TOTAL = { desktop: 2, mobile: 2, shared: 3 } as const;

/** What the page sees as `window` in these specs. */
export type TestWindow = Window & {
  Swishy: { swishy: typeof swishy; init: typeof init; use: typeof use };
  events: string[];
  layoutReads: number;
  /** Live listeners (added minus removed or aborted), observing IntersectionObservers and Swishy's pending timers. */
  running: Running;
  /**
   * Every event type Swishy's own script (by stack trace) ever added a listener for. Playwright adds touch and
   * mousemove listeners of its own to window, so a plain list of all types can't prove anything about Swishy.
   */
  swishyListenerTypes: string[];
};

export interface Running {
  listeners: number;
  observers: number;
  timers: number;
}

/** Extra setup for a fixture, applied to its HTML before the page sees it (so Swishy reads it at start-up). */
export interface Setup {
  /** Attributes added to the root, for example `data-swishy-preload="2"`. */
  attrs?: string;
  /** Puts a 3000 px tall image above the slider, so the slider starts far below the fold. */
  belowFold?: boolean;
  /** Loads this file from dist/ instead of swishy.iife.js (for example the core-only swishy.core.iife.js). */
  script?: string;
  /** Loads this file from dist/ instead of swishy.css (for example base.css). */
  css?: string;
}

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Opens a fixture at a width. Returns the live list of requested image names ("d1", "s2" …). Records every
 * swishy:* event in window.events as "type:set[:index:prev]:total", counts layout reads by Swishy's own files
 * (offset*, client*, scroll*, getBoundingClientRect, getClientRects) in window.layoutReads, and counts live listeners and observers in window.running.
 */
export async function open(page: Page, fixture: string, width: number, setup: Setup = {}): Promise<string[]> {
  const requested: string[] = [];
  await page.setViewportSize({ width, height: 800 });
  await page.route('**/img/**', (route) => {
    requested.push(
      route
        .request()
        .url()
        .split('/')
        .pop()
        ?.replace(/\.\w+$/, '') ?? '',
    );
    return route.fulfill({ contentType: 'image/svg+xml', body: IMAGE });
  });
  if (setup.attrs || setup.belowFold || setup.script || setup.css) {
    await page.route(`**/tests/fixtures/${fixture}.html`, async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (setup.attrs) body = body.replace('data-swishy ', `data-swishy ${setup.attrs} `);
      if (setup.belowFold)
        body = body.replace('<body>', `<body>\n<img src="${GIF}" width="10" height="3000" alt="">`);
      if (setup.script) body = body.replace('/dist/swishy.iife.js', `/dist/${setup.script}`);
      if (setup.css) body = body.replace('/dist/swishy.css', `/dist/${setup.css}`);
      await route.fulfill({ response, body });
    });
  }
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.events = [];
    w.layoutReads = 0;

    // Leak counters: every listener added (on any EventTarget, MediaQueryList included) counts until it is
    // removed or its signal aborts, whichever comes first; every IntersectionObserver counts while it observes;
    // every timer Swishy's own files (/dist/, by stack trace) start counts until it fires or is cleared.
    // Listeners are tracked one by one (target + type + function + capture), as the DOM does, so a listener that
    // is removed by hand and later aborted is not subtracted twice, and a duplicate add is not counted twice.
    const timers = new Set<number>();
    const running = { listeners: 0, observers: 0, timers: 0 };
    Object.defineProperty(running, 'timers', { enumerable: true, get: () => timers.size });
    w.running = running;
    // Wraps whatever setTimeout is installed (the real one, or Playwright's fake clock when a test installs it).
    const { setTimeout: start, clearTimeout: clear } = window;
    window.setTimeout = ((fn: () => void, ms?: number) => {
      if (!/\/dist\//.test(new Error().stack ?? '')) return start(fn, ms);
      const id = start(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    }) as typeof setTimeout;
    window.clearTimeout = (id?: number) => {
      if (id !== undefined) timers.delete(id);
      clear(id);
    };
    w.swishyListenerTypes = [];
    const live = new Map<EventTarget, Set<string>>();
    const ids = new WeakMap<object, number>();
    let next = 0;
    const key = (type: string, fn: unknown, options: unknown) => {
      if (fn && !ids.has(fn as object)) ids.set(fn as object, ++next);
      const capture =
        typeof options === 'boolean' ? options : !!(options as AddEventListenerOptions)?.capture;
      return `${type}|${ids.get(fn as object)}|${capture}`;
    };
    const drop = (target: EventTarget, k: string) => {
      if (live.get(target)?.delete(k)) running.listeners--;
    };
    const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
    EventTarget.prototype.addEventListener = function (type, fn, options) {
      if (/swishy\.iife\.js/.test(new Error().stack ?? '') && !w.swishyListenerTypes.includes(type)) {
        w.swishyListenerTypes.push(type);
      }
      const signal = typeof options === 'object' ? options?.signal : undefined;
      const k = key(type, fn, options);
      // Listeners on an AbortSignal itself (cleanup on abort) die with the signal, so they aren't counted.
      if (fn && !(this instanceof AbortSignal) && !signal?.aborted && !live.get(this)?.has(k)) {
        if (!live.has(this)) live.set(this, new Set());
        live.get(this)?.add(k);
        running.listeners++;
        if (signal) add.call(signal, 'abort', () => drop(this, k), { once: true });
        // A `once` listener is removed by the browser after it fires, without a removeEventListener call.
        if (typeof options === 'object' && options?.once)
          add.call(this, type, () => drop(this, k), { once: true });
      }
      return add.call(this, type, fn, options);
    };
    EventTarget.prototype.removeEventListener = function (type, fn, options) {
      drop(this, key(type, fn, options));
      return remove.call(this, type, fn, options);
    };
    const IO = IntersectionObserver;
    // A plain property, not a #private field: Playwright sends this function to the page as text, and a
    // compiled #field needs a helper that doesn't exist there.
    window.IntersectionObserver = class extends IO {
      observing = false;
      override observe(target: Element) {
        if (!this.observing) running.observers++;
        this.observing = true;
        super.observe(target);
      }
      override disconnect() {
        if (this.observing) running.observers--;
        this.observing = false;
        super.disconnect();
      }
    };
    // Every common layout read (getters and methods) made by Swishy's own files (/dist/, by stack trace).
    const fromSwishy = () => /\/dist\//.test(new Error().stack ?? '');
    for (const [proto, names] of [
      [HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft']],
      [
        Element.prototype,
        ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft'],
      ],
    ] as const) {
      for (const name of names) {
        const d = Object.getOwnPropertyDescriptor(proto, name);
        Object.defineProperty(proto, name, {
          ...d,
          get() {
            if (fromSwishy()) w.layoutReads++;
            return d?.get?.call(this);
          },
        });
      }
    }
    for (const name of ['getBoundingClientRect', 'getClientRects'] as const) {
      const fn = Element.prototype[name] as (this: Element) => unknown;
      (Element.prototype as unknown as Record<string, unknown>)[name] = function (this: Element) {
        if (fromSwishy()) w.layoutReads++;
        return fn.call(this);
      };
    }
    for (const type of ['init', 'destroy', 'change', 'play', 'pause']) {
      // Capture phase: the events don't bubble, but capture listeners on document still see them.
      document.addEventListener(
        `swishy:${type}`,
        (e) => {
          const d = (e as CustomEvent<{ set: HTMLElement; index?: number; prev?: number; total?: number }>)
            .detail;
          const name = /--(desktop|mobile)/.exec(d.set.className)?.[1] ?? 'shared';
          w.events.push([type, name, d.index, d.prev, d.total].filter((x) => x !== undefined).join(':'));
        },
        true,
      );
    }
  });
  await page.goto(`/tests/fixtures/${fixture}.html`);
  await page.waitForFunction(() => 'Swishy' in window);
  return requested;
}

export const events = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as TestWindow).events);

/** Names of the live sets: "desktop", "mobile" or "shared". */
export const live = (page: Page): Promise<string[]> =>
  page.$$eval('.swishy__set--live', (sets) =>
    sets.map((s) => /--(desktop|mobile)/.exec(s.className)?.[1] ?? 'shared'),
  );

/** Runs `next`, `prev`, `goTo(i)`, `index`, `play` or `pause` on the slider's instance and returns the result. */
export const call = (
  page: Page,
  method: 'next' | 'prev' | 'goTo' | 'index' | 'play' | 'pause',
  arg?: number,
) =>
  page.evaluate(
    ([m, a]) => {
      const el = document.querySelector('[data-swishy]') as HTMLElement;
      const s = (window as unknown as TestWindow).Swishy.swishy(el);
      return m === 'goTo' ? s.goTo(a as number) : s[m as 'next' | 'prev' | 'index' | 'play' | 'pause']();
    },
    [method, arg] as const,
  );

export const running = (page: Page): Promise<Running> =>
  page.evaluate(() => ({ ...(window as unknown as TestWindow).running }));
