// Swishy public entry (ESM). Importing it runs nothing; call init() or swishy(el). Optional modules are separate
// entries (swishy/swipe) registered with use(), so a bundle contains only what a site imports.
export { init, swishy, use } from './swishy.js';
export type { Context, Instance, Module, Options } from './types.js';
