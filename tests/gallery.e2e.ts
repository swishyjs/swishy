import { expect, type Page, test } from '@playwright/test';
import { open, running, type TestWindow } from './helpers.js';

// A photo gallery: a big slider, thumbnails, a preview of the next photo, a counter, a form as the last slide and a
// full-screen dialog, all linked in HTML (the sync module). Also `start`, far jumps and values that can't work.

const slider = (page: Page, id: string, call: 'index' | 'next' | 'prev' | 'destroy' = 'index') =>
  page.evaluate(
    ([id, call]) =>
      (window as unknown as TestWindow).Swishy.swishy(document.getElementById(id as string) as HTMLElement)[
        call as 'index'
      ](),
    [id, call],
  );
const goTo = (page: Page, id: string, i: number, instant?: boolean) =>
  page.evaluate(
    ({ id, i, instant }) =>
      (window as unknown as TestWindow).Swishy.swishy(document.getElementById(id) as HTMLElement).goTo(
        i,
        instant,
      ),
    { id, i, instant },
  );
/** The photo at the row's start, by its number (1 is the first). */
const showing = (page: Page, id: string) =>
  page.evaluate((id) => {
    const row = document.getElementById(id) as HTMLElement;
    const left = row.getBoundingClientRect().left;
    const slide = [...row.children].find(
      (c) => !c.matches('.swishy__nav') && Math.abs(c.getBoundingClientRect().left - left) < 2,
    );
    return slide?.querySelector('img')?.alt ?? slide?.querySelector('form')?.id ?? '';
  }, id);
/** The slides marked as current in a strip (0 is the first). */
const current = (page: Page, id: string) =>
  page.$$eval(`#${id} > :not(.swishy__nav)`, (e) =>
    e.flatMap((s, i) => (s.getAttribute('aria-current') === 'true' ? [i] : [])),
  );
const copies = (page: Page, id: string) => page.$$eval(`#${id} .swishy__copy`, (c) => c.length);

