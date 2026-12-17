import { expect, type Page, test } from '@playwright/test';
import { events, open, running, type TestWindow } from './helpers.js';

// Card rows: `class="swishy"` without data-swishy. Every direct child is a slide, the browser's own scroll with
// scroll-snap moves them, and CSS variables set the layout. JS only adds controls, the loop, mouse drag and
// lazy loading. The 0.1.0 banner markup (data-swishy + sets) is covered by every other spec and must not change.

const index = (page: Page, id: string) =>
  page.evaluate((id) => {
    const el = document.getElementById(id) as HTMLElement;
    return (window as unknown as TestWindow).Swishy.swishy(el).index();
  }, id);

/** Text of the real card (never a copy) that starts the visible part of the row. */
const first = (page: Page, id: string) =>
  page.evaluate((id) => {
    const row = document.getElementById(id) as HTMLElement;
    const left = row.getBoundingClientRect().left;
    const card = [...row.children].find(
      (c) => !c.matches('.swishy__nav') && Math.abs(c.getBoundingClientRect().left - left) < 2,
    );
    return card ? `${card.textContent?.trim()}${card.hasAttribute('inert') ? ' (copy)' : ''}` : '';
  }, id);

const click = (page: Page, id: string, arrow: 'prev' | 'next') =>
  page.click(`#${id} .swishy__arrow--${arrow}`);

/** Waits until the row's scroll has stopped (two equal positions 100 ms apart). */
const settled = (page: Page, id: string) =>
  expect
    .poll(
      async () => {
        const at = () => page.$eval(`#${id}`, (r) => r.scrollLeft);
        const a = await at();
        await page.waitForTimeout(100);
        return a === (await at());
      },
      { timeout: 5000 },
    )
    .toBe(true);

test.describe('layout', () => {
  test('without JS: cards per view from CSS, a native scroller, nothing stacked', async ({ page }) => {
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row.html');
    const layout = await page.$eval('#loop', (row) => {
      const cards = [...row.children].map((c) => c.getBoundingClientRect());
      return {
        sameTop: cards.every((c) => c.top === cards[0]?.top),
        perView: Math.round(row.clientWidth / ((cards[0]?.width ?? 1) + 16)),
        scrolls: row.scrollWidth > row.clientWidth,
      };
    });
    expect(layout).toEqual({ sameTop: true, perView: 3, scrolls: true });
  });

  test('cards per view follow the site media queries: 1 on a phone, 3 on desktop', async ({ page }) => {
    for (const [width, n] of [
      [390, 1],
      [1280, 3],
    ] as const) {
      await open(page, 'row', width);
      const perView = await page.$eval('#loop', (row) => {
        const card = row.querySelector('article') as HTMLElement;
        return Math.round((row.clientWidth + 16) / (card.getBoundingClientRect().width + 16));
      });
      expect(perView).toBe(n);
    }
  });

  test('starting adds no layout shift and reads no layout', async ({ page }) => {
    await open(page, 'row', 1280);
    await page.waitForTimeout(300);
    const cls = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let sum = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) sum += (e as unknown as { value: number }).value;
          }).observe({ type: 'layout-shift', buffered: true });
          setTimeout(() => resolve(sum), 200);
        }),
    );
    expect(cls).toBe(0);
    expect(await page.evaluate(() => (window as unknown as TestWindow).layoutReads)).toBe(0);
  });
});

test.describe('arrows and dots', () => {
  test('next moves one page (3 cards) and fires change; prev comes back', async ({ page }) => {
    await open(page, 'row', 1280);
    await click(page, 'loop', 'next');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 4');
    expect(await index(page, 'loop')).toBe(3);
    await click(page, 'loop', 'prev');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 1');
    expect((await events(page)).filter((e) => e.startsWith('change'))).toEqual([
      'change:shared:3:0:6',
      'change:shared:0:3:6',
    ]);
  });

  test('--swishy-step: 1 moves one card per click', async ({ page }) => {
    await open(page, 'row', 1280);
    await click(page, 'one', 'next');
    await settled(page, 'one');
    expect(await first(page, 'one')).toBe('One 2');
  });

  test('a dot goes to its card', async ({ page }) => {
    await open(page, 'row', 390);
    await page.click('#loop .swishy__dot:nth-child(5)');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 5');
    expect(await page.getAttribute('#loop .swishy__dot:nth-child(5)', 'aria-current')).toBe('true');
  });

  test('without loop: prev is disabled at the start and next at the end', async ({ page }) => {
    await open(page, 'row', 1280);
    expect(await page.isDisabled('#stop .swishy__arrow--prev')).toBe(true);
    expect(await page.isDisabled('#stop .swishy__arrow--next')).toBe(false);
    await click(page, 'stop', 'next');
    await settled(page, 'stop');
    await expect(page.locator('#stop .swishy__arrow--next')).toBeDisabled();
    await expect(page.locator('#stop .swishy__arrow--prev')).toBeEnabled();
    expect(await page.$$eval('#stop .swishy__copy', (c) => c.length)).toBe(0);
  });

  test('when every card fits, the controls are hidden and nothing loops', async ({ page }) => {
    await open(page, 'row', 1280);
    await expect(page.locator('#fits')).toHaveClass(/swishy--static/);
    await expect(page.locator('#fits .swishy__nav')).toBeHidden();
  });

  test('the controls overlay the row: adding them moves no card', async ({ page }) => {
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row.html');
    const before = await page.$eval('#loop', (r) =>
      [...r.children].map((c) => c.getBoundingClientRect().toJSON()),
    );
    await page.unroute('**/dist/*.js');
    await open(page, 'row', 1280);
    const after = await page.$eval('#loop', (r) =>
      [...r.children]
        .filter((c) => !c.matches('.swishy__nav'))
        .map((c) => c.getBoundingClientRect().toJSON()),
    );
    expect(after).toEqual(before);
  });
});

