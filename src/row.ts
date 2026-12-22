import { controls } from './controls.js';
import { ahead, clamp, fill, MOVING, OFFSCREEN, wrap } from './logic.js';
import { type Engine, emit, load } from './set.js';
import type { Context, Module, Options } from './types.js';

const STATIC = 'swishy--static';
const DRAG = 'swishy--drag';
/** A slide counts as "in view" for the dots and arrows from this share of it visible. */
const SEEN = 0.6;
const ATTRS = ['role', 'aria-roledescription', 'aria-label'];

/** Runs `fn` once the browser has drawn what was just done: two frames. */
const drawn = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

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
  /** The slide of the last `change` event, and the one the row shows or is moving to (dots, `index()`, `move`). */
  let index = o.loop ? wrap(o.start, total) : clamp(o.start, total);
  let shown = index;
  /** The row's width when the loop's copies were last counted: a wider row (resize, rotation) shows more slides. */
  let wide = 0;
  let x0: number | undefined;
  let s0 = 0;
  let dragged = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where a move Swishy started is going, until the row stands still: the next click counts on from here. */
  let aim: Element | undefined;
  /** When that move started (ms). */
  let since = 0;
  /** The slide under way in the site's own time (`--swishy-speed`), and the scroll position where it ends. */
  let clock: Animation | undefined;
  let goal = 0;
  /** Slides in a page, counted when the row last stood still (in the middle of a move fewer are whole). */
  let page = 1;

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
  /** Ends a timed slide: snapping is on again. `finish`: the browser scrolls the rest, and a user's scroll wins. */
  const halt = (finish?: boolean) => {
    if (!clock) return;
    clock = undefined;
    root.style.scrollSnapType = '';
    if (finish) root.scrollTo({ left: goal });
  };
  /**
   * Slides to `el`: the browser's own smooth scroll, or with `--swishy-speed` in that time. CSS can't time a scroll,
   * so then the row is moved here every frame, with snapping off; an Animation without an element does the easing.
   */
  const slide = (el: Element) => {
    const css = getComputedStyle(root);
    const from = root.scrollLeft;
    const dx = rect(el).left - rect(root).left;
    halt();
    const duration = Number.parseFloat(css.transitionDuration) * 1000;
    if (Math.abs(dx) < 1 || !duration) return to(dx, !!css.getPropertyValue('--swishy-speed'));
    // Jump there and back before anything is drawn: only the browser knows the exact snap position.
    const put = (left: number) => root.scrollTo({ left, behavior: 'instant' });
    put(from + dx);
    goal = root.scrollLeft;
    root.style.scrollSnapType = 'none';
    const mine = new Animation(
      new KeyframeEffect(null, null, {
        duration,
        easing: css.transitionTimingFunction,
        fill: 'both',
      }),
    );
    clock = mine;
    mine.play();
    let last = from;
    put(from);
    const frame = () => {
      if (clock !== mine) return;
      // Not where it was left: the user scrolls the row (a finger, a trackpad).
      if (Math.abs(root.scrollLeft - last) > 1) return halt(true);
      put(from + (goal - from) * (mine.effect?.getComputedTiming().progress ?? 0));
      last = root.scrollLeft;
      if (mine.playState !== 'finished') return requestAnimationFrame(frame);
      halt();
      settle();
    };
    frame();
  };
  /**
   * Scrolls so `el` starts the view; scroll-snap puts it on its exact snap position (start, centre, peek). `aim`
   * holds until the row stands still; if it never scrolls (already there, or an end it can't pass), 150 ms.
   * `via`: first jumps there, and slides on to `el` once the browser has drawn the jump (two frames): Firefox drops
   * a slide that starts sooner, and Chrome lands a jump that cuts off a slide a little beside its place.
   */
  const show = (el: Element, via?: Element) => {
    aim = el;
    since = performance.now();
    clearTimeout(timer);
    timer = setTimeout(settle, 150);
    mark(real(el));
    if (!via) return slide(el);
    halt();
    to(rect(via).left - rect(root).left, true);
    drawn(() => aim === el && slide(el));
  };
  /** The slide shown changed, or a move to it starts: the dot and the `move` event follow at once, not at the end. */
  const mark = (i: number) => {
    if (i === shown) return;
    shown = i;
    sync?.(i);
    ends();
    emit(root, 'move', { set: root, index: i, total });
  };
  /** `--swishy-step`: slides per Next or Prev. 0 (one page) for anything that isn't a whole number from 1. */
  const steps = () => {
    const n = +getComputedStyle(root).getPropertyValue('--swishy-step');
    return n > 0 && n % 1 === 0 ? n : 0;
  };

  const region = !root.hasAttribute('role');
  if (region) root.setAttribute('role', 'region');
  if (total > 1) {
    root.setAttribute(ATTRS[1] as string, 'carousel');
    for (const [i, slide] of slides.entries())
      for (const [k, v] of ['group', 'slide', fill(o.labelSlide, i + 1, total)].entries())
        slide.setAttribute(ATTRS[k] as string, v);
  }

  /**
   * A copy of slide i: hidden from screen readers and the keyboard. No ids (they must stay unique) and no names, or
   * a form around the slider would send its fields twice and a copied radio button would uncheck the real one.
   */
  const copy = (i: number): HTMLElement => {
    const c = slides[i]?.cloneNode(true) as HTMLElement;
    for (const el of [c, ...c.querySelectorAll('[id],[name]')])
      for (const name of ['id', 'name']) el.removeAttribute(name);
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
    if (end || aim || clock || before.length >= after.length) return;
    const k = total - after.length;
    const x = rect(first).left;
    const more = slides.slice(k, total - before.length).map((_, i) => copy(k + i));
    (before[0] ?? first).before(...more);
    before = [...more, ...before];
    // Chrome keeps the snapped card in place by itself (then this is 0); other browsers need the move.
    to(rect(first).left - x, true);
  };

  /**
   * One page (the whole slides in view) forward or back, or `--swishy-step` slides. A click during a move is never
   * ignored: it counts on from where that move is going, and the row carries on from where it is. When the row is
   * over a page behind the clicks, or the next page is past the loop's copies, it first catches up at once (in
   * the clicks' direction, to a slide that looks the same), so it never runs long after the last click.
   */
  const step = (back: boolean) => {
    ensure();
    const v = view();
    if (!aim) page = v.length || 1;
    const by = steps() || page;
    const list = all();
    const l = rect(root).left;
    const off = (el?: Element) => Math.abs(rect(el as Element).left - l);
    // From where the move under way is going, or the first whole slide in view, or (mid-swipe) the nearest one.
    let at = list.indexOf((aim ?? v[0]) as HTMLElement);
    if (at < 0) at = list.reduce((a, el, i) => (off(el) < off(list[a]) ? i : a), 0);
    let via: Element | undefined;
    if (aim) {
      const p = at - before.length;
      const twin = before.length && (back ? p < 0 : p >= total) ? at + (back ? total : -total) : at;
      if (twin !== at || off(list[at]) > root.clientWidth * 1.5) via = list[twin];
      at = twin;
    }
    const p = at + (back ? -by : by);
    // From the last slides, the next page can reach past the copies made so far: make the ones it shows.
    if (after.length && !back) grow(p + page - before.length - total);
    // Without loop it stops at the ends.
    show(all()[clamp(p, all().length)] as Element, via);
  };

  /**
   * Goes to slide i. From over a page and a half away it jumps next to it and slides in, so the slides between never
   * load. `instant`: only the jump.
   */
  const goTo = (i: number, instant?: boolean) => {
    ensure();
    if (!aim) page = view().length || 1;
    const p = before.length + (o.loop ? wrap(i, total) : clamp(i, total));
    const list = all();
    const el = list[p] as Element;
    const dx = rect(el).left - rect(root).left;
    const far = Math.abs(dx) > root.clientWidth * 1.5;
    show(el, instant ? el : far ? list[p - Math.sign(dx)] : undefined);
  };

  // The same arrows and dots as banners. The nav is the row's first child, a sticky overlay of the visible part
  // (base.css), so it adds no width and moves no card.
  const [nav, sync] = controls(root, total, o, goTo, step, signal) ?? [];
  const [prev, next] = nav ? [...nav.querySelectorAll<HTMLButtonElement>('.swishy__arrow')] : [];
  sync?.(index);

  // Live, while scrolling: the current dot, and without loop the arrow at each end; "everything fits" hides the
  // controls (no copies are made then).
  const ends = () => {
    if (!prev || !next || o.loop) return;
    prev.disabled = seen(first);
    next.disabled = seen(slides[total - 1] as HTMLElement);
  };
  const rows = new IntersectionObserver(
    (entries) => {
      for (const e of entries) ratio.set(e.target, e.intersectionRatio);
      const current = all().find(seen);
      root.classList.toggle(STATIC, !after.length && seen(first) && seen(slides[total - 1] as HTMLElement));
      if (current && !aim) mark(real(current));
      ends();
    },
    { root, threshold: [0, SEEN] },
  );
  for (const slide of slides) rows.observe(slide);

  // Lazy images: a slide loads when it is on screen (the row clips the rest), and the `preload` slides after it
  // load at low priority once the page's load event has passed. Each slide is observed until it has loaded.
  let ready = document.readyState === 'complete';
  const later = new Set<number>();
  const flush = () => {
    if (!ready) return;
    for (const i of later) load(slides[i], true);
    later.clear();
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
        // A slide that only touches the row's edge (no gap) counts as intersecting: it isn't on screen yet.
        if (e.intersectionRatio < 0.01) continue;
        const i = real(e.target);
        load(e.target as HTMLElement);
        near.unobserve(e.target);
        for (const j of ahead(i, total, o.preload, o.loop)) later.add(j);
      }
      flush();
    },
    { rootMargin: '200px 0px', threshold: [0, 0.01] },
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
    const t = aim;
    drawn(() => {
      if (!signal.aborted && !clock && x0 === undefined && aim === t && Math.abs(root.scrollLeft - x) < 1)
        still();
    });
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
    aim = undefined;
    mark(index);
  };
  // An end this soon after a move starts belongs to the jump before it (a catch-up, the copies being made); if the
  // move really is over, the timer below sees it.
  if ('onscrollend' in root) on('scrollend', (e) => e.timeStamp - since > 150 && settle());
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

  // The user's own scroll takes over a move: the next click counts from what shows then.
  on('wheel', () => {
    aim = undefined;
  });

  if (total > 1) {
    // ← / → while focus is inside the row, but not while typing in a form field in a slide.
    on<KeyboardEvent>(
      'keydown',
      (e) => {
        if ((e.target as Element).matches(':read-write,select,input') || !/^Arrow(Left|Right)$/.test(e.key))
          return;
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
      if (!dragged) {
        root.setPointerCapture(e.pointerId);
        root.classList.add(DRAG);
        halt();
      }
      dragged = true;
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
      // (With peek and no loop, the first card itself starts right of the edge: nothing before it.)
      if (k && (dx > 40 || (dx >= -40 && -(at[k - 1] ?? 0) < (at[k] ?? 0)))) k--;
      show(list[k] as Element);
    };
    on<PointerEvent>('pointerdown', (e) => {
      ensure();
      dragged = false;
      if ((e.target as Element).closest('.swishy__nav,input,select,textarea,[contenteditable]')) return;
      aim = undefined;
      if (!o.swipe || e.pointerType !== 'mouse' || e.button) return;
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
    index: () => shown,
    goTo: () => (o.loop || root.scrollLeft + root.clientWidth < root.scrollWidth - 1 ? step(false) : goTo(0)),
    show: goTo,
    load,
    leave() {},
  };
  if (o.speed >= 0) root.style.setProperty('--swishy-speed', `${o.speed}ms`);
  // `start`: already there at first paint (one layout read, only then).
  if (index) {
    goTo(index, true);
    index = real(view()[0] ?? first);
  }
  for (const m of modules) if (!m.row) m(ctx);
  near.observe(root);
  emit(root, 'init', { set: root, total });

  return {
    goTo,
    step,
    index: () => shown,
    pause: (reason, on) => ctx.pause?.(reason, on),
    stop() {
      ac.abort();
      halt();
      if (o.speed >= 0) root.style.removeProperty('--swishy-speed');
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
