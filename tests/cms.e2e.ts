import { expect, type Page, test } from '@playwright/test';
import { open, running, type TestWindow } from './helpers.js';

// A CMS-shaped page that loads Swishy as ESM with its own modules (tests/fixtures/cms-plugin.js). It proves the
// docs' "Keeping your page fast" checklist. Slider 1 (#top) has autoplay, a caption strip, a terms dialog and an expired first
// slide that an inline script removes before the first paint; slider 2 (#far) sits 3000 px below the fold.

const DELAY = 5000;

/** Active slide index of a slider's live set, and its caption. */
const state = (page: Page, id = 'top') =>
  page.$eval(`#${id}`, (root) => {
    const set = root.querySelector('.swishy__set--live');
    const slides = [...(set?.querySelectorAll(':scope > .swishy__slide') ?? [])];
    return {
      active: slides.findIndex((s) => s.classList.contains('swishy__slide--active')),
      caption: set?.querySelector('.cms-caption')?.textContent ?? '',
    };
  });

/** Collects console errors, page errors and CSP violations. */
const problems = (page: Page) => {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(e.message));
  page.on('console', (m) => m.type() === 'error' && out.push(m.text()));
  return out;
};

test('hygiene: both sliders start under a strict CSP (with a hash for the inline script), no errors', async ({
  page,
}) => {
  const errors = problems(page);
  await open(page, 'cms', 1280);
  await expect.poll(() => page.locator('.swishy__set--live').count()).toBe(2);
  expect(await state(page)).toEqual({ active: 0, caption: 'Desktop offer 1' });
  expect(errors).toEqual([]);
});

test('#2 expired slide: removed before Swishy runs; the new first banner loads during parsing, on its device only', async ({
  page,
}) => {
  const requested = await open(page, 'cms', 1280);
  await page.waitForLoadState('load');
  expect(await page.locator('[data-expires]').count()).toBe(0);
  // The expired banner was in the HTML, so the preload scanner may fetch it: that cost is why the checklist
  // prefers removing expired slides on the server.
  expect(requested.filter((r) => /^m/.test(r))).toEqual([]);
  const timing = await page.evaluate(() => {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const d1 = entries.find((e) => e.name.endsWith('/img/d1.jpg'));
    return {
      d1: d1?.startTime ?? -1,
      pluginStart: performance.getEntriesByName('plugin-start')[0]?.startTime ?? -1,
    };
  });
  expect(timing.d1).toBeGreaterThanOrEqual(0);
  // Firefox rounds these to whole milliseconds, so the same number is fine.
  expect(timing.d1).toBeLessThanOrEqual(timing.pluginStart);
});

test('#2 on a phone: the desktop set downloads nothing', async ({ page }) => {
  const requested = await open(page, 'cms', 390);
  await page.waitForLoadState('load');
  await expect.poll(() => requested.includes('m1')).toBe(true);
  expect(requested.filter((r) => /^d/.test(r))).toEqual([]);
});

test('#3 the far slider downloads nothing until it is scrolled near', async ({ page }) => {
  const requested = await open(page, 'cms', 1280);
  await page.waitForLoadState('load');
  await page.waitForTimeout(300);
  expect(requested.filter((r) => /^f/.test(r))).toEqual([]);
  await page.$eval('#far', (el) => el.scrollIntoView());
  await expect.poll(() => requested.filter((r) => /^f/.test(r))).toEqual(['f1', 'f2']);
});

test('#5 markup: banners in links fill the slide; the badge icon keeps its own size', async ({ page }) => {
  await open(page, 'cms', 1280);
  const sizes = await page.$eval('#top .swishy__set--live', (set) => {
    const s = set.getBoundingClientRect();
    const banner = set.querySelector('.swishy__slide--active a > img')?.getBoundingClientRect() as DOMRect;
    const icon = set.querySelector('.cms-badge img')?.getBoundingClientRect() as DOMRect;
    return [banner.width === s.width && banner.height === s.height, `${icon.width}x${icon.height}`];
  });
  expect(sizes).toEqual([true, '24x24']);
});

test('#7 dialog: autoplay waits while it is open, ←/→ in it change nothing, and it resumes on close', async ({
  page,
}) => {
  await page.clock.install();
  await open(page, 'cms', 1280);
  await expect.poll(async () => (await running(page)).timers).toBe(1);
  await page.click('#top .cms-info');
  await expect(page.locator('#cms-terms')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.clock.fastForward(DELAY * 3);
  expect((await state(page)).active).toBe(0);
  await page.click('#cms-terms button');
  // Away from the slider (hover pauses autoplay). Clicking the button may have scrolled the page.
  await page.hover('.site');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.clock.fastForward(DELAY);
  expect(await state(page)).toEqual({ active: 1, caption: 'Desktop offer 2' });
});

test('#1 CLS is 0 across load, autoplay steps with captions, the dialog, slide changes and a breakpoint switch', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { cls: number }).cls = 0;
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift')) return;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!e.hadRecentInput) (window as unknown as { cls: number }).cls += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.clock.install();
  await open(page, 'cms', 1280);
  const supported = await page.evaluate(() =>
    PerformanceObserver.supportedEntryTypes.includes('layout-shift'),
  );
  test.skip(!supported, 'This engine does not implement the Layout Instability API (layout-shift entries)');
  await page.waitForLoadState('load');
  for (let i = 0; i < 3; i++) await page.clock.fastForward(DELAY);
  await page.click('#top .cms-info');
  await page.click('#cms-terms button');
  await page.click('#top .swishy__arrow--next');
  await page.click('#top .swishy__dot >> nth=0');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => state(page)).toMatchObject({ caption: 'Mobile offer 1' });
  await page.clock.fastForward(DELAY);
  await page.clock.runFor(1000);
  expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBe(0);
});

