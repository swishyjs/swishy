import { expect, test } from '@playwright/test';
import { call, events, live, open, running, type TestWindow, TOTAL } from './helpers.js';

test('loads under a strict CSP with no errors or violations', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  await open(page, 'both', 1280);

  expect(errors).toEqual([]);
});

for (const [fixture, width, want] of [
  ['both', 1280, ['desktop']],
  ['both', 390, ['mobile']],
  ['desktop', 1280, ['desktop']],
  ['desktop', 390, []],
  ['mobile', 1280, []],
  ['mobile', 390, ['mobile']],
  ['shared', 1280, ['shared']],
  ['shared', 390, ['shared']],
] as const) {
  test(`${fixture} at ${width} px: only the matching set starts`, async ({ page }) => {
    await open(page, fixture, width);
    expect(await live(page)).toEqual(want);
    expect(await events(page)).toEqual(want.map((name) => `init:${name}:${TOTAL[name]}`));
  });
}

test('crossing 768 px stops one set and starts the other, both ways', async ({ page }) => {
  await open(page, 'both', 1280);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => live(page)).toEqual(['mobile']);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => live(page)).toEqual(['desktop']);
  expect((await events(page)).sort()).toEqual(
    ['init:desktop:2', 'destroy:desktop', 'init:mobile:2', 'destroy:mobile', 'init:desktop:2'].sort(),
  );
});

test('resizing without crossing 768 px does nothing', async ({ page }) => {
  await open(page, 'both', 1280);
  for (const width of [1000, 800, 1440]) await page.setViewportSize({ width, height: 800 });
  await page.waitForTimeout(300);
  expect(await events(page)).toEqual(['init:desktop:2']);
});

test('a shared set ignores the breakpoint', async ({ page }) => {
  await open(page, 'shared', 1280);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  expect(await events(page)).toEqual(['init:shared:3']);
});

test('swishy() returns the existing instance; destroy() stops the set and all listeners', async ({
  page,
}) => {
  await open(page, 'both', 1280);
  const same = await page.evaluate(() => {
    const { swishy } = (window as unknown as TestWindow).Swishy;
    const el = document.querySelector<HTMLElement>('[data-swishy]') as HTMLElement;
    const a = swishy(el);
    const b = swishy(el);
    a.destroy();
    return a === b;
  });
  expect(same).toBe(true);
  expect(await live(page)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  expect(await events(page)).toEqual(['init:desktop:2', 'destroy:desktop']);
});

test('200 breakpoint switches, then destroy(), leave nothing running', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'both', 1280);
  await page.waitForLoadState('load');
  // The preload observer disconnects itself once it has loaded the banner ahead.
  await expect.poll(async () => (await running(page)).observers).toBe(0);
  const baseline = await running(page);

  for (let i = 0; i < 200; i++) {
    const mobile = i % 2 === 0;
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 800 });
    await expect.poll(() => live(page)).toEqual([mobile ? 'mobile' : 'desktop']);
  }
  await expect.poll(() => running(page)).toEqual(baseline);

  const destroy = () =>
    page.evaluate(() =>
      (window as unknown as TestWindow).Swishy.swishy(
        document.querySelector('[data-swishy]') as HTMLElement,
      ).destroy(),
    );
  await destroy();
  const afterDestroy = await running(page);
  expect(afterDestroy.observers).toBe(0);
  expect(afterDestroy.listeners).toBeLessThan(baseline.listeners);
  for (let i = 0; i < 20; i++) {
    await call(page, 'next');
    await destroy();
  }
  expect(await running(page)).toEqual(afterDestroy);
});