test.describe('linked sliders', () => {
  test('at the start: only what shows loads, and one photo ahead', async ({ page }) => {
    const requested = await open(page, 'gallery', 1280);
    await expect.poll(() => requested.length).toBeGreaterThanOrEqual(10);
    await page.waitForTimeout(400);
    // Photo 1 has a src in every row: it sets the height.
    expect([...requested].sort()).toEqual(
      ['a1', 'a2', 'a3', 'p1', 'p2', 't1', 't2', 't3', 't4', 't5', 't6'].sort(),
    );
    expect(await copies(page, 'thumbs')).toBe(0);
    expect(await current(page, 'thumbs')).toEqual([0]);
    expect(await current(page, 'ahead')).toEqual([1]);
    expect(await slider(page, 'ahead')).toBe(1);
  });

  test('a click on a thumbnail moves the big slider, and does not follow its link', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await page.click('#thumbs > :nth-child(4) a');
    expect(await slider(page, 'photos')).toBe(2);
    expect(await current(page, 'thumbs')).toEqual([2]);
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 3');
    await expect(page.locator('#count')).toHaveText('3 of 12');
    expect(await slider(page, 'ahead')).toBe(3);
    // The thumbnails slide along to it.
    await expect.poll(() => showing(page, 'thumbs')).toBe('Photo 3');
    expect(new URL(page.url()).hash).toBe('');
  });

  test('the current thumbnail has a frame over its photo, also where the theme positions links; a preview has none', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    await page.addStyleTag({
      content: 'a { position: relative; } .thumbs { --swishy-accent: rgb(255, 0, 0); }',
    });
    const frame = (sel: string) =>
      page.$eval(sel, (el) => {
        const s = getComputedStyle(el, '::after');
        return `${s.content === 'none' ? 'none' : s.borderTopColor} ${s.position}`;
      });
    expect(await frame('#thumbs > [aria-current]')).toBe('rgb(255, 0, 0) absolute');
    expect(await frame('#ahead > [aria-current]')).toMatch(/^none/);
  });

  test('a real click on a preview goes to the photo it shows, every time', async ({ page }) => {
    await open(page, 'gallery', 1280);
    const ahead = page.locator('#ahead');
    await ahead.scrollIntoViewIfNeeded();
    for (const n of [2, 3, 4]) {
      await ahead.click();
      await expect(page.locator('[data-swishy-count]').first()).toHaveText(new RegExp(`^\\D*${n}\\D`));
    }
  });

  test('fast clicks on a preview all count, also when it moves between press and release', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    const ahead = page.locator('#ahead');
    await ahead.scrollIntoViewIfNeeded();
    const box = await ahead.boundingBox();
    if (!box) throw new Error('no preview');
    for (let i = 0; i < 6; i++) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { delay: 60 });
      await page.waitForTimeout(60);
    }
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 7');
    expect(await slider(page, 'ahead')).toBe(7);
  });

  test('a thumbnail works from the keyboard', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await page.focus('#thumbs > :nth-child(3) a');
    await page.keyboard.press('Enter');
    await expect.poll(() => slider(page, 'photos')).toBe(1);
  });

  test('arrows: everything slides along; previews go up on next and down on prev, also past the ends', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    /** Clicks an arrow with the mouse, and says how the entering preview moves in, from its first frames. */
    const press = async (way: 'next' | 'prev') => {
      await page.evaluate(() => {
        const w = window as unknown as { from: number[] };
        w.from = [];
        const row = document.getElementById('ahead') as HTMLElement;
        const t0 = performance.now();
        const look = () => {
          const el = row.querySelector(
            '.swishy__slide--leave ~ .swishy__slide--active, .swishy__slide--active',
          );
          if (el && row.querySelector('.swishy__slide--leave'))
            w.from.push(el.getBoundingClientRect().top - row.getBoundingClientRect().top);
          if (performance.now() - t0 < 700) requestAnimationFrame(look);
        };
        look();
      });
      await page.click(`#photos .swishy__arrow--${way}`);
      await page.waitForTimeout(800);
      const from = await page.evaluate(() => (window as unknown as { from: number[] }).from);
      const far = from.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
      // It ends exactly in place.
      await expect
        .poll(() =>
          page.$eval('#ahead > .swishy__slide--active', (el) =>
            Math.abs(
              el.getBoundingClientRect().top - (el.parentElement as Element).getBoundingClientRect().top,
            ),
          ),
        )
        .toBe(0);
      return far > 20 ? 'up' : far < -20 ? 'down' : 'still';
    };
    expect(await press('next')).toBe('up');
    expect(await showing(page, 'thumbs')).toBe('Photo 2');
    expect(await press('next')).toBe('up');
    expect(await showing(page, 'thumbs')).toBe('Photo 3');
    expect(await press('prev')).toBe('down');
    expect(await showing(page, 'thumbs')).toBe('Photo 2');
    // The preview passes its own end (photo 12, then photo 1): still up.
    await goTo(page, 'photos', 10);
    await page.waitForTimeout(900);
    expect(await press('next')).toBe('up');
    expect(await slider(page, 'ahead')).toBe(0);
  });

  test('--swishy-corners rounds the window, every slide and the frame; without it nothing is clipped', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    const clip = (sel: string) => page.$eval(sel, (el) => getComputedStyle(el).clipPath);
    for (const id of ['photos', 'thumbs', 'ahead'])
      expect(await clip(`#${id} > :nth-child(2)`), id).toBe('none');
    const corner = (id: string) => page.$eval(`#${id}`, (el) => getComputedStyle(el).borderTopLeftRadius);
    for (const id of ['photos', 'thumbs', 'ahead']) expect(await corner(id), id).toBe('0px');
    await page.addStyleTag({ content: '.box { --swishy-corners: 12px; }' });
    for (const id of ['photos', 'thumbs', 'ahead']) {
      expect(await clip(`#${id} > :nth-child(2)`), id).toContain('round 12px');
      // The window too: slides moving through it must not get square corners.
      expect(await corner(id), id).toBe('12px');
    }
    expect(await clip('#photos > .swishy__nav')).toBe('none');
    expect(
      await page.$eval(
        '#thumbs > [aria-current]',
        (el) => getComputedStyle(el, '::after').borderTopLeftRadius,
      ),
    ).toBe('12px');
  });

  test('when the big slider leaves the thumbnails in view, they scroll to it', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await goTo(page, 'photos', 6);
    await expect.poll(() => showing(page, 'thumbs')).toBe('Photo 7');
    expect(await current(page, 'thumbs')).toEqual([6]);
  });

  test('browsing the thumbnails (arrows, drag) does not move the big slider', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await page.click('#thumbs .swishy__arrow--next');
    await expect.poll(() => showing(page, 'thumbs')).toBe('Photo 6');
    const box = await page.locator('#thumbs').boundingBox();
    if (!box) throw new Error('no strip');
    await page.waitForTimeout(300);
    await page.mouse.move(box.x + 300, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 480, box.y + 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(await showing(page, 'thumbs')).not.toBe('Photo 6');
    expect(await slider(page, 'photos')).toBe(0);
  });

  test('five fast thumbnail clicks end on the last one, and Next goes on from there', async ({ page }) => {
    await open(page, 'gallery', 1280);
    for (const n of [5, 2, 4, 6, 3])
      await page.locator(`#thumbs > :nth-child(${n}) a`).dispatchEvent('click');
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 2');
    await slider(page, 'photos', 'next');
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 3');
    expect(await copies(page, 'photos')).toBe(2);
  });

  test('destroying either slider leaves no mark, listener or error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, 'gallery', 1280);
    await slider(page, 'photos', 'destroy');
    await page.click('#thumbs > :nth-child(4) a');
    const stop = async () => {
      for (const id of ['photos', 'thumbs', 'ahead', 'full', 'full-thumbs'])
        await slider(page, id, 'destroy');
      return running(page);
    };
    // The listeners left are the test's own: starting and stopping everything again adds none.
    const left = await stop();
    expect(left).toMatchObject({ observers: 0, timers: 0 });
    expect(await current(page, 'thumbs')).toEqual([]);
    await page.evaluate(() => (window as unknown as TestWindow).Swishy.init());
    expect(await current(page, 'thumbs')).toEqual([0]);
    expect(await stop()).toEqual(left);
    expect(errors).toEqual([]);
  });

  test('sliders pointed at themselves or at each other start and do not chase each other', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    const moved = await page.evaluate(async () => {
      const w = window as unknown as TestWindow;
      const by = (id: string) => document.getElementById(id) as HTMLElement;
      for (const id of ['photos', 'thumbs']) w.Swishy.swishy(by(id)).destroy();
      by('photos').dataset.swishyFor = 'thumbs';
      by('thumbs').dataset.swishyOffset = '1';
      by('ahead').dataset.swishyFor = 'ahead';
      let n = 0;
      for (const id of ['photos', 'thumbs']) by(id).addEventListener('swishy:move', () => n++);
      w.Swishy.init();
      w.Swishy.swishy(by('photos')).next();
      await new Promise((r) => setTimeout(r, 800));
      return n;
    });
    expect(moved).toBe(1);
  });
});

