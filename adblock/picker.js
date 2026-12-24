// "Hide something on this page": point, click, gone for good.
(() => {
  if (self.__adiosPick) return; self.__adiosPick = true;
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>.b{position:fixed;background:#c8451f33;outline:2px solid #c8451f;border-radius:3px}
    .t{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);font:14px system-ui;background:#26201a;color:#fffdf8;padding:10px 16px;border-radius:10px;white-space:nowrap}</style>
    <div class="b"></div><div class="t">Click what you want to hide. ↑ selects more, Esc cancels.</div>`;
  document.documentElement.append(host);
  const box = root.querySelector('.b'); let cur, up = 0, base;
  const draw = () => { cur = base; for (let i = 0; i < up && cur?.parentElement && cur.parentElement !== document.body; i++) cur = cur.parentElement;
    if (!cur) return; const r = cur.getBoundingClientRect(); Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' }); };
  const one = s => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  const stable = s => s && !/\d{4,}|^[a-z0-9]{10,}$/i.test(s);
  const selector = el => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n === document.body) { parts.unshift('body'); break; }
      let s = CSS.escape(n.localName);
      if (stable(n.id)) s = '#' + CSS.escape(n.id);
      else { const c = [...n.classList].filter(stable).slice(0, 2).map(k => '.' + CSS.escape(k)).join(''); s += c; }
      if (one([s, ...parts].join(' > '))) return [s, ...parts].join(' > ');
      if (!s.startsWith('#') && n.parentElement) s += `:nth-child(${[...n.parentElement.children].indexOf(n) + 1})`;
      parts.unshift(s);
      if (one(parts.join(' > '))) return parts.join(' > ');
    }
    return parts.join(' > ');
  };
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  const move = e => { const el = document.elementFromPoint(e.clientX, e.clientY); if (el && el !== base) { base = el; up = 0; } draw(); };
  const click = e => { if (!e.isTrusted) return; stop(e); if (cur && cur !== document.body && cur !== document.documentElement) {
      const s = selector(cur); chrome.runtime.sendMessage({ what: 'hideHere', selector: s });
      chrome.runtime.sendMessage({ what: 'insertCSS', css: `${s}{display:none!important}` }); } end(); };
  const key = e => { if (e.key === 'Escape') { stop(e); end(); } if (e.key === 'ArrowUp') { stop(e); up++; draw(); } if (e.key === 'ArrowDown') { stop(e); up = Math.max(0, up - 1); draw(); } };
  const ev = [['mousemove', move], ['click', click], ['mousedown', stop], ['mouseup', stop], ['pointerdown', stop], ['keydown', key]];
  const end = () => { ev.forEach(([n, f]) => removeEventListener(n, f, true)); host.remove(); self.__adiosPick = false; };
  ev.forEach(([n, f]) => addEventListener(n, f, true));
})();
