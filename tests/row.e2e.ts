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

  test("per view follows the row's own width: fewer on a narrow row, own steps, a minimum of 0 turns it off", async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    // Rows made here with the CSSOM (the fixture's CSP allows no style attributes): [variables, widths → per view].
    const cases: [Record<string, string>, Record<number, number>][] = [
      [
        { '--swishy-per-view': '2', '--swishy-gap': '16px' },
        { 358: 1, 495: 1, 496: 2, 1200: 2 },
      ],
      [
        { '--swishy-per-view': '5', '--swishy-gap': '16px' },
        { 358: 1, 400: 2, 720: 3, 900: 4, 1076: 5, 1400: 5 },
      ],
      [
        { '--swishy-per-view': '8', '--swishy-gap': '16px' },
        { 320: 2, 600: 4, 1200: 8 },
      ],
      [
        { '--swishy-per-view': '1.25', '--swishy-gap': '12px' },
        { 320: 1.25, 1200: 1.25 },
      ],
      [
        { '--swishy-per-view': '2.4', '--swishy-gap': '16px' },
        { 358: 1.4, 1000: 2.4 },
      ],
      [
        { '--swishy-per-view': '3', '--swishy-min-width': '0px' },
        { 320: 3, 1200: 3 },
      ],
      [
        { '--swishy-per-view': '6', '--swishy-gap': '8px', '--swishy-min-width': '90px' },
        { 358: 3, 1200: 6 },
      ],
      [
        {
          '--swishy-per-view': '1',
          '--swishy-min-width': '0px',
          // In any order.
          '--swishy-from-3': '1200px',
          '--swishy-per-view-3': '4',
          '--swishy-from-1': '600px',
          '--swishy-per-view-1': '2',
          '--swishy-from-2': '900px',
          '--swishy-per-view-2': '3',
        },
        { 599.5: 1, 600: 2, 899: 2, 900: 3, 1199: 3, 1200: 4, 1400: 4 },
      ],
      // With steps there is no minimum width: 3.45 stays 3.45 at 742 px, and 3 below the step stays 3.
      [
        {
          '--swishy-per-view': '3',
          '--swishy-gap': '15px',
          '--swishy-from-1': '600px',
          '--swishy-per-view-1': '3.45',
        },
        { 320: 3, 599: 3, 600: 3.45, 742: 3.45 },
      ],
    ];
    const got = await page.evaluate((cases) => {
      const host = document.createElement('div');
      document.body.append(host);
      const out = cases.map(([vars, widths]) => {
        const row = document.createElement('div');
        row.className = 'swishy';
        for (const [k, v] of Object.entries(vars)) row.style.setProperty(k, v);
        for (let i = 0; i < 10; i++) row.append(document.createElement('div'));
        host.replaceChildren(row);
        const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
        const shown: Record<number, number> = {};
        for (const w of Object.keys(widths)) {
          host.style.width = `${w}px`;
          const card = row.firstElementChild?.getBoundingClientRect().width ?? 1;
          shown[+w] = Math.round(((row.clientWidth + gap) / (card + gap)) * 100) / 100;
        }
        return shown;
      });
      host.remove();
      return out;
    }, cases);
    expect(got).toEqual(cases.map(([, widths]) => widths));
  });

  test('the row keeps the width it is given as a flex item, in a centred column, and with negative margins', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    const widths = await page.evaluate(() => {
      const make = (parent: Partial<CSSStyleDeclaration>, own: Partial<CSSStyleDeclaration> = {}) => {
        const host = document.createElement('div');
        Object.assign(host.style, { width: '800px' }, parent);
        const before = document.createElement('button');
        const row = document.createElement('div');
        row.className = 'swishy';
        Object.assign(row.style, own);
        for (let i = 0; i < 6; i++)
          row.append(Object.assign(document.createElement('div'), { textContent: 'card' }));
        host.append(...(parent.display === 'flex' && !parent.flexDirection ? [before, row] : [row]));
        document.body.append(host);
        const w = Math.round(row.getBoundingClientRect().width);
        host.remove();
        return w;
      };
      return {
        flexRow: make({ display: 'flex' }) > 700,
        centredColumn: make({ display: 'flex', flexDirection: 'column', alignItems: 'center' }),
        centredMax: make(
          { display: 'flex', flexDirection: 'column', alignItems: 'center' },
          { maxWidth: '500px' },
        ),
        bleed: make({}, { marginInline: '-20px' }),
        own: make({}, { width: '300px' }),
      };
    });
    expect(widths).toEqual({ flexRow: true, centredColumn: 800, centredMax: 500, bleed: 840, own: 300 });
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

  test('from the last card, next moves a full page into the loop (the copies it shows are made first)', async ({
    page,
  }) => {
    await open(page, 'row', 1280);
    // The dot of card 6: the view is card 6 and copies of 1 and 2.
    await page.click('#loop .swishy__dot:nth-child(6)');
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 6');
    await click(page, 'loop', 'next');
    await page.waitForTimeout(100);
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 3');
    expect(await index(page, 'loop')).toBe(2);
  });

  test('after the row grows (rotation, resize), next keeps moving forward through the loop', async ({
    page,
  }) => {
    // Copies are made on a phone (1 per view), then the row shows 3: it needs more copies to keep looping.
    await open(page, 'row', 390);
    await click(page, 'loop', 'next');
    await settled(page, 'loop');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);
    await settled(page, 'loop');
    const seen = [await index(page, 'loop')];
    for (let i = 0; i < 4; i++) {
      await click(page, 'loop', 'next');
      await page.waitForTimeout(100);
      await settled(page, 'loop');
      seen.push(await index(page, 'loop'));
    }
    // Every click moves one page (3 of 6 cards) forward; it never gets stuck at the end.
    expect(seen.slice(1).map((n, i) => (n - (seen[i] as number) + 6) % 6)).toEqual([3, 3, 3, 3]);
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

// Fast clicks: every click counts, however fast. A click during a move goes on from where that move is heading, the
// row never goes the wrong way, and it stops soon after the last click (it catches up when it is far behind). Real
// mouse clicks (with the press that makes copies), recorded every frame from the first real card, so the loop's
// copies and its jump don't count as moves.
test.describe('fast clicks', () => {
  /** Starts recording the row's position (px from the first real card) every frame, unwrapping the loop's jump. */
  const record = (page: Page, id: string, back = false) =>
    page.evaluate(
      ({ id, back }) => {
        const row = document.getElementById(id) as HTMLElement;
        const real = () =>
          [...row.children].filter((c) => !c.matches('.swishy__nav, .swishy__copy')) as HTMLElement[];
        const [a, b] = real() as [HTMLElement, HTMLElement];
        const unit = b.getBoundingClientRect().left - a.getBoundingClientRect().left;
        const set = unit * real().length;
        const w = window as unknown as { track: number[]; unit: number; copies: number[] };
        w.track = [];
        (window as unknown as { moves: number }).moves = 0;
        row.addEventListener('swishy:move', () => (window as unknown as { moves: number }).moves++);
        w.unit = unit;
        w.copies = [];
        let off = 0;
        let last: number | undefined;
        const frame = () => {
          let x = row.getBoundingClientRect().left - a.getBoundingClientRect().left + off;
          // The same picture shows at x and at x ± one set: read a change as the one in the clicks' direction (a
          // third of a card the other way still counts as going the wrong way).
          const low = back ? unit / 3 - set : -unit / 3;
          if (last !== undefined && x - last < low) {
            off += set;
            x += set;
          }
          if (last !== undefined && x - last > low + set) {
            off -= set;
            x -= set;
          }
          last = x;
          w.track.push(x);
          w.copies.push(row.querySelectorAll('.swishy__copy').length);
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      },
      { id, back },
    );

  /** Clicks an arrow `n` times, `gap` ms apart, with the mouse (no scrolling it into view first). */
  const spam = async (page: Page, id: string, arrow: 'prev' | 'next', n: number, gap: number) => {
    const box = await page.locator(`#${id} .swishy__arrow--${arrow}`).boundingBox();
    if (!box) throw new Error('no arrow');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    for (let i = 0; i < n; i++) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(gap);
    }
    // Where the row is at the last click: from here it may finish the move under way, nothing more.
    await page.evaluate(() => {
      const w = window as unknown as { track: number[]; mark: number };
      w.mark = w.track.length - 1;
    });
  };

  /** Slides moved (signed), the biggest step against the direction (px), and the copies seen after the first click. */
  const result = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as { track: number[]; unit: number; copies: number[]; mark: number };
      const t = w.track;
      let fwd = 0;
      let rev = 0;
      for (let i = 1; i < t.length; i++) {
        const d = (t[i] as number) - (t[i - 1] as number);
        fwd = Math.max(fwd, d);
        rev = Math.min(rev, d);
      }
      return {
        moved: Math.round(((t.at(-1) as number) - (t[0] as number)) / w.unit),
        // Pages (in cards) moved after the last click: the move under way at most, never a queue of clicks.
        after: Math.abs(((t.at(-1) as number) - (t[w.mark] as number)) / w.unit),
        snapped: Math.abs((((t.at(-1) as number) - (t[0] as number)) / w.unit) % 1) < 0.02,
        fwd,
        rev,
        copies: [...new Set(w.copies.filter((c) => c > 0))],
      };
    });

  for (const [width, per] of [
    [390, 1],
    [1280, 3],
  ] as const) {
    for (const arrow of ['next', 'prev'] as const) {
      for (const gap of [40, 130]) {
        test(`${per} per view: 20 clicks on ${arrow}, ${gap} ms apart, move 20 pages, one way, with one page of copies a side`, async ({
          page,
        }) => {
          const sign = arrow === 'next' ? 1 : -1;
          await open(page, 'row', width);
          await record(page, 'loop', arrow === 'prev');
          await spam(page, 'loop', arrow, 20, gap);
          await page.waitForTimeout(200);
          await settled(page, 'loop');
          const r = await result(page);
          // At 3 per view the loop is two pages long, so the recording can't tell a catch-up of a whole set from no
          // move at all: there, count the moves instead.
          if (per === 1) expect(r.moved).toBe(sign * 20);
          expect(await page.evaluate(() => (window as unknown as { moves: number }).moves)).toBe(20);
          // 2 px for rounding; a catch-up of almost a whole set can look like a few px the other way.
          expect(sign > 0 ? -r.rev : r.fwd).toBeLessThan(per === 1 ? 2 : 140);
          // No long queue: at most about three pages left to go after the last click.
          expect(r.after).toBeLessThanOrEqual(3 * per);
          expect(r.snapped).toBe(true);
          expect(await first(page, 'loop')).not.toContain('copy');
          expect(await index(page, 'loop')).toBe((((sign * 20 * per) % 6) + 6) % 6);
          expect(Math.max(...r.copies)).toBeLessThanOrEqual(per === 1 ? 2 : 8);
        });
      }
    }
  }

  test('60 clicks around the loop: 60 cards on, never back', async ({ page }) => {
    await open(page, 'row', 390);
    await record(page, 'loop');
    await spam(page, 'loop', 'next', 60, 60);
    await page.waitForTimeout(200);
    await settled(page, 'loop');
    const r = await result(page);
    expect(r.moved).toBe(60);
    expect(r.rev).toBeGreaterThan(-2);
    expect(r.copies).toEqual([2]);
    expect(await first(page, 'loop')).toBe('Card 1');
  });

  test('next, next, prev during one move: one card on', async ({ page }) => {
    await open(page, 'row', 390);
    await record(page, 'loop');
    for (const arrow of ['next', 'next', 'prev'] as const) await spam(page, 'loop', arrow, 1, 60);
    await page.waitForTimeout(200);
    await settled(page, 'loop');
    expect(await first(page, 'loop')).toBe('Card 2');
    expect(await index(page, 'loop')).toBe(1);
  });

  test('without loop: fast clicks stop at the last card', async ({ page }) => {
    await open(page, 'row', 390);
    await page.evaluate(() => {
      const s = (window as unknown as TestWindow).Swishy.swishy(
        document.getElementById('stop') as HTMLElement,
      );
      for (let i = 0; i < 30; i++) s.next();
    });
    await page.waitForTimeout(200);
    await settled(page, 'stop');
    await expect(page.locator('#stop .swishy__arrow--next')).toBeDisabled();
    expect(await page.$$eval('#stop .swishy__copy', (c) => c.length)).toBe(0);
  });

  test('the dot, index() and the move event follow the click at once; change comes once, at the end', async ({
    page,
  }) => {
    await open(page, 'row', 390);
    const now = await page.evaluate(() => {
      const row = document.getElementById('loop') as HTMLElement;
      const w = window as unknown as TestWindow & { seen: string[] };
      w.seen = [];
      for (const type of ['move', 'change'])
        row.addEventListener(`swishy:${type}`, (e) =>
          w.seen.push(`${type}:${(e as CustomEvent).detail.index}`),
        );
      const s = w.Swishy.swishy(row);
      s.next();
      s.next();
      const dots = [...row.querySelectorAll('.swishy__dot')];
      return {
        index: s.index(),
        dot: dots.findIndex((d) => d.hasAttribute('aria-current')),
        seen: [...w.seen],
      };
    });
    expect(now).toEqual({ index: 2, dot: 2, seen: ['move:1', 'move:2'] });
    await page.waitForTimeout(200);
    await settled(page, 'loop');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen))
      .toEqual(['move:1', 'move:2', 'change:2']);
  });

  test('a wheel scroll during a move takes over: the next click counts from what shows', async ({
    page,
    browserName,
  }) => {
    await open(page, 'row', 390);
    await click(page, 'loop', 'next');
    await page.evaluate(() =>
      document.getElementById('loop')?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaX: 1 })),
    );
    await page.waitForTimeout(200);
    await settled(page, 'loop');
    const at = await index(page, 'loop');
    expect(at, browserName).toBe(1);
    await click(page, 'loop', 'next');
    await page.waitForTimeout(200);
    await settled(page, 'loop');
    expect(await index(page, 'loop')).toBe(2);
  });

  test('clicks after the row stops all count: 4 clicks, 4 cards', async ({ page }) => {
    await open(page, 'row', 390);
    for (let i = 0; i < 4; i++) {
      await click(page, 'loop', 'next');
      await page.waitForTimeout(100);
      await settled(page, 'loop');
    }
    expect(await first(page, 'loop')).toBe('Card 5');
    expect(await index(page, 'loop')).toBe(4);
  });

  test('a press on a card during a move never leaves the arrows stuck', async ({ page }) => {
    await open(page, 'row', 390);
    const card = await page.locator('#loop').boundingBox();
    if (!card) throw new Error('no row');
    await click(page, 'loop', 'next');
    // Press and release on the card while the row is moving (no drag).
    await page.mouse.click(card.x + card.width / 2, card.y + 20);
    await page.waitForTimeout(100);
    await settled(page, 'loop');
    const at = await index(page, 'loop');
    await click(page, 'loop', 'next');
    await page.waitForTimeout(100);
    await settled(page, 'loop');
    expect(await index(page, 'loop')).toBe((at + 1) % 6);
  });
});

