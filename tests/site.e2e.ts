import { expect, type Page, test } from '@playwright/test';

// The docs site as GitHub Pages serves it (_site/, assembled by `node scripts/build.mjs --site`).
const SITE = 'http://localhost:8004';
const PAGES = ['/', '/docs.html', '/compare.html', '/demo/', '/playground/'];

const problems = (page: Page) => {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(e.message));
  page.on('console', (m) => m.type() === 'error' && out.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && out.push(`${r.status()} ${r.url()}`));
  return out;
};

for (const path of PAGES) {
  test(`${path}: loads with no errors, one h1, unique ids, real sizes and no sideways scroll on a phone`, async ({
    page,
  }) => {
    const errors = problems(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(SITE + path);
    await page.waitForLoadState('load');
    expect(errors).toEqual([]);
    expect(await page.locator('h1').count()).toBe(1);
    const ids = await page.$$eval('[id]', (els) => els.map((el) => el.id));
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(await page.content()).not.toContain('{{');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('every link between the pages resolves', async ({ page, request }) => {
  const links = new Set<string>();
  for (const path of PAGES) {
    await page.goto(SITE + path);
    for (const href of await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href))) {
      const url = new URL(href);
      if (url.origin === SITE) links.add(url.origin + url.pathname);
    }
  }
  const broken: string[] = [];
  for (const link of links) {
    const response = await request.get(link);
    if (!response.ok()) broken.push(`${response.status()} ${link}`);
  }
  expect(broken).toEqual([]);
});

test('home: every size shown is within the budget shown', async ({ page }) => {
  await page.goto(`${SITE}/`);
  const lines = await page.locator('.bars small').allTextContents();
  expect(lines).toHaveLength(3);
  for (const line of lines) {
    const [size = 0, budget = 0] = (line.match(/[\d,]+(?= B)/g) ?? []).map((n) => +n.replace(',', ''));
    expect(size, line).toBeGreaterThan(0);
    expect(size, line).toBeLessThanOrEqual(budget);
  }
});

test('home: the ledger shows what this screen downloaded, and the other set costs 0 B', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${SITE}/`);
  await page.waitForLoadState('load');
  const ledger = (name: string) => page.locator(`.ledger [data-set="${name}"] dd`);
  await expect(ledger('screen')).toHaveText('the desktop set');
  await expect(ledger('desktop')).toContainText(/^[12] of 3/);
  await expect(ledger('mobile')).toHaveText('0 B');
});

test('home: CLS is 0 while it loads, fills the ledger and autoplays', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium implements layout-shift entries');
  await page.addInitScript(() => {
    (window as unknown as { cls: number }).cls = 0;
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
  await page.goto(`${SITE}/`);
  await page.waitForLoadState('load');
  await page.clock.fastForward(13_000);
  await page.clock.runFor(1000);
  expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBe(0);
});
