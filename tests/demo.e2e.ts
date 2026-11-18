import { expect, test } from '@playwright/test';

// The demo is what people try first, so it must never break silently. Fails on any page error,
// console error or CSP violation, on a set that doesn't start, a banner that doesn't load, a broken settings form,
// or a banner from the other screen size being downloaded.
for (const [width, prefix] of [
  [1280, 'desktop'],
  [390, 'mobile'],
] as const) {
  test(`demo at ${width} px: starts, slides, applies settings, loads only ${prefix} banners`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (e) =>
        console.error(`CSP ${e.violatedDirective}`),
      ),
    );
    const banners: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/demo/img/')) banners.push(r.url().split('/').pop() ?? '');
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/demo/');

    const shown = () =>
      page.$eval(
        '.swishy__set--live .swishy__slide--active img',
        (img) => `${(img as HTMLImageElement).alt}:${(img as HTMLImageElement).naturalWidth > 1}`,
      );
    const label = prefix === 'desktop' ? 'Desktop' : 'Mobile';
    await expect.poll(shown).toBe(`${label} 1:true`);

    // The cost panel fills in, and the page never shifts (its own CLS reading, where the browser measures it).
    const stat = (name: string) => page.locator(`#stat-${name}`);
    await expect(stat('total')).toHaveText(/^\d+\.\d\d kB$/);
    await expect(stat('js')).toContainText('swishy.iife.js: ');
    await expect(stat('banners')).toHaveText(new RegExp(`^2 of 8, .*${prefix}-1\\.svg, ${prefix}-2\\.svg$`));
    await expect(stat('requests')).toHaveText('2 files + 2 banners = 4');
    await expect(stat('cls')).toHaveText(/^(0\.000|not measured in this browser)$/);
    await expect(stat('lcp')).toHaveText(
      /^(\d+ ms \((banner "(Desktop|Mobile) 1"|\w+ text)\)|not measured in this browser)$/,
    );
    await expect(page.locator('#autoplay-state')).toHaveText(/^Autoplay is off\./);
    await page.evaluate(() =>
      (window as unknown as { Swishy: { swishy(el: HTMLElement): { next(): void } } }).Swishy.swishy(
        document.getElementById('demo') as HTMLElement,
      ).next(),
    );
    await expect.poll(shown).toBe(`${label} 2:true`);

    await page.selectOption('select[name=effect]', 'fade');
    await Promise.all([page.waitForURL(/effect=fade/), page.click('button[type=submit]')]);
    await expect(page.locator('#demo')).toHaveClass('swishy swishy--fade');
    await expect(page.locator('#markup')).toContainText('data-swishy-effect="fade"');

    expect(banners.every((b) => b.startsWith(prefix))).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('demo autoplay panel: counts down, stops on hover, restarts from the full delay', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/demo/?autoplay=4000');
  const state = page.locator('#autoplay-state');
  const log = page.locator('#autoplay-log');
  await expect(state).toHaveText(/^Next slide in \d\.\d s \(delay 4000 ms\)$/);
  await expect(log).toContainText('timer started: full 4000 ms');

  await page.hover('#demo');
  await expect(state).toHaveText(/^Paused: no timer running \(.*mouse over the slider.*\)$/);
  await expect(log).toContainText('early');
  await page.mouse.move(0, 0);
  await expect(state).toHaveText(/^Next slide in /);
  await expect(log.locator('li').first()).toContainText('timer started: full 4000 ms');
  expect(errors).toEqual([]);
});
