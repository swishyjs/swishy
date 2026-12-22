import { describe, expect, it } from 'vitest';
import {
  ahead,
  clamp,
  FOCUS,
  fill,
  HIDDEN,
  HOVER,
  MEDIA,
  MOTION,
  mask,
  mediaFor,
  OFFSCREEN,
  parseOptions,
  STOPPED,
  USER,
  wrap,
} from '../src/logic.js';

describe('wrap', () => {
  it('keeps in-range indexes', () => expect(wrap(2, 5)).toBe(2));
  it('wraps past the end to the start', () => expect(wrap(5, 5)).toBe(0));
  it('wraps before the start to the end', () => expect(wrap(-1, 5)).toBe(4));
  it('handles one slide', () => expect(wrap(3, 1)).toBe(0));
  it('handles two slides', () => expect(wrap(-1, 2)).toBe(1));
});

describe('clamp (loop: false)', () => {
  it('keeps in-range indexes', () => expect(clamp(2, 5)).toBe(2));
  it('stops at the last slide', () => expect(clamp(5, 5)).toBe(4));
  it('stops at the first slide', () => expect(clamp(-1, 5)).toBe(0));
  it('handles one slide', () => expect(clamp(3, 1)).toBe(0));
});

// Inputs are what `element.dataset` gives: data-swishy-stop-on-focus="true" → { swishyStopOnFocus: 'true' }.
describe('parseOptions', () => {
  const DEFAULTS = {
    effect: 'slide',
    speed: -1,
    autoplay: 0,
    stopOnFocus: false,
    preload: 1,
    start: 0,
    loop: true,
    arrows: true,
    dots: true,
    swipe: true,
    labelPrev: 'Previous',
    labelNext: 'Next',
    labelPlay: 'Play',
    labelPause: 'Pause',
    labelSlide: '{n} / {total}',
    labelDot: 'Slide {n}',
  };

  it('returns the documented defaults when nothing is set', () => {
    expect(parseOptions({}, {}, {})).toEqual(DEFAULTS);
  });

  it('converts number attributes', () => {
    const o = parseOptions({}, { swishyAutoplay: '5000', swishyPreload: '2', swishySpeed: '300' }, {});
    expect([o.autoplay, o.preload, o.speed]).toEqual([5000, 2, 300]);
  });

  it('converts boolean attributes', () => {
    const o = parseOptions({}, { swishyLoop: 'false', swishyStopOnFocus: 'true' }, {});
    expect([o.loop, o.stopOnFocus]).toEqual([false, true]);
  });

  it('keeps string attributes as written', () => {
    const o = parseOptions({}, { swishyEffect: 'fade', swishyLabelPrev: 'Back' }, {});
    expect([o.effect, o.labelPrev]).toEqual(['fade', 'Back']);
  });

  it('falls back to the default for invalid values, without throwing', () => {
    const o = parseOptions(
      {},
      { swishyAutoplay: 'fast', swishyPreload: '', swishyLoop: 'yes', swishyDots: '' },
      {},
    );
    expect([o.autoplay, o.preload, o.loop, o.dots]).toEqual([0, 1, true, true]);
  });

  it('lets a set attribute override the root, and shares the rest', () => {
    const o = parseOptions({}, { swishyEffect: 'slide', swishyAutoplay: '5000' }, { swishyEffect: 'fade' });
    expect([o.effect, o.autoplay]).toEqual(['fade', 5000]);
  });

  it('lets programmatic options override both attributes', () => {
    const o = parseOptions({ autoplay: 3000 }, { swishyAutoplay: '5000' }, { swishyAutoplay: '4000' });
    expect(o.autoplay).toBe(3000);
  });

  it('ignores attributes that are not options', () => {
    expect(parseOptions({}, { swishy: '', swishyMedia: '(min-width: 1024px)', swishyFoo: '1' }, {})).toEqual(
      DEFAULTS,
    );
  });
});