test('CLS is 0 across load, start, slide changes and breakpoint switches', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { cls: number; clsSupported: boolean };
    w.cls = 0;
    w.clsSupported = PerformanceObserver.supportedEntryTypes.includes('layout-shift');
    if (!w.clsSupported) return;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.cls += (entry as PerformanceEntry & { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await open(page, 'both', 1280);
  const supported = await page.evaluate(() => (window as unknown as { clsSupported: boolean }).clsSupported);
  test.skip(!supported, 'This engine does not implement the Layout Instability API (layout-shift entries)');
  await page.waitForLoadState('networkidle');
  for (let i = 0; i < 3; i++) await call(page, 'next');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => live(page)).toEqual(['mobile']);
  await call(page, 'next');
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the matching set shows slide 1 only, at the reserved height', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route('**/img/**', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
    );
    await page.goto('/tests/fixtures/both.html');
    const state = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.swishy__set')].map((set) => ({
        display: getComputedStyle(set).display,
        ratio: Math.round((set.offsetWidth / set.offsetHeight) * 100) / 100,
        slides: [...set.children].map((s) => getComputedStyle(s).visibility),
      })),
    );
    // The fixtures set no --swishy-ratio, so the default 16 / 9 (1.78) applies.
    expect(state).toEqual([
      { display: 'grid', ratio: 1.78, slides: ['visible', 'hidden'] },
      { display: 'none', ratio: Number.NaN, slides: ['visible', 'hidden'] },
    ]);
  });

  test('a non-slide element between slides does not show slide 2', async ({ page }) => {
    await page.route('**/img/**', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
    );
    await page.goto('/tests/fixtures/extras.html');
    expect(
      await page.$$eval('.swishy__slide', (slides) => slides.map((s) => getComputedStyle(s).visibility)),
    ).toEqual(['visible', 'hidden', 'hidden']);
  });
});

test('only .swishy__slide children are slides; other children of a set are left alone', async ({ page }) => {
  await open(page, 'extras', 1280);
  for (let i = 0; i < 4; i++) await call(page, 'next');
  expect(await events(page)).toEqual([
    'init:shared:3',
    'change:shared:1:0:3',
    'change:shared:2:1:3',
    'change:shared:0:2:3',
    'change:shared:1:0:3',
  ]);
  expect(await page.locator('.swishy__dot').count()).toBe(3);
  expect(
    await page.$$eval('.extra', (extras) =>
      extras.map((e) => `${e.className}|${e.getAttributeNames().join()}`),
    ),
  ).toEqual(['extra|class,hidden', 'extra|class,hidden', 'extra|class,hidden']);
});

test('an invalid effect name falls back to slide instead of breaking start-up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'shared', 1280, { attrs: 'data-swishy-effect="fade zoom"' });
  expect(await live(page)).toEqual(['shared']);
  expect(await page.$eval('[data-swishy]', (el) => el.className)).toBe('swishy swishy--slide');
  expect(errors).toEqual([]);
});

test('the <script> build can be pasted at the top of a combined file without making the rest strict', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A theme bundle: Swishy first, then an older script that relies on sloppy mode (assigning an undeclared
  // variable throws in strict mode).
  await page.route('**/combined.js', async (route) => {
    const swishy = await (
      await route.fetch({ url: route.request().url().replace('combined.js', 'dist/swishy.iife.js') })
    ).text();
    await route.fulfill({
      contentType: 'text/javascript',
      body: `${swishy}\nsloppyGlobal = 'still works';\nwindow.themeLoaded = sloppyGlobal;\n`,
    });
  });
  await page.route('**/combined.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><section class="swishy" data-swishy><div class="swishy__set"><div class="swishy__slide">1</div><div class="swishy__slide">2</div></div></section><script src="/combined.js"></script>',
    }),
  );
  await page.goto('/combined.html');
  expect(await page.evaluate(() => (window as unknown as { themeLoaded?: string }).themeLoaded)).toBe(
    'still works',
  );
  expect(await page.locator('.swishy__set--live').count()).toBe(1);
  expect(errors).toEqual([]);
});

test('in a combined deferred file, a plugin module registered after Swishy still runs for every slider', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A plugin's single file: Swishy first, then the plugin's own module. Loaded with defer, so the document is
  // already parsed when it runs.
  await page.route('**/plugin.js', async (route) => {
    const swishy = await (
      await route.fetch({ url: route.request().url().replace('plugin.js', 'dist/swishy.iife.js') })
    ).text();
    await route.fulfill({
      contentType: 'text/javascript',
      body: `${swishy}\nwindow.Swishy.use((ctx) => { ctx.set.dataset.plugin = 'ran'; });\n`,
    });
  });
  await page.route('**/plugin.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><script defer src="/plugin.js"></script><section class="swishy" data-swishy><div class="swishy__set"><div class="swishy__slide">1</div><div class="swishy__slide">2</div></div></section>',
    }),
  );
  await page.goto('/plugin.html');
  await expect(page.locator('.swishy__set--live')).toHaveCount(1);
  expect(await page.locator('.swishy__set').getAttribute('data-plugin')).toBe('ran');
  expect(errors).toEqual([]);
});

test('no unload, beforeunload or pagehide listeners (they can block the back/forward cache)', async ({
  page,
}) => {
  await open(page, 'both', 1280, { attrs: 'data-swishy-autoplay="5000"' });
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => live(page)).toEqual(['mobile']);
  const types = await page.evaluate(() => (window as unknown as TestWindow).swishyListenerTypes);
  expect(types.filter((t) => /unload|pagehide/.test(t))).toEqual([]);
  expect(types).toEqual(expect.arrayContaining(['change', 'keydown', 'visibilitychange']));
});

test('a set that starts after the page has loaded adds no load listener', async ({ page }) => {
  await open(page, 'both', 1280);
  await page.waitForLoadState('load');
  const added = await page.evaluate(() => {
    const types: string[] = [];
    const { addEventListener: add } = window;
    window.addEventListener = ((type: string, ...rest: [EventListener, AddEventListenerOptions]) => {
      types.push(type);
      add.call(window, type, ...rest);
    }) as typeof window.addEventListener;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    swishy(el).destroy();
    swishy(el);
    window.addEventListener = add;
    return types;
  });
  expect(added).toEqual([]);
});
