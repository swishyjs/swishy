import { expect, type Page, test } from '@playwright/test';
import { call, events, open, type TestWindow } from './helpers.js';

/** Recreates the slider after setting root attributes, optionally with programmatic options. */
const recreate = (page: Page, attrs: Record<string, string>, options?: object) =>
  page.evaluate(
    ([a, o]) => {
      const el = document.querySelector('[data-swishy]') as HTMLElement;
      const { swishy } = (window as unknown as TestWindow).Swishy;
      swishy(el).destroy();
      for (const [k, v] of Object.entries(a)) el.setAttribute(k, v);
      (swishy as (el: HTMLElement, o?: object) => unknown)(el, o);
      (window as unknown as TestWindow).events = [];
    },
    [attrs, options] as const,
  );

/** Indexes of the active slides in the live set (always exactly one while a set is live). */
const active = (page: Page) =>
  page.$$eval('.swishy__set--live > .swishy__slide', (slides) =>
    slides.flatMap((s, i) => (s.classList.contains('swishy__slide--active') ? [i] : [])),
  );

const back = (page: Page) => page.$eval('[data-swishy]', (el) => el.classList.contains('swishy--back'));
const layoutReads = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).layoutReads);

test('starts at slide 1, with only slide 1 visible and zero layout reads', async ({ page }) => {
  await open(page, 'shared', 1280);
  expect(await active(page)).toEqual([0]);
  expect(await call(page, 'index')).toBe(0);
  expect(
    await page.$$eval('.swishy__slide', (slides) => slides.map((s) => getComputedStyle(s).visibility)),
  ).toEqual(['visible', 'hidden', 'hidden']);
  expect(await layoutReads(page)).toBe(0);
});

test('next() and prev() move one slide, set the direction and fire change', async ({ page }) => {
  await open(page, 'shared', 1280);
  await call(page, 'next');
  expect(await active(page)).toEqual([1]);
  expect(await back(page)).toBe(false);
  await call(page, 'prev');
  expect(await active(page)).toEqual([0]);
  expect(await back(page)).toBe(true);
  expect(await events(page)).toEqual(['init:shared:3', 'change:shared:1:0:3', 'change:shared:0:1:3']);
});

test('a change listener already sees the new index() and the new current dot', async ({ page }) => {
  await open(page, 'shared', 1280);
  const seen = await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const s = (window as unknown as TestWindow).Swishy.swishy(el);
    const log: string[] = [];
    el.addEventListener('swishy:change', () => {
      const dot = [...el.querySelectorAll('.swishy__dot')].findIndex((d) => d.hasAttribute('aria-current'));
      log.push(`${s.index()}:${dot}`);
    });
    s.next();
    s.goTo(0);
    return log;
  });
  expect(seen).toEqual(['1:1', '0:0']);
});

test('loops without clones; next() stays forward when it wraps', async ({ page }) => {
  await open(page, 'shared', 1280);
  for (let i = 0; i < 3; i++) await call(page, 'next');
  expect(await active(page)).toEqual([0]);
  expect(await back(page)).toBe(false);
  await call(page, 'prev');
  expect(await active(page)).toEqual([2]);
  expect(await back(page)).toBe(true);
  expect(await page.locator('.swishy__slide').count()).toBe(3);
});

test('goTo(i) wraps with loop and does nothing for the current slide', async ({ page }) => {
  await open(page, 'shared', 1280);
  await call(page, 'goTo', 2);
  await call(page, 'goTo', 2);
  await call(page, 'goTo', 4);
  expect(await active(page)).toEqual([1]);
  expect(await events(page)).toEqual(['init:shared:3', 'change:shared:2:0:3', 'change:shared:1:2:3']);
});

test('data-swishy-loop="false" stops at the ends', async ({ page }) => {
  await open(page, 'shared', 1280);
  await recreate(page, { 'data-swishy-loop': 'false' });
  await call(page, 'prev');
  await call(page, 'goTo', 9);
  await call(page, 'next');
  expect(await active(page)).toEqual([2]);
  expect(await events(page)).toEqual(['change:shared:2:0:3']);
});

test('programmatic options override attributes', async ({ page }) => {
  await open(page, 'shared', 1280);
  await recreate(page, { 'data-swishy-loop': 'false' }, { loop: true });
  await call(page, 'prev');
  expect(await active(page)).toEqual([2]);
});

