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

  test('Mixed aspect ratios: the first photo sets the height; Max height cuts every slide; Natural greys out the fit', async ({
    page,
  }) => {
    const errors = watch(page);
    const heights = () =>
      page.$$eval('#live .swishy > :not(.swishy__copy, .swishy__nav) img', (imgs) =>
        imgs.map((i) => Math.round(i.getBoundingClientRect().height)),
      );
    const mixed = control(page, 'kind').getByRole('button', { name: 'Mixed aspect ratios' });
    await mixed.click();
    for (const name of ['1', 'square', '2', 'tall', '3', 'wide', '4'])
      expect(await html(page)).toContain(`img/rockies-${name}.webp`);
    await expect(mixed).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => new Set(await heights()).size).toBe(1);
    await control(page, 'maxH').fill('200');
    await expect.poll(() => html(page)).toContain('--swishy-max-height: 200px');
    await expect.poll(heights).toEqual([200, 200, 200, 200, 200, 200, 200, 200]);
    await control(page, 'height')
      .getByRole('button', { name: /natural/ })
      .click();
    expect(await html(page)).toContain('data-swishy-height="natural"');
    await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-fit') })).toContainText(
      'own aspect ratio',
    );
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

test.describe('gallery parts and typed values', () => {
  const errorsOf = watch;
  test('demo: thumbnails, counter, preview and full screen follow each other', async ({ page }) => {
    const errors = errorsOf(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/demo/`);
    const gallery = page.locator('#gallery-thumbs');
    await gallery.locator('.g-thumbs > :nth-child(5) a').click();
    await expect(gallery.locator('.g-count')).toHaveText('4 of 10');
    await expect(gallery.locator('.g-thumbs > [aria-current]')).toHaveCount(1);
    // Everything together: one arrow moves all four parts.
    const all = page.locator('#gallery-full');
    await all.locator('#photos-3 .swishy__arrow--next').click();
    await expect(all.locator('.all-count')).toHaveText('2 of 10');
    await expect(all.locator('.all-side [aria-current] img').first()).toHaveAttribute('alt', 'Sample 3');
    await expect(all.locator('.all-side [aria-current] img').last()).toHaveAttribute('alt', 'Sample 4');
    await expect(all.locator('.all-thumbs > [aria-current] img')).toHaveAttribute('alt', 'Sample 2');
    // The other layout: the next two photos on the right, as tall as the big one. A click on one goes there.
    const two = page.locator('#gallery-previews');
    await two.scrollIntoViewIfNeeded();
    const small = two.locator('.p-side > .swishy');
    await expect(small.first().locator('[aria-current] img')).toHaveAttribute('alt', 'Sample 2');
    await small.last().click();
    await expect(two.locator('.p-count')).toHaveText('3 of 10');
    await expect(small.first().locator('[aria-current] img')).toHaveAttribute('alt', 'Sample 4');
    await expect(small.last().locator('[aria-current] img')).toHaveAttribute('alt', 'Sample 5');
    const height = (sel: string) => two.locator(sel).evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs((await height('#photos-2')) - (await height('.p-side')))).toBeLessThan(2);
    // Whole pixels, so no line of the next photo shows at the big photo's edge.
    expect((await two.locator('#photos-2').evaluate((el) => el.getBoundingClientRect().width)) % 1).toBe(0);
    // On the form slide the counter is invisible but keeps its space: the thumbnails don't jump.
    const top = () => gallery.locator('.g-thumbs').evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const before = await top();
    await gallery.locator('#photos-1').evaluate((el) => {
      (window as unknown as { Swishy: typeof import('../src/index.js') }).Swishy.swishy(
        el as HTMLElement,
      ).goTo(10);
    });
    await expect(gallery.locator('.g-count')).toBeHidden();
    expect(await top()).toBe(before);
    const full = page.locator('#full-screen');
    await full.locator('#f-page .swishy__arrow--next').click();
    await full.locator('#f-page .swishy__arrow--next').click();
    await full.locator('#f-open').click();
    const index = (id: string) =>
      page.evaluate(
        (id) =>
          (window as unknown as { Swishy: typeof import('../src/index.js') }).Swishy.swishy(
            document.getElementById(id) as HTMLElement,
          ).index(),
        id,
      );
    expect(await index('f-big')).toBe(2);
    await page.keyboard.press('ArrowRight');
    await full.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => index('f-page')).toBe(3);
    expect(errors).toEqual([]);
  });

  // One test per effect: all of them in one take longer than a test may on a slow computer.
  for (const effect of ['Slide', 'Focus', 'Fade', 'Up', 'Zoom*'])
    test(`playground: every gallery part works with ${effect} and every content, and turns off again`, async ({
      page,
    }) => {
      const errors = errorsOf(page);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${SITE}/playground/`);
      const html = () => page.locator('#markup').inputValue();
      const start = await html();
      const control = (key: string) => page.locator(`[aria-labelledby="pg-${key}"]`);
      // Greyed out until there are thumbnails.
      await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-thumbsView') })).toHaveCount(1);
      const strip = (name: string) => control('strip').getByRole('button', { name, exact: true }).click();
      await strip('Thumbnails below');
      for (const key of ['counter', 'form']) await control(key).check();
      await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-thumbsView') })).toHaveCount(0);
      await control('effect').getByRole('button', { name: effect, exact: true }).click();
      for (const kind of ['Photos', 'Cards', 'Text', 'Mixed aspect ratios', 'Wide images']) {
        await control('kind').getByRole('button', { name: kind, exact: true }).click();
        const count = page.locator('#live [data-swishy-count]');
        await strip('Thumbnails below');
        await expect(page.locator('#live [data-swishy-offset]')).toHaveCount(0);
        await page.locator('#live [data-swishy-for] > :nth-child(4)').click();
        await expect(count, `${effect}, ${kind}, below`).toHaveText('3 of 8');
        await strip('Next two on the right');
        await expect(page.locator('#live [data-swishy-for]')).toHaveCount(2);
        await page.locator('#live [data-swishy-offset="2"]').click();
        await expect(count, `${effect}, ${kind}, right`).toHaveText('3 of 8');
        await strip('Both');
        await expect(page.locator('#live [data-swishy-for]')).toHaveCount(3);
        await page.locator('#live [data-swishy-offset="1"]').click();
        await expect(count, `${effect}, ${kind}, both`).toHaveText('2 of 8');
        await expect(page.locator('#live [data-swishy-extra]:not(.swishy__copy)')).toHaveCount(1);
      }
      await control('effect').getByRole('button', { name: 'Slide', exact: true }).click();
      await strip('Off');
      for (const key of ['counter', 'form']) await control(key).uncheck();
      expect((await html()).replace(/\s+/g, ' ')).toBe(start.replace(/\s+/g, ' '));
      await expect(page.locator('#warn')).toBeHidden();
      expect(errors).toEqual([]);
    });

  test('playground: gap and round corners reach the slider and every small photo', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/playground/`);
    const range = (key: string) => page.locator(`.pg-row:has(#pg-${key}) input[type=range]`);
    await expect(page.locator('.pg-row.pg-off', { has: page.locator('#pg-partGap') })).toHaveCount(1);
    await page
      .locator('[aria-labelledby="pg-strip"]')
      .getByRole('button', { name: 'Both', exact: true })
      .click();
    await range('partGap').fill('20');
    await range('corners').fill('12');
    const live = page.locator('#live');
    await expect
      .poll(() =>
        live
          .locator('.swishy')
          .evaluateAll((all) =>
            all.map(
              (s) => getComputedStyle(s.querySelector(':scope > :not(.swishy__nav)') as Element).clipPath,
            ),
          ),
      )
      .toEqual(Array(4).fill('inset(0px round 12px)'));
    expect(await live.locator('.gallery').evaluate((el) => getComputedStyle(el).columnGap)).toBe('20px');
    const below = live.locator('.swishy').last();
    expect(await below.evaluate((el) => getComputedStyle(el).columnGap)).toBe('20px');
    // The big photo stays as tall as the two on the right.
    const heights = await live
      .locator('.gallery > *')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
    expect(Math.abs((heights[0] ?? 0) - (heights[1] ?? 99))).toBeLessThan(2);
  });

  test('playground: speed works for Slide, reaches the small photos, and easing waits for a speed', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/playground/`);
    const off = (key: string) => page.locator('.pg-row.pg-off', { has: page.locator(`#pg-${key}`) });
    await expect(off('speed')).toHaveCount(0);
    await expect(off('ease')).toHaveCount(1);
    await page
      .locator('[aria-labelledby="pg-strip"]')
      .getByRole('button', { name: 'Both', exact: true })
      .click();
    await page.locator('.pg-row:has(#pg-speed) input[type=range]').fill('1200');
    await expect(off('ease')).toHaveCount(0);
    await page
      .locator('[aria-labelledby="pg-ease"]')
      .getByRole('button', { name: 'linear', exact: true })
      .click();
    await expect
      .poll(() =>
        page.locator('#live .swishy').evaluateAll((all) =>
          all.map((s) => {
            const css = getComputedStyle(s);
            return ['--swishy-speed', '--swishy-ease'].map((v) => css.getPropertyValue(v).trim()).join(' ');
          }),
        ),
      )
      .toEqual(Array(4).fill('1200ms linear'));
  });

  test('playground: values that cannot work are listed, with the reason, and the slider still moves', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SITE}/playground/`);
    const box = page.locator('#markup');
    const tag = '<section class="swishy" ';
    const style =
      '--swishy-gap: 16; --swishy-per-view: two; --swishy-bg: blurple; --swishy-gapp: 1px; --swishy-peek: 20px; --swishy-align: center; --swishy-dots-bg: none; --swishy-per-view-1: 2.5';
    await box.fill(
      (await box.inputValue()).replace(
        tag,
        `${tag}style="${style}" data-swishy-loop="no" data-swishy-lop="false" data-swishy-start="2" `,
      ),
    );
    await expect(page.locator('#warn li')).toHaveText([
      '--swishy-gap: 16 needs a unit: 16px',
      '--swishy-per-view: two is not a number, such as 3',
      '--swishy-bg: blurple is not a colour',
      '--swishy-gapp: 1px is not a Swishy property: check the spelling',
      'data-swishy-loop="no" is true or false',
      'data-swishy-lop="false" is not a Swishy option: check the spelling',
    ]);
    await page.locator('#live .swishy__arrow--next').click();
    await expect(page.locator('[data-card="state"] strong')).toHaveText('4 / 8');
  });
});
