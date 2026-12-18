// Demo page helper (not part of Swishy). It runs before Swishy starts, copies each demo's exact markup, CSS and
// JavaScript into an editable code box under it, and rebuilds that demo as you type. What you read is what runs.

const SLIDERS = '.swishy, [data-swishy]';

const make = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};

const dedent = (text) => {
  const lines = text.replace(/^\n+|\s+$/g, '').split('\n');
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(pad)).join('\n');
};

const grow = (box) => {
  box.rows = Math.min(28, Math.max(2, box.value.split('\n').length));
};

const area = (value, label) => {
  const box = make('textarea', {
    value,
    name: label === 'JavaScript' ? 'js' : 'html',
    spellcheck: false,
    className: 'code-box',
    ariaLabel: label,
  });
  box.setAttribute('autocapitalize', 'off');
  box.setAttribute('autocomplete', 'off');
  grow(box);
  return box;
};

/**
 * The edited HTML as nodes that are safe to put in the page. It is parsed in a separate, inert document (nothing
 * there runs or downloads), and scripts, inline event handlers and script URLs are removed before it joins the page.
 */
const clean = (body) => {
  for (const el of body.querySelectorAll('script, object, embed')) el.remove();
  for (const el of body.querySelectorAll('*'))
    for (const a of [...el.attributes])
      if (
        /^on/i.test(a.name) ||
        a.name === 'srcdoc' ||
        /^\s*(javascript:|vbscript:|data:text\/html)/i.test(a.value)
      )
        el.removeAttribute(a.name);
  return [...body.childNodes];
};

/** Destroys the demo's sliders, puts the edited code in, runs the edited JS, then starts Swishy on it again. */
function rebuild(demo) {
  clearTimeout(demo.timer);
  const { live, markup, code, msg } = demo;
  if (!window.Swishy) return;
  for (const el of live.querySelectorAll(SLIDERS)) Swishy.swishy(el).destroy();
  live.replaceChildren(...clean(new DOMParser().parseFromString(`<body>${markup.value}`, 'text/html').body));
  let error = '';
  const onError = (e) => {
    error = e.message;
  };
  window.addEventListener('error', onError);
  // A block, so the demo's `const` lines can run again without "already declared".
  if (code?.value.trim()) live.append(make('script', { textContent: `{\n${code.value}\n}` }));
  window.removeEventListener('error', onError);
  try {
    const t = performance.now();
    const n = Swishy.init(live).length;
    if (!error)
      msg.textContent = `Rebuilt: ${n} slider${n === 1 ? '' : 's'} started in ${(performance.now() - t).toFixed(1)} ms.`;
  } catch (e) {
    error ||= e.message;
  }
  if (error) msg.textContent = `Error: ${error}`;
  msg.classList.toggle('bad', !!error);
}

for (const live of document.querySelectorAll('.demo .live')) {
  // An inert copy: a clone of the live DOM would start downloading its images in some browsers (WebKit).
  const copy = document.createElement('template');
  copy.innerHTML = live.innerHTML;
  const scripts = [...copy.content.querySelectorAll('script')];
  for (const s of scripts) s.remove();
  const html = dedent(copy.innerHTML);
  const js = scripts.length ? dedent(scripts.map((s) => s.textContent).join('\n')) : '';

  const markup = area(html, 'HTML and CSS');
  const code = js ? area(js, 'JavaScript') : null;
  const msg = make('output', { className: 'msg' }, 'Edit the code: the slider above rebuilds as you type.');
  const reset = make('button', { type: 'button', className: 'act' }, 'Reset');
  const copyBtn = make('button', { type: 'button', className: 'act' }, 'Copy');
  const demo = { live, markup, code, msg, timer: 0 };

  const box = make(
    'details',
    { className: 'code' },
    make('summary', {}, 'Code'),
    make('div', { className: 'code-label' }, 'HTML and CSS'),
    markup,
    ...(code ? [make('div', { className: 'code-label' }, 'JavaScript'), code] : []),
    make('div', { className: 'code-bar' }, copyBtn, reset, msg),
  );
  live.after(box);

  const later = () => {
    clearTimeout(demo.timer);
    demo.timer = setTimeout(() => rebuild(demo), 300);
  };
  for (const ta of code ? [markup, code] : [markup]) {
    ta.addEventListener('input', () => {
      grow(ta);
      later();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        rebuild(demo);
      } else if (e.key === 'Tab' && !e.shiftKey && !e.altKey) {
        // Tab indents; Escape then Tab leaves the box (keyboard users are never trapped).
        if (ta.dataset.escaped) return;
        e.preventDefault();
        ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
        later();
      } else if (e.key === 'Escape') ta.dataset.escaped = '1';
    });
    ta.addEventListener('blur', () => delete ta.dataset.escaped);
  }
  reset.addEventListener('click', () => {
    markup.value = html;
    grow(markup);
    if (code) {
      code.value = js;
      grow(code);
    }
    rebuild(demo);
  });
  copyBtn.addEventListener('click', async () => {
    const all = markup.value + (code?.value.trim() ? `\n<script>\n${code.value}\n</script>` : '');
    try {
      await navigator.clipboard.writeText(all);
      msg.textContent = 'Copied.';
    } catch {
      msg.textContent = 'Select the code and copy it.';
    }
  });
}

// The API demo's buttons and event log belong to this page, not to the demo's code.
document.addEventListener('click', (e) => {
  const b = e.target.closest('.toolbar [data-do]');
  if (!b) return;
  const what = b.dataset.do;
  const el = document.getElementById(b.closest('.toolbar').dataset.for);
  if (what === 'init') return void Swishy.init(el?.parentElement);
  if (!el) return;
  const slider = Swishy.swishy(el);
  const result = what === 'goTo' ? slider.goTo(4) : slider[what]();
  if (what === 'index') note(`index() returned ${result}`);
});

const log = document.getElementById('log');
const note = (text) => {
  if (!log) return;
  if (!log.dataset.used) log.textContent = '';
  log.dataset.used = '1';
  log.prepend(make('div', {}, `${new Date().toLocaleTimeString()}  ${text}`));
  while (log.childElementCount > 40) log.lastElementChild.remove();
};
for (const type of ['init', 'change', 'play', 'pause', 'destroy']) {
  // Capture: Swishy's events don't bubble.
  document.addEventListener(
    `swishy:${type}`,
    (e) => {
      if (e.target.id !== 'api-row') return;
      const { index, prev } = e.detail ?? {};
      note(`swishy:${type}${index === undefined ? '' : `  index ${index}, was ${prev}`}`);
    },
    true,
  );
}