test.describe('counter and form slide', () => {
  test('the form does not count, and hides the counter; the row keeps the photo height', async ({ page }) => {
    await open(page, 'gallery', 1280);
    expect(await page.$eval('#photos', (r) => r.getBoundingClientRect().height)).toBe(450);
    await expect(page.locator('#count')).toHaveText('1 of 12');
    await goTo(page, 'photos', 12);
    await expect(page.locator('#count')).toBeHidden();
    await expect.poll(() => showing(page, 'photos')).toBe('form');
    const form = await page.$eval('#form', (f) => f.parentElement?.getBoundingClientRect().height);
    expect(form).toBe(450);
    expect(await page.$eval('#photos', (r) => r.getBoundingClientRect().height)).toBe(450);
    await slider(page, 'photos', 'next');
    await expect(page.locator('#count')).toHaveText('1 of 12');
  });

  test('arrow keys and drags inside a field stay in the field', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await goTo(page, 'photos', 12);
    await page.waitForTimeout(400);
    await page.focus('#r1');
    await page.keyboard.press('ArrowRight');
    expect(await page.isChecked('#r2')).toBe(true);
    await page.$eval('#form', (f) => f.parentElement?.scrollTo(0, 0));
    await page.evaluate(() => scrollTo(0, 0));
    const box = await page.locator('#text').boundingBox();
    if (!box) throw new Error('no field');
    await page.mouse.move(box.x + box.width - 5, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x - 150, box.y + 8, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    expect(await slider(page, 'photos')).toBe(12);
    expect(await showing(page, 'photos')).toBe('form');
  });
});

