import { expect, type Page, test } from '@playwright/test';
import { live, open } from './helpers.js';

// The performance proof: small, shows instantly, never blocks the site.
// It measures the lean fixtures, never the demo. Checks that already live in other files aren't repeated;
// this file holds the rest. LCP and INP with vs without Swishy are in cms.e2e.ts.

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Replaces the fixture's HTML before the page sees it. */
const editFixture = (page: Page, fixture: string, edit: (html: string) => string) =>
  page.route(`**/tests/fixtures/${fixture}.html`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: edit(await response.text()) });
  });

/** Collects page errors, console errors and CSP violations. */
const problems = (page: Page) => {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(e.message));
  page.on('console', (m) => m.type() === 'error' && out.push(m.text()));
  return out;
};

// 1. Small

// Build budgets and the Blaze Slider goal are checked and printed by `npm run build`.

test('no requests to other origins (no fonts, CDNs or trackers)', async ({ page }) => {
  const origins = new Set<string>();
  page.on('request', (r) => {
    if (!r.url().startsWith('data:')) origins.add(new URL(r.url()).origin);
  });
  await open(page, 'both', 1280, { attrs: 'data-swishy-autoplay="3000"' });
  await page.waitForLoadState('load');
  await page.click('.swishy__arrow--next');
  expect([...origins]).toEqual(['http://localhost:8001']);
});

// 2. Shows instantly

test('banner 1 is requested during HTML parsing, before Swishy runs', async ({ page }) => {
  // A mark when Swishy's script starts running (the file's arrival time would race a fast local server).
  await page.route('**/dist/swishy.iife.js', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `performance.mark('swishy-start');${await response.text()}` });
  });
  await open(page, 'both', 1280);
  await page.waitForLoadState('load');
  const timing = await page.evaluate(() => {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const banner = entries.find((e) => e.name.endsWith('/img/d1.jpg'));
    return {
      banner: banner?.startTime ?? -1,
      swishy: performance.getEntriesByName('swishy-start')[0]?.startTime ?? -1,
    };
  });
  expect(timing.banner).toBeGreaterThanOrEqual(0);
  expect(timing.banner).toBeLessThan(timing.swishy);
});

// 3. Never blocks the site

test('start-up (run + init) takes ≤ 20 ms and never makes a long animation frame on a 4x slower CPU (best of 5 loads)', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'CPU throttling and Long Animation Frames are Chromium-only');
  /** One plain page load (the helpers' leak counters would be measured too): Swishy's time and its long frames. */
  const load = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.route('**/dist/swishy.iife.js', async (route) => {
      const response = await route.fetch();
      // After the file's first line: Chrome's compile hint only works as the first line.
      const [first, ...rest] = (await response.text()).split('\n');
      await route.fulfill({
        response,
        body: `${first}\nperformance.mark('swishy-start');${rest.join('\n')}performance.mark('swishy-end');`,
      });
    });
    await page.addInitScript(() => {
      (window as unknown as { loaf: number[] }).loaf = [];
      if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return;
      // Swishy's own script time inside each long frame (over 50 ms) that it took part in.
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          scripts: { sourceURL: string; duration: number }[];
        })[]) {
          for (const s of e.scripts) {
            if (/swishy/.test(s.sourceURL)) (window as unknown as { loaf: number[] }).loaf.push(s.duration);
          }
        }
      }).observe({ type: 'long-animation-frame', buffered: true });
    });
    await page.route('**/img/**', (r) =>
      r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
    );
    await editFixture(page, 'both', (html) =>
      html.replace('data-swishy ', 'data-swishy data-swishy-autoplay="3000" '),
    );
    await page.goto('/tests/fixtures/both.html');
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
    const result = await page.evaluate(() => ({
      ms: performance.measure('swishy', 'swishy-start', 'swishy-end').duration,
      loaf: (window as unknown as { loaf: number[] }).loaf,
    }));
    await context.close();
    return result;
  };
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await load());
  const best = Math.min(...runs.map((r) => r.ms));
  console.log(
    `Swishy run + init on a 4x slower CPU: best ${best.toFixed(2)} ms of ${runs.map((r) => r.ms.toFixed(1)).join(', ')}`,
  );
  // 20 ms, half of a long task. The time depends on the machine: a dev laptop measured
  // 5.7-8.6 ms, a CI runner 9.9-12 ms. Swishy alone must never make a frame long (its script time < 50 ms).
  expect(best).toBeLessThanOrEqual(20);
  expect(Math.max(0, ...runs.flatMap((r) => r.loaf))).toBeLessThan(50);
});

