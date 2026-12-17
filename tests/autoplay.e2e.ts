import { expect, type Page, test } from '@playwright/test';
import { call, events, live, open, running, type Setup, type TestWindow } from './helpers.js';

// Autoplay, the optional module swishy/autoplay, included in swishy.iife.js. One setTimeout and a pause
// mask. Time is Playwright's fake clock: it flows normally, and `tick` jumps it ahead.

const DELAY = 3000;

const active = (page: Page) =>
  page.$$eval('.swishy__set--live > .swishy__slide', (slides) =>
    slides.flatMap((s, i) => (s.classList.contains('swishy__slide--active') ? [i] : [])),
  );
const timers = async (page: Page) => (await running(page)).timers;
/** Jumps time ahead (one autoplay delay by default), firing every timer that falls due. */
const tick = (page: Page, ms = DELAY) => page.clock.fastForward(ms);
/** Only the user-state events (play/pause), so the change events of the rotation don't get in the way. */
const userEvents = async (page: Page) => (await events(page)).filter((e) => /^(play|pause)/.test(e));
const toggle = (page: Page) =>
  page.$eval('.swishy__toggle', (b) => [b.getAttribute('aria-label'), b.className] as const);

/**
 * Opens a fixture with autoplay on and the fake clock installed, then waits until the observer has reported the
 * slider on screen and the one timer is running. The mouse stays at (0, 0), outside the slider.
 */
async function start(page: Page, setup: Setup = {}, fixture = 'shared') {
  await page.clock.install();
  await open(page, fixture, 1280, {
    ...setup,
    attrs: `data-swishy-autoplay="${DELAY}" ${setup.attrs ?? ''}`,
  });
  await expect.poll(() => timers(page)).toBe(1);
}

const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
const away = (page: Page) => page.mouse.move(0, 0);

test('advances one slide per delay, forward across the wrap, with one timer at a time', async ({ page }) => {
  await start(page);
  expect(await active(page)).toEqual([0]);
  // Margins of 1 s: the fake clock keeps flowing in real time between steps, more than 100 ms under load.
  await tick(page, DELAY - 1000);
  expect(await active(page)).toEqual([0]);
  await tick(page, 1000);
  expect(await active(page)).toEqual([1]);
  await tick(page);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  expect(await page.$eval('[data-swishy]', (el) => el.classList.contains('swishy--back'))).toBe(false);
  expect(await timers(page)).toBe(1);
  expect(await userEvents(page)).toEqual([]);
});

test('a manual change restarts the full delay', async ({ page }) => {
  await start(page);
  await tick(page, DELAY - 1000);
  await call(page, 'next');
  await tick(page, DELAY - 1000);
  expect(await active(page)).toEqual([1]);
  await tick(page, 1100);
  expect(await active(page)).toEqual([2]);
});

test('a call that changes nothing (play() while playing) does not restart the delay', async ({ page }) => {
  await start(page);
  await tick(page, DELAY - 1000);
  await call(page, 'play');
  await tick(page, 1100);
  expect(await active(page)).toEqual([1]);
});

test('the play/pause toggle is first in the slider, labelled, and overlays the slides', async ({ page }) => {
  await start(page);
  expect(await toggle(page)).toEqual(['Pause', 'swishy__toggle']);
  // First in the tab order inside the slider (WAI-ARIA APG carousel): it comes before the arrows and dots.
  expect(await page.$eval('.swishy__set--live', (set) => set.firstElementChild?.className)).toBe(
    'swishy__toggle',
  );
  const [set, button] = await Promise.all(
    ['.swishy__set--live', '.swishy__toggle'].map((s) => page.locator(s).boundingBox()),
  );
  if (!set || !button) throw new Error('missing box');
  expect(Math.round((set.width / set.height) * 100) / 100).toBe(1.78);
  expect(button.x).toBeGreaterThanOrEqual(set.x);
  expect(button.y + button.height).toBeLessThanOrEqual(set.y + set.height);
  expect(button.width).toBeGreaterThanOrEqual(24);
});

