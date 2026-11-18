# Swishy

A tiny hero slider with separate slides for desktop and mobile. The set that doesn't match the screen downloads nothing.

**[Docs](https://swishyjs.github.io/swishy/docs.html)** · **[Compared with other sliders](https://swishyjs.github.io/swishy/compare.html)** · **[Examples](https://swishyjs.github.io/swishy/examples/)** · **[Demo](https://swishyjs.github.io/swishy/demo/)**

- **Small:** 2.6 kB of JavaScript for the core, 3.7 kB with swipe and autoplay, 1 kB of CSS (minified and gzipped).
- **Zero dependencies:** plain JavaScript and CSS, written from scratch.
- **Fast:** banner 1 is plain HTML and needs no JavaScript, nothing shifts (CLS 0), a slide change reads no layout, and nothing keeps running in a hidden tab or off screen.
- **Accessible:** carousel semantics for screen readers, a pause button for autoplay, keyboard support and reduced motion.
- **Safe:** no `eval`, no `innerHTML`, works under a strict Content Security Policy.

## Measured against nine popular sliders

The same hero (3 banners, arrows, dots, autoplay, swipe) loaded like a phone on slow 4G with a 4× slower CPU, median of 9 runs. Lower is better.

| Library | JS + CSS (gzip) | Downloaded | LCP | CLS | JavaScript time | Last release |
|---|---|---|---|---|---|---|
| **Swishy** | 4,709 B | 18.2 kB | 408 ms | 0.000 | 5.3 ms | 2026-11-18 |
| Blaze Slider 1.9.3 * | 3,152 B | 22.6 kB | 404 ms | 0.010 | 5.4 ms | 2023-04-23 |
| Keen Slider 6.8.6 | 6,671 B | 26.2 kB | 424 ms | 0.326 | 13 ms | 2023-07-05 |
| Embla Carousel 8.6.0 | 8,615 B | 28.1 kB | 412 ms | 0.000 | 15.9 ms | 2025-04-04 |
| Glide 3.7.1 | 8,867 B | 28.3 kB | 412 ms | 0.000 | 12.1 ms | 2024-11-22 |
| Flickity 3.0.0 | 12,647 B | 31.9 kB | 416 ms | 0.422 | 16.8 ms | 2022-03-05 |
| Splide 4.1.4 | 15,141 B | 34.3 kB | 476 ms | 1.256 | 19.4 ms | 2022-11-09 |
| Swiper 14.4.0 | 28,371 B | 47.3 kB | 420 ms | 0.000 | 44.9 ms | 2026-10-30 |
| Owl Carousel 2.3.4 | 42,501 B | 61.1 kB | 644 ms | 0.651 | 66.9 ms | 2018-04-20 |
| Slick 2.0.0 | 41,324 B | 63.5 kB | 412 ms | 0.382 | 63.2 ms | 2026-09-13 |

\* Blaze Slider ships less code because it leaves out what Swishy includes: its CSS only lays out the track (no styles for arrows or dots), and it has no pause button, no lazy loading, no keyboard support, no reduced-motion handling and no carousel roles for screen readers. Slick and Owl Carousel include jQuery, which they need. The method, desktop results and raw data are on the [comparison page](https://swishyjs.github.io/swishy/compare.html).

## Quick start

Download `swishy.iife.js` and `swishy.css` from the [latest release](https://github.com/swishyjs/swishy/releases) and serve them from your own site.

```html
<link rel="stylesheet" href="swishy.css">
<script defer src="swishy.iife.js"></script>

<section class="swishy" data-swishy data-swishy-autoplay="5000" aria-label="Offers">
  <div class="swishy__set swishy__set--desktop">
    <div class="swishy__slide">
      <picture>
        <source media="(max-width: 767.98px)" srcset="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
        <img src="desktop-1.avif" width="1920" height="800" fetchpriority="high" alt="…">
      </picture>
    </div>
    <div class="swishy__slide"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-src="desktop-2.avif" width="1920" height="800" alt="…"></div>
  </div>
  <div class="swishy__set swishy__set--mobile">
    <div class="swishy__slide">
      <picture>
        <source media="(min-width: 768px)" srcset="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
        <img src="mobile-1.avif" width="800" height="1000" fetchpriority="high" alt="…">
      </picture>
    </div>
  </div>
</section>
```

Banner 1 sits in a `<picture>` whose first source is a tiny data URI for the other screen size, so it downloads only where it shows. Later banners use `data-src`, and Swishy loads them when they're needed. The [docs](https://swishyjs.github.io/swishy/docs.html) cover every option, method and event, the optional modules, styling and the performance checklist.

## Browser support

Safari and iOS 15.4+, Chrome and Edge 100+, Firefox 100+. Safari and iOS 15.0 to 15.3 work with one difference, described in the docs.

## Development

```sh
nvm use && npm ci
npm run dev        # demo with live rebuild on http://localhost:8000/demo/
npm run site       # the docs site on http://localhost:8000/
npm run check      # lint, types, build with size budgets, unit tests
npm run test:browser
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
