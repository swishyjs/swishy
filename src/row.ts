import { controls } from './controls.js';
import { ahead, clamp, fill, MOVING, OFFSCREEN, wrap } from './logic.js';
import { type Engine, emit, load } from './set.js';
import type { Context, Module, Options } from './types.js';

const STATIC = 'swishy--static';
const DRAG = 'swishy--drag';
/** A slide counts as "in view" for the dots and arrows from this share of it visible. */
const SEEN = 0.6;
const ATTRS = ['role', 'aria-roledescription', 'aria-label'];

const rect = (el: Element): DOMRect => el.getBoundingClientRect();

/**
 * Starts a card row: `class="swishy"` without `data-swishy`. Every direct child is a slide (any HTML; not
 * `script`, `style` or `template`). CSS lays the row out and the browser's own scroll with scroll-snap moves it,
 * so the layout is final at first paint and touch swipe is native.
 *
 * Two rules keep it fast and correct. Nothing reads layout at start-up. Actions (a click, a key, a drag, the end
 * of a scroll) measure the row when they happen, never from observer data that may not have arrived yet; the
 * observers only drive what is drawn live: dots, disabled arrows, "everything fits", lazy images.
 *
 * The loop: on the first interaction, one page of copies goes before the first slide and after
 * the last. When a scroll ends on copies, the row jumps by exactly one set's width to the real slides, which look
 * the same, so the jump is invisible and there is never a "rewind" across the row.
 *
 * The other modules run with `set` = `root`. Autoplay moves like the next arrow; without loop, after the last
 * page it scrolls back to the first (a visible rewind), while the arrows stop at the ends.
 */
