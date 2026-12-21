import { expect, type Page, test } from '@playwright/test';

// The site's Demo and Playground pages (_site/, served on 8004). They are what people try first, so they must never
// break silently: every demo starts, every code box rebuilds its slider, and every Playground control writes the
// HTML it needs.
const SITE = 'http://localhost:8004';

const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  return errors;
};

test.describe('demo page', () => {
  test('every demo starts and has its code under it', async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/`);
    await page.waitForLoadState('load');
    const report = await page.$$eval('.demo', (demos) =>
      demos.map((d) => {
        const sliders = [...d.querySelectorAll('.live .swishy, .live [data-swishy]')];
        // Swishy makes every slider it starts a labelled region.
        const started = sliders.filter((s) => s.getAttribute('role') === 'region').length;
        return `${d.id}: ${started}/${sliders.length}${d.querySelector('details.code textarea') ? '' : ' no code'}`;
      }),
    );
    const bad = report.filter((r) => !/: (\d+)\/\1$/.test(r));
    expect(bad).toEqual([]);
    expect(report.length).toBeGreaterThan(25);
    expect(errors).toEqual([]);
  });

  test('images of different shapes: every image is as tall as the first', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/#shapes`);
    const row = page.locator('#shapes .swishy');
    await expect(row.locator('.swishy__nav')).toHaveCount(1);
    await expect
      .poll(() =>
        row.evaluate((r) =>
          [...r.querySelectorAll(':scope > :not(.swishy__copy) img')].map((i) =>
            Math.round(i.getBoundingClientRect().height),
          ),
        ),
      )
      .toEqual([360, 360, 360, 360]);
  });

  test("every demo's code is rebuilt in full: no tag or attribute is left out, and the HTML stays the same", async ({
    page,
  }) => {
    await page.goto(`${SITE}/demo/`);
    const report = await page.$$eval('.demo textarea[name="html"]', (boxes) =>
      boxes.map((box) => {
        const value = (box as HTMLTextAreaElement).value;
        const { nodes, skipped } = (
          window as unknown as { safeHtml: (h: string) => { nodes: Node; skipped: string[] } }
        ).safeHtml(value);
        const out = document.createElement('div');
        out.append(nodes);
        const plain = (html: string) => html.replace(/\s+/g, ' ').trim();
        return skipped.length || plain(out.innerHTML) !== plain(value)
          ? `${box.closest('.demo')?.id}: ${skipped.join(', ') || 'changed'}`
          : '';
      }),
    );
    expect(report.filter(Boolean)).toEqual([]);
  });

  test('editing the code rebuilds the slider; Reset puts it back', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/`);
    const demo = page.locator('#step');
    await demo.locator('summary').click();
    const box = demo.locator('textarea[name="html"]');
    const perView = () =>
      demo
        .locator('.live .swishy')
        .evaluate((el) => getComputedStyle(el).getPropertyValue('--swishy-per-view').trim());
    expect(await perView()).toBe('3');
    await box.fill((await box.inputValue()).replace('--swishy-per-view: 3', '--swishy-per-view: 2'));
    await expect.poll(perView).toBe('2');
    await expect(demo.locator('.msg')).toContainText('1 slider started');
    // Rebuilt, not doubled: one set of controls.
    expect(await demo.locator('.swishy__nav').count()).toBe(1);
    await demo.getByRole('button', { name: 'Reset' }).click();
    await expect.poll(perView).toBe('3');
  });

  test('a demo with JavaScript runs it again after an edit', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/`);
    const demo = page.locator('#later');
    await demo.locator('summary').click();
    const js = demo.locator('textarea[name="js"]');
    await js.fill(`${await js.inputValue()}\ndocument.getElementById('add-row').click();`);
    await expect(demo.locator('#later-box .swishy .swishy__nav')).toHaveCount(1);
  });

  test('the API buttons drive the slider and its events show in the log', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/`);
    const demo = page.locator('#api');
    await demo.getByRole('button', { name: 'next()' }).click();
    await expect(demo.locator('#log')).toContainText('swishy:change');
    await demo.getByRole('button', { name: 'index()' }).click();
    await expect(demo.locator('#log')).toContainText('index() returned 2');
  });

  for (const [width, mine, other] of [
    [1280, 'desktop', 'mobile'],
    [390, 'mobile', 'desktop'],
  ] as const)
    test(`banner sets at ${width} px: only ${mine} banners download`, async ({ page }) => {
      const banners: string[] = [];
      page.on('request', (r) => {
        const name = r.url().split('/').pop() ?? '';
        if (/^(desktop|mobile)-/.test(name)) banners.push(name);
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${SITE}/demo/#sets`);
      await page.waitForLoadState('load');
      await expect(page.locator('#sets .swishy__set--live')).toHaveCount(1);
      await expect.poll(() => banners.some((b) => b.startsWith(mine))).toBe(true);
      expect(banners.filter((b) => b.startsWith(other))).toEqual([]);
    });
});

