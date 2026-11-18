import { expect, type Page, test } from '@playwright/test';
import { startCacheServer } from './cache-server.mjs';
import { call, open } from './helpers.js';

// Fixture images: d1, d2 (desktop set), m1, m2 (mobile set), s1, s2, s3 (shared set). Slide 1 of each set uses a
// real src (the desktop/mobile ones behind the <picture> data-URI recipe); the others use data-src.

/** Waits until the page is quiet, so "not requested" means it was really never requested. */
const settle = async (page: Page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
};

const sorted = (list: string[]) => [...list].sort();

for (const [fixture, width, want] of [
  ['both', 1280, ['d1', 'd2']],
  ['both', 390, ['m1', 'm2']],
  ['desktop', 1280, ['d1', 'd2']],
  ['desktop', 390, []],
  ['mobile', 1280, []],
  ['mobile', 390, ['m1', 'm2']],
  ['shared', 1280, ['s1', 's2']],
  ['shared', 390, ['s1', 's2']],
] as const) {
  test(`${fixture} at ${width} px: only the matching set's banner 1 + 1 ahead download`, async ({ page }) => {
    const requested = await open(page, fixture, width);
    await settle(page);
    expect(sorted(requested)).toEqual(want);
  });
}

for (const [preload, want] of [
  [0, ['s1']],
  [1, ['s1', 's2']],
  [2, ['s1', 's2', 's3']],
] as const) {
  test(`preload ${preload} loads exactly that many banners ahead`, async ({ page }) => {
    const requested = await open(page, 'shared', 1280, { attrs: `data-swishy-preload="${preload}"` });
    await settle(page);
    expect(sorted(requested)).toEqual(want);
  });
}

test('preloaded banners load at low priority', async ({ page }) => {
  await open(page, 'shared', 1280);
  await settle(page);
  expect(
    await page.$$eval('.swishy__slide img', (imgs) => imgs.map((i) => (i as HTMLImageElement).fetchPriority)),
  ).toEqual(['auto', 'low', 'auto']);
});

test('a slider below the fold preloads nothing until it is scrolled near', async ({ page }) => {
  const requested = await open(page, 'shared', 1280, { belowFold: true });
  await settle(page);
  expect(sorted(requested)).toEqual(['s1']);
  await page.locator('[data-swishy]').scrollIntoViewIfNeeded();
  await expect.poll(() => sorted(requested)).toEqual(['s1', 's2']);
});

test('goTo(i) loads that banner, the one after it and the one before it, each only once', async ({
  page,
}) => {
  const requested = await open(page, 'shared', 1280, { attrs: 'data-swishy-preload="0"' });
  await settle(page);
  await call(page, 'goTo', 2);
  await expect.poll(() => sorted(requested)).toEqual(['s1', 's2', 's3']);
  for (const i of [0, 1, 2, 0]) await call(page, 'goTo', i);
  await settle(page);
  expect(sorted(requested)).toEqual(['s1', 's2', 's3']);
});

test('the set that starts on a breakpoint switch loads only its own banners', async ({ page }) => {
  const requested = await open(page, 'both', 1280);
  await settle(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => sorted(requested)).toEqual(['d1', 'd2', 'm1', 'm2']);
});

test.describe('with normal cache headers (real server, no page.route)', () => {
  let server: Awaited<ReturnType<typeof startCacheServer>>;
  test.beforeAll(async () => {
    server = await startCacheServer();
  });
  test.afterAll(() => server.close());

  test('crossing 768 px back and forth downloads each banner once', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${server.url}/tests/fixtures/both.html`);
    await settle(page);
    for (const width of [390, 1280, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await settle(page);
    }
    expect(sorted(server.served)).toEqual(['d1', 'd2', 'm1', 'm2']);
  });
});
