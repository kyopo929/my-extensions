// Skips sponsor segments on YouTube, with an undo.
(() => {
  if (self.__adiosSponsor) return; self.__adiosSponsor = true;
  let id = '', segs = [], video, toast, timer;
  const idOf = () => { const u = new URL(location.href); return u.pathname === '/watch' ? u.searchParams.get('v') || '' : u.pathname.match(/^\/(?:embed|live|shorts)\/([\w-]{11})/)?.[1] || ''; };
  const say = (seg, back) => {
    toast?.remove(); toast = document.createElement('div'); const parent = video.closest('.html5-video-player') || document.body;
    toast.style.cssText = 'all:initial;position:absolute;right:16px;bottom:76px;z-index:9999';
    const root = toast.attachShadow({ mode: 'closed' }), n = Math.round(seg.to - back), box = document.createElement('div'), undo = document.createElement('button');
    box.style.cssText = 'font:500 14px system-ui,sans-serif;background:#1d1915ee;color:#fffdf8;border-radius:9px;padding:9px 8px 9px 14px;display:flex;gap:10px;align-items:center';
    box.append(`Skipped ${seg.kind === 'sponsor' ? 'sponsor' : seg.kind === 'interaction' ? 'reminder' : 'self-promotion'}, ${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`);
    undo.textContent = 'Go back'; undo.style.cssText = 'font:600 14px system-ui,sans-serif;background:none;border:0;color:#ff9a78;cursor:pointer;padding:3px 6px';
    undo.onclick = e => { e.stopPropagation(); seg.off = true; video.currentTime = back; toast.remove(); };
    box.append(undo); root.append(box); parent.append(toast); clearTimeout(timer); timer = setTimeout(() => toast.remove(), 6000);
  };
  const tick = () => {
    if (!segs.length || !video || video.closest('.html5-video-player')?.classList.contains('ad-showing')) return;
    const t = video.currentTime, s = segs.find(x => !x.off && t >= x.from && t < x.to - .5);
    if (!s) return;
    video.currentTime = Math.min(s.to, video.duration || s.to); say(s, t); s.off = true;      // rewinding into it later plays it
  };
  const look = async () => {
    const v = document.querySelector('.html5-main-video, video');
    if (v && v !== video) { video?.removeEventListener('timeupdate', tick); video = v; video.addEventListener('timeupdate', tick); }
    const now = idOf(); if (now === id) return;
    id = now; segs = []; toast?.remove(); if (!now) return;
    const r = await chrome.runtime.sendMessage({ what: 'segments', id: now }).catch(() => null); if (id === now) segs = r || [];
  };
  look(); setInterval(look, 1000);
})();