test('destroy() on both sliders leaves no timer, observer or Swishy listener, and is repeatable', async ({
  page,
}) => {
  await open(page, 'cms', 1280);
  await page.waitForLoadState('load');
  const destroy = () =>
    page.evaluate(() => {
      const { swishy } = (window as unknown as TestWindow).Swishy;
      for (const el of document.querySelectorAll<HTMLElement>('[data-swishy]')) swishy(el).destroy();
    });
  await destroy();
  const after = await running(page);
  expect(after).toMatchObject({ timers: 0, observers: 0 });
  await page.evaluate(() => (window as unknown as TestWindow).Swishy.init());
  await destroy();
  expect(await running(page)).toEqual(after);
  expect(await page.locator('.swishy__nav, .swishy__toggle, .swishy__set--live').count()).toBe(0);
});

/**
 * A real-sized, detailed banner (an SVG, so no binary files). Chrome skips low-detail images (few bytes per
 * displayed pixel) as LCP candidates, so a plain one-colour SVG would never be the LCP element.
 */
const BANNER = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">${Array.from(
  { length: 400 },
  (_, i) =>
    `<rect x="${(i * 37) % 1600}" y="${(i * 53) % 900}" width="${40 + (i % 9) * 7}" height="${30 + (i % 7) * 9}" fill="#${((i * 2654435761) % 0xffffff).toString(16).padStart(6, '0')}"/>`,
).join('')}</svg>`;

/** Loads the page on a phone-width viewport with a 4x slower CPU and a slow network; returns its LCP in ms. */
async function lcp(page: Page, withSwishy: boolean): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Slow 4G for the server's files; images are answered by the route below, with the same added latency.
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route('**/img/**', async (route) => {
    await new Promise((r) => setTimeout(r, 150));
    await route.fulfill({ contentType: 'image/svg+xml', body: BANNER });
  });
  if (!withSwishy) await page.route('**/dist/*.js', (route) => route.abort());
  await page.addInitScript(() => {
    new PerformanceObserver((list) => {
      (window as unknown as { lcp: number }).lcp = list.getEntries().at(-1)?.startTime ?? 0;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  await page.goto('/tests/fixtures/cms.html');
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  return page.evaluate(() => (window as unknown as { lcp: number }).lcp);
}

test('LCP with Swishy is within noise of the same page without it (phone, 4x CPU, slow 4G, median of 5)', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'CPU and network throttling and LCP entries are Chromium-only');
  test.slow();
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[2] as number;
  const runs: Record<'with' | 'without', number[]> = { with: [], without: [] };
  for (let i = 0; i < 5; i++) {
    for (const key of ['with', 'without'] as const) {
      const context = await browser.newContext();
      runs[key].push(await lcp(await context.newPage(), key === 'with'));
      await context.close();
    }
  }
  const [withSwishy, without] = [median(runs.with), median(runs.without)];
  console.log(`LCP median: with ${withSwishy.toFixed(0)} ms, without ${without.toFixed(0)} ms`);
  expect(withSwishy).toBeGreaterThan(0);
  expect(Math.abs(withSwishy - without)).toBeLessThanOrEqual(Math.max(without * 0.05, 10));
});

test('INP < 100 ms on a 4x slower CPU for arrow, dot, key and swipe, with the change listener attached', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'CPU throttling and Event Timing interactionId are Chromium-only here',
  );
  await page.addInitScript(() => {
    (window as unknown as { inp: number }).inp = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { interactionId: number })[]) {
        const w = window as unknown as { inp: number };
        if (e.interactionId) w.inp = Math.max(w.inp, e.duration);
      }
    }).observe({ type: 'event', durationThreshold: 16, buffered: true } as PerformanceObserverInit);
  });
  await open(page, 'cms', 1280);
  await page.waitForLoadState('load');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.click('#top .swishy__arrow--next');
  await page.click('#top .swishy__dot >> nth=2');
  await page.focus('#top .swishy__slide--active a');
  await page.keyboard.press('ArrowLeft');
  const box = (await page.locator('#top .swishy__set--live').boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const inp = await page.evaluate(() => (window as unknown as { inp: number }).inp);
  console.log(`INP (worst interaction): ${inp} ms`);
  expect(
    await page.evaluate(() => (window as unknown as { cmsAnalytics: number[] }).cmsAnalytics.length),
  ).toBe(4);
  expect(inp).toBeLessThan(100);
});
