import { expect, type Page, test } from '@playwright/test';
import { open, running, type TestWindow } from './helpers.js';

// Keyboard and swipe. Known failure modes of other sliders are tested here: no touch/wheel/pointermove
// listeners, primary button only, pointercancel resets, a drag never follows a link (both ways, across the loop).

const active = (page: Page) =>
  page.$$eval('.swishy__set--live > .swishy__slide', (slides) =>
    slides.flatMap((s, i) => (s.classList.contains('swishy__slide--active') ? [i] : [])),
  );
const hash = (page: Page) => page.evaluate(() => location.hash);

/** A mouse drag from the middle of the live set, by dx/dy pixels. */
async function drag(page: Page, dx: number, { dy = 0, button = 'left' as 'left' | 'right' } = {}) {
  const box = await page.locator('.swishy__set--live').boundingBox();
  if (!box) throw new Error('no live set');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up({ button });
}

test.describe('keyboard', () => {
  test('← and → change the slide while focus is inside the slider', async ({ page }) => {
    await open(page, 'shared', 1280);
    await page.focus('.swishy__arrow--next');
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toEqual([1]);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await active(page)).toEqual([2]);
  });

  test('keys do nothing with focus outside the slider', async ({ page }) => {
    await open(page, 'shared', 1280);
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toEqual([0]);
  });

  for (const field of ['input', 'textarea', 'select', 'div contenteditable']) {
    test(`keys do nothing while typing in a ${field} inside a slide`, async ({ page }) => {
      await open(page, 'shared', 1280);
      await page.evaluate((f) => {
        const [tag, attr] = f.split(' ');
        const el = document.createElement(tag as string);
        if (attr) el.setAttribute(attr, '');
        if (tag === 'select') el.append(new Option('a'), new Option('b'));
        el.tabIndex = 0;
        document.querySelector('.swishy__slide--active')?.append(el);
        el.focus();
      }, field);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      expect(await active(page)).toEqual([0]);
    });
  }

  test('keys still work on a read-only control inside a slide, such as a button', async ({ page }) => {
    await open(page, 'shared', 1280);
    await page.focus('.swishy__dot >> nth=0');
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toEqual([1]);
  });
});