test('a transition reads no layout (a style-only flush commits the start position)', async ({ page }) => {
  await open(page, 'shared', 1280);
  await call(page, 'next');
  for (let i = 0; i < 3; i++) await call(page, 'prev');
  expect(await layoutReads(page)).toBe(0);
});

test('a breakpoint switch restarts the new set at slide 1 and cleans up the old one', async ({ page }) => {
  await open(page, 'both', 1280);
  await call(page, 'next');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => call(page, 'index')).toBe(0);
  expect(await page.$$eval('.swishy__set--desktop [class*="swishy__slide--"]', (els) => els.length)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => active(page)).toEqual([0]);
});

test('with no live set, index() is -1 and next() does nothing', async ({ page }) => {
  await open(page, 'desktop', 390);
  expect(await call(page, 'index')).toBe(-1);
  await call(page, 'next');
  expect(await events(page)).toEqual([]);
});

test('destroy() removes every class Swishy added', async ({ page }) => {
  await open(page, 'shared', 1280);
  await call(page, 'next');
  await call(page, 'prev');
  await page.evaluate(() =>
    (window as unknown as TestWindow).Swishy.swishy(
      document.querySelector('[data-swishy]') as HTMLElement,
    ).destroy(),
  );
  expect(
    await page.$$eval('*', (els) =>
      els.flatMap((el) => [...el.classList].filter((c) => /swishy(__slide--|--|__set--live)/.test(c))),
    ),
  ).toEqual([]);
});

/** The live set's slides, by visibility and the CSS properties that are allowed to animate. */
const slideStyles = (page: Page) =>
  page.$$eval('.swishy__set--live > .swishy__slide', (slides) =>
    slides.map((s) => {
      const c = getComputedStyle(s);
      return { visibility: c.visibility, transform: c.transform, opacity: c.opacity };
    }),
  );

test('the effect becomes a root class: slide by default, per set, removed on stop', async ({ page }) => {
  await open(page, 'shared', 1280);
  expect(await page.$eval('[data-swishy]', (el) => el.className)).toBe('swishy swishy--slide');
  await recreate(page, { 'data-swishy-effect': 'fade' });
  expect(await page.$eval('[data-swishy]', (el) => el.className)).toBe('swishy swishy--fade');
});

test('speed sets --swishy-speed on the set only when it is changed', async ({ page }) => {
  await open(page, 'shared', 1280);
  const speed = () =>
    page.$eval('.swishy__set', (el) => (el as HTMLElement).style.getPropertyValue('--swishy-speed'));
  expect(await speed()).toBe('');
  await recreate(page, { 'data-swishy-speed': '200' });
  expect(await speed()).toBe('200ms');
});

test('only transform, opacity and visibility animate (on the entering and leaving slides)', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  await call(page, 'next');
  const props = await page.$$eval('.swishy__slide--active, .swishy__slide--leave', (slides) =>
    slides.map((s) => getComputedStyle(s).transitionProperty),
  );
  expect(props).toEqual(['transform, opacity, visibility', 'transform, opacity, visibility']);
});

for (const [effect, moving] of [
  ['slide', 'transform'],
  ['fade', 'opacity'],
] as const) {
  test(`${effect}: both slides show while it runs, then only the new one`, async ({ page }) => {
    await open(page, 'shared', 1280);
    await recreate(page, { 'data-swishy-effect': effect, 'data-swishy-speed': '300' });
    await call(page, 'next');
    const during = await slideStyles(page);
    expect(during.map((s) => s.visibility)).toEqual(['visible', 'visible', 'hidden']);
    // The new slide has not reached its end state yet: it starts off-screen (slide) or transparent (fade).
    expect(moving === 'transform' ? during[1]?.transform : during[1]?.opacity).not.toBe(
      moving === 'transform' ? 'none' : '1',
    );
    await page.waitForTimeout(450);
    const after = await slideStyles(page);
    expect(after.map((s) => s.visibility)).toEqual(['hidden', 'visible', 'hidden']);
    expect([after[1]?.transform, after[1]?.opacity]).toEqual(['none', '1']);
  });
}

