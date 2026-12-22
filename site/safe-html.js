// Site helper (not part of Swishy): turns the HTML typed in a Demo or Playground code box into DOM nodes without
// handing the text to the browser's HTML parser. Elements are built one by one, and only the tags and attributes
// the demos need are kept, so nothing typed can run: there are no scripts, no inline event handlers and no script
// links. Anything else is left out and reported, so the code box can say what was skipped.

{
  const TAGS = new Set(
    'a article aside b br button code dd details dialog div dl dt em figcaption figure footer form h2 h3 h4 header hr i iframe img input label li main nav ol output p picture section small source span strong style summary time u ul'.split(
      ' ',
    ),
  );
  const VOID = new Set(['br', 'hr', 'img', 'input', 'source']);
  const ATTRS = new Set(
    'alt checked class decoding fetchpriority for height hidden href id loading media method name open placeholder sizes src srcset style title type value width data-src data-srcset'.split(
      ' ',
    ),
  );
  const URLS = new Set(['href', 'src', 'srcset', 'data-src', 'data-srcset']);
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  const decode = (text) =>
    text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const code =
        e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    });
  const allowedName = (name) =>
    ATTRS.has(name) || /^aria-[a-z]+$/.test(name) || /^data-swishy(-[a-z]+)*$/.test(name);
  // Relative URLs, http(s) and data: images only (every candidate of a srcset).
  const allowedUrl = (value) =>
    value.split(',').every((part) => {
      const url = part.trim().split(/\s+/)[0] ?? '';
      return (
        !/^[a-z][a-z\d+.-]*:/i.test(url) || /^(https?:|data:image\/(png|gif|jpeg|webp|avif);)/i.test(url)
      );
    });

  /**
   * Builds `html` as nodes of `doc` (an inert document for HTML that only gets read or written back).
   * Returns the nodes in a fragment, and the tags and attributes that were left out.
   */
  window.safeHtml = (html, doc = document) => {
    const nodes = doc.createDocumentFragment();
    const skipped = new Set();
    const open = [nodes];
    const into = () => open[open.length - 1];
    const text = (from, to) => {
      if (to > from) into().append(doc.createTextNode(decode(html.slice(from, to))));
    };
    const tag =
      /<!--[\s\S]*?(?:-->|$)|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/gi;
    let done = 0;
    for (let m = tag.exec(html); m; m = tag.exec(html)) {
      text(done, m.index);
      done = tag.lastIndex;
      if (m[0].startsWith('<!--')) continue;
      const name = (m[1] ?? m[2]).toLowerCase();
      if (m[1]) {
        // A closing tag closes the nearest open element of that name; a stray one is ignored.
        for (let k = open.length - 1; k > 0; k--)
          if (open[k].localName === name) {
            open.length = k;
            break;
          }
        continue;
      }
      // Raw text elements: everything up to their closing tag is text, never markup.
      if (name === 'script' || name === 'style' || name === 'textarea' || name === 'title') {
        const end = html.toLowerCase().indexOf(`</${name}`, done);
        const stop = end < 0 ? html.length : end;
        if (name === 'style') {
          const style = doc.createElement('style');
          style.textContent = html.slice(done, stop);
          into().append(style);
        } else skipped.add(`<${name}>`);
        const close = html.indexOf('>', stop);
        tag.lastIndex = done = close < 0 ? html.length : close + 1;
        continue;
      }
      if (!TAGS.has(name)) {
        // An unknown element is left out; its content still shows.
        skipped.add(`<${name}>`);
        continue;
      }
      const el = doc.createElement(name);
      for (const a of m[3].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
        const key = a[1].toLowerCase();
        const value = decode(a[2] ?? a[3] ?? a[4] ?? '');
        const ok =
          allowedName(key) &&
          (!URLS.has(key) || allowedUrl(value)) &&
          (name !== 'iframe' || key !== 'src' || /^[\w-]+\.html$/.test(value));
        if (ok) el.setAttribute(key, value);
        else skipped.add(key);
      }
      into().append(el);
      if (!VOID.has(name) && !m[0].endsWith('/>')) open.push(el);
    }
    text(done, html.length);
    return { nodes, skipped: [...skipped] };
  };
}