test('the toggle, play() and pause() set the user state and fire play/pause', async ({ page }) => {
  await start(page);
  await page.click('.swishy__toggle');
  await away(page);
  expect(await toggle(page)).toEqual(['Play', 'swishy__toggle swishy__toggle--paused']);
  expect(await timers(page)).toBe(0);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await page.click('.swishy__toggle');
  await away(page);
  expect(await toggle(page)).toEqual(['Pause', 'swishy__toggle']);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  await call(page, 'pause');
  await call(page, 'pause');
  await tick(page);
  expect(await active(page)).toEqual([1]);
  await call(page, 'play');
  await tick(page);
  expect(await active(page)).toEqual([2]);
  expect(await userEvents(page)).toEqual(['pause:shared', 'play:shared', 'pause:shared', 'play:shared']);
});

test('labels for the toggle are configurable', async ({ page }) => {
  await start(page, { attrs: 'data-swishy-label-play="Odtwórz" data-swishy-label-pause="Wstrzymaj"' });
  expect((await toggle(page))[0]).toBe('Wstrzymaj');
  await call(page, 'pause');
  expect((await toggle(page))[0]).toBe('Odtwórz');
});

test('mouse hover pauses and leaving resumes, with no events', async ({ page }) => {
  await start(page);
  const box = await page.locator('.swishy__set--live').boundingBox();
  if (!box) throw new Error('no live set');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  expect(await timers(page)).toBe(0);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await away(page);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  expect(await userEvents(page)).toEqual([]);
});

test('keyboard focus inside pauses; leaving resumes (stopOnFocus: false)', async ({ page }) => {
  await start(page);
  // page.focus, not Tab: Safari's Tab skips buttons unless the user turns that on (seen in WebKit on macOS).
  await page.focus('.swishy__toggle');
  expect(await page.$eval('.swishy__toggle', (b) => b.matches(':focus-visible'))).toBe(true);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await page.focus('.swishy__arrow--next');
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await blur(page);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  expect(await userEvents(page)).toEqual([]);
  expect((await toggle(page))[0]).toBe('Pause');
});

test('a mouse click on an arrow is not a keyboard focus: autoplay resumes once the mouse leaves', async ({
  page,
}) => {
  await start(page);
  await page.click('.swishy__arrow--next');
  await away(page);
  await tick(page);
  expect(await active(page)).toEqual([2]);
});

test('stopOnFocus: true stops on keyboard focus until the user presses play', async ({ page }) => {
  await start(page, { attrs: 'data-swishy-stop-on-focus="true"' });
  await page.focus('.swishy__toggle');
  expect((await toggle(page))[0]).toBe('Play');
  await blur(page);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await page.click('.swishy__toggle');
  await away(page);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  expect(await userEvents(page)).toEqual(['pause:shared', 'play:shared']);
});

test('a hidden tab pauses and stops the timer; showing it again resumes', async ({ page }) => {
  await start(page);
  const hide = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  expect(await timers(page)).toBe(0);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await hide(false);
  await tick(page);
  expect(await active(page)).toEqual([1]);
});

test('scrolled off screen it pauses and stops the timer; back on screen it resumes', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.style.height = '5000px';
    document.body.append(spacer);
    scrollTo(0, 4000);
  });
  await expect.poll(() => timers(page)).toBe(0);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => timers(page)).toBe(1);
  await tick(page);
  expect(await active(page)).toEqual([1]);
});

test('reduced motion: autoplay never starts, the toggle offers play, and play works', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await open(page, 'shared', 1280, { attrs: `data-swishy-autoplay="${DELAY}"` });
  await expect(page.locator('.swishy__toggle')).toHaveCount(1);
  expect(await toggle(page)).toEqual(['Play', 'swishy__toggle swishy__toggle--paused']);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  expect(await timers(page)).toBe(0);
  await page.click('.swishy__toggle');
  await away(page);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  expect(await userEvents(page)).toEqual(['play:shared']);
});

test('without loop, after the last slide it goes back to the first and keeps playing', async ({ page }) => {
  await start(page, { attrs: 'data-swishy-loop="false"' });
  await tick(page);
  await tick(page);
  expect(await active(page)).toEqual([2]);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  expect(await timers(page)).toBe(1);
});