// Controls (arrows and dots). Read from the live set: buttons with their label, state and kind.
const controls = (page: Page) =>
  page.$$eval('.swishy__set--live .swishy__nav button', (buttons) =>
    buttons.map((b) => {
      const state = (b as HTMLButtonElement).disabled
        ? ' disabled'
        : b.getAttribute('aria-current')
          ? ' current'
          : '';
      return `${b.className}|${b.getAttribute('type')}|${b.getAttribute('aria-label')}${state}`;
    }),
  );
const click = (page: Page, selector: string) => page.click(`.swishy__set--live .swishy__nav ${selector}`);

test('arrows and dots are built for the live set, as labelled buttons', async ({ page }) => {
  await open(page, 'shared', 1280);
  expect(await controls(page)).toEqual([
    'swishy__arrow swishy__arrow--prev|button|Previous',
    'swishy__arrow swishy__arrow--next|button|Next',
    'swishy__dot|button|Slide 1 current',
    'swishy__dot|button|Slide 2',
    'swishy__dot|button|Slide 3',
  ]);
});

test('clicking the arrows and a dot changes the slide and the current dot', async ({ page }) => {
  await open(page, 'shared', 1280);
  await click(page, '.swishy__arrow--next');
  expect(await active(page)).toEqual([1]);
  expect(await back(page)).toBe(false);
  await click(page, '.swishy__arrow--prev');
  expect(await active(page)).toEqual([0]);
  expect(await back(page)).toBe(true);
  await click(page, '.swishy__dot >> nth=2');
  expect(await active(page)).toEqual([2]);
  expect((await controls(page)).filter((c) => c.endsWith(' current'))).toEqual([
    'swishy__dot|button|Slide 3 current',
  ]);
  expect(await events(page)).toEqual([
    'init:shared:3',
    'change:shared:1:0:3',
    'change:shared:0:1:3',
    'change:shared:2:0:3',
  ]);
});

test('without loop, the arrow at each end is disabled', async ({ page }) => {
  await open(page, 'shared', 1280, { attrs: 'data-swishy-loop="false"' });
  expect((await controls(page)).slice(0, 2)).toEqual([
    'swishy__arrow swishy__arrow--prev|button|Previous disabled',
    'swishy__arrow swishy__arrow--next|button|Next',
  ]);
  await click(page, '.swishy__dot >> nth=2');
  expect((await controls(page)).slice(0, 2)).toEqual([
    'swishy__arrow swishy__arrow--prev|button|Previous',
    'swishy__arrow swishy__arrow--next|button|Next disabled',
  ]);
});

for (const [attrs, want] of [
  ['data-swishy-arrows="false"', ['swishy__dot', 'swishy__dot', 'swishy__dot']],
  ['data-swishy-dots="false"', ['swishy__arrow swishy__arrow--prev', 'swishy__arrow swishy__arrow--next']],
  ['data-swishy-arrows="false" data-swishy-dots="false"', []],
] as const) {
  test(`options ${attrs} leave only the wanted controls`, async ({ page }) => {
    await open(page, 'shared', 1280, { attrs });
    expect((await controls(page)).map((c) => c.split('|')[0])).toEqual(want);
    if (want.length === 0) expect(await page.locator('.swishy__nav').count()).toBe(0);
  });
}

test('labels are configurable, with {n} and {total}', async ({ page }) => {
  await open(page, 'shared', 1280, {
    attrs:
      'data-swishy-label-prev="Wstecz" data-swishy-label-next="Dalej" data-swishy-label-dot="Slajd {n} z {total}"',
  });
  expect((await controls(page)).map((c) => c.split('|')[2])).toEqual([
    'Wstecz',
    'Dalej',
    'Slajd 1 z 3 current',
    'Slajd 2 z 3',
    'Slajd 3 z 3',
  ]);
});

test('controls overlay the slides: no extra grid track, same height', async ({ page }) => {
  await open(page, 'shared', 1280);
  const box = await page.$eval('.swishy__set--live', (set) => ({
    rows: getComputedStyle(set).gridTemplateRows.split(' ').length,
    columns: getComputedStyle(set).gridTemplateColumns.split(' ').length,
    ratio: Math.round(((set as HTMLElement).offsetWidth / (set as HTMLElement).offsetHeight) * 100) / 100,
  }));
  expect(box).toEqual({ rows: 1, columns: 1, ratio: 1.78 });
});

