# Swishy

Tiny, fast sliders from plain HTML: rows of images or cards with one class, and hero banners with separate slides for desktop and mobile. Zero dependencies.

**[Docs](https://swishyjs.github.io/swishy/docs.html)** · **[Demo](https://swishyjs.github.io/swishy/demo/)** · **[Playground](https://swishyjs.github.io/swishy/playground/)**

- **Small:** 6.9 kB of JavaScript with everything in, 2.8 kB for the core, 2.5 kB of CSS (minified and gzipped).
- **Plain HTML:** `class="swishy"` on any row of slides. Layout is CSS variables (right at first paint, responsive to the slider's own width), effects are one attribute.
- **Galleries:** thumbnails, previews of the next photos and a counter, linked in HTML only.
- **Fast:** native scrolling, the first slide needs no JavaScript, nothing shifts (CLS 0), lazy images, and nothing runs in a hidden tab or off screen.
- **Accessible:** carousel semantics for screen readers, keyboard support, a pause button for autoplay and reduced motion.
- **Safe:** no `eval`, no `innerHTML`, works under a strict Content Security Policy.

## Quick start

Two files and one class. No JavaScript of your own.

1. Download [`swishy.css`](https://github.com/swishyjs/swishy/releases/latest/download/swishy.css) and [`swishy.iife.js`](https://github.com/swishyjs/swishy/releases/latest/download/swishy.iife.js) from the [latest release](https://github.com/swishyjs/swishy/releases/latest) and put them on your site (npm is coming).
2. Add them to your page, once.
3. Add `class="swishy"` to any element. Each child is a slide.

```html
<link rel="stylesheet" href="swishy.css">
<script defer src="swishy.iife.js"></script>

<section class="swishy" aria-label="Photos">
  <div><img src="photo-1.jpg" width="800" height="600" alt="…"></div>
  <div><img data-src="photo-2.jpg" width="800" height="600" alt="…"></div>
  <div><img data-src="photo-3.jpg" width="800" height="600" alt="…"></div>
</section>
```

That is all: every `.swishy` element starts by itself. Try every option in the [Playground](https://swishyjs.github.io/swishy/playground/), where the HTML changes as you change them, ready to copy.

In a theme or plugin, paste the two files into your own CSS and JavaScript files, so Swishy adds no request of its own. Smaller files (only banners and fades, or your own arrow look) and ES modules are in the [docs](https://swishyjs.github.io/swishy/docs.html#get).

Layout is CSS variables, set on a class of your own in your stylesheet (or inline, for values a CMS picks per slider). It is right at first paint, with no JavaScript setup and no layout shift:

```css
.photos { --swishy-per-view: 4; --swishy-gap: 16px; }
```

That row shows 4 photos when it is wide and fewer when it is narrow, so a photo never gets narrower than 240px: 1 on a phone. It follows the slider's own width, not the screen's, with no media queries. Choose your own steps with `--swishy-from-1: 600px; --swishy-per-view-1: 2;` (up to 5), or the minimum with `--swishy-min-width`. [Why CSS and not JavaScript options](https://swishyjs.github.io/swishy/docs.html#layout).

Images of different aspect ratios leave no white gaps: in a row of image-only slides, the first image sets the height and the others fill it, cropped from the centre. Cap the height per screen size with `--swishy-max-height: 520px`, show whole images with `--swishy-fit: contain`, or turn it off with `data-swishy-height="natural"`. [Try it in the Playground](https://swishyjs.github.io/swishy/playground/) with Mixed aspect ratios.

Add `data-swishy-effect="focus"`, `"fade"`, `"up"` or an effect of your own, `data-swishy-autoplay="5000"` for autoplay, and `data-swishy-speed="250"` to choose how fast it moves (in ms). For photo galleries, see the [docs](https://swishyjs.github.io/swishy/docs.html#gallery). Hero banners with separate desktop and mobile slides, where the other set downloads nothing, are in the [docs](https://swishyjs.github.io/swishy/docs.html#markup).

## How it compares

The same banner with ten slider libraries: Swishy is the only one with 100 / 100 / 100 in Lighthouse on a phone and on a desktop, shows its banner first and causes no layout shift. See the [comparison](https://swishyjs.github.io/swishy/compare.html).

## Browser support

Safari and iOS 15.4+, Chrome and Edge 100+, Firefox 100+. Showing fewer slides on a narrow row needs Chrome 125, Safari 16 or Firefox 118; older browsers show the full per view. Safari and iOS 15.0 to 15.3 work with one difference, described in the docs.

## Development

```sh
nvm use && npm ci
npm run dev        # test fixtures with live rebuild on http://localhost:8000/tests/fixtures/
npm run site       # the site (docs, demo, playground) on http://localhost:8000/
npm run check      # lint, types, build with size budgets, unit tests
npm run test:browser
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
