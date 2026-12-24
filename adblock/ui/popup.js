import { downloadUrl } from '../update.js';
const $ = i => document.getElementById(i), send = m => chrome.runtime.sendMessage(m);
const btn = (t, f, p) => { const b = document.createElement('button'); b.textContent = t; if (p) b.className = 'p'; b.onclick = async () => { b.disabled = true; await f(); setTimeout(() => close(), 60); }; return b; };
async function draw() {
  const i = await send({ what: 'info' }), { state: s, host } = i, acts = $('acts'); acts.replaceChildren();
  $('on').checked = s.on; $('ver').textContent = 'v' + chrome.runtime.getManifest().version;
  $('host').textContent = host || 'Nothing to block here'; $('pick').disabled = !host || !s.on || i.allowed;
  $('wish').hidden = !host || !s.extras.wishlist; $('wish').onclick = async () => { const w = $('wish'); w.disabled = true; const r = await send({ what: 'wishTab', tabId: i.tabId }); w.textContent = r?.ok || r?.error || 'Couldn’t save it'; if (r?.signIn) await send({ what: 'openTally' }); };
  const set = mode => () => send({ what: 'setSite', host, mode, tabId: i.tabId });
  if (!host) $('status').textContent = 'Chrome’s own pages are left alone.';
  else if (!s.on) $('status').textContent = 'Blocking is off everywhere.';
  else if (i.allowed) {
    $('status').textContent = i.until ? `Ads allowed until ${new Date(i.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Ads always allowed here';
    acts.append(btn('Block ads again', set('block'), true));
  } else {
    const b = i.blocked, n = b ? b.ads + b.trackers + b.other : null;
    $('status').textContent = b == null ? 'Blocking ads and trackers' : n ? `${b.ads.toLocaleString()} ads and ${b.trackers.toLocaleString()} trackers handled` : 'Nothing found to block yet';
    acts.append(btn('Allow for 1 hour', set(60), true), btn('Always allow', set('always')));
  }
  if (host && i.consent) $('status').textContent += i.consent === 'rejected' ? '. Tracking cookies refused.' : '. Cookie box hidden.';
}
$('on').onchange = async e => { await send({ what: 'setOn', on: e.target.checked }); draw(); };
$('pick').onclick = async () => { const i = await send({ what: 'info' }); await send({ what: 'pick', tabId: i.tabId }); close(); };
$('opt').onclick = () => chrome.runtime.openOptionsPage();
draw();
send({ what: 'update' }).then(u => { if (!u?.available) return; const a = document.createElement('a'); a.href = downloadUrl('adblock'); a.target = '_blank'; a.textContent = 'Download'; $('up').append(`Version ${u.latest} is out. `, a); $('up').hidden = false; });