test('a breakpoint switch moves the controls to the new set; destroy() removes them', async ({ page }) => {
  await open(page, 'both', 1280);
  expect(await page.locator('.swishy__set--desktop .swishy__nav').count()).toBe(1);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(() => page.locator('.swishy__set--mobile .swishy__nav').count()).toBe(1);
  expect(await page.locator('.swishy__nav').count()).toBe(1);
  await page.evaluate(() =>
    (window as unknown as TestWindow).Swishy.swishy(
      document.querySelector('[data-swishy]') as HTMLElement,
    ).destroy(),
  );
  expect(await page.locator('.swishy__nav').count()).toBe(0);
});

test('a set with one slide gets no controls and ignores the arrow keys', async ({ page }) => {
  await open(page, 'shared', 1280);
  await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    swishy(el).destroy();
    for (const slide of [...el.querySelectorAll('.swishy__slide')].slice(1)) slide.remove();
    swishy(el);
  });
  expect(await page.locator('.swishy__nav').count()).toBe(0);
  await page.focus('.swishy__slide a');
  await page.keyboard.press('ArrowRight');
  expect(await call(page, 'index')).toBe(0);
  expect(await events(page)).toEqual(['init:shared:3', 'destroy:shared', 'init:shared:1']);
});

test('a set with 0 slides does not start: no classes, listeners, observer or events', async ({ page }) => {
  await open(page, 'extras', 1280);
  const before = await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    w.Swishy.swishy(el).destroy();
    for (const slide of el.querySelectorAll('.swishy__slide')) slide.remove();
    w.events = [];
    return { ...w.running };
  });
  const after = await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const s = w.Swishy.swishy(el);
    s.next();
    s.goTo(1);
    return {
      index: s.index(),
      running: { ...w.running },
      classes: [el.className, ...[...el.querySelectorAll('*')].map((e) => e.className)].join(' '),
    };
  });
  expect(after).toEqual({ index: -1, running: before, classes: 'swishy swishy__set extra extra extra' });
  expect(await events(page)).toEqual([]);
});

test('controls sit where they should: arrows at the side edges, middle height; dots centred at the bottom', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  const layout = await page.$eval('.swishy__set--live', (set) => {
    const s = set.getBoundingClientRect();
    const r = (sel: string) => set.querySelector(sel)?.getBoundingClientRect() as DOMRect;
    const [prev, next, dots] = [r('.swishy__arrow--prev'), r('.swishy__arrow--next'), r('.swishy__dots')];
    const round = (n: number) => Math.round(n);
    return {
      prev: [
        round(prev.left - s.left),
        round(prev.top + prev.height / 2 - (s.top + s.height / 2)),
        round(prev.width),
      ],
      next: [
        round(s.right - next.right),
        round(next.top + next.height / 2 - (s.top + s.height / 2)),
        round(next.width),
      ],
      dots: [
        round(dots.left + dots.width / 2 - (s.left + s.width / 2)),
        round(s.bottom - dots.bottom),
        round(dots.height),
      ],
    };
  });
  // [distance from its edge, offset from the vertical middle, size]; dots: [offset from centre, from bottom, height]
  expect(layout).toEqual({ prev: [8, 0, 26], next: [8, 0, 26], dots: [0, 8, 24] });
});

/** The ARIA attributes on the root, the live set and each slide ("-" when absent). */
const aria = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const a = (e: Element | null, name: string) => e?.getAttribute(name) ?? '-';
    const set = el.querySelector('.swishy__set');
    return {
      root: `${a(el, 'role')} ${a(el, 'aria-roledescription')}`,
      live: a(set, 'aria-live'),
      slides: [...el.querySelectorAll('.swishy__slide')].map(
        (s) => `${a(s, 'role')} ${a(s, 'aria-roledescription')} ${a(s, 'aria-label')}`,
      ),
    };
  });

test('a carousel (WAI-ARIA APG): region + carousel on the root, labelled slide groups, a polite live set', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  expect(await aria(page)).toEqual({
    root: 'region carousel',
    live: 'polite',
    slides: ['group slide 1 / 3', 'group slide 2 / 3', 'group slide 3 / 3'],
  });
});

test('labelSlide sets the slide labels', async ({ page }) => {
  await open(page, 'shared', 1280, { attrs: 'data-swishy-label-slide="Banner {n} of {total}"' });
  expect((await aria(page)).slides[1]).toBe('group slide Banner 2 of 3');
});

