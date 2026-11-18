// The ledger under the hero: what this screen downloaded, read from the browser's own network log
// (Resource Timing). It is always visible at its full height, so filling it in shifts nothing.
const ledger = document.querySelector('.ledger');
const wide = matchMedia('(min-width: 768px)');
if (ledger && 'PerformanceObserver' in window) {
  const sets = { desktop: { n: 0, bytes: 0 }, mobile: { n: 0, bytes: 0 } };
  const seen = new Set();
  const paint = () => {
    ledger.querySelector('[data-set="screen"] dd').textContent = wide.matches
      ? 'the desktop set'
      : 'the mobile set';
    for (const [name, { n, bytes }] of Object.entries(sets)) {
      const item = ledger.querySelector(`[data-set="${name}"]`);
      item.querySelector('dd').textContent = n
        ? `${n} of 3${bytes ? `, ${(bytes / 1024).toFixed(1)} kB` : ''}`
        : '0 B';
      item.classList.toggle('zero', !n);
    }
  };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const match = /\/img\/(desktop|mobile)-\d\.svg$/.exec(entry.name);
      if (!match || seen.has(entry.name)) continue;
      seen.add(entry.name);
      sets[match[1]].n++;
      sets[match[1]].bytes += entry.encodedBodySize;
    }
    paint();
  }).observe({ type: 'resource', buffered: true });
  wide.addEventListener('change', paint);
  paint();
}