test.describe('loop', () => {
  test('next on the last page keeps moving forward to card 1, then sits on the real card 1', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    await click(page, 'loop', 'next');
    await settled(page, 'loop');
    const left = await page.$eval('#loop', (r) => r.scrollLeft);
    await click(page, 'loop', 'next');
    // It moves forward (never back across the row) ...
    await expect.poll(() => page.$eval('#loop', (r) => r.scrollLeft)).toBeGreaterThan(left);
    await settled(page, 'loop');
    // ... and ends on the real card 1, not a copy.
    expect(await first(page, 'loop')).toBe('Card 1');
    expect(await index(page, 'loop')).toBe(0);
  });

  test('prev on the first page moves back to the last cards', async ({ page }) => {
    await open(page, 'row', 1280);
    await click(page, 'loop', 'prev');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 4');
    expect(await index(page, 'loop')).toBe(3);
  });

  test('copies: one page at each end, hidden from screen readers and keyboard, no duplicate ids', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    await click(page, 'loop', 'next');
    await settled(page, 'loop');
    const copies = await page.$$eval('#loop .swishy__copy', (c) =>
      c.map((el) => ({
        hidden: el.getAttribute('aria-hidden'),
        inert: (el as HTMLElement).inert,
        id: el.id,
      })),
    );
    expect(copies.length).toBeGreaterThanOrEqual(6);
    expect(copies.length).toBeLessThanOrEqual(8);
    expect(copies.every((c) => c.hidden === 'true' && c.inert && !c.id)).toBe(true);
    expect(await page.$$eval('[id="card-1"]', (e) => e.length)).toBe(1);
  });
});

test.describe('input', () => {
  test('keyboard: → and ← move a page while focus is in the row', async ({ page }) => {
    await open(page, 'row', 1280);
    await page.focus('#loop .swishy__arrow--next');
    await page.keyboard.press('ArrowRight');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 4');
  });

  test('mouse drag moves to the next card, and the click after it does not follow the link', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    const box = await page.locator('#loop article >> nth=1').boundingBox();
    if (!box) throw new Error('no card');
    await page.mouse.move(box.x + box.width / 2, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 150, box.y + 20, { steps: 8 });
    await page.mouse.up();
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 2');
    expect(await page.evaluate(() => location.hash)).toBe('');
  });

  test('a plain click on a card link still works', async ({ page }) => {
    await open(page, 'row', 1280);
    await page.click('#loop a[href="#c2"]');
    expect(await page.evaluate(() => location.hash)).toBe('#c2');
  });
});

test.describe('loading', () => {
  test('visible cards load at once, the next card ahead after the page load, the rest only when needed', async ({
    page,
  }) => {
    const requested = await open(page, 'row', 1280);
    await page.waitForLoadState('load');
    await expect.poll(() => [...requested].sort()).toEqual(['r1', 'r2', 'r3', 'r4']);
  });

  test('a row far below the fold downloads nothing until it comes near', async ({ page }) => {
    await page.route('**/tests/fixtures/row.html', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        '<body>',
        '<body>\n<div style="height:3000px"></div>'.replace(' style="height:3000px"', ' class="spacer"'),
      );
      await route.fulfill({ response, body });
    });
    await page.route('**/tests/fixtures/row.css', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n.spacer { height: 3000px; }` });
    });
    const requested = await open(page, 'row', 1280);
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
    // r1 is a plain src (the browser fetches it); every data-src card waits.
    expect(requested.filter((r) => r !== 'r1')).toEqual([]);
    await page.$eval('#loop', (r) => r.scrollIntoView());
    await expect.poll(() => requested.filter((r) => r !== 'r1').sort()).toEqual(['r2', 'r3', 'r4']);
  });
});

test.describe('lifecycle', () => {
  const all = (page: Page, method: 'destroy' | 'next') =>
    page.evaluate((m) => {
      for (const el of document.querySelectorAll<HTMLElement>('.swishy'))
        (window as unknown as TestWindow).Swishy.swishy(el)[m]();
    }, method);

  test('destroy removes the controls, copies, classes and attributes, and leaks nothing over 20 cycles', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    await all(page, 'next');
    await settled(page, 'loop');
    expect(await page.$eval('#fits', (r) => r.className)).toContain('swishy--static');
    const started = await running(page);
    await all(page, 'destroy');
    expect(await page.$$eval('.swishy__nav, .swishy__copy', (e) => e.length)).toBe(0);
    expect(await page.$$eval('.swishy [role], .swishy [aria-label]:not(img)', (e) => e.length)).toBe(0);
    expect(await page.$eval('#loop', (r) => r.className)).toBe('cards swishy');
    const destroyed = await running(page);
    expect(destroyed.observers).toBe(0);
    expect(destroyed.timers).toBe(0);
    expect(destroyed.listeners).toBeLessThan(started.listeners);
    for (let i = 0; i < 20; i++) {
      await page.evaluate(() => (window as unknown as TestWindow).Swishy.init());
      await all(page, 'next');
      await all(page, 'destroy');
    }
    expect(await running(page)).toEqual(destroyed);
    expect(await page.$$eval('.swishy__nav, .swishy__copy', (e) => e.length)).toBe(0);
  });
});