test('destroy() removes every ARIA attribute it added, and keeps a role the site set', async ({ page }) => {
  await open(page, 'shared', 1280);
  await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    swishy(el).destroy();
  });
  expect(await aria(page)).toEqual({ root: '- -', live: '-', slides: ['- - -', '- - -', '- - -'] });
  await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    el.setAttribute('role', 'complementary');
    swishy(el);
    swishy(el).destroy();
  });
  expect((await aria(page)).root).toBe('complementary -');
});

test('a set with one slide is a plain labelled region: no carousel roles and no live region', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    swishy(el).destroy();
    for (const slide of [...el.querySelectorAll('.swishy__slide')].slice(1)) slide.remove();
    swishy(el);
  });
  expect(await aria(page)).toEqual({ root: 'region -', live: '-', slides: ['- - -'] });
});

/** Right after next(): the new slide's transition durations and the old slide's visibility, in the same frame. */
const instant = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    (window as unknown as TestWindow).Swishy.swishy(el).next();
    const [first, second] = el.querySelectorAll<HTMLElement>('.swishy__slide');
    return [
      getComputedStyle(second as HTMLElement).transitionDuration,
      getComputedStyle(first as HTMLElement).visibility,
    ];
  });

test('reduced motion: slides change with no animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'shared', 1280);
  expect(await instant(page)).toEqual(['0s, 0s, 0s', 'hidden']);
});

for (const setup of [{ attrs: 'data-swishy-speed="0"' }, { options: { speed: 0 } }]) {
  test(`speed 0 (${setup.attrs ? 'attribute' : 'option'}): slides change with no animation`, async ({
    page,
  }) => {
    await open(page, 'shared', 1280, setup.attrs ? { attrs: setup.attrs } : {});
    if (setup.options) await recreate(page, {}, setup.options);
    expect(await instant(page)).toEqual(['0s, 0s, 0s', 'hidden']);
  });
}

test('reduced motion beats a custom speed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'shared', 1280, { attrs: 'data-swishy-speed="900"' });
  expect(await instant(page)).toEqual(['0s, 0s, 0s', 'hidden']);
});

/** What has focus: "slide n" (1-based), "link n", "arrow", "outside" or "body". */
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const slides = [...document.querySelectorAll('.swishy__slide')];
    if (slides.includes(a)) return `slide ${slides.indexOf(a) + 1} ${a.getAttribute('tabindex')}`;
    if (a.closest('.swishy__slide'))
      return `link ${slides.indexOf(a.closest('.swishy__slide') as Element) + 1}`;
    if (a.matches('.swishy__arrow')) return 'arrow';
    return a.id || a.tagName.toLowerCase();
  });

test('focus rule a: focus in the leaving slide moves to the new slide, so ←/→ keep working', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  await page.focus('.swishy__slide a');
  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toBe('slide 2 -1');
  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toBe('slide 3 -1');
  // A visible focus ring, inset because the set clips anything outside it (WCAG 2.4.7).
  expect(
    await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement as Element);
      return [s.outlineStyle, Number.parseFloat(s.outlineOffset) < 0];
    }),
  ).toEqual(['solid', true]);
  expect(await active(page)).toEqual([2]);
  await page.evaluate(() =>
    (window as unknown as TestWindow).Swishy.swishy(
      document.querySelector('[data-swishy]') as HTMLElement,
    ).destroy(),
  );
  expect(await page.$$eval('.swishy__slide[tabindex]', (s) => s.length)).toBe(0);
});

test('focus rule b: focus outside the slides is never moved', async ({ page }) => {
  await open(page, 'shared', 1280);
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'outside';
    document.body.append(b);
    b.focus();
  });
  await call(page, 'next');
  expect(await focused(page)).toBe('outside');
  await page.focus('.swishy__arrow--next');
  await page.keyboard.press('Enter');
  expect(await focused(page)).toBe('arrow');
  expect(await active(page)).toEqual([2]);
});

