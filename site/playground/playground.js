// Playground page (not part of Swishy). One slider; every control writes a data-swishy-* attribute or an inline CSS
// variable into the HTML box (defaults are left out), and the slider rebuilds from that HTML. Edit the HTML and the
// controls follow. Runs before Swishy (both are `defer`, this one first), so it can count what Swishy sets up.

// ---------------------------------------------------------------- measuring
// Every IntersectionObserver made on this page is counted with the elements it watches (Swishy uses them instead of
// scroll and resize listeners). Only this page does this; Swishy itself measures nothing.
const OBSERVERS = new Set();
{
  const Native = window.IntersectionObserver;
  window.IntersectionObserver = class extends Native {
    constructor(cb, options) {
      super(cb, options);
      this.targets = new Set();
      OBSERVERS.add(this);
    }
    observe(el) {
      this.targets.add(el);
      super.observe(el);
    }
    unobserve(el) {
      this.targets.delete(el);
      super.unobserve(el);
    }
    disconnect() {
      this.targets.clear();
      OBSERVERS.delete(this);
      super.disconnect();
    }
  };
}
const SHIFTS = [];
const LONG = [];
const watch = (type, list) => {
  try {
    new PerformanceObserver((l) => list.push(...l.getEntries())).observe({ type, buffered: true });
    return true;
  } catch {
    return false;
  }
};
const CAN = { cls: watch('layout-shift', SHIFTS), long: watch('longtask', LONG) };