test('another module can pause autoplay through ctx.pause (the MEDIA reason), with no events', async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow & { hook: ((reason: number, on: boolean) => void) | undefined };
    w.Swishy.use((ctx) => {
      w.hook = ctx.pause;
    });
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    w.Swishy.swishy(el).destroy();
    w.Swishy.swishy(el);
  });
  await expect.poll(() => timers(page)).toBe(1);
  const media = (on: boolean) =>
    page.evaluate((o) => (window as unknown as { hook: (r: number, on: boolean) => void }).hook(16, o), on);
  await media(true);
  await tick(page);
  expect(await active(page)).toEqual([0]);
  await media(false);
  await tick(page);
  expect(await active(page)).toEqual([1]);
  expect(await userEvents(page)).toEqual([]);
});

test('the live region is off while it plays and polite while paused (WAI-ARIA APG)', async ({ page }) => {
  await start(page);
  const live = () => page.$eval('.swishy__set--live', (s) => s.getAttribute('aria-live'));
  expect(await live()).toBe('off');
  await page.click('.swishy__toggle');
  expect(await live()).toBe('polite');
  await page.click('.swishy__toggle');
  await away(page);
  await blur(page);
  expect(await live()).toBe('off');
});

test('focus rule c: while a module holds autoplay (its own bit, for example an open dialog), nothing changes', async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow & { hold: (on: boolean) => void };
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    w.Swishy.use((ctx) => {
      w.hold = (on) => ctx.pause?.(128, on);
    });
    w.Swishy.swishy(el).destroy();
    w.Swishy.swishy(el);
  });
  await expect.poll(() => timers(page)).toBe(1);
  await page.evaluate(() => (window as unknown as { hold: (on: boolean) => void }).hold(true));
  await page.evaluate(() =>
    (window as unknown as TestWindow).Swishy.swishy(
      document.querySelector('[data-swishy]') as HTMLElement,
    ).play(),
  );
  await tick(page, DELAY * 3);
  expect(await active(page)).toEqual([0]);
  expect(await timers(page)).toBe(0);
  await page.evaluate(() => (window as unknown as { hold: (on: boolean) => void }).hold(false));
  await tick(page);
  expect(await active(page)).toEqual([1]);
});

test('Safari 15.0-15.3, where matches(":focus-visible") throws: focus pauses (the safe side), nothing throws', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const { matches } = Element.prototype;
    Element.prototype.matches = function (this: Element, selector: string) {
      if (selector.includes(':focus-visible')) throw new SyntaxError(`'${selector}' is not a valid selector`);
      return matches.call(this, selector);
    } as typeof matches;
  });
  await start(page);
  await page.evaluate(() => document.querySelector<HTMLElement>('.swishy__slide a')?.focus());
  expect(await timers(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('a set with one slide gets no autoplay and no toggle', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const el = document.querySelector('[data-swishy]') as HTMLElement;
    const { swishy } = (window as unknown as TestWindow).Swishy;
    swishy(el).destroy();
    for (const s of [...el.querySelectorAll('.swishy__slide')].slice(1)) s.remove();
    swishy(el);
  });
  expect(await page.locator('.swishy__toggle').count()).toBe(0);
  expect(await timers(page)).toBe(0);
});

test('breakpoint switches and destroy() leave no timer, listener, observer or toggle behind', async ({
  page,
}) => {
  await start(page, {}, 'both');
  const baseline = await running(page);
  expect(baseline).toMatchObject({ timers: 1, observers: 1 });
  for (let i = 0; i < 20; i++) {
    const mobile = i % 2 === 0;
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 800 });
    await expect.poll(() => live(page)).toEqual([mobile ? 'mobile' : 'desktop']);
    expect(await page.locator('.swishy__toggle').count()).toBe(1);
  }
  await expect.poll(() => running(page)).toEqual(baseline);

  const recreate = (destroyOnly: boolean) =>
    page.evaluate((d) => {
      const { swishy } = (window as unknown as TestWindow).Swishy;
      const el = document.querySelector('[data-swishy]') as HTMLElement;
      swishy(el).destroy();
      if (!d) swishy(el);
    }, destroyOnly);
  await recreate(true);
  const afterDestroy = await running(page);
  expect(afterDestroy).toMatchObject({ timers: 0, observers: 0 });
  expect(afterDestroy.listeners).toBeLessThan(baseline.listeners);
  expect(await page.locator('.swishy__toggle').count()).toBe(0);
  for (let i = 0; i < 10; i++) await recreate(false);
  await recreate(true);
  await tick(page);
  expect(await running(page)).toEqual(afterDestroy);
});