test.describe('input', () => {
  test('keyboard: → and ← move a page while focus is in the row', async ({ page }) => {
    await open(page, 'row', 1280);
    await page.focus('#loop .swishy__arrow--next');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => first(page, 'loop')).toBe('Card 4');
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

// Image-only slides of mixed aspect ratios (row-images.html: 3:1, 2:1, a square in a link, 1:2 in a picture), one per
// view on a 1280 px row. The first slide sets the height (1280 / 3 = 427); every other image fills it.
test.describe('image heights', () => {
  /** The row's height (without the space it keeps for the dots) and each real slide's image box (never a copy). */
  const boxes = (page: Page, id: string) =>
    page.$eval(`#${id}`, (row) => ({
      row: Math.round(
        row.getBoundingClientRect().height - Number.parseFloat(getComputedStyle(row).paddingBottom),
      ),
      images: [...row.querySelectorAll(':scope > :not(.swishy__copy) img')].map((img) => {
        const r = img.getBoundingClientRect();
        return [Math.round(r.width), Math.round(r.height), getComputedStyle(img).objectFit];
      }),
    }));

  test('without JS: the first slide sets the height, every other image fills it, cropped from the centre', async ({
    page,
  }) => {
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row-images.html');
    expect(await boxes(page, 'first')).toEqual({
      row: 427,
      images: [
        [1280, 427, 'cover'],
        [1280, 427, 'cover'],
        [1280, 427, 'cover'],
        [1280, 427, 'cover'],
      ],
    });
  });

  test('--swishy-max-height caps every image on a wide row, cropped from the centre; a narrow row keeps its height', async ({
    page,
  }) => {
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row-images.html');
    expect(await boxes(page, 'capped')).toEqual({
      row: 300,
      images: [
        [1280, 300, 'cover'],
        [1280, 300, 'cover'],
        [1280, 300, 'cover'],
        [1280, 300, 'cover'],
      ],
    });
    // 600px wide: the first image is 200px tall, under the cap, so nothing changes.
    await page.setViewportSize({ width: 600, height: 800 });
    expect((await boxes(page, 'capped')).images.map((i) => i[1])).toEqual([200, 200, 200, 200]);
  });

  test('the loop copies before the first slide never set the height', async ({ page }) => {
    await open(page, 'row-images', 1280);
    await expect(page.locator('#first .swishy__nav')).toHaveCount(1);
    await click(page, 'first', 'prev');
    await settled(page, 'first');
    expect(await page.$$eval('#first > .swishy__copy', (c) => c.length)).toBeGreaterThan(0);
    const all = await page.$eval('#first', (row) => ({
      row: Math.round(
        row.getBoundingClientRect().height - Number.parseFloat(getComputedStyle(row).paddingBottom),
      ),
      heights: [...row.querySelectorAll('img')].map((i) => Math.round(i.getBoundingClientRect().height)),
    }));
    expect(all.row).toBe(427);
    expect(new Set(all.heights)).toEqual(new Set([427]));
  });

  test('starting, and the loop making copies before the first slide, add no layout shift', async ({
    page,
  }) => {
    await open(page, 'row-images', 1280);
    await expect(page.locator('#first .swishy__nav')).toHaveCount(1);
    // prev() from code, not a click: shifts right after a click don't count towards CLS, so they would hide one.
    await page.evaluate(() =>
      (window as unknown as TestWindow).Swishy.swishy(document.getElementById('first') as HTMLElement).prev(),
    );
    await settled(page, 'first');
    expect(await page.$$eval('#first > .swishy__copy', (c) => c.length)).toBeGreaterThan(0);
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
  });

  test('data-swishy-height="natural": every image keeps its own height, the row is as tall as the tallest', async ({
    page,
  }) => {
    await open(page, 'row-images', 1280);
    expect(await boxes(page, 'natural')).toEqual({
      row: 2560,
      // cover changes nothing here: every box has its image's own ratio. It matters only under --swishy-max-height.
      images: [
        [1280, 427, 'cover'],
        [1280, 640, 'cover'],
        [1280, 1280, 'cover'],
        [1280, 2560, 'cover'],
      ],
    });
  });

  test('dots: over image-only slides, white on the buttons background; below cards, in room kept for them', async ({
    page,
  }) => {
    await open(page, 'row-images', 1280);
    await expect(page.locator('#first .swishy__dots')).toHaveCount(1);
    const dots = (id: string) =>
      page.$eval(`#${id}`, (row) => {
        const r = row.getBoundingClientRect();
        const d = (row.querySelector('.swishy__dots') as HTMLElement).getBoundingClientRect();
        const dot = row.querySelector('.swishy__dot') as HTMLElement;
        return {
          room: getComputedStyle(row).paddingBottom,
          fromBottom: Math.round(r.bottom - d.bottom),
          color: getComputedStyle(dot).color,
          bg: getComputedStyle(dot.parentElement as HTMLElement).backgroundColor,
        };
      });
    expect(await dots('first')).toEqual({
      room: '0px',
      fromBottom: 8,
      color: 'rgb(255, 255, 255)',
      bg: 'rgba(0, 0, 0, 0.45)',
    });
    expect(await dots('cards')).toEqual({
      room: '32px',
      fromBottom: 0,
      color: 'rgb(51, 51, 51)',
      bg: 'rgba(0, 0, 0, 0)',
    }); // --swishy-dots-bg: none (on a class of the site's own) removes the pill.
    await page.$eval('#first', (row) => row.classList.add('no-pill'));
    expect((await dots('first')).bg).toBe('rgba(0, 0, 0, 0)');
  });

  test('a row shorter than the arrows keeps its height: the arrows fit in it, and it never scrolls up and down', async ({
    page,
  }) => {
    const measure = () =>
      page.$eval('#short', (row) => ({
        height: Math.round(row.getBoundingClientRect().height),
        scrolls: row.scrollHeight > row.clientHeight,
        arrow: Math.round(row.querySelector('.swishy__arrow')?.getBoundingClientRect().height ?? 0),
      }));
    await page.route('**/dist/*.js', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/fixtures/row-images.html');
    const before = await measure();
    await page.unroute('**/dist/*.js');
    await open(page, 'row-images', 1280);
    await expect(page.locator('#short .swishy__arrow')).toHaveCount(2);
    // 40px tall: the arrows get what is left inside the 8px edges, 24px, never less.
    expect(await measure()).toEqual({ ...before, arrow: 24 });
  });

  test('cards (text next to the image) keep the site styles', async ({ page }) => {
    await open(page, 'row-images', 1280);
    expect((await boxes(page, 'cards')).images).toEqual([
      [300, 100, 'fill'],
      [100, 100, 'fill'],
      [200, 100, 'fill'],
    ]);
  });
});