test.describe('swipe', () => {
  test('a horizontal drag past 40 px changes the slide, both ways, twice in a row', async ({ page }) => {
    await open(page, 'shared', 1280);
    await drag(page, -100);
    expect(await active(page)).toEqual([1]);
    await drag(page, -100);
    expect(await active(page)).toEqual([2]);
    await drag(page, 100);
    expect(await active(page)).toEqual([1]);
  });

  test('a short drag, a mostly vertical drag and a right-button drag do nothing', async ({ page }) => {
    await open(page, 'shared', 1280);
    await drag(page, -30);
    await drag(page, -60, { dy: 120 });
    await drag(page, -100, { button: 'right' });
    expect(await active(page)).toEqual([0]);
  });

  test('a drag over a link never follows it: both directions and across the loop wrap', async ({ page }) => {
    await open(page, 'shared', 1280);
    await drag(page, 100); // slide 1 → 3, across the wrap
    await drag(page, -100); // 3 → 1, across the wrap
    await drag(page, -100); // 1 → 2
    expect(await active(page)).toEqual([1]);
    expect(await hash(page)).toBe('');
  });

  test('a plain click on a slide link still follows it', async ({ page }) => {
    await open(page, 'shared', 1280);
    await drag(page, 0);
    expect(await hash(page)).toBe('#link-1');
  });

  test('pointercancel resets a drag', async ({ page }) => {
    await open(page, 'shared', 1280);
    await page.$eval('.swishy__set--live', (set) => {
      const fire = (type: string, clientX: number) =>
        set.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, clientX }));
      fire('pointerdown', 500);
      fire('pointercancel', 500);
      fire('pointerup', 300);
    });
    expect(await active(page)).toEqual([0]);
  });

  test('native image and link dragging is prevented', async ({ page }) => {
    await open(page, 'shared', 1280);
    expect(
      await page.$eval('.swishy__slide--active img', (img) => {
        const e = new Event('dragstart', { bubbles: true, cancelable: true });
        img.dispatchEvent(e);
        return e.defaultPrevented;
      }),
    ).toBe(true);
  });

  test('swipe: false turns swiping off (the arrows still work)', async ({ page }) => {
    await open(page, 'shared', 1280, { attrs: 'data-swishy-swipe="false"' });
    // Direct pointer events: with swipe off, a mouse drag over a linked image is the browser's own image drag.
    await page.$eval('.swishy__set--live', (set) => {
      const fire = (type: string, clientX: number) =>
        set.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, clientX }));
      fire('pointerdown', 500);
      fire('pointerup', 300);
    });
    expect(await active(page)).toEqual([0]);
    await page.click('.swishy__arrow--next');
    expect(await active(page)).toEqual([1]);
  });

  test('a drag that leaves the slider is dropped, so a later release inside starts nothing', async ({
    page,
  }) => {
    await open(page, 'shared', 1280);
    const box = await page.locator('.swishy__set--live').boundingBox();
    if (!box) throw new Error('no live set');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const below = box.y + box.height + 40;
    // 1. Press inside, drag out of the slider, release outside: Swishy never sees this pointerup.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, below, { steps: 5 });
    await page.mouse.up();
    // 2. Press outside, drag in, release inside 200 px to the left of the first press.
    await page.mouse.down();
    await page.mouse.move(x - 200, y, { steps: 5 });
    await page.mouse.up();
    expect(await active(page)).toEqual([0]);
  });

  test('no touch, wheel or mousemove listeners; vertical scroll and pinch-zoom stay with the browser', async ({
    page,
  }) => {
    await open(page, 'shared', 1280);
    await drag(page, -100);
    await page.setViewportSize({ width: 390, height: 800 });
    const types = await page.evaluate(() => (window as unknown as TestWindow).swishyListenerTypes);
    expect(types.filter((t) => /^(touch|wheel|mousewheel|mousemove)/.test(t))).toEqual([]);
    // The positive check proves the stack-trace filter works in this engine.
    expect(types).toEqual(
      expect.arrayContaining(['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'click']),
    );
    expect(await page.$eval('.swishy__set--live', (set) => getComputedStyle(set).touchAction)).toBe(
      'pan-y pinch-zoom',
    );
  });
});