test('no global side effects: one global, every CSS selector scoped to .swishy, no stray window/document listeners', async ({
  page,
}) => {
  // Globals: window's own properties with Swishy, minus those without it.
  const globals = async (withSwishy: boolean) => {
    const p = await page.context().newPage();
    if (!withSwishy) await p.route('**/dist/*.js', (r) => r.abort());
    await p.goto('/tests/fixtures/both.html');
    await p.waitForLoadState('load');
    const names = await p.evaluate(() => Object.getOwnPropertyNames(window));
    await p.close();
    return names;
  };
  const without = new Set(await globals(false));
  expect((await globals(true)).filter((n) => !without.has(n))).toEqual(['Swishy']);

  await page.addInitScript(() => {
    const w = window as unknown as { globalListeners: string[] };
    w.globalListeners = [];
    const { addEventListener: add } = EventTarget.prototype;
    EventTarget.prototype.addEventListener = function (type, fn, options) {
      if ((this === window || this === document) && /\/dist\//.test(new Error().stack ?? '')) {
        w.globalListeners.push(`${this === window ? 'window' : 'document'}:${type}`);
      }
      return add.call(this, type, fn, options);
    };
  });
  await open(page, 'both', 1280, { attrs: 'data-swishy-autoplay="3000"' });
  await page.waitForLoadState('load');
  const result = await page.evaluate(() => ({
    listeners: [...new Set((window as unknown as { globalListeners: string[] }).globalListeners)].sort(),
    selectors: [...document.styleSheets]
      .filter((s) => s.href?.includes('/dist/'))
      .flatMap((s) => [...s.cssRules])
      .flatMap((r) => (r instanceof CSSMediaRule ? [...r.cssRules] : [r]))
      // Split the selector list at its own commas only, not at those inside :is(), :not() or :nth-child(of).
      .flatMap((r) => {
        const text = (r as CSSStyleRule).selectorText ?? '';
        const parts: string[] = [];
        let depth = 0;
        let start = 0;
        for (let i = 0; i < text.length; i++) {
          if (text[i] === '(') depth++;
          else if (text[i] === ')') depth--;
          else if (text[i] === ',' && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
          }
        }
        return text ? [...parts, text.slice(start)] : [];
      })
      .filter((sel) => !sel.includes('.swishy')),
  }));
  // load: banners ahead wait for it; visibilitychange: autoplay pauses in a hidden tab. Nothing else.
  expect(result.listeners.filter((l) => !['window:load', 'document:visibilitychange'].includes(l))).toEqual(
    [],
  );
  expect(result.selectors).toEqual([]);
});

test('keys and clicks outside the slider are untouched', async ({ page }) => {
  await open(page, 'shared', 1280);
  const prevented = await page.evaluate(() => {
    const out: boolean[] = [];
    for (const e of [
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    ]) {
      document.body.dispatchEvent(e);
      out.push(e.defaultPrevented);
    }
    return out;
  });
  expect(prevented).toEqual([false, false]);
  expect(await page.$$eval('.swishy__slide--active', (s) => s.length)).toBe(1);
  expect(
    await page.evaluate(
      () => document.querySelector('.swishy__slide--active') === document.querySelector('.swishy__slide'),
    ),
  ).toBe(true);
});

test('a broken slider (bad options, no sets, a set with no slides) never throws or stops the others', async ({
  page,
}) => {
  const errors = problems(page);
  await editFixture(page, 'shared', (html) =>
    html.replace(
      '<section class="swishy"',
      `<section class="swishy" data-swishy data-swishy-speed="fast" data-swishy-autoplay="-5" data-swishy-preload="lots" data-swishy-effect="&lt;b&gt;" aria-label="Broken 1"><div class="swishy__set"><div class="swishy__slide"><img src="${GIF}" alt=""></div><div class="swishy__slide"><img src="${GIF}" alt=""></div></div></section>
  <section class="swishy" data-swishy aria-label="Broken 2"><p>No sets</p></section>
  <section class="swishy" data-swishy aria-label="Broken 3"><div class="swishy__set"><p>No slides</p></div></section>
  <section class="swishy"`,
    ),
  );
  await open(page, 'shared', 1280);
  await page.waitForLoadState('load');
  expect(await live(page)).toEqual(['shared', 'shared']);
  await page.click('[aria-label="Fixture slider"] .swishy__arrow--next');
  expect(
    await page.$eval(
      '[aria-label="Fixture slider"] .swishy__slide--active img',
      (i) => (i as HTMLImageElement).alt,
    ),
  ).toBe('Slide 2');
  expect(errors).toEqual([]);
});

for (const how of ['async', 'two copies'] as const) {
  test(`plays well with others: ${how}`, async ({ page }) => {
    const errors = problems(page);
    await editFixture(page, 'shared', (html) =>
      html.replace(
        '<script defer src="/dist/swishy.iife.js"></script>',
        how === 'async'
          ? '<script async src="/dist/swishy.iife.js"></script>'
          : '<script defer src="/dist/swishy.iife.js"></script><script defer src="/dist/swishy.iife.js?copy=2"></script>',
      ),
    );
    await open(page, 'shared', 1280);
    await page.waitForLoadState('load');
    await expect.poll(() => live(page)).toEqual(['shared']);
    expect(await page.locator('.swishy__nav').count()).toBe(1);
    await page.click('.swishy__arrow--next');
    expect(await page.$eval('.swishy__slide--active img', (i) => (i as HTMLImageElement).alt)).toBe(
      'Slide 2',
    );
    expect(errors).toEqual([]);
  });
}
