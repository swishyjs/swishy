# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses [Semantic Versioning](https://semver.org/).

## [0.3.0] - 2026-12-22

Photo galleries in HTML only, a speed for every slider, and arrows that count every click.

### Added

- Galleries, linked in HTML only (the `sync` module, included in `swishy.iife.js`): thumbnails (`data-swishy-for`), a preview of the next slide (`data-swishy-offset`), a counter (`data-swishy-count`), and slides that aren't photos, such as a form (`data-swishy-extra`).
- The `up` effect: slides go up on next and down on previous.
- `--swishy-corners`: round corners for a plain HTML slider and its slides, also while they move, thumbnails included.
- Speed and easing for rows too (the Slide and Focus effects): `data-swishy-speed` or `--swishy-speed`, and `--swishy-ease`. Not set, the browser's own speed, as before.
- `data-swishy-start`: the slide a slider starts on.
- `goTo(i, true)`: go there at once, with no animation (rows).
- `swishy:move` on rows: fires as a move starts. The dots, `index()`, thumbnails and counters follow the click at once.
- A new comparison page: ten slider libraries, with Lighthouse scores, Core Web Vitals and features side by side, measured again with today's versions.
- Playground: gallery parts, a start slide, up to 36 slides, and a list of the values in your HTML that can't work, with the reason.

### Changed

- Fast clicks on a row's arrows all count: a click during a move goes on from where that move is heading, and the row catches up when it falls behind. (They could move the row back, or get lost.)
- Sizes, minified and gzipped: `swishy.iife.js` 6.9 kB (was 5.7 kB), `swishy.core.iife.js` 2.8 kB, `swishy.css` 2.5 kB (was 2.2 kB).
- For a slide more than a page and a half away, a row jumps next to it and slides in, so the images between don't download.
- A layout value that can't work (`--swishy-gap: 16`, `--swishy-per-view: 0`) counts as not set and no longer breaks the row, and `--swishy-peek` is at most 40% a side.

### Fixed

- A looping row made one more copy with every click; it now makes one page of copies at each end.
- A row with no gap loaded two images ahead instead of one, and the first of them before the page had loaded.
- The arrow keys moved the slider while a radio button or range input in a slide had the focus, and a mouse drag that started in a form field dragged the row.
- With a form around a looping row, the copies could uncheck a radio button and send fields twice.
- `destroy()` left `aria-live` on a row with autoplay.

## [0.2.0] - 2026-12-21

Plain HTML sliders: `class="swishy"` on any row of slides is enough. Files are attached to the GitHub release; npm comes later.

### Added

- Plain HTML sliders: `class="swishy"` on any element makes its children a slider, with no JavaScript of your own. One or more slides per view (`--swishy-per-view`, `--swishy-gap`, `--swishy-peek`), the browser's own scrolling and snapping, loop, arrows, dots, keys and drag. The `row` module, included in `swishy.iife.js`.
- Focus effect (`data-swishy-effect="focus"`): the centre slide in front, its neighbours smaller, fainter and blurred, following the finger. CSS scroll-driven animations, no JavaScript.
- Autoplay on rows. Without loop it rewinds to the first slide (rows and banners), and it pauses while the row scrolls.
- Controls: `--swishy-arrow-y` (position), `--swishy-radius` (shape), `--swishy-bg-hover` and `--swishy-dot-hover`. With the arrows low, the play button moves beside them.
- A new site: Docs, a Demo of every kind of slider with live code, and a Playground with every option and its HTML, ready to copy.
- Responsive rows in CSS only: `--swishy-per-view` is the count on a wide row, and a narrower row shows fewer so a slide stays at least `--swishy-min-width` wide (240px by default, less for 5+ per view; `0px` turns it off). It follows the row's own width (a size container), not the screen's, and is right at first paint.
- Your own steps: `--swishy-from-1` to `-5` with `--swishy-per-view-1` to `-5`, numbered from 1 (widths in any order, fractions work). Steps are exact: the minimum width doesn't apply to them.
- Docs: why layout is CSS and not JavaScript options, and stylesheet vs inline usage.
- Rows of image-only slides: every image is the slide's full width, the first slide sets the height, and every other image fills it, cropped from the centre (`--swishy-fit`), so an image of another aspect ratio leaves no white gap. CSS only, right at first paint. `data-swishy-height="natural"` turns it off.
- `--swishy-max-height` for rows of image-only slides: a taller first image is cut to it, cropped from the centre (or `--swishy-fit: contain`), and the others follow. Set it per screen size in your own media queries.
- Playground: Mixed aspect ratios, photos of the Canadian Rockies (3:2, square, tall, wide), with Height, Fit and Max height controls.
- `--swishy-dots-bg` sets the pill behind the dots on banners and rows: `none` removes it.
- `--swishy-icon` sets the arrow icon's size without changing the button; it never grows past half the arrow's shorter side, so it stays inside. Its line grows with it.