test.describe('goTo and start', () => {
  test('a far move loads the photo it lands on and its neighbours, not the ones between', async ({
    page,
  }) => {
    const requested = await open(page, 'gallery', 1280);
    await page.waitForTimeout(400);
    const before = requested.length;
    await goTo(page, 'photos', 8);
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 9');
    await page.waitForTimeout(500);
    expect(
      requested
        .slice(before)
        .filter((n) => n.startsWith('p'))
        .sort(),
    ).toEqual(['p10', 'p8', 'p9']);
  });

  for (const [name, css, ms] of [
    ['fast', '--swishy-speed: 250ms', 250],
    ['slow', '--swishy-speed: 1.2s; --swishy-ease: linear', 1200],
  ] as const)
    test(`${name}: the whole gallery moves in the time of --swishy-speed`, async ({ page }) => {
      await open(page, 'gallery', 1280);
      await page.addStyleTag({ content: `.box { ${css} }` });
      const took = await page.evaluate(async () => {
        const at = (id: string) => (document.getElementById(id) as HTMLElement).scrollLeft;
        const w = window as unknown as TestWindow;
        w.Swishy.swishy(document.getElementById('photos') as HTMLElement).goTo(0, true);
        await new Promise((r) => setTimeout(r, 400));
        const from = [at('photos'), at('thumbs')];
        const moved: number[] = [];
        const last = [...from];
        const t0 = performance.now();
        document.querySelector<HTMLElement>('#photos .swishy__arrow--next')?.click();
        while (performance.now() - t0 < 1700) {
          await new Promise(requestAnimationFrame);
          for (const [i, id] of ['photos', 'thumbs'].entries()) {
            const x = at(id);
            if (x !== last[i]) moved[i] = performance.now() - t0;
            last[i] = x;
          }
        }
        return moved;
      });
      // The big photo and the thumbnails, in the same time.
      expect(took).toHaveLength(2);
      for (const t of took) {
        expect(t).toBeGreaterThan(ms * 0.7);
        expect(t).toBeLessThan(ms + 250);
      }
      expect(await showing(page, 'photos')).toBe('Photo 2');
      expect(await showing(page, 'thumbs')).toBe('Photo 2');
      const snap = await page.$eval('#photos', (el) => (el as HTMLElement).style.scrollSnapType);
      expect(snap).toBe('');
    });

  test('slow: fast clicks all count, and a scroll by the user in the middle wins', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await page.addStyleTag({ content: '.box { --swishy-speed: 900ms; }' });
    const next = await page.locator('#photos .swishy__arrow--next').boundingBox();
    if (!next) throw new Error('no arrow');
    await page.mouse.move(next.x + 10, next.y + 10);
    for (let i = 0; i < 6; i++) {
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(60);
    }
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 7');
    await page.waitForTimeout(1000);
    expect(await slider(page, 'photos')).toBe(6);
    await slider(page, 'photos', 'next');
    await page.waitForTimeout(300);
    await page.mouse.wheel(60, 0);
    await page.waitForTimeout(1500);
    const { snap, off } = await page.$eval('#photos', (el) => ({
      snap: (el as HTMLElement).style.scrollSnapType,
      off: el.scrollLeft % el.clientWidth,
    }));
    expect([snap, off]).toEqual(['', 0]);
  });

  test('peek without loop: dragging back on the first slide stays there, without an error', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/tests/fixtures/gallery.html', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        'id="photos"',
        'id="photos" data-swishy-loop="false" style="--swishy-peek: 60px"',
      );
      await route.fulfill({ response, body });
    });
    await open(page, 'gallery', 1280);
    const box = await page.locator('#photos').boundingBox();
    if (!box) throw new Error('no slider');
    await page.mouse.move(box.x + 300, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 100, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    expect(await slider(page, 'photos')).toBe(0);
    await slider(page, 'photos', 'next');
    await expect.poll(() => slider(page, 'photos')).toBe(1);
    expect(errors).toEqual([]);
  });

  test('a far thumbnail clicked in the middle of a slide: the row stops exactly on that photo', async ({
    page,
  }) => {
    await open(page, 'gallery', 1280);
    for (const [near, far] of [
      [1, 8],
      [7, 2],
      [3, 10],
    ] as const) {
      await goTo(page, 'photos', near);
      await page.waitForTimeout(90);
      await goTo(page, 'photos', far);
      await expect.poll(() => showing(page, 'photos')).toBe(`Photo ${far + 1}`);
      await page.waitForTimeout(400);
      expect(await showing(page, 'photos')).toBe(`Photo ${far + 1}`);
      expect(await slider(page, 'photos')).toBe(far);
    }
  });

  test('goTo(i, true) jumps even to the next slide; goTo(i) scrolls there', async ({ page }) => {
    await open(page, 'gallery', 1280);
    await goTo(page, 'photos', 1);
    expect(await showing(page, 'photos')).not.toBe('Photo 2');
    await expect.poll(() => showing(page, 'photos')).toBe('Photo 2');
    await goTo(page, 'photos', 2, true);
    expect(await showing(page, 'photos')).toBe('Photo 3');
  });

  for (const [attrs, i] of [
    ['data-swishy-start="6"', 6],
    ['data-swishy-start="-1"', 12],
    ['data-swishy-start="-1" data-swishy-loop="false"', 0],
    ['data-swishy-start="99" data-swishy-loop="false"', 12],
    ['data-swishy-start="6" data-swishy-effect="fade"', 6],
    ['data-swishy-start="two"', 0],
  ] as const) {
    test(`${attrs} starts on slide ${i}, with no change event`, async ({ page }) => {
      await page.route('**/tests/fixtures/gallery.html', async (route) => {
        const response = await route.fetch();
        const body = (await response.text())
          .replace('id="photos"', `id="photos" ${attrs}`)
          .replace(
            '</script>\n</body>',
            "photos.addEventListener('swishy:change', () => { window.changed = true; });</script>\n</body>",
          );
        await route.fulfill({ response, body });
      });
      const requested = await open(page, 'gallery', 1280);
      expect(await slider(page, 'photos')).toBe(i);
      expect(await current(page, 'thumbs')).toEqual([i % 12]);
      await page.waitForTimeout(600);
      expect(await slider(page, 'photos')).toBe(i);
      expect(await page.evaluate(() => 'changed' in window)).toBe(false);
      // The photos between don't load. Photo 1's src sets the height, also before it has loaded.
      if (i === 6) {
        for (const n of ['p2', 'p3', 'p4', 'p5']) expect(requested).not.toContain(n);
      }
      expect(await page.$eval('#photos', (r) => r.getBoundingClientRect().height)).toBe(450);
    });
  }
});

