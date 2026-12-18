// Demo only (not part of Swishy).

// 1. Settings: copy the URL's form values onto the slider as data-swishy-* attributes, before Swishy starts,
//    and keep them visible in the form.
const params = new URLSearchParams(location.search);
const root = document.getElementById('demo');
const target = { desktop: '.swishy__set--desktop', mobile: '.swishy__set--mobile' }[params.get('target')];
const el = target ? root.querySelector(target) : root;
const form = document.getElementById('settings');

for (const [name, value] of params) {
  const field = form.elements.namedItem(name); // only the form's own fields (never __proto__ and the like)
  if (!field) continue;
  field.value = value;
  if (name !== 'target' && value !== '') el.setAttribute(`data-swishy-${name}`, value);
}

// 2. Resulting HTML: the opening tags of the root and the sets, with their attributes.
const tag = (node, indent) =>
  `${indent}<${node.localName}${[...node.attributes].map((a) => ` ${a.name}${a.value ? `="${a.value}"` : ''}`).join('')}>`;
document.getElementById('markup').textContent = [
  tag(root, ''),
  ...[...root.querySelectorAll('.swishy__set')].map(
    (set) => `${tag(set, '  ')} … ${set.children.length} slides`,
  ),
].join('\n');

// 3. Downloads: list every banner the page downloads, so cross-device loading is visible.
const list = document.getElementById('downloads');
const width = document.getElementById('width');

new PerformanceObserver((entries) => {
  for (const entry of entries.getEntries()) {
    if (!entry.name.includes('/demo/img/')) continue;
    const item = document.createElement('li');
    item.textContent = `${entry.name.split('/').pop()} at ${Math.round(entry.startTime)} ms (window ${innerWidth} px)`;
    list.append(item);
  }
}).observe({ type: 'resource', buffered: true });

const showWidth = () => {
  width.textContent = `(window now ${innerWidth} px)`;
};
showWidth();
addEventListener('resize', showWidth);

// 4. Cost panel: which Swishy files this page loads and their gzipped size, how many banners were downloaded,
//    every request Swishy caused, and LCP / CLS where the browser can measure them. Updates live.
const kB = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;
const files = [...document.querySelectorAll('script[src*="/dist/"], link[href*="/dist/"]')].map(
  (n) => n.src || n.href,
);
const sizes = new Map(); // url -> [minified bytes, gzipped bytes]
let lcp;
let lcpWhat;
let cls;