### Changed

- Sizes, minified and gzipped: `swishy.iife.js` 5.7 kB (was 3.7 kB, now with rows), `swishy.core.iife.js` 2.7 kB, `swishy.css` 2.2 kB.
- Docs: Get Swishy starts with the two files and one class; smaller files and ES modules come after.
- Default arrows are tall rounded rectangles, 26 × 64 with 8px corners, with a bigger, centred icon (13px, was 11px) on a darker background (`rgb(0 0 0 / .6)`, was .45); the play button is a 44px rounded square. `--swishy-size: 44px; --swishy-radius: 50%; --swishy-bg: rgb(0 0 0 / .45)` brings back the old round buttons.
- Rows of image-only slides show their dots over the slides, white on a dark pill, as banners do. Card rows keep them below. `--swishy-dots-space: 32px` puts them below again.

### Fixed

- Playground: a new button size now also resizes the arrows after their width or height was set (it clears them).
- Playground: Photos with 11 or 12 slides asked for photos that don't exist; they show photos 1 and 2 again.
- Demo page: the code boxes under the demos no longer move the page while it loads.
- A looping row that grew wider (rotation, resize) got stuck at the end: it now makes the copies the wider view needs.
- Next from the last cards of a looping row moved one card too few: the copies that page shows are made first.
- The arrow icon was stretched on an arrow that is not square (`--swishy-arrow-w` and `-h`): it now stays square, a quarter of the shorter side.

## [0.1.0] - 2026-11-18

The first release. Files are attached to the GitHub release; npm comes later.

### Added

- Separate desktop and mobile slide sets (768 px by default, or your own media query). The set that doesn't match the screen downloads nothing, and crossing the breakpoint starts the other set at its first slide.
- Banner 1 is plain HTML and CSS: visible without JavaScript, at a reserved height, with no layout shift.
- Lazy loading: the active slide at once, the next `preload` slides after the page's load event once the slider is near the screen.
- Arrows, dots and ←/→ keys; `slide` and `fade` effects; `loop`, `speed`, `preload` and label options, as attributes or in JavaScript.
- Optional modules: `swipe` (with the banner following the finger) and `autoplay` (with a play/pause button; pauses on hover, keyboard focus, in a hidden tab and off screen).
- Accessibility: WAI-ARIA carousel semantics, a live region that is quiet while autoplay rotates, focus that follows the arrow keys, reduced motion, 24 px minimum targets.
- Methods `next`, `prev`, `goTo`, `index`, `play`, `pause`, `destroy`, `on`, `off`; events `init`, `change`, `play`, `pause`, `destroy`; a small module API.
- CSS custom properties for size, colours, fit, speed and arrows; every selector has at most two classes.
- Builds: `swishy.iife.js` (everything, 3.7 kB), `swishy.core.iife.js` (core, 2.6 kB), ES modules and split CSS (1 kB). Zero dependencies.