test('full screen: opens on the photo of the page, and the page follows when it closes', async ({ page }) => {
  const requested = await open(page, 'gallery', 1280);
  await page.waitForTimeout(400);
  // Started with the page, inside a closed dialog: nothing of it loads.
  expect(requested.filter((n) => /^[fs]/.test(n))).toEqual([]);
  await page.evaluate(() => {
    const { swishy } = (window as unknown as TestWindow).Swishy;
    const by = (id: string) => document.getElementById(id) as HTMLElement;
    const [main, full, dialog] = [
      swishy(by('photos')),
      swishy(by('full')),
      by('dialog') as HTMLDialogElement,
    ];
    by('photos').addEventListener('click', () => {
      dialog.showModal();
      full.goTo(main.index(), true);
    });
    by('close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => main.goTo(full.index(), true));
    dialog.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || (e.target as Element).matches('input,select,textarea')) return;
      if (e.key === 'ArrowRight') full.next();
      if (e.key === 'ArrowLeft') full.prev();
    });
  });
  await goTo(page, 'photos', 6, true);
  await page.click('#photos', { position: { x: 400, y: 200 } });
  expect(await showing(page, 'full')).toBe('Photo 7');
  expect(await current(page, 'full-thumbs')).toEqual([6]);
  // Focus is on Close, outside the slider: the dialog's own keys move it. Closing at once keeps the new photo.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.click('#close');
  await expect.poll(() => slider(page, 'photos')).toBe(8);
  expect(await showing(page, 'photos')).toBe('Photo 9');
  expect(
    requested.filter((n) => n.startsWith('f')).every((n) => ['f7', 'f8', 'f9', 'f10', 'f6'].includes(n)),
  ).toBe(true);
});

test('no gap: only the next photo loads ahead, after the page has loaded', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/slow.css', async (route) => {
    await held;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.route('**/tests/fixtures/gallery.html', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<body>', '<body><img src="/slow.css" alt="">');
    await route.fulfill({ response, body });
  });
  const requested: string[] = [];
  await page.route('**/img/**', (route) => {
    requested.push(route.request().url().split('/').pop() ?? '');
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/fixtures/gallery.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => requested).toContain('p1.jpg');
  await page.waitForTimeout(300);
  expect(requested.filter((n) => n.startsWith('p'))).toEqual(['p1.jpg']);
  release();
  await expect.poll(() => requested).toContain('p2.jpg');
  await page.waitForTimeout(300);
  expect(requested).not.toContain('p3.jpg');
});

