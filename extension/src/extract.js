// extract.js - runs INSIDE the shop's tab via chrome.scripting.executeScript.
// Chrome serializes the function, so it must stay self-contained: no imports,
// no references to anything outside its own body. The per-site selectors are
// therefore passed in as an argument (sites/index.js extractSpecTable), not
// imported - which is also why every spec is plain data.

export function extractProductInfo(table) {
  const clean = (value) => (value ? String(value).replace(/\s+/g, ' ').trim() : '');
  const text = (el) => clean(el && el.textContent);
  // Prefer the live property (link.href is absolute, meta.content is resolved)
  // and fall back to the raw attribute.
  const attr = (el, name) => {
    if (!el) return '';
    const direct = el[name];
    if (typeof direct === 'string' && direct.trim()) return clean(direct);
    return clean(el.getAttribute ? el.getAttribute(name) : '');
  };
  const one = (sel) => text(document.querySelector(sel));
  // An entry is a selector, or an array of selectors whose texts are joined
  // with a space (ヨドバシ splits brand and name into two spans).
  const pick = (entries) => {
    for (const entry of entries || []) {
      const value = Array.isArray(entry) ? entry.map(one).filter(Boolean).join(' ') : one(entry);
      if (value) return value;
    }
    return '';
  };
  const pickAttr = (pairs) => {
    for (const pair of pairs || []) {
      const value = attr(document.querySelector(pair.sel), pair.attr);
      if (value) return value;
    }
    return '';
  };

  const host = String(location.hostname || '').toLowerCase();
  const entry = (table || []).find((e) =>
    (e.hostSuffixes || []).some((h) => host === h || host.endsWith(`.${h}`)),
  );
  const spec = (entry && entry.spec) || {};

  let price = pick(spec.priceSelectors);
  if (!price) {
    // Amazon: .a-offscreen holds whitespace only -> visible symbol + whole.
    // ヨドバシ: <span itemprop="price" content="926"> -> digits only.
    const whole = pick(spec.priceWholeSelectors) || pickAttr(spec.priceAttrSelectors);
    if (whole) price = `${pick(spec.priceSymbolSelectors) || spec.currency || '￥'}${whole}`;
  }

  return {
    url: location.href,
    pageTitle: document.title,
    title: pick(spec.titleSelectors),
    price,
    domCode: pickAttr(spec.codeAttrSelectors),
    canonicalUrl: pickAttr(spec.canonicalAttrSelectors),
  };
}
