// A CMS plugin around Swishy, as a site would bundle it (ESM): its own modules, then init().
// Module scripts run after the HTML is parsed; the tests compare request times with this mark.
performance.mark('plugin-start');

import { autoplay } from '/dist/autoplay.js';
import { swipe } from '/dist/swipe.js';
import { init, swishy, use } from '/dist/swishy.js';

const DIALOG = 128; // This plugin's own pause bit (docs, "Holding autoplay").
const dialog = document.getElementById('cms-terms');

/** Caption strip: shows the active slide's caption. Analytics are deferred, so the change stays light (#4). */
const captions = ({ root, set, slides, index, signal }) => {
  const caption = set.querySelector(':scope > .cms-caption');
  if (!caption) return;
  const show = (i) => {
    caption.textContent = slides[i]?.dataset.caption ?? '';
  };
  show(index());
  root.addEventListener(
    'swishy:change',
    (e) => {
      if (e.detail.set !== set) return;
      show(e.detail.index);
      setTimeout(() => window.cmsAnalytics?.push(e.detail.index));
    },
    { signal },
  );
};

/** Terms dialog (#7): opened with showModal() outside the sets; holds autoplay while it is open. */
const terms = (ctx) => {
  const button = ctx.root.querySelector(':scope > .cms-info');
  if (!button || !dialog) return;
  button.addEventListener(
    'click',
    () => {
      dialog.showModal();
      ctx.pause?.(DIALOG, true);
    },
    { signal: ctx.signal },
  );
  dialog.addEventListener('close', () => ctx.pause?.(DIALOG, false), { signal: ctx.signal });
};

window.cmsAnalytics = [];
use(swipe);
use(autoplay);
use(captions);
use(terms);
init();
// For the tests' helpers, which drive the sliders through window.Swishy.
window.Swishy = { init, swishy, use };
