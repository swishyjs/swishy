// Builds ESM + IIFE + CSS + .d.ts into dist/, then fails if a size budget is exceeded.
// Files (sites load only what they use):
//   swishy.js (ESM core) + swipe.js, autoplay.js, row.js and sync.js (ESM optional modules), registered with use()
//   swishy.iife.js (<script>, core + every module) and swishy.core.iife.js (<script>, core only)
//   swishy.css (all) = base.css (layout, effects, sets, swipe) + controls.css (ready-styled arrows, dots, toggle)
// --serve: watch and serve the repo root on :8000 (or $PORT) for tests/fixtures/ (no .d.ts, no budgets).
// --site: build, then assemble the site into _site/ (site/, with its demo/ and playground/, + dist/), with the sizes filled
//   into the pages' {{core}}, {{all}}, {{css}}, {{…pct}} and {{…max}} tokens. --site --serve then serves _site/ on :8000.
// A running --serve keeps the build config it started with: restart it after editing this file.
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';

// min+gzip budgets in bytes (1 kB = 1000 B). See CONTRIBUTING.md.
const BUDGETS = { core: 3200, all: 7200, css: 2520 };

/**
 * esbuild keeps some spaces it could drop: in a var() fallback and a custom property's value, which it writes as
 * given (after a comma or a colon, inside brackets), and in an @supports test. CSS ignores them all, and Swishy's
 * CSS has no strings or urls where one could matter, so they are dropped from the written stylesheets (about 30 B
 * gzipped). Runs after every build, also in watch mode.
 */
const tightCss = {
  name: 'tight-css',
  setup(build) {
    build.onEnd(() => {
      const dir = build.initialOptions.outdir;
      for (const f of readdirSync(dir).filter((name) => name.endsWith('.css'))) {
        const css = readFileSync(`${dir}/${f}`, 'utf8');
        const tight = css
          .replace(/,\s+/g, ',')
          .replace(/:\s+/g, ':')
          .replace(/\(\s+/g, '(')
          .replace(/\s+\)/g, ')');
        if (tight !== css) writeFileSync(`${dir}/${f}`, tight);
      }
    });
  },
};

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const banner = `/*! Swishy v${version} | MIT */`;
const shared = {
  bundle: true,
  minify: true,
  outdir: 'dist',
  target: ['chrome100', 'edge100', 'firefox100', 'safari15.4'],
  banner: { js: banner, css: banner },
  logLevel: 'warning',
};
const builds = [
  {
    ...shared,
    format: 'esm',
    entryPoints: [
      { in: 'src/index.ts', out: 'swishy' },
      { in: 'src/swipe.ts', out: 'swipe' },
      { in: 'src/autoplay.ts', out: 'autoplay' },
      { in: 'src/row.ts', out: 'row' },
      { in: 'src/sync.ts', out: 'sync' },
      { in: 'src/swishy.css', out: 'swishy' },
      { in: 'src/base.css', out: 'base' },
      { in: 'src/controls.css', out: 'controls' },
    ],
    plugins: [tightCss],
  },
  {
    ...shared,
    format: 'iife',
    entryPoints: [
      { in: 'src/full.iife.ts', out: 'swishy.iife' },
      { in: 'src/core.iife.ts', out: 'swishy.core.iife' },
    ],
    // No file-wide "use strict" (esbuild adds one because tsconfig has strict): pasted at the top of a combined
    // theme file it would make every script after it strict and break older code. Swishy doesn't need it.
    tsconfigRaw: { compilerOptions: { alwaysStrict: false } },
    // Chrome's explicit compile hint (V8, Chrome 136+; it must be the first line): every function in the file runs
    // at start, so compiling them all while the file streams in beats compiling each lazily on first call
    // (measured: run + init about 45 % faster). Other browsers ignore the comment.
    banner: { js: `//# allFunctionsCalledOnLoad\n${banner}` },
  },
];

const gz = (buf) => gzipSync(buf, { level: 9 }).length;