// The data-swishy-media attribute, then the --desktop / --mobile class, then all screens.
describe('mediaFor', () => {
  it('uses data-swishy-media first', () =>
    expect(mediaFor('(min-width: 1024px)', 'swishy__set swishy__set--desktop')).toBe('(min-width: 1024px)'));
  it('maps --desktop to 768 px and up', () =>
    expect(mediaFor(undefined, 'swishy__set swishy__set--desktop')).toBe('(min-width: 768px)'));
  it('maps --mobile to below 768 px', () =>
    expect(mediaFor(undefined, 'swishy__set swishy__set--mobile')).toBe('(max-width: 767.98px)'));
  it('uses all screens without an attribute or modifier', () =>
    expect(mediaFor(undefined, 'swishy__set')).toBe('all'));
  it('treats an empty attribute as missing', () =>
    expect(mediaFor('', 'swishy__set swishy__set--mobile')).toBe('(max-width: 767.98px)'));
});

// Which slides `preload` loads ahead of the active slide i (n slides). Never i itself, never twice.
describe('ahead', () => {
  it('loads nothing with preload 0', () => expect(ahead(0, 5, 0, true)).toEqual([]));
  it('loads the next one with preload 1', () => expect(ahead(0, 5, 1, true)).toEqual([1]));
  it('loads the next two with preload 2', () => expect(ahead(2, 5, 2, true)).toEqual([3, 4]));
  it('wraps to the start with loop', () => expect(ahead(4, 5, 2, true)).toEqual([0, 1]));
  it('stops at the end without loop', () => expect(ahead(3, 5, 2, false)).toEqual([4]));
  it('never repeats a slide or includes the active one', () => expect(ahead(0, 2, 3, true)).toEqual([1]));
  it('handles one slide', () => expect(ahead(0, 1, 2, true)).toEqual([]));
});

// Labels are i18n text: {n} is the 1-based slide number, {total} the slide count.
describe('fill', () => {
  it('replaces {n}', () => expect(fill('Go to slide {n}', 2, 5)).toBe('Go to slide 2'));
  it('replaces {n} and {total}', () => expect(fill('{n} / {total}', 3, 5)).toBe('3 / 5'));
  it('works in any order and language', () =>
    expect(fill('{total} slajdów, slajd {n}', 1, 3)).toBe('3 slajdów, slajd 1'));
  it('leaves text without placeholders alone', () => expect(fill('Next slide', 1, 3)).toBe('Next slide'));
});

// Autoplay's pause reasons are bits: the timer may run only while the mask is 0 .
describe('mask', () => {
  const reasons = [HOVER, FOCUS, HIDDEN, OFFSCREEN, MEDIA, USER, MOTION];
  const automatic = HOVER | FOCUS | HIDDEN | OFFSCREEN | MEDIA;
  it('has one distinct bit per reason', () =>
    expect(reasons.reduce((a, r) => a | r, 0)).toBe(2 ** reasons.length - 1));
  it('adds and removes each reason, leaving the others', () => {
    for (const r of reasons) {
      expect(mask(0, r, true)).toBe(r);
      expect(mask(r, r, false)).toBe(0);
      expect(mask(USER | r, r, false)).toBe(r === USER ? 0 : USER);
    }
  });
  it('adding a reason twice is the same as once', () =>
    expect(mask(mask(0, HOVER, true), HOVER, true)).toBe(HOVER));
  it('is 0 (may run) only when every reason is cleared', () => {
    let m = OFFSCREEN | HOVER;
    m = mask(m, OFFSCREEN, false);
    expect(m).not.toBe(0);
    expect(mask(m, HOVER, false)).toBe(0);
  });
  it('keeps USER when every automatic reason clears', () =>
    expect(mask(USER | automatic, automatic, false)).toBe(USER));
  it('STOPPED is the user state: USER and MOTION, nothing automatic', () => {
    expect(STOPPED).toBe(USER | MOTION);
    expect(STOPPED & automatic).toBe(0);
  });
  it('play clears the user state (USER and MOTION) but no automatic reason', () =>
    expect(mask(USER | MOTION | HOVER, STOPPED, false)).toBe(HOVER));
});