test.describe('drag follows the pointer (slide effect)', () => {
  /** Presses in the middle of the live set and moves by dx, without releasing. Returns the set's width. */
  async function press(page: Page, dx: number) {
    const box = await page.locator('.swishy__set--live').boundingBox();
    if (!box) throw new Error('no live set');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 8 });
    return box.width;
  }
  /** Each slide of the live set: [visibility, horizontal offset in px rounded]. */
  const slides = (page: Page) =>
    page.$$eval('.swishy__set--live > .swishy__slide', (els) =>
      els.map((el) => {
        const t = getComputedStyle(el).transform;
        return [
          getComputedStyle(el).visibility,
          Math.round(t === 'none' ? 0 : new DOMMatrix(t).m41),
        ] as const;
      }),
    );
  const layoutReads = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).layoutReads);

  test('while dragging, the banner moves with the pointer and the next one slides in beside it', async ({
    page,
  }) => {
    await open(page, 'shared', 1280);
    const width = Math.round(await press(page, -200));
    expect(await slides(page)).toEqual([
      ['visible', -200],
      ['visible', width - 200],
      ['hidden', 0],
    ]);
    await page.mouse.up();
    await expect
      .poll(() => slides(page))
      .toEqual([
        ['hidden', -width],
        ['visible', 0],
        ['hidden', 0],
      ]);
  });

  test('dragging right from slide 1 brings in the last slide (loop)', async ({ page }) => {
    await open(page, 'shared', 1280);
    const width = Math.round(await press(page, 150));
    expect(await slides(page)).toEqual([
      ['visible', 150],
      ['hidden', 0],
      ['visible', 150 - width],
    ]);
    await page.mouse.up();
    await expect.poll(() => active(page)).toEqual([2]);
  });

  test('a release past 40 px continues from the drag position, with no layout read', async ({ page }) => {
    await open(page, 'shared', 1280, { attrs: 'data-swishy-speed="1000"' });
    const width = Math.round(await press(page, -200));
    await page.mouse.up();
    const [, [, start]] = (await slides(page)) as unknown as [unknown, [string, number]];
    // It starts near width - 200 (where the finger left it), not back at the edge (width).
    expect(start).toBeLessThanOrEqual(width - 190);
    expect(start).toBeGreaterThan(0);
    expect(await layoutReads(page)).toBe(0);
  });

  test('a release before 40 px springs back while the neighbour slides back out', async ({ page }) => {
    await open(page, 'shared', 1280);
    const width = Math.round(await press(page, -30));
    await page.mouse.up();
    expect((await slides(page)).map(([v]) => v)).toEqual(['visible', 'visible', 'hidden']);
    await expect
      .poll(() => slides(page))
      .toEqual([
        ['visible', 0],
        ['hidden', width],
        ['hidden', 0],
      ]);
    expect(await active(page)).toEqual([0]);
  });

  test('without loop, the first slide resists a drag to the right and nothing peeks', async ({ page }) => {
    await open(page, 'shared', 1280, { attrs: 'data-swishy-loop="false"' });
    await press(page, 200);
    expect(await slides(page)).toEqual([
      ['visible', 50],
      ['hidden', 0],
      ['hidden', 0],
    ]);
    await page.mouse.up();
    expect(await active(page)).toEqual([0]);
  });

  test('with fade, nothing moves while dragging; a release past 40 px still changes the slide', async ({
    page,
  }) => {
    await open(page, 'shared', 1280, { attrs: 'data-swishy-effect="fade"' });
    await press(page, -200);
    expect(await slides(page)).toEqual([
      ['visible', 0],
      ['hidden', 0],
      ['hidden', 0],
    ]);
    await page.mouse.up();
    expect(await active(page)).toEqual([1]);
  });

  test('no listener is left after a drag, a short drag, a cancelled drag or one that leaves the slider', async ({
    page,
  }) => {
    await open(page, 'shared', 1280);
    await page.waitForLoadState('load');
    await expect.poll(async () => (await running(page)).observers).toBe(0);
    const before = await running(page);
    await drag(page, -200);
    await drag(page, -30);
    await page.$eval('.swishy__set--live', (set) => {
      set.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, clientX: 500 }));
      set.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, isPrimary: true, clientX: 500 }));
    });
    const box = await page.locator('.swishy__set--live').boundingBox();
    if (!box) throw new Error('no live set');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height + 40, { steps: 5 });
    await page.mouse.up();
    expect(await running(page)).toEqual(before);
  });
});

// Real touch gestures can only be synthesised in Chromium (DevTools protocol), through its normal input path.
test.describe('touch (Chromium)', () => {
  test.use({ hasTouch: true });

  async function touchSwipe(page: Page, dx: number, dy: number) {
    const box = await page.locator('.swishy__set--live').boundingBox();
    if (!box) throw new Error('no live set');
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
  }

  test('a horizontal touch swipe changes the slide (pointerup arrives under pan-y)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch gestures can only be synthesised in Chromium');
    await open(page, 'shared', 390);
    await touchSwipe(page, -150, 0);
    expect(await active(page)).toEqual([1]);
    expect(await hash(page)).toBe('');
  });

  test('a vertical touch swipe scrolls the page and leaves the slide alone', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch gestures can only be synthesised in Chromium');
    await open(page, 'shared', 390, { belowFold: true });
    await page.locator('[data-swishy]').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    await touchSwipe(page, 0, 200);
    expect(await page.evaluate(() => scrollY)).toBeLessThan(before);
    expect(await active(page)).toEqual([0]);
  });
});