test.describe('playground', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/playground/`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('#live .swishy .swishy__nav')).toHaveCount(1);
  });

  const html = (page: Page) => page.locator('#markup').inputValue();
  const control = (page: Page, key: string) => page.locator(`[aria-labelledby="pg-${key}"]`);

  test('starts from the bare minimum, with live numbers', async ({ page }) => {
    const errors = watch(page);
    await page.reload();
    expect((await html(page)).split('\n')[0]).toBe('<section class="swishy" aria-label="Playground">');
    await expect(page.locator('[data-card="js"] strong')).toHaveText(/kB$/);
    await expect(page.locator('[data-card="init"] strong')).toHaveText(/ms$/);
    await expect(page.locator('[data-card="state"] strong')).toHaveText('1 / 8');
    await expect(page.locator('#log')).toContainText('swishy:init 8 slides');
    expect(errors).toEqual([]);
  });

  test('a control writes the attribute into the HTML and rebuilds the slider', async ({ page }) => {
    await control(page, 'effect').getByRole('button', { name: 'Focus' }).click();
    expect(await html(page)).toContain('data-swishy-effect="focus"');
    await expect(page.locator('#live .swishy')).toHaveAttribute('data-swishy-effect', 'focus');
    // Options that can't apply are greyed out, with the reason shown.
    await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-perView') })).toContainText(
      'Focus shows one slide',
    );
    await control(page, 'effect').getByRole('button', { name: 'Slide' }).click();
    expect(await html(page)).not.toContain('data-swishy-effect');
  });

  test('a slider writes a CSS variable; × removes it again', async ({ page }) => {
    const gap = control(page, 'gap');
    await gap.fill('24');
    await expect.poll(() => html(page)).toContain('style="--swishy-gap: 24px;"');
    await expect
      .poll(() => page.locator('#live .swishy').evaluate((el) => getComputedStyle(el).columnGap))
      .toBe('24px');
    await page
      .locator('.pg-row', { has: page.locator('#pg-gap') })
      .getByTitle('Back to the default')
      .click();
    expect(await html(page)).not.toContain('style=');
  });

  test('a new button size clears the arrow width and height, so the arrows follow it again', async ({
    page,
  }) => {
    const arrow = page.locator('#live .swishy__arrow--next');
    const box = () =>
      arrow.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [Math.round(r.width), Math.round(r.height)];
      });
    await control(page, 'arrowW').fill('80');
    await control(page, 'arrowH').fill('60');
    await expect.poll(box).toEqual([80, 60]);
    await control(page, 'size').fill('56');
    await expect.poll(() => html(page)).toContain('style="--swishy-size: 56px;"');
    expect(await html(page)).not.toContain('--swishy-arrow-');
    await expect.poll(box).toEqual([56, 56]);
  });

  test('Mixed shapes: the first image sets the height, Natural turns it off and greys out the fit', async ({
    page,
  }) => {
    const errors = watch(page);
    const heights = () =>
      page.$$eval('#live .swishy > :not(.swishy__copy, .swishy__nav) img', (imgs) =>
        imgs.map((i) => Math.round(i.getBoundingClientRect().height)),
      );
    await control(page, 'kind').getByRole('button', { name: 'Mixed shapes' }).click();
    for (const name of ['wide-1', 'photo-2', 'mobile-3', 'desktop-4'])
      expect(await html(page)).toContain(`/${name}.svg`);
    await expect(control(page, 'kind').getByRole('button', { name: 'Mixed shapes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect.poll(async () => new Set(await heights()).size).toBe(1);
    await control(page, 'height')
      .getByRole('button', { name: /natural/ })
      .click();
    expect(await html(page)).toContain('data-swishy-height="natural"');
    await expect.poll(async () => new Set(await heights()).size).toBeGreaterThan(1);
    await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-fit') })).toContainText('own shape');
    await control(page, 'kind').getByRole('button', { name: 'Cards' }).click();
    await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-height') })).toContainText(
      'just an image',
    );
    expect(errors).toEqual([]);
  });

  test('editing the HTML moves the controls; edits survive a reload; Reset starts again', async ({
    page,
  }) => {
    const box = page.locator('#markup');
    await box.fill(
      (await html(page)).replace(
        'aria-label="Playground"',
        'aria-label="Playground" data-swishy-loop="false"',
      ),
    );
    await expect(control(page, 'loop')).not.toBeChecked();
    await expect(page.locator('#live .swishy__arrow--prev')).toBeDisabled();
    await page.reload();
    await expect(control(page, 'loop')).not.toBeChecked();
    await page.getByRole('button', { name: 'Reset everything' }).click();
    await expect(control(page, 'loop')).toBeChecked();
    expect(await html(page)).not.toContain('data-swishy-loop');
  });

  test('HTML typed in the box never runs scripts, inline handlers or script links', async ({ page }) => {
    const box = page.locator('#markup');
    await box.fill(
      (await html(page)).replace(
        '<div>',
        '<div><img src="nothing.svg" onerror="window.ran = 1" alt=""><script>window.ran = 2</script><a href="javascript:window.ran = 3">x</a>',
      ),
    );
    await expect(page.locator('#live a')).toHaveCount(1);
    await page.locator('#live a').click();
    expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
    expect(await page.locator('#live script').count()).toBe(0);
    await expect(page.locator('#msg')).toContainText('Left out: onerror, <script>, href.');
    await expect(page.locator('#live .swishy .swishy__nav')).toHaveCount(1);
  });

  test('the slides control rewrites the slides; moving the slider is logged', async ({ page }) => {
    await control(page, 'kind').getByRole('button', { name: 'Cards' }).click();
    await control(page, 'count').fill('4');
    await expect(page.locator('#live .swishy > .card')).toHaveCount(4);
    await page.locator('#live .swishy__arrow--next').click();
    await expect(page.locator('#log')).toContainText('swishy:change slide 2 (was 1) of 4');
    await expect(page.locator('[data-card="state"] strong')).toHaveText('2 / 4');
  });
});
