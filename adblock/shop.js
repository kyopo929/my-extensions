// A small "Save to Tally Wishlist" button on product pages.
(() => {
  if (self.__adiosShop) return; self.__adiosShop = true;
  let host, forUrl = '';
  const isType = t => [t].flat().some(x => /^(https?:\/\/schema\.org\/)?(Product|ProductGroup|IndividualProduct)$/i.test(x || ''));
  const ld = () => {
    const out = [];
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try {
      const j = JSON.parse(s.textContent); for (const n of [j, j['@graph'], j.mainEntity].flat(2)) if (n && isType(n['@type'])) out.push(n);
    } catch {}
    return out;
  };
  const meta = p => document.querySelector(`meta[property="${p}"],meta[name="${p}"]`)?.content?.trim() || '';
  const product = () => {
    const amazon = /(^|\.)amazon\.[a-z.]+$/.test(location.hostname);
    if (amazon) { const t = document.querySelector('#productTitle')?.textContent.trim(); return t && /\/(dp|gp\/product|gp\/aw\/d)\//.test(location.pathname) ? { name: t, img: document.querySelector('#landingImage')?.src || '' } : null; }
    const list = ld();                                            // several products = a category page
    if (list.length === 1) return { name: list[0].name || meta('og:title'), img: meta('og:image') };
    if (/^(og:)?product/.test(meta('og:type')) || (!list.length && (meta('product:price:amount') || meta('og:price:amount')))) return { name: meta('og:title') || document.title, img: meta('og:image') };
    return null;
  };
  const show = p => {
    host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;left:16px;bottom:16px;z-index:2147483000';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>.c{display:flex;background:#26201a;border-radius:10px;box-shadow:0 4px 16px #0004;overflow:hidden}
      button{font:600 13px system-ui,sans-serif;border:0;background:none;color:#fffdf8;padding:10px 13px;cursor:pointer}button:hover{background:#40362c}
      .x{padding:10px 11px;color:#cdbfae;border-left:1px solid #4a3f34}button:focus-visible{outline:2px solid #e2653f;outline-offset:-2px}</style>
      <div class="c"><button class="s">Save to Tally Wishlist</button><button class="x" aria-label="Hide this button">✕</button></div>`;
    const b = root.querySelector('.s');
    b.onclick = async e => {
      if (!e.isTrusted) return; b.disabled = true; b.textContent = 'Saving…';
      const r = await chrome.runtime.sendMessage({ what: 'wishSave', ...p }).catch(() => null);
      b.textContent = r?.ok || r?.error || 'Couldn’t save it';
      if (r?.ok) setTimeout(() => host.remove(), 3000);
      else { b.disabled = false; if (r?.signIn) chrome.runtime.sendMessage({ what: 'openTally' }); }
    };
    root.querySelector('.x').onclick = () => host.remove();
    document.documentElement.append(host);
  };
  const check = () => { if (location.href === forUrl || document.hidden) return; const p = product(); if (!p) { if (forUrl) { host?.remove(); forUrl = ''; } return; } forUrl = location.href; host?.remove(); show(p); };
  setTimeout(check, 700); setInterval(check, 3000);
})();