// ---------------------------------------------------------------- helpers
const make = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
// The HTML box is built by safe-html.js (only the tags and attributes a slider needs, so nothing typed runs).
// Read and written in an inert document, where nothing runs or downloads; returns its <body>.
const INERT = document.implementation.createHTMLDocument('');
const parse = (html) => {
  const body = INERT.createElement('body');
  body.append(safeHtml(html, INERT).nodes);
  return body;
};
const serialize = (body) => body.innerHTML;
const kb = (b) => (b >= 1000 ? `${(b / 1000).toFixed(1)} kB` : `${b} B`);
/** rgb()/rgba() → #rrggbb for the colour picker. */
const toHex = (c) => {
  const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c ?? '');
  return m
    ? `#${m
        .slice(1, 4)
        .map((x) => (+x).toString(16).padStart(2, '0'))
        .join('')}`
    : '';
};
const css = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();
const num = (v, d) => {
  const n = Number.parseFloat(v);
  return Number.isNaN(n) ? d : n;
};
/** min+gzip size of a file, measured in this browser. */
const gzip = async (url) => {
  const res = await fetch(url);
  const raw = await res.clone().arrayBuffer();
  const gz = await new Response(res.body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  return { raw: raw.byteLength, gz: gz.byteLength };
};

// ---------------------------------------------------------------- the slides
const IMG = '../demo/img';
// The Playground's own photos (img/, credits in the footer and img/CREDITS.md): [file, width, height, alt].
// Four at 3:2, then a square, a tall 3:4 and a wide 3:1 between them.
const ROCKIES = [
  ['1', 1200, 800, 'Peyto Lake'],
  ['square', 800, 800, 'Vermilion Lakes in winter'],
  ['2', 1200, 800, 'Spirit Island, Maligne Lake'],
  ['tall', 750, 1000, 'Eagle Mountain over Vermilion Lakes'],
  ['3', 1200, 800, 'Mount Rundle from Vermilion Lakes'],
  ['wide', 1500, 500, 'Peyto Lake panorama'],
  ['4', 1200, 800, 'Peyto Lake shore'],
];
const KINDS = {
  wide: (n, i) =>
    `<div><img ${i ? 'data-src' : 'src'}="${IMG}/wide-${((n - 1) % 12) + 1}.svg" width="1200" height="600" alt="Slide ${n}"></div>`,
  // There are 10 photos (and 12 wide images and cards): after them the first ones show again.
  photos: (n, i) =>
    `<div><img ${i ? 'data-src' : 'src'}="${IMG}/photo-${((n - 1) % 10) + 1}.svg" width="800" height="600" alt="Sample ${n}"></div>`,
  // Photos of the Canadian Rockies at different aspect ratios: the first sets the row's height, the others fill it.
  mixed: (n, i) => {
    const [name, w, h, alt] = ROCKIES[i % ROCKIES.length];
    return `<div><img ${i ? 'data-src' : 'src'}="img/rockies-${name}.webp" width="${w}" height="${h}" alt="${alt}"></div>`;
  },
  cards: (n, i) =>
    `<article class="card"><img ${i ? 'data-src' : 'src'}="${IMG}/card-${((n - 1) % 12) + 1}.svg" width="600" height="400" alt=""><h3>Card ${n}</h3><p>Any HTML: an image, a title, text.</p></article>`,
  text: (n) => `<div class="tile">Slide ${n}</div>`,
};
const slidesHtml = (kind, count) =>
  `${Array.from({ length: count }, (_, i) => `\n  ${KINDS[kind](i + 1, i)}`).join('')}\n`;
// ---------------------------------------------------------------- the gallery parts, linked to the slider by its id
const ID = 'photos';
const FORM = `
  <div class="pg-form" data-swishy-extra><form method="dialog"><h3>Ask about this</h3><p><label>Your name <input name="name"></label></p><p><label><input type="radio" name="by" value="mail" checked> Email me</label> <label><input type="radio" name="by" value="phone"> Call me</label></p><button type="submit">Send</button></form></div>`;
const PARTS = {
  counter: '[data-swishy-count]',
  form: '[data-swishy-extra]',
};
/** The same slides, small, each in a link (so the keyboard reaches them); the form has none. */
const smallHtml = (el, link) =>
  `${[...el.children]
    .filter((s) => !s.matches('style,[data-swishy-extra]'))
    .map((s, i) => {
      const img = s.querySelector('img');
      const src = img?.getAttribute('src') ?? img?.dataset.src;
      const pic = `<img ${i ? 'data-src' : 'loading="lazy" src'}="${src}" width="${img?.getAttribute('width')}" height="${img?.getAttribute('height')}" alt="Photo ${i + 1}">`;
      if (!img) return `\n  <div class="tile">${i + 1}</div>`;
      return `\n  <div>${link ? `<a href="${src}">${pic}</a>` : pic}</div>`;
    })
    .join('')}\n`;
const THUMBS = '[data-swishy-for]:not([data-swishy-offset])';
/** Adds, removes or refreshes the gallery parts `on` asks for, and gives the slider the id they link to. */
const writeParts = (f, el, on, perView) => {
  // The photos on the right sit in a grid with the slider: take the slider out of it first.
  el.closest('.gallery')?.replaceWith(el);
  for (const old of f.querySelectorAll(`[data-swishy-for],${PARTS.counter}`)) old.remove();
  el.querySelector(PARTS.form)?.remove();
  while (f.lastChild?.nodeType === 3) f.lastChild.remove();
  const linked = on.strip || on.counter;
  const gap = on.partGap === '' || on.partGap === undefined ? 8 : num(on.partGap, 8);
  // Corners, speed and easing are set on the slider: its small photos get the same.
  const { swishySpeed } = el.dataset;
  const same = ['corners', 'speed', 'ease']
    .map((k) => [
      `--swishy-${k}`,
      k === 'speed' && swishySpeed ? `${swishySpeed}ms` : el.style.getPropertyValue(`--swishy-${k}`).trim(),
    ])
    .filter(([, v]) => v)
    .map((x) => x.join(': '))
    .join('; ');
  if (linked) el.id ||= ID;
  else if (el.id === ID) el.removeAttribute('id');
  const add = (html) => f.append('\n', safeHtml(html, INERT).nodes);
  if (on.counter)
    add(`<p class="pg-count" data-swishy-count="${el.id}" data-swishy-label="{n} of {total}"></p>`);
  if (on.strip === 'below' || on.strip === 'both')
    add(
      `<section class="swishy" data-swishy-for="${el.id}" data-swishy-loop="false" data-swishy-dots="false" style="--swishy-per-view: ${perView || 6}; --swishy-min-width: 60px; --swishy-gap: ${gap}px; margin-top: ${gap}px${same && `; ${same}`}" aria-label="Choose a slide">${smallHtml(el, true)}</section>`,
    );
  if (on.strip === 'right' || on.strip === 'both') {
    const img = el.querySelector('img');
    const ratio = img ? img.getAttribute('width') / img.getAttribute('height') : 1.5;
    const ahead = (n, label) =>
      `<section class="swishy" data-swishy-for="${el.id}" data-swishy-offset="${n}" data-swishy-start="${n}" data-swishy-effect="${el.dataset.swishyEffect === 'fade' ? 'fade' : 'up'}" data-swishy-swipe="false" data-swishy-arrows="false" data-swishy-dots="false"${same && ` style="${same}"`} aria-label="${label}">${smallHtml(el)}</section>`;
    // A third of the width, less the gaps: two photos are as tall as the big one.
    const grid = safeHtml(
      `<div class="gallery" style="display: grid; grid-template-columns: minmax(0, 1fr) round((100% - ${Math.round(gap + gap * ratio)}px) / 3, 1px); gap: ${gap}px">\n<div style="display: grid; gap: ${gap}px; align-content: start; cursor: pointer">\n${ahead(1, 'Next slide')}\n${ahead(2, 'The slide after')}\n</div>\n</div>`,
      INERT,
    ).nodes.firstElementChild;
    el.replaceWith(grid);
    grid.prepend('\n', el);
  }
  while (el.lastChild?.nodeType === 3) el.lastChild.remove();
  el.append(on.form ? safeHtml(`${FORM}\n`, INERT).nodes : '\n');
};
const START = `<section class="swishy" aria-label="Playground">${slidesHtml('wide', 8)}</section>`;
const kindOf = (el) => {
  const first = [...el.children].find((c) => !c.matches('style,[data-swishy-extra]'));
  const src =
    first?.querySelector('img')?.getAttribute('src') ?? first?.querySelector('img')?.dataset.src ?? '';
  if (first?.classList.contains('card')) return 'cards';
  if (first?.classList.contains('tile')) return 'text';
  if (src.includes('rockies-')) return 'mixed';
  if (src.includes('/wide-')) return 'wide';
  if (src.includes('/photo-')) return 'photos';
  return '';
};

// ---------------------------------------------------------------- the controls
const STACKED = (s) => !['slide', 'focus'].includes(s.effect);
const WHY = {
  scroll: 'Fade, Up and your own effects show one slide at a time.',
  speed: 'Slide and Focus: set a speed first.',
  focus: 'Only with the Focus effect.',
  one: 'Focus shows one slide in the centre: change its size with Peek.',
  autoplay: 'Only with autoplay on.',
  arrows: 'Arrows and autoplay are off: no buttons to style.',
  dots: 'Dots are off.',
  noArrows: 'Arrows are off.',
  auto: 'Per view auto: every slide keeps its own width.',
  steps: 'Your own steps are exact: no minimum width.',
  images: 'Only for slides that are just an image: try Mixed aspect ratios.',
  natural: 'Each image keeps its own aspect ratio: nothing is cropped.',
  thumbs: 'Only with thumbnails below.',
  strip: 'Only with small photos on.',
};
const navOff = (s) => !s.arrows && !s.autoplay && 'arrows';
const first = (sel) => (el) => el.querySelector(sel);

// [group, about, controls]. a: attribute, v: CSS variable, def: the default (written as nothing),
// now(el): the value the live slider uses when nothing is set (shown in grey).
const PANEL = [
  [
    'Slides',
    'What is in the slider. Changing these rewrites the slides in the HTML.',
    [
      {
        k: 'kind',
        type: 'seg',
        label: 'Content',
        content: true,
        opts: [
          ['wide', 'Wide images'],
          ['photos', 'Photos'],
          ['mixed', 'Mixed aspect ratios'],
          ['cards', 'Cards'],
          ['text', 'Text'],
        ],
      },
      { k: 'count', type: 'range', label: 'How many', content: true, min: 1, max: 36 },
    ],
  ],
  [
    'Effect',
    'Slide and Focus scroll natively; Fade, Up and your own effects show one slide at a time.',
    [
      {
        k: 'effect',
        a: 'data-swishy-effect',
        type: 'seg',
        label: 'Effect',
        def: 'slide',
        opts: [
          ['slide', 'Slide'],
          ['focus', 'Focus'],
          ['fade', 'Fade'],
          ['up', 'Up'],
          ['zoom', 'Zoom*'],
        ],
        note: '* your own effect: one CSS rule in the HTML, no JavaScript',
      },
    ],
  ],
  [
    'Layout',
    'Slides per view and spacing, as CSS variables. On a site, set them on a class in your stylesheet. A narrower slider shows fewer slides by itself: try the Phone preview.',
    [
      {
        k: 'perView',
        v: '--swishy-per-view',
        label: 'Per view (on a wide slider)',
        type: 'seg',
        def: '',
        off: (s) => (STACKED(s) && 'scroll') || (s.effect === 'focus' && 'one'),
        opts: ['', '1', '1.25', '1.5', '2', '3', '4', '5', '6', '8', 'auto'].map((x) => [
          x,
          x || '1 (default)',
        ]),
      },
      {
        k: 'minW',
        v: '--swishy-min-width',
        label: 'Min slide width (a narrower slider shows fewer; 0 = always the per view)',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 480,
        step: 10,
        def: '',
        now: (el) =>
          Math.round(Math.min(240, 960 / num(getComputedStyle(el).getPropertyValue('--swishy-per-view'), 1))),
        off: (s) =>
          (STACKED(s) && 'scroll') || (s.perView === 'auto' && 'auto') || (s.steps.length > 0 && 'steps'),
      },
      {
        k: 'steps',
        label:
          'Your own steps: from this slider width, this many per view (up to 5). Below the first step: Per view',
        type: 'steps',
        def: [],
        off: (s) =>
          (STACKED(s) && 'scroll') || (s.effect === 'focus' && 'one') || (s.perView === 'auto' && 'auto'),
      },
      {
        k: 'gap',
        v: '--swishy-gap',
        label: 'Gap',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 48,
        def: '',
        now: (el) => Math.round(num(getComputedStyle(el).columnGap, 0)),
        off: (s) => STACKED(s) && 'scroll',
      },
      {
        k: 'peek',
        v: '--swishy-peek',
        label: 'Peek at both sides',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 200,
        step: 4,
        def: '',
        now: (el) => Math.round(num(getComputedStyle(el).paddingLeft, 0)),
        off: (s) => STACKED(s) && 'scroll',
      },
      {
        k: 'corners',
        v: '--swishy-corners',
        label: 'Round corners of the slides (small photos too)',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 48,
        def: '',
        now: () => 0,
      },
      {
        k: 'align',
        v: '--swishy-align',
        label: 'Align',
        type: 'seg',
        def: '',
        off: (s) => (STACKED(s) && 'scroll') || (s.effect === 'focus' && 'one'),
        opts: [
          ['', 'Start (default)'],
          ['center', 'Centre'],
        ],
      },
    ],
  ],
  [
    'Images of different aspect ratios',
    'For slides that are just an image. The first image sets the height of the row; images of another aspect ratio fill that height, cropped from the centre, so no gaps show. Try Mixed aspect ratios: four photos at 3:2, a square, a tall one and a wide one.',
    [
      {
        k: 'height',
        a: 'data-swishy-height',
        label: 'Height',
        type: 'seg',
        def: '',
        off: (s) => ['cards', 'text'].includes(s.kind) && 'images',
        opts: [
          ['', 'The first image sets it (default)'],
          ['natural', 'Each image its own (natural)'],
        ],
      },
      {
        k: 'fit',
        v: '--swishy-fit',
        label: 'Images of another aspect ratio',
        type: 'seg',
        def: '',
        off: (s) => (['cards', 'text'].includes(s.kind) && 'images') || (s.height === 'natural' && 'natural'),
        opts: [
          ['', 'Cover: cropped from the centre (default)'],
          ['contain', 'Contain: the whole image'],
        ],
      },
      {
        k: 'maxH',
        v: '--swishy-max-height',
        label:
          'Max height (a taller first image is cut to it, and the others follow; set it per screen size)',
        type: 'range',
        unit: 'px',
        min: 100,
        max: 800,
        step: 10,
        def: '',
        now: (el) =>
          Math.round(
            el.querySelector(':scope > :not(.swishy__nav, .swishy__copy) img')?.getBoundingClientRect()
              .height ?? 0,
          ),
        off: (s) => ['cards', 'text'].includes(s.kind) && 'images',
      },
    ],
  ],
  [
    'Navigation',
    'How people move the slider. Touch swipe and the arrow keys always work.',
    [
      { k: 'arrows', a: 'data-swishy-arrows', label: 'Arrows', type: 'bool', def: true },
      { k: 'dots', a: 'data-swishy-dots', label: 'Dots', type: 'bool', def: true },
      {
        k: 'loop',
        a: 'data-swishy-loop',
        label: 'Loop (off: stops at the ends, autoplay rewinds)',
        type: 'bool',
        def: true,
      },
      {
        k: 'start',
        a: 'data-swishy-start',
        label: 'Start on slide (0 is the first)',
        type: 'range',
        min: 0,
        max: 35,
        def: '',
        now: () => 0,
      },
      {
        k: 'swipe',
        a: 'data-swishy-swipe',
        label: (s) => (STACKED(s) ? 'Swipe and mouse drag' : 'Mouse drag'),
        type: 'bool',
        def: true,
      },
      {
        k: 'step',
        v: '--swishy-step',
        label: 'Arrows move',
        type: 'seg',
        def: '',
        off: (s) => STACKED(s) && 'scroll',
        opts: [
          ['', 'A page'],
          ['1', '1'],
          ['2', '2'],
          ['3', '3'],
        ],
      },
    ],
  ],
  [
    'Gallery',
    'Parts that follow the slider, linked in HTML only: the slider gets an id, and each part names it. They work with every effect.',
    [
      {
        k: 'strip',
        part: true,
        type: 'seg',
        def: '',
        label: 'Small photos (click one to go there)',
        opts: [
          ['', 'Off'],
          ['below', 'Thumbnails below'],
          ['right', 'Next two on the right'],
          ['both', 'Both'],
        ],
        note: 'One arrow moves it all: thumbnails slide along, the photos on the right slide up (they fade with the Fade effect).',
      },
      {
        k: 'partGap',
        part: true,
        type: 'range',
        unit: 'px',
        min: 0,
        max: 48,
        def: '',
        label: 'Gap between the photos',
        now: () => 8,
        off: (s) => !s.strip && 'strip',
      },
      {
        k: 'thumbsView',
        part: true,
        type: 'range',
        min: 3,
        max: 12,
        def: '',
        label: 'Thumbnails in view',
        now: () => 6,
        off: (s) => !/below|both/.test(s.strip) && 'thumbs',
      },
      { k: 'counter', part: true, type: 'bool', def: false, label: 'Counter (“3 of 8”)' },
      { k: 'form', part: true, type: 'bool', def: false, label: 'A form as the last slide (not counted)' },
    ],
  ],
  [
    'Autoplay',
    'Pauses on hover, keyboard focus, off screen and in a hidden tab. Never starts for people who prefer reduced motion.',
    [
      {
        k: 'autoplay',
        a: 'data-swishy-autoplay',
        label: 'Autoplay',
        type: 'seg',
        def: '',
        opts: [
          ['', 'Off'],
          ['1500', '1.5 s'],
          ['3000', '3 s'],
          ['5000', '5 s'],
        ],
      },
      {
        k: 'stopOnFocus',
        a: 'data-swishy-stop-on-focus',
        label: 'Keyboard focus stops it for good',
        type: 'bool',
        def: false,
        off: (s) => !s.autoplay && 'autoplay',
      },
    ],
  ],
  [
    'Animation',
    'For every effect, the small photos too. With no speed set, Slide and Focus move at the browser’s own speed. A finger always scrolls at its own.',
    [
      {
        k: 'speed',
        a: 'data-swishy-speed',
        label: 'Speed',
        type: 'range',
        unit: 'ms',
        min: 100,
        max: 2000,
        step: 100,
        def: '',
        // A row with no speed: the browser decides, so no number is shown.
        now: (el) => (el.matches('.swishy__set--live') ? 500 : undefined),
      },
      {
        k: 'ease',
        v: '--swishy-ease',
        label: 'Easing',
        type: 'seg',
        def: '',
        off: (s) => !STACKED(s) && !s.speed && 'speed',
        opts: [
          ['', 'ease'],
          ['linear', 'linear'],
          ['ease-in-out', 'in-out'],
          ['cubic-bezier(0.2, 0.8, 0.2, 1)', 'snappy'],
        ],
      },
    ],
  ],
  [
    'Look of the controls',
    'Arrows, dots and the play button, as CSS variables. Arrows are 26 × 64 until you set a button size; arrow width and height override it for the arrows, and a new button size clears them. The icon size changes only the arrow icon.',
    [
      {
        k: 'size',
        v: '--swishy-size',
        label: 'Button size (the whole button, arrows and play)',
        type: 'range',
        unit: 'px',
        min: 24,
        max: 72,
        def: '',
        now: (el) => num(css(el, '--swishy-size'), 44),
        off: navOff,
      },
      {
        k: 'radius',
        v: '--swishy-radius',
        label: 'Button shape',
        type: 'seg',
        def: '',
        off: navOff,
        opts: [
          ['50%', 'Circle'],
          ['', 'Rounded (default)'],
          ['0', 'Square'],
        ],
      },
      {
        k: 'arrowW',
        v: '--swishy-arrow-w',
        label: 'Arrow width',
        type: 'range',
        unit: 'px',
        min: 24,
        max: 96,
        def: '',
        now: (el) => Math.round(first('.swishy__arrow')(el)?.getBoundingClientRect().width ?? 26),
        off: (s) => !s.arrows && 'noArrows',
      },
      {
        k: 'arrowH',
        v: '--swishy-arrow-h',
        label: 'Arrow height',
        type: 'range',
        unit: 'px',
        min: 24,
        max: 120,
        def: '',
        now: (el) => Math.round(first('.swishy__arrow')(el)?.getBoundingClientRect().height ?? 64),
        off: (s) => !s.arrows && 'noArrows',
      },
      {
        k: 'icon',
        v: '--swishy-icon',
        label: 'Arrow icon size (never more than half the arrow, so it stays inside)',
        type: 'range',
        unit: 'px',
        min: 6,
        max: 40,
        def: '',
        now: (el) => {
          const a = first('.swishy__arrow')(el);
          return a ? Math.round(num(getComputedStyle(a, '::before').paddingTop, 6.5) * 2) : 13;
        },
        off: (s) => !s.arrows && 'noArrows',
      },
      {
        k: 'arrowY',
        v: '--swishy-arrow-y',
        label: 'Arrow position (0% top, 100% bottom)',
        type: 'range',
        unit: '%',
        min: 0,
        max: 100,
        def: '',
        now: () => 50,
        off: (s) => !s.arrows && 'noArrows',
      },
      {
        k: 'bg',
        v: '--swishy-bg',
        label: 'Button background',
        type: 'color',
        def: '',
        now: (el) => {
          const b = first('.swishy__arrow,.swishy__toggle')(el);
          return b && getComputedStyle(b).backgroundColor;
        },
        off: navOff,
      },
      {
        k: 'bgHover',
        v: '--swishy-bg-hover',
        label: 'Button background on hover',
        type: 'color',
        def: '',
        now: () => 'rgb(0, 0, 0)',
        off: navOff,
      },
      {
        k: 'color',
        v: '--swishy-color',
        label: 'Button icon',
        type: 'color',
        def: '',
        now: (el) => {
          const b = first('.swishy__arrow,.swishy__toggle')(el);
          return b && getComputedStyle(b).color;
        },
        off: navOff,
      },
      {
        k: 'dotsColor',
        v: '--swishy-dots-color',
        label: 'Dots',
        type: 'color',
        def: '',
        now: (el) => {
          const d = first('.swishy__dot')(el);
          return d && getComputedStyle(d).color;
        },
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'accent',
        v: '--swishy-accent',
        label: 'Current dot',
        type: 'color',
        def: '',
        now: (el) => {
          const d = first('.swishy__dot[aria-current]')(el);
          return d && getComputedStyle(d, '::before').backgroundColor;
        },
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'dotHover',
        v: '--swishy-dot-hover',
        label: 'Dot on hover',
        type: 'color',
        def: '',
        now: (el) => {
          const d = first('.swishy__dot')(el);
          return d && getComputedStyle(d).color;
        },
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'dot',
        v: '--swishy-dot',
        label: 'Dot size',
        type: 'range',
        unit: 'px',
        min: 4,
        max: 18,
        def: '',
        now: (el) => {
          const d = first('.swishy__dot')(el);
          return d ? Math.round(num(getComputedStyle(d, '::before').width, 10)) : 10;
        },
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'dotsBg',
        v: '--swishy-dots-bg',
        label: 'Dots background',
        type: 'seg',
        def: '',
        opts: [
          ['', 'Dark pill (default over slides)'],
          ['none', 'None'],
        ],
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'dotsSpace',
        v: '--swishy-dots-space',
        label: 'Room for dots (0: over the slides)',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 64,
        def: '',
        now: (el) => num(css(el, '--swishy-dots-space'), 32),
        off: (s) => !s.dots && 'dots',
      },
    ],
  ],
  [
    'Focus effect',
    'The slides beside the centre one.',
    [
      {
        k: 'fScale',
        v: '--swishy-focus-scale',
        label: 'Side scale',
        type: 'range',
        min: 0.5,
        max: 1,
        step: 0.05,
        def: '',
        now: (el) => num(css(el, '--swishy-focus-scale'), 0.85),
        off: (s) => s.effect !== 'focus' && 'focus',
      },
      {
        k: 'fFade',
        v: '--swishy-focus-fade',
        label: 'Side opacity',
        type: 'range',
        min: 0,
        max: 1,
        step: 0.05,
        def: '',
        now: (el) => num(css(el, '--swishy-focus-fade'), 0.4),
        off: (s) => s.effect !== 'focus' && 'focus',
      },
      {
        k: 'fBlur',
        v: '--swishy-focus-blur',
        label: 'Side blur',
        type: 'range',
        unit: 'px',
        min: 0,
        max: 24,
        def: '',
        now: (el) => num(css(el, '--swishy-focus-blur'), 8),
        off: (s) => s.effect !== 'focus' && 'focus',
      },
    ],
  ],
  [
    'Loading',
    'Images with data-src load when needed; after the page has loaded, this many slides ahead load at low priority.',
    [
      {
        k: 'preload',
        a: 'data-swishy-preload',
        label: 'Slides loaded ahead',
        type: 'seg',
        def: '',
        opts: [
          ['0', '0'],
          ['', '1 (default)'],
          ['2', '2'],
          ['3', '3'],
        ],
      },
    ],
  ],
  [
    'Screen reader text',
    'Labels for other languages. {n} and {total} are filled in.',
    [
      {
        k: 'labelPrev',
        a: 'data-swishy-label-prev',
        label: 'Previous',
        type: 'text',
        def: '',
        ph: 'Previous',
      },
      { k: 'labelNext', a: 'data-swishy-label-next', label: 'Next', type: 'text', def: '', ph: 'Next' },
      {
        k: 'labelSlide',
        a: 'data-swishy-label-slide',
        label: 'Slide',
        type: 'text',
        def: '',
        ph: '{n} / {total}',
      },
      {
        k: 'labelDot',
        a: 'data-swishy-label-dot',
        label: 'Dot',
        type: 'text',
        def: '',
        ph: 'Slide {n}',
        off: (s) => !s.dots && 'dots',
      },
      {
        k: 'labelPlay',
        a: 'data-swishy-label-play',
        label: 'Play',
        type: 'text',
        def: '',
        ph: 'Play',
        off: (s) => !s.autoplay && 'autoplay',
      },
      {
        k: 'labelPause',
        a: 'data-swishy-label-pause',
        label: 'Pause',
        type: 'text',
        def: '',
        ph: 'Pause',
        off: (s) => !s.autoplay && 'autoplay',
      },
    ],
  ],
];
const CONTROLS = PANEL.flatMap(([, , list]) => list);

/** Every control's value, read from the HTML box: `f` is all of it, `el` its slider. */
const readAll = (el, f) => {
  const s = {};
  for (const c of CONTROLS) {
    if (c.content || c.part) continue;
    if (c.type === 'steps') {
      s[c.k] = readSteps(el);
      continue;
    }
    const raw = c.a ? el.getAttribute(c.a) : el.style.getPropertyValue(c.v).trim() || null;
    s[c.k] = c.type === 'bool' ? (raw === null ? c.def : raw !== 'false') : (raw ?? c.def);
  }
  s.autoplay = s.autoplay && s.autoplay !== '0' ? s.autoplay : '';
  s.kind = kindOf(el);
  s.count = String([...el.children].filter((c) => !c.matches('style,[data-swishy-extra]')).length);
  for (const [k, sel] of Object.entries(PARTS)) s[k] = !!f.querySelector(sel);
  const side = f.querySelector('[data-swishy-offset]');
  const below = f.querySelector(THUMBS);
  s.strip = side && below ? 'both' : side ? 'right' : below ? 'below' : '';
  s.partGap =
    below?.style.getPropertyValue('--swishy-gap').trim() || side?.closest('.gallery')?.style.columnGap || '';
  s.thumbsView = f.querySelector(THUMBS)?.style.getPropertyValue('--swishy-per-view').trim() ?? '';
  return s;
};

/** Steps 1 to 5 as [{ from: 600, pv: '2' }], from --swishy-from-N and --swishy-per-view-N in the style attribute. */
const readSteps = (el) => {
  const list = [];
  for (let i = 1; i <= 5; i++) {
    const from = el.style.getPropertyValue(`--swishy-from-${i}`).trim();
    const pv = el.style.getPropertyValue(`--swishy-per-view-${i}`).trim();
    if (from || pv) list.push({ from: num(from, ''), pv });
  }
  return list;
};

/** Writes the steps sorted by width and numbered from 1; a step without both values stays out of the HTML. */
const writeSteps = (el, list) => {
  for (let i = 1; i <= 5; i++) {
    el.style.removeProperty(`--swishy-from-${i}`);
    el.style.removeProperty(`--swishy-per-view-${i}`);
  }
  const done = list.filter((x) => x.from !== '' && x.pv !== '').sort((a, b) => a.from - b.from);
  for (const [i, x] of done.slice(0, 5).entries()) {
    el.style.setProperty(`--swishy-from-${i + 1}`, `${x.from}px`);
    el.style.setProperty(`--swishy-per-view-${i + 1}`, String(x.pv));
  }
};

const writeOne = (el, c, value) => {
  if (c.type === 'steps') {
    writeSteps(el, value);
    if (el.getAttribute('style') === '') el.removeAttribute('style');
    return;
  }
  let out = value;
  if (c.type === 'bool') out = value === c.def ? null : String(value);
  else if (value === c.def || value === '') out = null;
  else if (c.unit && c.unit !== 'ms') out = `${value}${c.unit}`;
  if (c.a) out === null ? el.removeAttribute(c.a) : el.setAttribute(c.a, out);
  else out === null ? el.style.removeProperty(c.v) : el.style.setProperty(c.v, out);
  if (el.getAttribute('style') === '') el.removeAttribute('style');
};

// ---------------------------------------------------------------- the page
const KEY = 'swishy-playground:v1';
const live = document.getElementById('live');
const stage = document.getElementById('stage');
const box = document.getElementById('markup');
const msg = document.getElementById('msg');
const panel = document.getElementById('panel');
const logEl = document.getElementById('log');
const views = {};
let timer = 0;
let builtAt = 0;
let initMs;

const grow = () => {
  box.rows = Math.min(24, Math.max(6, box.value.split('\n').length));
};
const target = (frag) => frag.querySelector('.swishy');

const log = (kind, text) => {
  if (!logEl.dataset.used) logEl.replaceChildren();
  logEl.dataset.used = '1';
  const t = new Date();
  const time = `${t.toLocaleTimeString([], { hour12: false })}.${String(t.getMilliseconds()).padStart(3, '0')}`;
  logEl.prepend(
    make('li', { className: `ev-${kind}` }, make('time', {}, time), make('b', {}, kind), ` ${text}`),
  );
  while (logEl.childElementCount > 60) logEl.lastElementChild.remove();
};

// ---------------------------------------------------------------- values that can't work
const LENGTHS =
  'gap peek min-width max-height size arrow-w arrow-h icon dot dots-space radius corners focus-blur from-1 from-2 from-3 from-4 from-5';
const NUMBERS = 'per-view per-view-1 per-view-2 per-view-3 per-view-4 per-view-5 focus-scale focus-fade';
const COLORS = 'bg bg-hover color dots-color dots-bg accent dot-hover focus';
const OTHERS = 'step align fit height speed ease arrow-y ratio';
const is = (list, name) => list.split(' ').includes(name);
/** Why a --swishy-* value can't work, or '' when it can (a var() is only known on the page). */
const wrongValue = (name, value) => {
  if (value.includes('var(')) return '';
  const number = /^-?[\d.]+$/.test(value) || /^calc\(/.test(value);
  if (is(LENGTHS, name))
    return CSS.supports('border-top-left-radius', value) || (name === 'max-height' && value === 'none')
      ? ''
      : number
        ? `needs a unit: ${value}px`
        : 'is not a size, such as 16px';
  if (is(NUMBERS, name))
    return (number && +value !== 0 && !(+value < 0)) ||
      (name === 'per-view' && value === 'auto') ||
      (name.startsWith('focus') && number)
      ? ''
      : 'is not a number, such as 3';
  if (is(COLORS, name)) return CSS.supports('background', value) ? '' : 'is not a colour';
  if (name === 'step') return /^\d+$/.test(value) ? '' : 'is not a whole number, such as 1';
  if (name === 'arrow-y') return CSS.supports('top', value) && value !== '0' ? '' : 'needs a unit: 50%';
  if (name === 'align') return CSS.supports('scroll-snap-align', value) ? '' : 'is start, center or end';
  return is(OTHERS, name) ? '' : 'is not a Swishy property: check the spelling';
};
const NUMBER_OPTIONS = 'speed autoplay preload start';
const BOOL_OPTIONS = 'loop arrows dots swipe stop-on-focus';
const TEXT_OPTIONS =
  'effect height media for offset count extra label label-prev label-next label-play label-pause label-slide label-dot';
const wrongOption = (name, value) => {
  if (is(BOOL_OPTIONS, name)) return /^(true|false)$/.test(value) ? '' : 'is true or false';
  if (is(NUMBER_OPTIONS, name) || name === 'offset')
    return value.trim() && !Number.isNaN(+value) ? '' : 'is not a number';
  if (name === 'for' || name === 'count')
    return parse(box.value).querySelector(`[id="${CSS.escape(value)}"]`)
      ? ''
      : 'finds no element with that id';
  return is(TEXT_OPTIONS, name) ? '' : 'is not a Swishy option: check the spelling';
};
const nodesOf = (html) => safeHtml(html, INERT).nodes;
const warn = document.getElementById('warn');
/** Lists every --swishy-* value and data-swishy-* option in the HTML that can't work. Swishy skips them. */
function check(f) {
  const found = new Set();
  const css = (text) => {
    for (const [, name, value] of text.matchAll(/--swishy-([\w-]+)\s*:\s*([^;}]*)/g)) {
      const why = wrongValue(name, value.trim());
      if (why) found.add(`--swishy-${name}: ${value.trim()} ${why}`);
    }
  };
  for (const st of f.querySelectorAll('style')) css(st.textContent.replace(/\/\*[\s\S]*?\*\//g, ''));
  for (const el of f.querySelectorAll('*')) {
    css(el.getAttribute('style') ?? '');
    for (const { name, value } of el.attributes) {
      const option = /^data-swishy-(.+)/.exec(name)?.[1];
      const why = option && wrongOption(option, value);
      if (why) found.add(`${name}="${value}" ${why}`);
    }
  }
  warn.hidden = !found.size;
  warn.replaceChildren(
    ...(found.size
      ? [
          make('strong', {}, 'Not used (the slider keeps its default):'),
          make('ul', {}, ...[...found].map((t) => make('li', {}, t))),
        ]
      : []),
  );
}

/** Destroys the slider, puts the HTML from the box in, and starts Swishy on it (timed). */
function rebuild() {
  clearTimeout(timer);
  for (const el of live.querySelectorAll('.swishy')) Swishy.swishy(el).destroy();
  const { nodes, skipped } = safeHtml(box.value);
  live.replaceChildren(nodes);
  builtAt = performance.now();
  let n = 0;
  try {
    n = Swishy.init(live).length;
    initMs = performance.now() - builtAt;
    msg.textContent = `${n ? `Started in ${initMs.toFixed(2)} ms.` : 'No element with class="swishy" in the HTML.'}${
      skipped.length ? ` Left out: ${skipped.join(', ')}.` : ''
    }`;
    msg.classList.toggle('bad', !n);
    check(nodesOf(box.value));
  } catch (e) {
    msg.textContent = `Error: ${e.message}`;
    msg.classList.add('bad');
  }
  try {
    if (box.value === START) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, box.value);
  } catch {}
  refresh();
}

/** Writes one control's value into the HTML box, then rebuilds (at once, or after a short pause while dragging). */
function change(c, value, now = true) {
  const f = parse(box.value);
  const el = target(f);
  if (!el) return;
  if (c.k === 'kind' || c.k === 'count') {
    const s = readAll(el, f);
    const kind = c.k === 'kind' ? value : s.kind || 'wide';
    const count = c.k === 'count' ? +value : +s.count || 8;
    el.replaceChildren(safeHtml(slidesHtml(kind, count), INERT).nodes);
    writeParts(f, el, s, s.thumbsView);
    log('option', `slides: ${count} × ${kind}`);
  } else if (c.part) {
    const s = { ...readAll(el, f), [c.k]: value };
    writeParts(f, el, s, s.thumbsView);
    log('option', `${c.k}: ${value === '' ? 'default' : value}`);
  } else if (c.type === 'steps') {
    writeOne(el, c, value);
    const steps = readSteps(el);
    log(
      'option',
      steps.length ? `steps: ${steps.map((x) => `${x.pv} from ${x.from}px`).join(', ')}` : 'steps removed',
    );
  } else {
    writeOne(el, c, value);
    // The small photos follow the slider's corners, effect, speed and easing.
    if (['corners', 'effect', 'speed', 'ease'].includes(c.k)) {
      const s = readAll(el, f);
      if (s.strip) writeParts(f, el, s, s.thumbsView);
    }
    // Arrow width and height override the button size for the arrows, so a new button size clears them: every
    // button follows it again, and the arrow controls show the size the arrows now have.
    if (c.k === 'size') for (const k of ['arrowW', 'arrowH']) if (views[k]) writeOne(el, views[k].c, '');
    const name = c.a ?? c.v;
    const shown = c.a ? el.getAttribute(c.a) : el.style.getPropertyValue(c.v);
    log('option', shown === null || shown === '' ? `${name} removed (default)` : `${name}: ${shown}`);
  }
  // The Zoom effect is your own CSS: its one rule is in the HTML only while Zoom is chosen.
  if (c.k === 'effect') {
    for (const st of f.querySelectorAll('style')) if (st.textContent.includes('swishy--zoom')) st.remove();
    if (value === 'zoom')
      f.prepend(
        make('style', {
          textContent:
            '\n  /* Your own effect, CSS only: the entering slide starts like this */\n  .swishy--zoom > .swishy__slide--enter { opacity: 0; transform: scale(1.2); }\n',
        }),
        '\n',
      );
    while (f.firstChild?.nodeType === 3 && !f.firstChild.textContent.trim()) f.firstChild.remove();
  }
  box.value = serialize(f);
  grow();
  clearTimeout(timer);
  if (now) rebuild();
  else timer = setTimeout(rebuild, 200);
}

for (const [title, about, list] of PANEL) {
  const group = make(
    'details',
    { className: 'pg-group', open: true },
    make('summary', {}, title),
    make('p', { className: 'pg-about' }, about),
  );
  for (const c of list) {
    const row = make('div', { className: 'pg-row' });
    const name = make('span', { className: 'pg-name' });
    const why = make('small', { className: 'pg-why' });
    let input;
    let show;
    if (c.type === 'seg') {
      input = make('div', { className: 'pg-seg', role: 'group' });
      for (const [v, text] of c.opts) {
        const b = make('button', { type: 'button', value: v }, text);
        b.addEventListener('click', () => change(c, v));
        input.append(b);
      }
      show = (v) => {
        for (const b of input.children) b.setAttribute('aria-pressed', String(b.value === v));
      };
    } else if (c.type === 'bool') {
      input = make('input', { type: 'checkbox', className: 'pg-switch' });
      input.addEventListener('change', () => change(c, input.checked));
      show = (v) => {
        input.checked = v;
      };
    } else if (c.type === 'range') {
      const r = make('input', { type: 'range', min: c.min, max: c.max, step: c.step ?? 1 });
      const out = make('output');
      input = make('div', { className: 'pg-range' }, r, out);
      r.addEventListener('input', () => {
        out.textContent = `${r.value}${c.unit ?? ''}`;
        out.classList.remove('pg-default');
        change(c, r.value, false);
      });
      if (!c.content) {
        const clear = make(
          'button',
          { type: 'button', className: 'pg-clear', title: 'Back to the default' },
          '×',
        );
        clear.addEventListener('click', () => change(c, ''));
        input.append(clear);
      }
      // d: what the live slider uses when nothing is set here (Swishy's default, or your CSS).
      show = (v, d) => {
        const n = num(v || d, Number.NaN);
        if (document.activeElement !== r) r.value = Number.isNaN(n) ? c.min : n;
        out.textContent = Number.isNaN(n) ? 'default' : `${n}${c.unit ?? ''}`;
        out.classList.toggle('pg-default', !v && !c.content);
      };
    } else if (c.type === 'color') {
      const p = make('input', { type: 'color' });
      const out = make('output');
      const clear = make(
        'button',
        { type: 'button', className: 'pg-clear', title: 'Back to the default' },
        '×',
      );
      input = make('div', { className: 'pg-range' }, p, out, clear);
      p.addEventListener('input', () => change(c, p.value, false));
      clear.addEventListener('click', () => change(c, ''));
      show = (v, d) => {
        const hex = /^#[\da-f]{6}$/i.test(v) ? v : toHex(d);
        if (hex && document.activeElement !== p) p.value = hex;
        out.textContent = v || 'default';
        out.classList.toggle('pg-default', !v);
      };
    } else if (c.type === 'steps') {
      // Rows of [from px] → [per view] ×, + Add, and presets. Half-typed steps stay here until both are filled.
      let draft = [];
      const list = make('div', { className: 'pg-steps' });
      const add = make('button', { type: 'button', className: 'pg-add' }, '+ Add a step');
      const presets = make('div', { className: 'pg-seg' });
      // [label, Per view below the first step, steps]
      const PRESETS = [
        ['None', '', []],
        [
          '1 → 2 → 3 → 4',
          '1',
          [
            { from: 600, pv: '2' },
            { from: 900, pv: '3' },
            { from: 1200, pv: '4' },
          ],
        ],
        ['1.25 → 2.5', '1.25', [{ from: 700, pv: '2.5' }]],
        [
          '2 → 4 → 6',
          '2',
          [
            { from: 500, pv: '4' },
            { from: 900, pv: '6' },
          ],
        ],
      ];
      const perView = CONTROLS.find((x) => x.k === 'perView');
      const commit = (now) => change(c, draft, now);
      for (const [text, base, steps] of PRESETS) {
        const b = make('button', { type: 'button' }, text);
        b.addEventListener('click', () => {
          draft = steps.map((x) => ({ ...x }));
          draw();
          if (base) change(perView, base, false);
          commit(true);
        });
        presets.append(b);
      }
      const draw = () => {
        list.replaceChildren(
          ...draft.map((x, i) => {
            const from = make('input', {
              type: 'number',
              min: 0,
              max: 4000,
              step: 10,
              value: x.from,
              className: 'pg-num',
            });
            const pv = make('input', {
              type: 'number',
              min: 0.5,
              max: 12,
              step: 0.05,
              value: x.pv,
              className: 'pg-num',
            });
            from.setAttribute('aria-label', `Step ${i + 1}: from slider width, px`);
            pv.setAttribute('aria-label', `Step ${i + 1}: slides per view`);
            const del = make(
              'button',
              { type: 'button', className: 'pg-clear', title: 'Remove this step' },
              '×',
            );
            from.addEventListener('input', () => {
              x.from = from.value === '' ? '' : +from.value;
              commit(false);
            });
            pv.addEventListener('input', () => {
              x.pv = pv.value;
              commit(false);
            });
            del.addEventListener('click', () => {
              draft.splice(i, 1);
              draw();
              commit(true);
            });
            return make('div', { className: 'pg-step' }, 'from ', from, ' px → ', pv, ' per view ', del);
          }),
        );
        add.dataset.full = String(draft.length >= 5);
        add.disabled = draft.length >= 5;
      };
      add.addEventListener('click', () => {
        const last = draft.at(-1);
        draft.push({
          from: last ? +last.from + 300 : 600,
          pv: last ? String(Math.floor(+last.pv) + 1) : '2',
        });
        draw();
        commit(true);
      });
      input = make('div', { className: 'pg-steps-box', role: 'group' }, presets, list, add);
      // From the HTML box, unless a step is being typed here or is still half filled.
      show = (v) => {
        if (input.contains(document.activeElement)) return;
        if (draft.some((x) => x.from === '' || x.pv === '')) return;
        draft = v.map((x) => ({ ...x }));
        draw();
      };
    } else {
      input = make('input', { type: 'text', placeholder: c.ph, className: 'pg-text' });
      input.addEventListener('input', () => change(c, input.value, false));
      show = (v) => {
        if (document.activeElement !== input) input.value = v;
      };
    }
    // Every control gets an accessible name from its visible label.
    const id = `pg-${c.k}`;
    name.id = id;
    (input.matches('input,[role=group]') ? input : input.querySelector('input')).setAttribute(
      'aria-labelledby',
      id,
    );
    row.append(name, input, why);
    if (c.note) row.append(make('small', { className: 'pg-note' }, c.note));
    group.append(row);
    views[c.k] = { c, row, name, input, show, why };
  }
  panel.append(group);
}

/** Shows the HTML box's values in the controls, and greys out what can't apply (with the reason). */
function refresh() {
  const f = parse(box.value);
  const el = target(f);
  const now = live.querySelector('.swishy');
  if (!el) return;
  const s = readAll(el, f);
  views.start.input.querySelector('input').max = Math.max(0, +s.count - 1);
  for (const { c, row, name, input, show, why } of Object.values(views)) {
    name.textContent = typeof c.label === 'function' ? c.label(s) : c.label;
    show(s[c.k], now ? c.now?.(now) : undefined);
    const off = c.off?.(s);
    row.classList.toggle('pg-off', !!off);
    why.textContent = off ? WHY[off] : '';
    for (const x of input.matches('input,button') ? [input] : input.querySelectorAll('input,button'))
      x.disabled = !!off || x.dataset.full === 'true';
  }
  perf();
}

// What the slider shows now (measured by this page; Swishy measures nothing): "Showing 3 per view at 812 px".
{
  const shown = make('p', { className: 'pg-about pg-shown' });
  views.steps?.row.closest('details').append(shown);
  setInterval(() => {
    const row = live.querySelector('.swishy');
    const slide =
      row && [...row.children].find((x) => !x.matches('.swishy__nav,.swishy__toggle,.swishy__copy,style'));
    let text = '';
    if (slide && !row.classList.contains('swishy__set--live')) {
      const cs = getComputedStyle(row);
      const w = row.clientWidth - num(cs.paddingLeft, 0) - num(cs.paddingRight, 0);
      const gap = num(cs.columnGap, 0);
      const n = Math.round(((w + gap) / (slide.getBoundingClientRect().width + gap)) * 100) / 100;
      const pv = cs.getPropertyValue('--swishy-per-view').trim();
      // Fewer than Per view without steps: the minimum slide width did it. Say so, with the minimum in use.
      const min = num(cs.getPropertyValue('--swishy-min-width'), Math.min(240, 960 / num(pv, 1)));
      const fewer =
        !cs.getPropertyValue('--swishy-from-1').trim() && n < num(pv, 1) - 0.01
          ? `. Fewer than ${num(pv, 1)}, so a slide stays at least ${Math.round(min)} px wide: lower Min slide width, or add steps`
          : '';
      text =
        pv === 'auto'
          ? `Showing: every slide at its own width (slider ${Math.round(w)} px)`
          : `Showing now: ${n} per view (slider ${Math.round(w)} px wide)${fewer}`;
    }
    if (shown.textContent !== text) shown.textContent = text;
  }, 300);
}

// ---------------------------------------------------------------- performance and what Swishy is doing
const cards = {};
for (const el of document.querySelectorAll('[data-card]'))
  cards[el.dataset.card] = { el, v: el.querySelector('strong'), s: el.querySelector('small') };
const set = (k, value, sub, tone) => {
  const c = cards[k];
  if (!c) return;
  c.v.textContent = value;
  if (sub !== undefined) c.s.textContent = sub;
  c.el.dataset.tone = tone ?? '';
};
Promise.all([gzip('../dist/swishy.iife.js'), gzip('../dist/swishy.css')])
  .then(([js, styles]) => {
    set('js', kb(js.gz), `${kb(js.raw)} minified`, 'good');
    set('css', kb(styles.gz), `${kb(styles.raw)} minified`, 'good');
    set('total', kb(js.gz + styles.gz), 'all a site loads for every slider', 'good');
  })
  .catch(() => set('js', '–', 'could not measure'));

// Frames while the slider moves (a scroll, or a fade after a change).
let moving = 0;
let frames = [];
let last = 0;
let lastMove = null;
const tick = (t) => {
  if (performance.now() < moving) {
    if (last) frames.push(t - last);
    last = t;
  } else if (frames.length) {
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    lastMove = { fps: Math.min(120, Math.round(1000 / avg)), worst: Math.round(Math.max(...frames)) };
    frames = [];
    last = 0;
  } else last = 0;
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
const busy = (e) => {
  if (e.target instanceof Element && live.contains(e.target)) moving = performance.now() + 700;
};
document.addEventListener('scroll', busy, true);
document.addEventListener('swishy:change', busy, true);

function perf() {
  const slider = live.querySelector('.swishy');
  if (!slider) return;
  const stacked = slider.classList.contains('swishy__set--live');
  set(
    'engine',
    stacked ? 'Stack' : 'Scroll',
    stacked ? 'one slide at a time, CSS transitions' : 'native scroll and scroll-snap',
  );
  set(
    'init',
    initMs === undefined ? '…' : `${initMs.toFixed(2)} ms`,
    'Swishy.init() for this slider',
    initMs < 5 ? 'good' : 'warn',
  );

  const real = [...slider.children].filter(
    (x) => !x.matches('.swishy__nav,.swishy__toggle,.swishy__copy,style'),
  );
  const urls = new Set(
    [...slider.querySelectorAll('img')]
      .map((i) => i.currentSrc || i.src)
      .filter((u) => u && !u.startsWith('data:')),
  );
  const entries = performance.getEntriesByType('resource').filter((r) => urls.has(r.name));
  const bytes = entries.reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0);
  const total = real.reduce((a, x) => a + x.querySelectorAll('img').length, 0);
  const waiting = real.reduce((a, x) => a + x.querySelectorAll('img[data-src],img[data-srcset]').length, 0);
  set(
    'img',
    total ? `${total - waiting} / ${total}` : 'none',
    total ? `${kb(bytes)} so far` : 'no images in the slides',
    waiting ? 'good' : '',
  );
  set('lazy', `${waiting}`, waiting ? 'load when they are needed' : 'nothing left to load');

  const copies = slider.querySelectorAll('.swishy__copy').length;
  const controls = slider.querySelectorAll('.swishy__nav, .swishy__nav *, .swishy__toggle').length;
  set('dom', `${controls + copies}`, `${controls} for the controls, ${copies} loop copies`);
  const mine = [...OBSERVERS].filter((o) => [...o.targets].some((t) => slider.contains(t)));
  const watched = mine.reduce((a, o) => a + [...o.targets].filter((t) => slider.contains(t)).length, 0);
  set('io', `${mine.length}`, `watching ${watched} elements; no scroll or resize listeners`);

  // Only shifts inside the slider (what Swishy could cause), not this page's panels moving.
  const own = (e) => (e.sources ?? []).some((x) => x.node && slider.contains(x.node));
  const cls = SHIFTS.filter((e) => e.startTime >= builtAt && !e.hadRecentInput && own(e)).reduce(
    (a, e) => a + e.value,
    0,
  );
  if (CAN.cls)
    set(
      'cls',
      cls.toFixed(3),
      'in the slider since it started (good: under 0.1)',
      cls === 0 ? 'good' : cls < 0.1 ? 'warn' : 'bad',
    );
  else set('cls', '–', 'not measured in this browser');
  const long = LONG.filter((e) => e.startTime >= builtAt);
  if (CAN.long)
    set(
      'long',
      `${long.length}`,
      long.length
        ? `longest ${Math.round(Math.max(...long.map((e) => e.duration)))} ms`
        : 'over 50 ms, since it started: the page stays responsive',
      long.length ? 'warn' : 'good',
    );
  else set('long', '–', 'not measured in this browser');
  if (lastMove)
    set(
      'fps',
      `${lastMove.fps} fps`,
      `slowest frame ${lastMove.worst} ms`,
      lastMove.worst < 34 ? 'good' : 'warn',
    );
  else set('fps', '–', 'move the slider');

  let index = 0;
  try {
    index = Swishy.swishy(slider).index();
  } catch {}
  const toggle = slider.querySelector('.swishy__toggle');
  const auto = toggle
    ? toggle.getAttribute('aria-label') === 'Pause'
      ? 'autoplay running'
      : 'autoplay paused'
    : 'no autoplay';
  set('state', `${index + 1} / ${real.length}`, auto);
}
setInterval(() => document.visibilityState === 'visible' && perf(), 500);

for (const type of ['init', 'move', 'change', 'play', 'pause', 'destroy'])
  live.addEventListener(
    `swishy:${type}`,
    (e) => {
      // The slider itself, not the thumbnails or the preview that follow it.
      if (e.target.dataset.swishyFor) return;
      const { index, prev, total } = e.detail ?? {};
      const text =
        type === 'change'
          ? `slide ${index + 1} (was ${prev + 1}) of ${total}`
          : type === 'move'
            ? `to slide ${index + 1}`
            : type === 'init'
              ? `${total} slides`
              : '';
      log(`swishy:${type}`, text);
    },
    true,
  );
try {
  new PerformanceObserver((l) => {
    for (const r of l.getEntries())
      if (r.name.includes('/demo/img/'))
        log(
          'image',
          `${r.name.split('/').pop()} loaded, ${kb(r.encodedBodySize || r.transferSize || 0)} in ${Math.round(r.duration)} ms`,
        );
  }).observe({ type: 'resource' });
} catch {}

// ---------------------------------------------------------------- the HTML box and the stage bar
let saved = null;
try {
  saved = localStorage.getItem(KEY);
} catch {}
box.value = saved ?? START;
grow();
if (saved) msg.textContent = 'Your last version is back (kept in this browser). Reset to start again.';
box.addEventListener('input', () => {
  grow();
  clearTimeout(timer);
  timer = setTimeout(rebuild, 300);
});
box.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    rebuild();
  } else if (e.key === 'Tab' && !e.shiftKey && !box.dataset.escaped) {
    // Tab indents; press Escape first to Tab out of the box.
    e.preventDefault();
    box.setRangeText('  ', box.selectionStart, box.selectionEnd, 'end');
  } else if (e.key === 'Escape') box.dataset.escaped = '1';
});
box.addEventListener('blur', () => delete box.dataset.escaped);

document.getElementById('reset').addEventListener('click', () => {
  box.value = START;
  grow();
  log('option', 'everything back to the start');
  rebuild();
});
document.getElementById('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(box.value);
    msg.textContent = 'HTML copied.';
  } catch {
    msg.textContent = 'Select the HTML and copy it.';
  }
});
for (const b of document.querySelectorAll('[data-width]'))
  b.addEventListener('click', () => {
    for (const x of document.querySelectorAll('[data-width]'))
      x.setAttribute('aria-pressed', String(x === b));
    stage.style.maxWidth = b.dataset.width ? `${b.dataset.width}px` : '';
  });
document.getElementById('clear-log').addEventListener('click', () => {
  logEl.replaceChildren(make('li', {}, 'Cleared.'));
  delete logEl.dataset.used;
});

// Both scripts are `defer`: Swishy has run by the time the page is parsed, so the slider starts here (timed).
document.addEventListener('DOMContentLoaded', rebuild);
