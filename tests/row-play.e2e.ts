import { expect, type Page, test } from '@playwright/test';
import { open, running, type TestWindow } from './helpers.js';

// Card rows with autoplay (the same module as banners, run by the row engine) and the CSS-only focus effect.
// #play: 6 cards, 3 per view, loop, autoplay 700 ms. #back: 4 cards, 3 per view, one card per step, no loop,
// autoplay 700 ms. #focus: data-swishy-effect="focus" (1 per view, 15% peek, centred), no JS options.

type LogWindow = TestWindow & { log: Record<string, number[]> };

/** Starts recording the row's `change` indexes in window.log[id]. */
const record = (page: Page, id: string) =>
  page.evaluate((id) => {
    const w = window as unknown as LogWindow;
    w.log ??= {};
    const list: number[] = [];
    w.log[id] = list;
    document
      .getElementById(id)
      ?.addEventListener('swishy:change', (e) => list.push((e as CustomEvent).detail.index));
  }, id);

const log = (page: Page, id: string) =>
  page.evaluate((id) => [...((window as unknown as LogWindow).log[id] ?? [])], id);

const blur = (filter: string) => Number(/blur\(([-\d.e]+)px\)/.exec(filter)?.[1] ?? 0);

/** Opens row-play.html with the mouse parked below the rows. The mouse starts at (0, 0), on #play (the first row, no
 * page margin), and autoplay rightly pauses on hover. Moved after the page has loaded: a move made before is lost
 * when Chromium starts the new page. */
const openAway = async (page: Page, width: number) => {
  await open(page, 'row-play', width);
  await page.mouse.move(0, 790);
};

test.describe('autoplay on card rows', () => {
  test('with loop: moves one page each time and keeps going forward through the loop', async ({ page }) => {
    await openAway(page, 1280);
    await record(page, 'play');
    await expect
      .poll(async () => (await log(page, 'play')).slice(0, 3), { timeout: 8000 })
      .toEqual([3, 0, 3]);
  });

  // Slow devices: events can arrive late or out of order. Both are recreated here with synthetic events.
  test('a late scroll-end event during a smooth scroll reports no in-between slide', async ({ page }) => {
    await open(page, 'row', 1280);
    await record(page, 'loop');
    await page.evaluate(async () => {
      const el = document.getElementById('loop') as HTMLElement;
      el.querySelector<HTMLButtonElement>('.swishy__arrow--next')?.click();
      // Mid-scroll, an end event arrives (as the end of the copies' instant jump does on a slow device).
      await new Promise((r) => setTimeout(r, 120));
      el.dispatchEvent(new Event('scrollend'));
    });
    await expect.poll(() => log(page, 'loop')).toEqual([3]);
    await page.waitForTimeout(600);
    expect(await log(page, 'loop')).toEqual([3]);
  });

  test('a scroll event after the scroll ended never leaves autoplay paused', async ({ page }) => {
    await openAway(page, 1280);
    await record(page, 'play');
    // Right after a move has settled, a stray scroll event with no end event after it (event order on a slow
    // device). Autoplay must still make its next move.
    const n = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          const el = document.getElementById('play') as HTMLElement;
          const w = window as unknown as LogWindow;
          el.addEventListener(
            'swishy:change',
            () =>
              setTimeout(() => {
                el.dispatchEvent(new Event('scroll'));
                done(w.log.play?.length ?? 0);
              }, 50),
            { once: true },
          );
        }),
    );
    await expect.poll(async () => (await log(page, 'play')).length, { timeout: 4000 }).toBeGreaterThan(n);
  });

  test('without loop: the arrows stop at the end, autoplay rewinds to the first slide', async ({ page }) => {
    await openAway(page, 1280);
    await record(page, 'back');
    await expect
      .poll(async () => (await log(page, 'back')).slice(0, 3), { timeout: 8000 })
      .toEqual([1, 0, 1]);
    expect(await page.$$eval('#back .swishy__copy', (c) => c.length)).toBe(0);
  });

  test('a long move (a dot far away) is never cut short by the timer: it waits for the scroll to end', async ({
    page,
  }) => {
    await open(page, 'row-play', 390);
    await record(page, 'play');
    // 1 card per view at 390 px: dot 6 is a long scroll; the 700 ms timer must not fire in the middle of it.
    await page.click('#play .swishy__dot:nth-child(6)');
    await expect.poll(async () => (await log(page, 'play'))[0], { timeout: 5000 }).toBe(5);
    // Then, with the mouse away (hover pauses), it carries on from there.
    await page.mouse.move(0, 790);
    await expect.poll(async () => (await log(page, 'play'))[1], { timeout: 5000 }).toBe(0); // card 6 is the last: the loop goes on to card 1
  });

  test('the play/pause button stops and restarts it; hovering pauses it', async ({ page }) => {
    await open(page, 'row-play', 1280);
    const toggle = page.locator('#play > .swishy__toggle');
    await expect(toggle).toHaveAttribute('aria-label', 'Pause');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-label', 'Play');
    await record(page, 'play');
    await page.waitForTimeout(1600);
    expect(await log(page, 'play')).toEqual([]);
    await toggle.click();
    await page.mouse.move(0, 790);
    await expect.poll(async () => (await log(page, 'play')).length, { timeout: 4000 }).toBeGreaterThan(0);

    // A plain mouse move: hover() would first scroll the card into view, which moves the row.
    const row = await page.locator('#back').boundingBox();
    await page.mouse.move((row?.x ?? 0) + (row?.width ?? 0) / 2, (row?.y ?? 0) + 20);
    await page.waitForTimeout(1000);
    await record(page, 'back');
    await page.waitForTimeout(1600);
    expect(await log(page, 'back')).toEqual([]);
  });

  test('the button overlays the row: it moves no card', async ({ page }) => {
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row-play.html');
    const cards = () =>
      page.$eval('#back', (r) =>
        [...r.querySelectorAll(':scope > article')].map((c) => c.getBoundingClientRect().toJSON()),
      );
    const before = await cards();
    await page.unroute('**/dist/*.js');
    await open(page, 'row-play', 1280);
    await page.click('#back > .swishy__toggle');
    expect(await cards()).toEqual(before);
  });

  test('reduced motion: never starts; the button offers play', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'row-play', 1280);
    await record(page, 'play');
    await page.waitForTimeout(1600);
    expect(await log(page, 'play')).toEqual([]);
    await expect(page.locator('#play > .swishy__toggle')).toHaveAttribute('aria-label', 'Play');
  });

  test('destroy removes the button and stops every timer and observer', async ({ page }) => {
    await open(page, 'row-play', 1280);
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('.swishy'))
        (window as unknown as TestWindow).Swishy.swishy(el).destroy();
    });
    expect(await page.$$eval('.swishy__toggle, .swishy__nav', (e) => e.length)).toBe(0);
    const left = await running(page);
    expect(left.timers).toBe(0);
    expect(left.observers).toBe(0);
  });
});

