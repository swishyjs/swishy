import { expect, type Page, test } from '@playwright/test';
import { open, running } from './helpers.js';

// Optional modules and split files: sites load only what they use. swishy.iife.js has
// everything; swishy.core.iife.js has no optional modules; ESM sites import core + modules and call use().

const active = (page: Page) =>
  page.$$eval('.swishy__set--live > .swishy__slide', (slides) =>
    slides.flatMap((s, i) => (s.classList.contains('swishy__slide--active') ? [i] : [])),
  );

async function mouseDrag(page: Page, dx: number) {
  const box = await page.locator('.swishy__set--live').boundingBox();
  if (!box) throw new Error('no live set');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('the core-only <script> file has no swipe; arrows, dots and keys still work', async ({ page }) => {
  await open(page, 'shared', 1280, { script: 'swishy.core.iife.js' });
  expect(
    await page.evaluate(() => Object.keys((window as unknown as { Swishy: object }).Swishy).sort()),
  ).toEqual(['init', 'swishy', 'use']);
  // A synthetic swipe: with no swipe module nothing listens (a real mouse drag would start a native image drag).
  await page.$eval('.swishy__set--live', (set) => {
    const fire = (type: string, clientX: number) =>
      set.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, clientX }));
    fire('pointerdown', 600);
    fire('pointerup', 300);
  });
  expect(await active(page)).toEqual([0]);
  await page.click('.swishy__arrow--next');
  // A click doesn't focus a button in WebKit on macOS, so focus it for the key.
  await page.focus('.swishy__arrow--next');
  await page.keyboard.press('ArrowRight');
  expect(await active(page)).toEqual([2]);
});

test('the core-only <script> file has no autoplay: no toggle and no timer, even with the option set', async ({
  page,
}) => {
  await open(page, 'shared', 1280, { script: 'swishy.core.iife.js', attrs: 'data-swishy-autoplay="500"' });
  await page.waitForTimeout(800);
  expect(await page.locator('.swishy__toggle').count()).toBe(0);
  expect((await running(page)).timers).toBe(0);
  expect(await active(page)).toEqual([0]);
});

test('ESM: core + use(autoplay) rotates and has the toggle', async ({ page }) => {
  await page.route('**/esm-site.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "import { init, use } from '/dist/swishy.js'; import { autoplay } from '/dist/autoplay.js'; use(autoplay); init();",
    }),
  );
  await page.route('**/tests/fixtures/shared.html', async (route) => {
    const body = (await (await route.fetch()).text())
      .replace(
        '<script defer src="/dist/swishy.iife.js"></script>',
        '<script type="module" src="/esm-site.js"></script>',
      )
      .replace('data-swishy ', 'data-swishy data-swishy-autoplay="300" ');
    await route.fulfill({ contentType: 'text/html', body });
  });
  await page.route('**/img/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/fixtures/shared.html');
  await expect(page.locator('.swishy__toggle')).toHaveCount(1);
  await expect.poll(() => active(page)).toEqual([1]);
});

for (const withSwipe of [true, false]) {
  test(`ESM: core + ${withSwipe ? 'use(swipe)' : 'no swipe module'} → ${withSwipe ? 'drag works' : 'no drag'}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // A bundled-style site: a module script (same origin, so the strict CSP allows it) imports what it needs.
    await page.route('**/esm-site.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: withSwipe
          ? "import { init, use } from '/dist/swishy.js'; import { swipe } from '/dist/swipe.js'; use(swipe); init();"
          : "import { init } from '/dist/swishy.js'; init();",
      }),
    );
    await page.route('**/tests/fixtures/shared.html', async (route) => {
      const body = (await (await route.fetch()).text()).replace(
        '<script defer src="/dist/swishy.iife.js"></script>',
        '<script type="module" src="/esm-site.js"></script>',
      );
      await route.fulfill({ contentType: 'text/html', body });
    });
    await page.route('**/img/**', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/shared.html');
    await expect(page.locator('.swishy__set--live')).toHaveCount(1);
    expect(await page.evaluate(() => 'Swishy' in window)).toBe(false);
    if (withSwipe) {
      await mouseDrag(page, -200);
      expect(await active(page)).toEqual([1]);
    } else {
      await page.$eval('.swishy__set--live', (set) => {
        set.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, clientX: 600 }));
        set.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, clientX: 300 }));
      });
      expect(await active(page)).toEqual([0]);
    }
    expect(errors).toEqual([]);
  });
}

test('base.css alone: the slider is laid out and works; arrows and dots are unstyled', async ({ page }) => {
  await open(page, 'shared', 1280, { css: 'base.css' });
  const s = await page.$eval('.swishy__set--live', (set) => ({
    ratio: Math.round(((set as HTMLElement).offsetWidth / (set as HTMLElement).offsetHeight) * 100) / 100,
    visible: [...set.querySelectorAll(':scope > .swishy__slide')].map(
      (sl) => getComputedStyle(sl).visibility,
    ),
    arrowRadius: getComputedStyle(set.querySelector('.swishy__arrow') as Element).borderTopLeftRadius,
  }));
  expect(s).toEqual({
    ratio: 1.78,
    visible: ['visible', 'hidden', 'hidden'],
    arrowRadius: expect.not.stringMatching(/50%/),
  });
  await page.click('.swishy__arrow--next');
  expect(await active(page)).toEqual([1]);
});

test('swishy.css is exactly base.css + controls.css', async ({ request }) => {
  const text = async (f: string) =>
    (await (await request.get(`/dist/${f}`)).text()).replace(/\/\*![^*]*\*\/\s*/g, '').trim();
  expect(await text('swishy.css')).toBe((await text('base.css')) + (await text('controls.css')));
});