const gzipped = async (buffer) =>
  (await new Response(new Blob([buffer]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
    .byteLength;

/** Updates one row's value in place (the rows are in the HTML, so the panel never changes height). */
const stat = (name, value) => {
  document.getElementById(`stat-${name}`).textContent = value;
};

const render = () => {
  const banners = performance
    .getEntriesByType('resource')
    .filter((e) => e.name.includes('/demo/img/') && e.initiatorType !== 'fetch');
  const totalBanners = root.querySelectorAll('.swishy__slide img').length;
  const bannerBytes = banners.reduce((sum, e) => sum + (e.encodedBodySize || 0), 0);
  const line = (ext) =>
    files
      .filter((f) => f.endsWith(ext))
      .map((u) => {
        const [min, gz] = sizes.get(u) ?? [];
        return `${u.split('/').pop()}: ${gz ? `${kB(gz)} gzipped (${kB(min)} minified)` : 'measuring…'}`;
      })
      .join(', ');
  const total = [...sizes.values()].reduce((sum, [, gz]) => sum + gz, 0);
  stat('js', line('.js'));
  stat('css', line('.css'));
  stat('total', sizes.size === files.length ? kB(total) : 'measuring…');
  stat(
    'banners',
    `${banners.length} of ${totalBanners}${bannerBytes ? `, ${kB(bannerBytes)}` : ''}: ${banners.map((e) => e.name.split('/').pop()).join(', ')}`,
  );
  stat('requests', `${files.length} files + ${banners.length} banners = ${files.length + banners.length}`);
  stat('lcp', lcp === undefined ? 'not measured in this browser' : `${Math.round(lcp)} ms (${lcpWhat})`);
  stat('cls', cls === undefined ? 'not measured in this browser' : cls.toFixed(3));
};

for (const url of files) {
  fetch(url)
    .then((r) => r.arrayBuffer())
    .then(async (buffer) => {
      sizes.set(url, [buffer.byteLength, await gzipped(buffer)]);
      render();
    });
}
const watch = (type, fn) => {
  if (PerformanceObserver.supportedEntryTypes.includes(type)) {
    new PerformanceObserver((list) => fn(list.getEntries())).observe({ type, buffered: true });
  }
};
// The LCP element is whatever is largest on screen when it paints: the banner, or text if the banner is mostly
// below the fold (for example on a short desktop window, under this panel).
watch('largest-contentful-paint', (entries) => {
  const last = entries.at(-1);
  lcp = last.startTime;
  lcpWhat = last.element?.alt
    ? `banner "${last.element.alt}"`
    : `${last.element?.localName ?? 'an element'} text`;
  render();
});
if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) cls = 0;
watch('layout-shift', (entries) => {
  for (const e of entries) if (!e.hadRecentInput) cls += e.value;
  render();
});
new PerformanceObserver(render).observe({ type: 'resource' });
render();

// 5. Autoplay timer (live): Swishy's real timer, so you can check the pause rules by hand. demo.js runs before
//    Swishy (deferred scripts run in order), so it can wrap setTimeout / clearTimeout first and see the calls that
//    come from Swishy's files (/dist/, by stack trace). The reason shown while paused is what the demo observes
//    (hover, keyboard focus, hidden tab, off screen, the toggle), not Swishy's internal state.
const stateLine = document.getElementById('autoplay-state');
const bar = document.getElementById('autoplay-bar');
const log = document.getElementById('autoplay-log');
const autoplayOn = Number(params.get('autoplay')) > 0;
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
let pending; // [id, delay, due] of Swishy's timer while one is waiting
let onScreen = true;
let frame = 0; // the one animation frame queued while the countdown runs

const note = (text) => {
  const item = document.createElement('li');
  item.textContent = `${seconds(performance.now()).padStart(7)}  ${text}`;
  log.prepend(item);
  while (log.children.length > 6) log.lastElementChild.remove();
};

const why = () => {
  const reasons = [];
  if (root.querySelector('.swishy__toggle--paused')) {
    reasons.push(
      matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'reduced motion or the toggle'
        : 'the toggle (user)',
    );
  }
  if (root.matches(':hover')) reasons.push('mouse over the slider');
  if (root.querySelector(':focus-visible')) reasons.push('keyboard focus inside');
  if (document.hidden) reasons.push('tab hidden');
  if (!onScreen) reasons.push('off screen');
  return reasons.join(', ') || 'end of the slides (no loop)';
};

const show = () => {
  cancelAnimationFrame(frame);
  if (pending) {
    const [, delay, due] = pending;
    const left = Math.max(0, due - performance.now());
    stateLine.textContent = `Next slide in ${seconds(left)} (delay ${delay} ms)`;
    bar.style.transform = `scaleX(${left / delay})`;
    frame = requestAnimationFrame(show);
  } else {
    stateLine.textContent = autoplayOn
      ? `Paused: no timer running (${why()})`
      : 'Autoplay is off. Set "autoplay (ms)" in Settings below, for example 4000.';
    bar.style.transform = 'scaleX(0)';
  }
};

const fromSwishy = () => /\/dist\//.test(new Error().stack ?? '');
const { setTimeout: realSet, clearTimeout: realClear } = window;
window.setTimeout = (fn, ms, ...args) => {
  if (!fromSwishy()) return realSet(fn, ms, ...args);
  const id = realSet(() => {
    if (pending?.[0] === id) pending = undefined;
    note('timer fired → next slide');
    fn(...args);
    show();
  }, ms);
  pending = [id, ms, performance.now() + ms];
  note(`timer started: full ${ms} ms`);
  show();
  return id;
};
window.clearTimeout = (id) => {
  if (id !== undefined && pending?.[0] === id) {
    note(`timer stopped ${seconds(pending[2] - performance.now())} early`);
    pending = undefined;
    show();
  }
  realClear(id);
};

root.addEventListener('swishy:change', (e) => note(`slide ${e.detail.prev + 1} → ${e.detail.index + 1}`));
for (const type of ['play', 'pause'])
  root.addEventListener(`swishy:${type}`, () => note(`"${type}" event (user)`));
for (const type of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) root.addEventListener(type, show);
document.addEventListener('visibilitychange', show);
new IntersectionObserver(
  ([entry]) => {
    onScreen = entry.isIntersecting;
    show();
  },
  { rootMargin: '200px' },
).observe(root);
show();