// A value that can't work counts as not set: the row keeps its default and still moves.
test.describe('values that cannot work', () => {
  const row = (page: Page, style: string) =>
    page.evaluate(async (style) => {
      const row = document.createElement('section');
      row.className = 'swishy';
      row.style.cssText = style;
      for (let i = 0; i < 8; i++) {
        const p = Object.assign(document.createElement('p'), { textContent: `Slide ${i}` });
        p.style.cssText = 'margin:0;height:100px';
        const slide = document.createElement('div');
        slide.append(p);
        row.append(slide);
      }
      const box = document.createElement('div');
      box.style.width = '1000px';
      box.append(row);
      document.body.prepend(box);
      const s = (window as unknown as TestWindow).Swishy.swishy(row);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      s.next();
      return {
        width: Math.round(
          row.querySelector(':scope > div:not(.swishy__nav)')?.getBoundingClientRect().width ?? 0,
        ),
        next: s.index(),
      };
    }, style);

  for (const [style, width, next] of [
    ['--swishy-per-view: 3', 333, 3],
    ['--swishy-per-view: 0', 1000, 1],
    ['--swishy-per-view: -2', 1000, 1],
    ['--swishy-per-view: 3px', 1000, 1],
    ['--swishy-gap: 16', 1000, 1],
    ['--swishy-gap: 0', 1000, 1],
    ['--swishy-peek: 20', 1000, 1],
    ['--swishy-peek: 900px', 200, 3],
    ['--swishy-per-view: 3; --swishy-min-width: 0', 333, 3],
    ['--swishy-per-view: 3; --swishy-min-width: 400', 333, 3],
    ['--swishy-per-view: 3; --swishy-min-width: 400px', 500, 2],
    ['--swishy-per-view: 2; --swishy-from-1: 600; --swishy-per-view-1: 4', 500, 2],
    ['--swishy-per-view: 2; --swishy-from-1: 600px; --swishy-per-view-1: four', 500, 2],
    ['--swishy-per-view: 3; --swishy-step: -1', 333, 3],
    ['--swishy-per-view: 3; --swishy-step: 1.5', 333, 3],
    ['--swishy-per-view: 3; --swishy-step: two', 333, 3],
  ] as const) {
    test(style, async ({ page }) => {
      await open(page, 'gallery', 1280);
      expect(await row(page, style)).toEqual({ width, next });
    });
  }
});

test('copies of the loop never touch a form around the slider: the choice stays, and is sent once', async ({
  page,
}) => {
  await open(page, 'gallery', 1280);
  const sent = await page.evaluate(() => {
    const form = document.createElement('form');
    const row = document.createElement('section');
    row.className = 'swishy';
    for (const value of ['a', 'b', 'c']) {
      const slide = document.createElement('div');
      slide.append(
        Object.assign(document.createElement('input'), { type: 'radio', name: 'pick', value }),
        Object.assign(document.createElement('input'), { name: 'note', value }),
      );
      row.append(slide);
    }
    form.append(row);
    document.body.prepend(form);
    const mine = row.querySelector('[value=c]') as HTMLInputElement;
    mine.checked = true;
    const s = (window as unknown as TestWindow).Swishy.swishy(row);
    s.next();
    s.next();
    const data = new FormData(form);
    return {
      copies: row.querySelectorAll('.swishy__copy').length,
      checked: mine.checked,
      pick: data.getAll('pick'),
      note: data.getAll('note'),
    };
  });
  expect(sent.copies).toBeGreaterThan(0);
  expect(sent).toMatchObject({ checked: true, pick: ['c'], note: ['a', 'b', 'c'] });
});

test('destroy() leaves the HTML of a row as it was, with autoplay too', async ({ page }) => {
  await open(page, 'gallery', 1280);
  const [before, after] = await page.evaluate(async () => {
    const row = document.createElement('section');
    row.className = 'swishy';
    row.dataset.swishyAutoplay = '100';
    for (const text of ['a', 'b', 'c']) {
      const slide = document.createElement('div');
      slide.textContent = text;
      row.append(slide);
    }
    const before = row.outerHTML;
    document.body.prepend(row);
    const s = (window as unknown as TestWindow).Swishy.swishy(row);
    s.next();
    await new Promise((r) => setTimeout(r, 500));
    s.destroy();
    return [before, row.outerHTML];
  });
  expect(after).toBe(before);
});