test('only the banner image is sized (img or picture > img, in the slide or a direct-child link); --swishy-fit sets object-fit', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  const boxes = await page.evaluate(() => {
    const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const img = (cls: string) => {
      const i = document.createElement('img');
      i.src = gif;
      i.width = 24;
      i.height = 24;
      i.className = cls;
      return i;
    };
    const [s1, s2, s3] = document.querySelectorAll<HTMLElement>('.swishy__slide');
    // Slide 1: a > img (the fixture) plus an icon deeper inside the link.
    const badge = document.createElement('span');
    badge.append(img('icon'));
    s1?.querySelector('a')?.append(badge);
    // Slide 2: a > picture > img. Slide 3: a bare img, no link, and --swishy-fit: contain.
    const picture = document.createElement('picture');
    picture.append(img('banner'));
    s2?.querySelector('a')?.replaceChildren(picture);
    s3?.replaceChildren(img('banner'));
    s3?.style.setProperty('--swishy-fit', 'contain');
    for (const s of [s2, s3]) s?.classList.add('swishy__slide--active');
    const set = (document.querySelector('.swishy__set') as HTMLElement).getBoundingClientRect();
    const size = (el: Element | null | undefined) => {
      const r = el?.getBoundingClientRect() as DOMRect;
      return `${Math.round((r.width / set.width) * 100)}% ${Math.round((r.height / set.height) * 100)}% ${getComputedStyle(el as Element).objectFit}`;
    };
    return {
      linked: size(s1?.querySelector('a > img')),
      icon: (() => {
        const r = s1?.querySelector('.icon')?.getBoundingClientRect() as DOMRect;
        return `${r.width}x${r.height}`;
      })(),
      picture: size(s2?.querySelector('img')),
      bare: size(s3?.querySelector('img')),
    };
  });
  expect(boxes).toEqual({
    linked: '100% 100% cover',
    icon: '24x24',
    picture: '100% 100% cover',
    bare: '100% 100% contain',
  });
});

/** Adds a site stylesheet after Swishy's (a constructed sheet, so the fixtures' strict CSP still applies). */
const theme = (page: Page, css: string) =>
  page.evaluate((text) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, css);

const box = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return `${r.width}x${r.height}`;
  });

test('--swishy-arrow-w / -h size the arrows only; arrows and the toggle never go below 24 px', async ({
  page,
}) => {
  await open(page, 'shared', 1280, { attrs: 'data-swishy-autoplay="5000"' });
  await theme(page, '.swishy { --swishy-arrow-w: 32px; --swishy-arrow-h: 64px; }');
  expect([await box(page, '.swishy__arrow--next'), await box(page, '.swishy__toggle')]).toEqual([
    '32x64',
    '44x44',
  ]);
  await theme(page, '.swishy { --swishy-arrow-w: 8px; --swishy-arrow-h: 8px; --swishy-size: 8px; }');
  expect([await box(page, '.swishy__arrow--next'), await box(page, '.swishy__toggle')]).toEqual([
    '24x24',
    '24x24',
  ]);
});

test("--swishy-icon sizes only the icon: square, its line growing with it, never past half the arrow's shorter side", async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  // The chevron's padding on each side (half its size, the same across and down) and its line width.
  const icon = () =>
    page.$eval('.swishy__arrow--next', (el) => {
      const c = getComputedStyle(el, '::before');
      const r = el.getBoundingClientRect();
      // Browsers round a border to the device pixels their own way (2.57px: 2px or 2.5px), so whole pixels.
      return `${c.paddingLeft} ${c.paddingTop} ${Math.floor(Number.parseFloat(c.borderLeftWidth))}px ${r.width}x${r.height}`;
    });
  expect(await icon()).toBe('6.5px 6.5px 2px 26x64');
  // theme() adds a sheet each time, so a later case resets what an earlier one set.
  for (const [css, out] of [
    ['--swishy-icon: 12px;', '6px 6px 2px 26x64'],
    // 28px asked, 13px drawn: half the arrow's 26px width. The line still follows the setting.
    ['--swishy-icon: 28px;', '6.5px 6.5px 4px 26x64'],
    ['--swishy-icon: 18px; --swishy-arrow-w: 64px; --swishy-arrow-h: 32px;', '8px 8px 2px 64x32'],
    ['--swishy-arrow-w: initial; --swishy-arrow-h: initial; --swishy-size: 60px;', '9px 9px 2px 60x60'],
  ]) {
    await theme(page, `.swishy { ${css} }`);
    expect(await icon(), css).toBe(out);
  }
});