function checkSizes(dir = 'dist') {
  const esm = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.includes('.iife.'));
  const file = (f) => gz(readFileSync(`${dir}/${f}`));
  const rows = [
    ['core JS (ESM, swishy.js)', file('swishy.js'), BUDGETS.core],
    ['core JS (<script>, swishy.core.iife.js)', file('swishy.core.iife.js'), BUDGETS.core],
    [
      'all JS (ESM, core + modules)',
      gz(Buffer.concat(esm.map((f) => readFileSync(`${dir}/${f}`)))),
      BUDGETS.all,
    ],
    ['all JS (<script>, swishy.iife.js)', file('swishy.iife.js'), BUDGETS.all],
    ['  module: swipe.js', file('swipe.js'), BUDGETS.all],
    ['  module: autoplay.js', file('autoplay.js'), BUDGETS.all],
    ['  module: row.js', file('row.js'), BUDGETS.all],
    ['  module: sync.js', file('sync.js'), BUDGETS.all],
    ['CSS (all, swishy.css)', file('swishy.css'), BUDGETS.css],
    ['  CSS base.css', file('base.css'), BUDGETS.css],
    ['  CSS controls.css', file('controls.css'), BUDGETS.css],
  ];
  console.log('\n| Output | min+gzip | Budget | |\n|---|---|---|---|');
  for (const [name, size, max] of rows) {
    console.log(`| ${name} | ${size} B | ${max} B | ${size > max ? 'OVER' : 'ok'} |`);
  }
  // A goal, not a budget: core should stay below Blaze Slider 1.9.3's 2661 B. This line makes a drift visible.
  const core = file('swishy.core.iife.js');
  console.log(
    `\nCore vs Blaze Slider 1.9.3 (2661 B, goal): ${core < 2661 ? `${2661 - core} B under` : `${core - 2661} B OVER`}`,
  );
  if (rows.some(([, size, max]) => size > max)) {
    console.error('\nSize budget exceeded (rule 1). Reduce the size; budgets do not move.');
    process.exitCode = 1;
  }
  return { core, all: file('swishy.iife.js'), css: file('swishy.css') };
}

/** Fills the measured sizes into every page in _site/ (from its own build in _site/dist). */
function fillSizes(sizes) {
  const tokens = {
    core: sizes.core.toLocaleString('en-US'),
    all: sizes.all.toLocaleString('en-US'),
    css: sizes.css.toLocaleString('en-US'),
    'core.pct': ((sizes.core / BUDGETS.core) * 100).toFixed(1),
    'all.pct': ((sizes.all / BUDGETS.all) * 100).toFixed(1),
    'css.pct': ((sizes.css / BUDGETS.css) * 100).toFixed(1),
    'core.max': BUDGETS.core.toLocaleString('en'),
    'all.max': BUDGETS.all.toLocaleString('en'),
    'css.max': BUDGETS.css.toLocaleString('en'),
  };
  for (const page of readdirSync('_site', { recursive: true }).filter((f) => f.endsWith('.html'))) {
    const path = `_site/${page}`;
    const html = readFileSync(path, 'utf8').replace(/\{\{([\w.]+)\}\}/g, (all, key) => tokens[key] ?? all);
    if (/\{\{[\w.]+\}\}/.test(html)) throw new Error(`Unknown size token in ${path}`);
    writeFileSync(path, html);
  }
  console.log('\nSite assembled in _site/');
}

if (process.argv.includes('--site')) {
  // Its own build in _site/dist, so it never touches dist/ (the tests run this next to a --serve on dist/).
  rmSync('_site', { recursive: true, force: true });
  cpSync('site', '_site', { recursive: true });
  await Promise.all(builds.map((b) => esbuild.build({ ...b, outdir: '_site/dist' })));
  const sizes = checkSizes('_site/dist');
  if (!process.exitCode) fillSizes(sizes);
  if (process.argv.includes('--serve')) {
    const context = await esbuild.context({});
    const { port } = await context.serve({ servedir: '_site', port: Number(process.env.PORT ?? 8000) });
    console.log(`Serving the site on http://localhost:${port}/`);
  }
} else if (process.argv.includes('--serve')) {
  const contexts = await Promise.all(builds.map((b) => esbuild.context(b)));
  await Promise.all(contexts.map((c) => c.watch()));
  const { port } = await contexts[0].serve({ servedir: '.', port: Number(process.env.PORT ?? 8000) });
  console.log(`Serving http://localhost:${port}/tests/fixtures/`);
} else {
  rmSync('dist', { recursive: true, force: true });
  await Promise.all(builds.map((b) => esbuild.build(b)));
  execFileSync('node_modules/.bin/tsc', ['-p', 'tsconfig.build.json'], { stdio: 'inherit' });
  checkSizes();
}
