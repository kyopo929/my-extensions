(async () => {
  const send = m => { try { return chrome.runtime.sendMessage(m).catch(() => null); } catch { return Promise.resolve(null); } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const hello = await send({ what: 'hello' }); if (!hello) return;

  // ---- the campaigns page and a game's directory: only read when the extension opened this tab itself
  const until = async f => { for (let i = 0; i < 25; i++) { const x = f(); if (x) return x; await wait(800); } };
  if (hello.scan && location.pathname.startsWith('/drops/campaigns')) return readCampaigns();
  if (hello.scan && location.pathname.startsWith('/directory/')) {
    await until(() => document.querySelector('article')); await wait(1500);
    const channels = [...document.querySelectorAll('article')].map(a => {
      const l = [...a.querySelectorAll('a')].map(x => new URL(x.href).pathname.match(/^\/(\w+)$/)?.[1]).find(Boolean);
      return l && { login: l.toLowerCase(), name: l, tagged: /drops?/i.test([...a.querySelectorAll('button')].map(b => b.textContent + (b.getAttribute('aria-label') || '')).join(' ')) };
    }).filter(Boolean);
    return send({ what: 'scanned', page: 'directory', channels: channels.filter(c => c.tagged).slice(0, 5) });
  }
  async function readCampaigns() {
    const heads = () => [...document.querySelectorAll('.accordion-header')].filter(h => h.querySelector('button[aria-expanded]'));
    await until(() => heads().length || document.querySelector('[data-a-target="login-button"]')); await wait(1500);
    if (document.querySelector('[data-a-target="login-button"]')) return send({ what: 'scanned', page: 'campaigns', signedOut: true, allGames: [], list: [] });
    const title = t => [...document.querySelectorAll('h2,h3,h4,h5,strong,p')].find(e => e.textContent.trim() === t);
    const from = title('Open Drop Campaigns'), to = title('Closed Drop Campaigns');
    const open = heads().filter(h => (!from || from.compareDocumentPosition(h) & 4) && (!to || to.compareDocumentPosition(h) & 2));
    const gameOf = h => h.querySelector('p')?.textContent.trim() || '';
    const want = new Set(hello.games.map(g => g.toLowerCase())), list = [];
    const date = t => { const d = new Date(`${t.replace(/^\w+,\s*/, '').replace(/\s*GMT.*$/, '').replace(/,(?=[^,]*$)/, ` ${new Date().getFullYear()},`)}`); if (isNaN(d)) return 0; const off = (d - Date.now()) / 864e5; if (off > 200) d.setFullYear(d.getFullYear() - 1); if (off < -200) d.setFullYear(d.getFullYear() + 1); return +d; };
    for (const h of open.filter(h => want.has(gameOf(h).toLowerCase()))) {
      let box = h; while (box.parentElement && box.parentElement.querySelectorAll('.accordion-header').length === 1) box = box.parentElement;
      const b = h.querySelector('button[aria-expanded]'), goTo = () => [...box.querySelectorAll('li')].filter(l => /^Go to/.test(l.textContent.trim()));
      if (b.getAttribute('aria-expanded') !== 'true') b.click();
      await until(() => goTo().length);
      for (const li of goTo()) {
        let n = li; while (n !== box && n.parentElement && n.parentElement.querySelectorAll('li').length && [...n.parentElement.querySelectorAll('li')].filter(l => /^Go to/.test(l.textContent.trim())).length === 1) n = n.parentElement;
        const strongs = [...n.querySelectorAll('strong')].map(x => x.textContent.trim()).filter(x => !/^(Rewards|How to Earn|Connection|Starts?|Ends?)/i.test(x));
        const when = [...n.querySelectorAll('p')].map(x => x.textContent.trim()).filter(x => /\d:\d\d [AP]M\s*-\s*\w/.test(x)).pop() || h.textContent.match(/\w{3}, \w{3} \d+, [\d:]+ [AP]M.*$/)?.[0] || '';
        const [a, z] = when.split(/\s+-\s+/);
        const watch = [...n.querySelectorAll('li')].map(l => l.textContent.trim().match(/^Watch for (.+?) and claim the reward\s*(.*)$/i)).filter(Boolean).map(x => ({ time: x[1], name: x[2], type: [...n.querySelectorAll('p')].filter(p => p.textContent.trim() === x[2]).map(p => p.nextElementSibling?.textContent.trim() || p.parentElement.querySelector('span')?.textContent.trim() || '').find(t => t && t.length < 30) || '' }));
        if (!watch.length) continue;                              // earned by gifting or subscribing, not by watching
        const links = [...li.querySelectorAll('a')].map(x => ({ url: new URL(x.href), name: x.textContent.trim() }));
        const spans = [...n.querySelectorAll('span,p')].filter(x => !x.children.length).map(x => x.textContent.trim());
        list.push({ game: gameOf(h), title: strongs[0] || watch[0].name, rewards: watch, start: date(a || ''), end: date(z || '') || Date.now() + 864e5,
          channels: links.filter(x => /^\/\w+\/?$/.test(x.url.pathname)).map(x => ({ login: x.url.pathname.replace(/\//g, '').toLowerCase(), name: x.name })),
          more: /and more/i.test(li.textContent), dir: links.find(x => x.url.pathname.startsWith('/directory/'))?.url.href || '',
          unlinked: spans.some(x => /^\(Required\)$/i.test(x)) && !spans.includes('Connected') });
      }
    }
    send({ what: 'scanned', page: 'campaigns', allGames: [...new Set(open.map(gameOf).filter(Boolean))].sort(), list });
  }

  // ---- the stream you picked: keep the volume down and report that it is really playing
  let quiet = hello.quiet, last = 0;
  chrome.runtime.onMessage.addListener(m => {
    if (m.what === 'quiet') { quiet = m.volume; hush(); }
    if (m.what === 'pause') { quiet = null; document.querySelector('video')?.pause(); }
    if (m.what === 'loud') { quiet = null; const v = document.querySelector('video'); if (v) v.volume = .5; }
  });
  const hush = () => { const v = document.querySelector('video'); if (v && quiet != null && v.volume > quiet / 100 + .001) v.volume = quiet / 100; };
  const beat = () => {
    if (quiet == null) return;
    hush(); const v = document.querySelector('video');
    send({ what: 'beat', url: location.href, playing: !!v && !v.paused && v.currentTime !== last, game: document.querySelector('[data-a-target="stream-game-link"]')?.textContent.trim() || '' });
    last = v?.currentTime ?? 0;
  };
  setTimeout(beat, 8000); setInterval(beat, 20000);

  // ---- the inventory page: read progress, claim what is finished
  if (!location.pathname.startsWith('/drops/inventory')) return;
  const claims = () => [...document.querySelectorAll('main button, [role=main] button, button')].filter(b => !b.disabled && /^claim( now)?$/i.test(b.textContent.trim()));
  const nameNear = el => {
    for (let n = el.parentElement, i = 0; n && i < 7; n = n.parentElement, i++) {
      const t = [...n.querySelectorAll('p,h3,h4,h5,strong,span')].map(x => x.children.length ? '' : x.textContent.trim())
        .find(x => x.length > 2 && x.length < 90 && !/^\d+\s?%|^%|^claim|^watch|^\d+ (of|\/)|no longer available/i.test(x));
      if (t) return t;
    }
    return 'Drop';
  };
  const bars = () => [...document.querySelectorAll('[role=progressbar]')].map(b => {
    let card = b; for (let i = 0; i < 6 && card.parentElement && card.parentElement.querySelectorAll('[role=progressbar]').length === 1; i++) card = card.parentElement;
    if (/no longer available/i.test(card.textContent)) return null;
    const min = +b.getAttribute('aria-valuemin') || 0, max = +b.getAttribute('aria-valuemax') || 100, now = +b.getAttribute('aria-valuenow');
    return Number.isFinite(now) ? { name: nameNear(b), pct: Math.round((now - min) / (max - min) * 100) } : null;
  }).filter(Boolean);
  for (let i = 0; i < 20 && !bars().length && !claims().length; i++) await wait(1000);
  const waiting = claims(), claimed = [], items = bars();
  if (hello.claim) for (const b of waiting) { claimed.push(nameNear(b)); b.click(); await wait(2500); }
  // What you claimed lately: "10x crew skins", "9 days ago"
  const ago = t => { const m = t.match(/^(\d+|an?|one)\s+(second|minute|hour|day|month)s? ago$/i); return m ? Date.now() - (+m[1] || 1) * { second: 1, minute: 60, hour: 3600, day: 86400, month: 2592000 }[m[2].toLowerCase()] * 1000 : /^yesterday$/i.test(t) ? Date.now() - 864e5 : 0; };
  const ps = [...document.querySelectorAll('main p')].filter(p => !p.children.length).map(p => p.textContent.trim()), done = [];
  ps.forEach((t, i) => { const at = ago(t); if (!at) return; const name = ps.slice(i + 1, i + 3).find(x => !/^Expired|^\d+$/.test(x)); if (name && !ago(name)) done.push({ name, at }); });
  const signedOut = !!document.querySelector('[data-a-target="login-button"]');
  send({ what: 'inventory', items, claimed, done, waiting: waiting.length, signedOut });
})();
