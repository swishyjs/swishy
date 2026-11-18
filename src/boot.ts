// Shared by the <script> builds: exposes window.Swishy and starts every [data-swishy] once the DOM is parsed.
// window.Swishy is set by hand, not through esbuild's globalName, which would add ~270 B of export helpers.
import { init, swishy, use } from './swishy.js';

export const boot = (): void => {
  // A second copy of a <script> build on the same page (a theme file and a plugin both include it) does nothing:
  // starting the same sliders twice would add a second set of controls.
  const w = window as unknown as { Swishy?: object };
  if (w.Swishy) return;
  w.Swishy = { init, swishy, use };
  // Start after the rest of the current script has run (a microtask), so a plugin that pastes Swishy at the top of
  // its own file can still register its modules with use() further down.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init());
  else queueMicrotask(() => init());
};