test('--swishy-arrow-y places the arrows from top to bottom inside the 8px edge, on banners and rows', async ({
  page,
}) => {
  // Top and bottom gaps of the next arrow in the area it sits in (the set on a banner, the row's overlay on a row).
  const gaps = () =>
    page.$eval('.swishy__arrow--next', (el) => {
      const nav = el.closest('.swishy__nav') as HTMLElement;
      const area = (getComputedStyle(nav).display === 'contents' ? nav.parentElement : nav) as HTMLElement;
      const a = el.getBoundingClientRect();
      const b = area.getBoundingClientRect();
      return [Math.round(a.top - b.top), Math.round(b.bottom - a.bottom)];
    });
  for (const open_ of [() => open(page, 'shared', 1280), () => page.goto('/tests/fixtures/row.html')]) {
    await open_();
    await page.waitForSelector('.swishy__arrow--next');
    const [t = 0, b = 0] = await gaps();
    expect(Math.abs(t - b)).toBeLessThanOrEqual(1);
    await theme(page, '.swishy { --swishy-arrow-y: 0%; }');
    expect((await gaps())[0]).toBe(8);
    await theme(page, '.swishy { --swishy-arrow-y: 100%; }');
    expect((await gaps())[1]).toBe(8);
  }
});

test('arrows at the bottom with autoplay: the play button moves beside the prev arrow, never over it', async ({
  page,
}) => {
  const covered = () =>
    page.$$eval('.swishy__arrow, .swishy__toggle', (els) =>
      els
        .map((el) => {
          const r = el.getBoundingClientRect();
          const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return at === el || el.contains(at) ? '' : el.className;
        })
        .filter(Boolean),
    );
  const toggleX = () => page.$eval('.swishy__toggle', (el) => Math.round(el.getBoundingClientRect().left));
  for (const open_ of [
    () => open(page, 'shared', 1280, { attrs: 'data-swishy-autoplay="5000"' }),
    () => page.goto('/tests/fixtures/row-play.html'),
  ]) {
    await open_();
    await page.waitForSelector('.swishy__toggle');
    const x = await toggleX();
    await theme(page, '.swishy { --swishy-arrow-y: 50%; }');
    expect(await toggleX()).toBe(x);
    await theme(page, '.swishy { --swishy-arrow-y: 100%; }');
    expect(await toggleX()).toBe(x + 34);
    expect(await covered()).toEqual([]);
  }
});

test('--swishy-radius shapes the buttons; --swishy-dots-bg: none removes the dots pill; hover colours', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  const style = (sel: string, prop: string, pseudo?: string) =>
    page.$eval(sel, (el, [p, ps]) => getComputedStyle(el, ps).getPropertyValue(p), [prop, pseudo] as const);
  expect(await style('.swishy__arrow--next', 'border-radius')).toBe('8px');
  expect(await style('.swishy__arrow--next', 'background-color')).toBe('rgba(0, 0, 0, 0.6)');
  expect(await style('.swishy__dots', 'background-color')).toBe('rgba(0, 0, 0, 0.45)');
  await theme(page, '.swishy { --swishy-dots-bg: none; }');
  expect(await style('.swishy__dots', 'background-color')).toBe('rgba(0, 0, 0, 0)');
  await theme(
    page,
    '.swishy { --swishy-radius: 0; --swishy-bg-hover: rgb(200, 0, 0); --swishy-dot-hover: rgb(0, 0, 200); }',
  );
  expect(await style('.swishy__arrow--next', 'border-radius')).toBe('0px');
  const at = async (sel: string) => {
    const r = (await page.$eval(sel, (el) => el.getBoundingClientRect().toJSON())) as DOMRect;
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  };
  await at('.swishy__arrow--next');
  await expect.poll(() => style('.swishy__arrow--next', 'background-color')).toBe('rgb(200, 0, 0)');
  await at('.swishy__dot:not([aria-current])');
  await expect
    .poll(() => style('.swishy__dot:not([aria-current]):hover', 'background-color', '::before'))
    .toBe('rgb(0, 0, 200)');
});

test('a theme overrides the focus ring at the same specificity (no !important, no extra classes)', async ({
  page,
}) => {
  await open(page, 'shared', 1280);
  await theme(page, '.swishy__arrow:focus-visible { outline-color: rgb(255, 0, 0); }');
  await page.focus('.swishy__arrow--next');
  expect(await page.$eval('.swishy__arrow--next', (el) => getComputedStyle(el).outlineColor)).toBe(
    'rgb(255, 0, 0)',
  );
});