const start = (root: HTMLElement, o: Options, modules: Module[]): Engine => {
  const slides = [...root.children].filter((el): el is HTMLElement => !el.matches('script,style,template'));
  const total = slides.length;
  const first = slides[0] as HTMLElement;
  const ac = new AbortController();
  const { signal } = ac;
  const on = <E extends Event>(
    type: string,
    fn: (e: E) => void,
    capture = false,
    target: EventTarget = root,
  ) => target.addEventListener(type, fn as EventListener, { signal, capture, passive: !capture });
  const ratio = new Map<Element, number>();
  const source = new Map<Element, number>();
  let before: HTMLElement[] = [];
  const after: HTMLElement[] = [];
  let index = 0;
  /** The row's width when the loop's copies were last counted: a wider row (resize, rotation) shows more slides. */
  let wide = 0;
  let x0: number | undefined;
  let s0 = 0;
  let dragged = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** A move Swishy started is under way: until the row stands still, Next, Prev and autoplay do nothing. */
  let busy = false;

  const all = () => [...before, ...slides, ...after];
  const real = (el: Element) => source.get(el) ?? slides.indexOf(el as HTMLElement);
  const seen = (el: Element) => (ratio.get(el) ?? 0) >= SEEN;
  /** Slides and copies in view now, measured: whole ones, or with `part` any visible bit. */
  const view = (part?: boolean) => {
    const r = rect(root);
    return all().filter((el) => {
      const b = rect(el);
      return part ? b.right > r.left && b.left < r.right : b.left > r.left - 2 && b.right < r.right + 2;
    });
  };
  /**
   * Scrolls by dx (smooth unless `instant`, and `auto` follows the CSS, so reduced motion is respected). Always an
   * absolute scrollTo: with mandatory snapping a scrollBy is directional, and even a 0.1 px nudge would snap to
   * the next card. Under 1 px nothing scrolls, so it settles at once.
   */
  const to = (dx: number, instant?: boolean): void =>
    Math.abs(dx) < 1
      ? settle()
      : root.scrollTo({ left: root.scrollLeft + dx, behavior: instant ? 'instant' : 'auto' });
  /**
   * Scrolls so `el` starts the view; scroll-snap puts it on its exact snap position (start, centre, peek). The row
   * is busy until it stands still; if it never scrolls (already there, or an end it can't pass), it is free again
   * after 150 ms.
   */
  const show = (el?: Element) => {
    if (!el) return;
    busy = true;
    clearTimeout(timer);
    timer = setTimeout(settle, 150);
    to(rect(el).left - rect(root).left);
  };
  /** `--swishy-step`: slides per Next or Prev (0: one page). */
  const steps = () => +getComputedStyle(root).getPropertyValue('--swishy-step');

  const region = !root.hasAttribute('role');
  if (region) root.setAttribute('role', 'region');
  if (total > 1) {
    root.setAttribute(ATTRS[1] as string, 'carousel');
    for (const [i, slide] of slides.entries())
      for (const [k, v] of ['group', 'slide', fill(o.labelSlide, i + 1, total)].entries())
        slide.setAttribute(ATTRS[k] as string, v);
  }

  /** A copy of slide i: hidden from screen readers and the keyboard, no ids (they must stay unique). */
  const copy = (i: number): HTMLElement => {
    const c = slides[i]?.cloneNode(true) as HTMLElement;
    for (const el of [c, ...c.querySelectorAll('[id]')]) el.removeAttribute('id');
    c.setAttribute('aria-hidden', 'true');
    c.inert = true;
    c.classList.add('swishy__copy');
    source.set(c, i);
    // A copy loads its images only when it shows (the row clips the rest), like a real slide.
    near.observe(c);
    rows.observe(c);
    return c;
  };

  /**
   * Makes the loop's copies on the first interaction: one page at each end (the slides partly in view, or
   * `--swishy-step` if more), so 1 a side on a row of one slide, and more once the row has grown (per view follows its width). Inserting before the first slide shifts the row, so
   * the scroll moves by the same amount at once: what is under the pointer stays there. `end` (during a scroll)
   * adds only the copies after the last slide.
   */
  /** Copies after the last slide, up to `k` of them (one set at most; none when `k` is 0 or less). */
  const grow = (k: number) => {
    const more = slides.slice(after.length, Math.max(k, 0)).map((_, i) => copy(after.length + i));
    root.append(...more);
    after.push(...more);
  };

  const ensure = (end?: boolean) => {
    if (!o.loop || total < 2 || (!after.length && root.scrollWidth <= root.clientWidth + 1)) return;
    const w = root.clientWidth;
    if (w > wide) {
      wide = w;
      grow(Math.max(view(true).length, steps()));
    }
    // Never while a move is under way: inserting before the first slide needs an instant scroll, which would stop it.
    if (end || busy || before.length >= after.length) return;
    const k = total - after.length;
    const x = rect(first).left;
    const more = slides.slice(k, total - before.length).map((_, i) => copy(k + i));
    (before[0] ?? first).before(...more);
    before = [...more, ...before];
    // Chrome keeps the snapped card in place by itself (then this is 0); other browsers need the move.
    to(rect(first).left - x, true);
  };

  /** Goes to position `p` in all() (copies included); scrolling stops at the ends by itself. */
  const go = (p: number) => {
    const list = all();
    show(list[clamp(p, list.length)]);
  };

  /**
   * One page (the whole slides in view) forward or back, or `--swishy-step` slides. Ignored while a move is under
   * way, like Slick: fast clicks never queue up, aim from a slide the row is passing, or go back.
   */
  const step = (back: boolean) => {
    if (busy) return;
    ensure();
    const v = view();
    const by = steps() || v.length || 1;
    const list = all();
    const l = rect(root).left;
    // From the first whole slide in view, or (mid-swipe, none whole) the one nearest the row's start.
    const at = v[0]
      ? list.indexOf(v[0])
      : list.reduce(
          (a, el, i) => (Math.abs(rect(el).left - l) < Math.abs(rect(list[a] as Element).left - l) ? i : a),
          0,
        );
    const p = at + (back ? -by : by);
    // From the last slides, the next page can reach past the copies made so far: make the ones it shows.
    if (after.length && !back) grow(p + v.length - before.length - total);
    go(p);
  };

  const goTo = (i: number) => {
    ensure();
    go(before.length + (o.loop ? wrap(i, total) : clamp(i, total)));
  };

  // The same arrows and dots as banners. The nav is the row's first child, a sticky overlay of the visible part
  // (base.css), so it adds no width and moves no card.
  const [nav, sync] = controls(root, total, o, goTo, step, signal) ?? [];
  const [prev, next] = nav ? [...nav.querySelectorAll<HTMLButtonElement>('.swishy__arrow')] : [];
  sync?.(0);

  // Live, while scrolling: the current dot, and without loop the arrow at each end; "everything fits" hides the
  // controls (no copies are made then).
  const rows = new IntersectionObserver(
    (entries) => {
      for (const e of entries) ratio.set(e.target, e.intersectionRatio);
      const a = seen(first);
      const b = seen(slides[total - 1] as HTMLElement);
      const current = all().find(seen);
      root.classList.toggle(STATIC, !after.length && a && b);
      if (current) sync?.(real(current));
      if (prev && next && !o.loop) {
        prev.disabled = a;
        next.disabled = b;
      }
    },
    { root, threshold: [0, SEEN] },
  );
  for (const slide of slides) rows.observe(slide);

  // Lazy images: a slide loads when it is on screen (the row clips the rest), and the `preload` slides after it
  // load at low priority once the page's load event has passed. Each slide is observed until it has loaded.
  let ready = document.readyState === 'complete';
  const later = new Set<number>();
  const flush = () => {
    if (ready) for (const i of later) load(slides[i], true);
    if (ready) later.clear();
  };
  const near = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.target === root) {
          ctx.pause?.(OFFSCREEN, !e.isIntersecting);
          // Room left of the first slide (peek, centre): make the loop's copies now, while the row comes near the
          // screen, so the previous slide already shows there. Style reads only until then.
          const cs = getComputedStyle(root);
          if (
            e.isIntersecting &&
            (Number.parseFloat(cs.paddingInlineStart) ||
              /center/.test(getComputedStyle(first).scrollSnapAlign))
          )
            ensure();
          continue;
        }
        if (!e.isIntersecting) continue;
        const i = real(e.target);
        load(e.target as HTMLElement);
        near.unobserve(e.target);
        for (const j of ahead(i, total, o.preload, o.loop)) later.add(j);
      }
      flush();
    },
    { rootMargin: '200px 0px' },
  );
  for (const slide of slides) near.observe(slide);
  if (!ready)
    on(
      'load',
      () => {
        ready = true;
        flush();
      },
      false,
      window,
    );

  // When a scroll ends: on copies, jump one set's width to the same slides for real; then the index and one
  // `change` event. Never during a mouse drag. Only once the row has stood still for two frames: on a slow device
  // the end event of an earlier instant jump (making the copies) can arrive while a smooth scroll is under way.
  const settle = (): void => {
    const x = root.scrollLeft;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!signal.aborted && x0 === undefined && Math.abs(root.scrollLeft - x) < 1) still();
      }),
    );
  };
  const still = (): void => {
    if (after.length) {
      const d = rect(root).left - rect(first).left;
      const p = rect(after[0] as HTMLElement).left - rect(first).left;
      const half = first.offsetWidth / 2;
      if (d < -half || d > p - half) {
        to(d < 0 ? p : -p, true);
        return;
      }
    }
    const now = view()[0];
    const was = index;
    index = now ? real(now) : index;
    if (index !== was) emit(root, 'change', { set: root, index, prev: was, total });
    ctx.pause?.(MOVING, false);
    busy = false;
  };
  if ('onscrollend' in root) on('scrollend', settle);
  // Also 150 ms without a scroll event: older Safari has no scrollend, and an end event that comes before the last
  // scroll event must not leave autoplay paused.
  on('scroll', () => {
    // Trackpad and wheel scrolling make the copies too, only after the last slide (adding before would move the
    // row in the middle of a scroll).
    ensure(true);
    ctx.pause?.(MOVING, true);
    clearTimeout(timer);
    timer = setTimeout(settle, 150);
  });

  if (total > 1) {
    // ← / → while focus is inside the row, but not while typing in a form field in a slide.
    on<KeyboardEvent>(
      'keydown',
      (e) => {
        if ((e.target as Element).matches(':read-write,select') || !/^Arrow(Left|Right)$/.test(e.key)) return;
        e.preventDefault();
        step(e.key === 'ArrowLeft');
      },
      true,
    );

    // Touch and pens swipe natively. A mouse drags: the row follows the pointer with snapping off, and on release
    // it moves to the next slide in the drag's direction (past 40 px) or back. The click that ends a drag never
    // follows a link.
    const move = (e: PointerEvent) => {
      const dx = e.clientX - (x0 ?? 0);
      if (!dragged && Math.abs(dx) < 6) return;
      if (!dragged) root.setPointerCapture(e.pointerId);
      dragged = true;
      root.classList.add(DRAG);
      root.scrollLeft = s0 - dx;
    };
    const end = (e: PointerEvent) => {
      if (x0 === undefined) return;
      const dx = e.clientX - x0;
      x0 = undefined;
      root.removeEventListener('pointermove', move as EventListener);
      root.classList.remove(DRAG);
      // A press without a drag may have come during a move: check whether the row stands still now.
      if (!dragged) return settle();
      // k: the first card that starts right of the row's edge; k - 1 is the one across the edge. Past 40 px the
      // drag's direction picks one, under 40 px the nearest wins. (Safari snaps a scrollBy to the nearest card, not
      // in its direction, so the target is chosen here.)
      const l = rect(root).left;
      const list = all();
      const at = list.map((el) => rect(el).left - l);
      let k = at.findIndex((x) => x > 2);
      if (k < 0) k = list.length - 1;
      show(list[dx < -40 ? k : dx > 40 || -(at[k - 1] ?? 0) < (at[k] ?? 0) ? k - 1 : k]);
    };
    on<PointerEvent>('pointerdown', (e) => {
      ensure();
      dragged = false;
      if (!o.swipe || e.pointerType !== 'mouse' || e.button || (e.target as Element).closest('.swishy__nav'))
        return;
      x0 = e.clientX;
      s0 = root.scrollLeft;
      root.addEventListener('pointermove', move as EventListener, { signal });
    });
    on('pointerup', end);
    on('pointercancel', end);
    on<MouseEvent>(
      'click',
      (e) => {
        if (!dragged) return;
        dragged = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
    on('dragstart', (e) => e.preventDefault(), true);
  }

  // Autoplay (and any other module) sees the row as one set. Its timer moves one page on; without loop, at the
  // end it goes back to the first slide. The row's viewport observer clears its "off screen" pause.
  const ctx: Context = {
    root,
    set: root,
    slides,
    options: o,
    signal,
    index: () => index,
    goTo: () => (o.loop || root.scrollLeft + root.clientWidth < root.scrollWidth - 1 ? step(false) : goTo(0)),
    load,
    leave() {},
  };
  for (const m of modules) if (!m.row) m(ctx);
  near.observe(root);
  emit(root, 'init', { set: root, total });

  return {
    goTo,
    step,
    index: () => index,
    pause: (reason, on) => ctx.pause?.(reason, on),
    stop() {
      ac.abort();
      clearTimeout(timer);
      rows.disconnect();
      near.disconnect();
      nav?.remove();
      for (const c of [...before, ...after]) c.remove();
      for (const slide of slides) for (const name of ATTRS) slide.removeAttribute(name);
      // The root keeps the site's own aria-label (and role, if it had one).
      root.removeAttribute(ATTRS[1] as string);
      if (region) root.removeAttribute('role');
      root.classList.remove(STATIC, DRAG);
      emit(root, 'destroy', { set: root });
    },
  };
};

/** Optional module `swishy/row`: card rows (`class="swishy"`, any HTML inside). Registered with `use(row)`. */
export const row: Module = Object.assign(() => {}, { row: start });
