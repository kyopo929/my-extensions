import { downloadUrl } from '../update.js';
import { spell } from '../rank.js';
const $ = i => document.getElementById(i), send = m => chrome.runtime.sendMessage(m);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const btn = (t, m, p) => el('button', { textContent: t, className: p ? 'p' : '', onclick: async () => { const r = await send(m); if (r?.error) $('sub').textContent = r.error; else setTimeout(draw, 150); } });
async function draw() {
  const { settings: o, session: s, progress, tabId, channel, drops, scanning, scanError, left } = await send({ what: 'state' });
  if (s) {
    $('head').textContent = `Watching ${s.channel}`;
    $('sub').textContent = `${s.title ? s.title + '. ' : ''}${left.length ? `About ${spell(Math.max(...left.map(x => x.left)))} left. ` : ''}Stops by ${new Date(s.ends).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    $('acts').replaceChildren(btn('Show the stream', { what: 'show' }), btn('Stop', { what: 'stop' }, true));
  } else if (channel) {
    $('head').textContent = channel; $('sub').textContent = `Keep this stream running quietly for up to ${o.hours} hours.`;
    $('acts').replaceChildren(btn('Watch for drops', { what: 'start', tabId, game: '', drop: '' }, true));
  } else { $('head').textContent = o.games.length ? 'Your drops' : 'Which games?'; $('sub').textContent = o.games.length ? 'Pick a drop below. One click starts the right streamer.' : 'Add the games you want drops for.'; $('acts').replaceChildren(...(o.games.length ? [] : [el('button', { className: 'p', textContent: 'Add games', onclick: () => chrome.runtime.openOptionsPage() })])); }
  const day = t => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const card = c => {
    const who = c.channels.map(x => x.name), where = c.channels.length ? `Only on ${who.slice(0, 3).join(', ')}${who.length > 3 || c.more ? ' and others' : ''}` : 'Any streamer with drops on';
    const f = el('div', { className: 'row', style: 'margin-top:8px' });
    if (c.pick) f.append(btn(`Watch ${c.pick.name}`, { what: 'start', login: c.pick.login, game: c.game, drop: c.key }, true));
    if (!c.channels.length || c.more) f.append(el('button', { textContent: 'See streams', onclick: () => send({ what: 'find', game: c.game }) }));
    f.append(btn('Got it already', { what: 'done', key: c.key, on: true }));
    return el('div', { className: 'item' }, el('div', {}, el('b', { textContent: c.reward }), el('span', { className: 'dim', textContent: c.time })), el('div', { className: 'dim', textContent: `${c.game}. ${where}. Ends ${day(c.end)}.${c.maybe ? ' You claimed this reward recently, maybe from this drop.' : ''}` }), f);
  };
  const on = drops.filter(c => c.pick && !c.why), off = drops.filter(c => !c.pick && !c.why), hid = drops.filter(c => c.why);
  $('games').replaceChildren(...on.slice(0, 6).map(card));
  if (off.length) $('games').append(el('details', {}, el('summary', { textContent: `${off.length} waiting for a streamer to go live` }), ...off.slice(0, 20).map(card)));
  if (hid.length) $('games').append(el('details', {}, el('summary', { textContent: `${hid.length} left out` }), ...hid.slice(0, 20).map(c => el('div', { className: 'item' }, el('div', {}, el('b', { textContent: c.reward }), el('span', { className: 'dim', textContent: c.game })), el('div', { className: 'dim', textContent: c.why })))));
  $('note').replaceChildren(scanError || (scanning ? 'Reading Twitch’s campaigns. A tab opens for a few seconds.' : o.games.length && !drops.length ? 'No open drops for your games. ' : ''));
  if (o.games.length && !scanning) $('note').append(' ', el('button', { className: 'link', textContent: 'Refresh', onclick: async () => { await send({ what: 'refresh', force: true }); draw(); } }));
  $('prog').replaceChildren(...(progress?.items || []).slice(0, 6).map(i => { const f = el('i'); f.style.width = i.pct + '%'; return el('div', { className: 'item' }, el('div', {}, el('span', { textContent: i.name }), el('b', { textContent: i.pct + '%' })), el('div', { className: 'bar' }, f)); }));
}
$('opt').onclick = () => chrome.runtime.openOptionsPage(); $('inv').onclick = () => send({ what: 'openInventory' });
draw().then(() => send({ what: 'checkLive' })).then(draw);
chrome.storage.onChanged.addListener(c => { if (c.scan || c.live || c.session || c.scanError) draw(); });
send({ what: 'update' }).then(u => { if (!u?.available) return; $('up').append(`Version ${u.latest} is out. `, el('a', { href: downloadUrl('drops'), target: '_blank', textContent: 'Download' })); $('up').hidden = false; });
