// Notices "please turn off your ad blocker" walls and offers to allow ads on that site.
(() => {
  if (self.__adiosWall) return; self.__adiosWall = true;
  const NAME = /ad[\s-]?block|ad[\s-]?blocker|adblock|blocking ads|bloqueador de (anuncios|publicidad)|bloqueur de pub|werbeblocker|광고\s?차단/i;
  const ASK = /disabl|turn(ed|ing)? (it |them |your ad ?blocker )?off|switch(ed)? off|whitelist|allow(list)?|paus|deactivat|remove|detected|support us|desactiv|désactiv|deaktivier|ausschalt|해제|꺼|허용|중지|비활성/i;
  let bar;
  const visible = el => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && +c.opacity > .1; };
  // A wall is either an overlay sitting on top of the page, or almost the only thing on it.
  // An article that merely mentions ad blockers is neither.
  const isWall = el => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const c = getComputedStyle(n);
      if (c.position === 'fixed' || n.matches('dialog[open],[role=dialog],[aria-modal=true]') || (c.position === 'absolute' && +c.zIndex > 99)) {
        const r = n.getBoundingClientRect();
        if (r.width * r.height > innerWidth * innerHeight * .08) return (n.innerText || '').length < 2500;
      }
    }
    return (document.body.innerText || '').trim().length < 900;
  };
  const find = () => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n, i = 0; (n = w.nextNode()) && i < 30000; i++) {
      if (!NAME.test(n.data)) continue;
      const el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(el.tagName) || !visible(el)) continue;
      let box = el; for (let k = 0; k < 3 && box.parentElement && box.parentElement !== document.body; k++) box = box.parentElement;
      if (ASK.test(box.innerText || '') && isWall(el)) return true;
    }
    return false;
  };
  const show = () => {
    bar = document.createElement('div');
    bar.style.cssText = 'all:initial;position:fixed;right:16px;top:16px;z-index:2147483647';
    if (bar.showPopover) bar.popover = 'manual';
    const root = bar.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .c{font:14px/1.45 system-ui,sans-serif;width:310px;background:#fffdf8;color:#26201a;border:1px solid #d9cfc0;border-radius:12px;padding:14px;box-shadow:0 10px 34px #0004}
      b{display:block;font-size:15px;margin-bottom:2px}p{margin:0 0 12px;color:#5f554a}
      div.r{display:flex;gap:8px}button{font:600 13px system-ui;border-radius:8px;padding:8px 11px;cursor:pointer;border:1px solid #cdbfae;background:#fff;color:#26201a}
      button.p{background:#c8451f;border-color:#c8451f;color:#fff}button.x{border:0;background:none;color:#5f554a;margin-left:auto}
      button:focus-visible{outline:2px solid #26201a;outline-offset:2px}</style>
      <div class="c" role="dialog" aria-label="Adios"><b>This site wants ads on</b><p>Allow them here and reload the page?</p>
      <div class="r"><button class="p" data-m="60">For 1 hour</button><button data-m="always">Always</button><button class="x">Not now</button></div></div>`;
    root.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !e.isTrusted) return;
      if (b.dataset.m) chrome.runtime.sendMessage({ what: 'allowHere', mode: b.dataset.m === 'always' ? 'always' : +b.dataset.m });
      else sessionStorage.setItem('adios-later', '1');
      bar.remove();
    });
    document.documentElement.append(bar);
    try { bar.style.inset = '16px 16px auto auto'; bar.style.margin = '0'; bar.style.border = '0'; bar.style.background = 'none'; bar.style.padding = '0'; bar.style.overflow = 'visible'; bar.showPopover(); } catch {}
  };
  const check = () => { try { if (!bar && document.body && !sessionStorage.getItem('adios-later') && find()) show(); } catch {} };
  for (const t of [800, 2500, 6000, 12000, 25000]) setTimeout(check, t);
})();