test.describe('focus effect (data-swishy-effect="focus")', () => {
  test('the first slide sits in the centre in focus; its neighbour is blurred (where supported)', async ({
    page,
  }) => {
    await open(page, 'row-play', 1280);
    // The animation resolves on the first frames after start.
    await expect.poll(() => page.$eval('#focus article', (a) => getComputedStyle(a).filter)).not.toBe('none');
    const look = await page.$eval('#focus', (r) => {
      const [a, b] = [...r.querySelectorAll('article:not(.swishy__copy)')] as HTMLElement[];
      const box = r.getBoundingClientRect();
      const c = (a as HTMLElement).getBoundingClientRect();
      return {
        supported: CSS.supports('animation-timeline: view()'),
        offCentre: Math.abs(c.left + c.width / 2 - (box.left + box.width / 2)),
        first: getComputedStyle(a as HTMLElement).filter,
        second: getComputedStyle(b as HTMLElement).filter,
      };
    });
    expect(look.offCentre).toBeLessThan(2);
    expect(blur(look.first)).toBeLessThan(0.5);
    if (look.supported) expect(blur(look.second)).toBeGreaterThan(5);
    else expect(look.second).toBe('none');
  });

  test('with loop, the previous slide already shows on the left before any interaction, with no shift', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { cls: number }).cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          (window as unknown as { cls: number }).cls += (e as unknown as { value: number }).value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await open(page, 'row-play', 1280);
    await expect.poll(() => page.$$eval('#focus .swishy__copy', (c) => c.length)).toBeGreaterThan(0);
    const look = await page.$eval('#focus', (r) => {
      const box = r.getBoundingClientRect();
      const real = r.querySelector('article:not(.swishy__copy)') as Element;
      const c = real.getBoundingClientRect();
      const left = [...r.querySelectorAll('.swishy__copy')].find((x) => {
        const b = x.getBoundingClientRect();
        return b.right > box.left + 1 && b.left < c.left;
      });
      return {
        offCentre: Math.abs(c.left + c.width / 2 - (box.left + box.width / 2)),
        leftNeighbour: left?.textContent ?? '',
      };
    });
    expect(look).toEqual({ offCentre: expect.any(Number), leftNeighbour: 'Focus 5' });
    expect(look.offCentre).toBeLessThan(2);
    expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBe(0);
    expect(await page.$$eval('#back .swishy__copy, #play .swishy__copy', (c) => c.length)).toBe(0);
  });

  test('with peek, the arrows cover exactly the card area, and focusing them scrolls nothing', async ({
    page,
  }) => {
    await open(page, 'row-play', 1280);
    const edges = () =>
      page.$eval('#focus', (r) => {
        const row = r.getBoundingClientRect();
        const nav = (r.querySelector('.swishy__nav') as Element).getBoundingClientRect();
        const pad = Number.parseFloat(getComputedStyle(r).paddingLeft);
        return {
          left: Math.round(nav.left - row.left - pad),
          right: Math.round(row.right - nav.right - pad),
          x: r.scrollLeft,
        };
      });
    // On a slow machine the row may still be moving to its first slide (past the loop copies): wait until it's still.
    let before = await edges();
    await expect
      .poll(async () => {
        const was = before.x;
        await page.waitForTimeout(100);
        before = await edges();
        return before.x === was && before.x > 0;
      })
      .toBe(true);
    expect({ ...before, x: 0 }).toEqual({ left: 0, right: 0, x: 0 });
    await page.focus('#focus .swishy__arrow--next');
    await page.focus('#focus .swishy__arrow--prev');
    await page.waitForTimeout(300);
    expect(await edges()).toEqual(before);
  });

  test('next brings the second slide into focus', async ({ page }) => {
    await open(page, 'row-play', 1280);
    test.skip(
      !(await page.evaluate(() => CSS.supports('animation-timeline: view()'))),
      'no scroll-driven animations',
    );
    await page.click('#focus .swishy__arrow--next');
    await expect
      .poll(async () =>
        blur(
          await page.$eval(
            '#focus',
            (r) => getComputedStyle(r.querySelectorAll('article:not(.swishy__copy)')[1] as Element).filter,
          ),
        ),
      )
      .toBeLessThan(0.5);
  });
});
