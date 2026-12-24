import { downloadUrl } from '../update.js';
const $ = i => document.getElementById(i), send = m => chrome.runtime.sendMessage(m);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const save = async settings => { await send({ what: 'save', settings }); draw(); };
const row = (a, b, ...c) => el('div', { className: 'set' }, el('div', {}, el('b', { textContent: a }), el('span', { className: 'dim', textContent: b })), el('div', { style: 'display:flex;gap:8px;flex:none' }, ...c));
const num = (label, key, v, min, max) => { const i = el('input', { type: 'number', value: v, min, max }); i.ariaLabel = label; i.onchange = () => save({ [key]: Math.min(max, Math.max(min, Math.round(+i.value) || min)) }); return i; };
const tog = (label, key, v) => { const i = el('input', { type: 'checkbox', checked: v }); i.ariaLabel = label; i.onchange = () => save({ [key]: i.checked }); return i; };
async function draw() {
  const { settings: o, log, allGames, tg } = await send({ what: 'state' }), g = o.games;
  $('games').replaceChildren(...g.map((n, i) => row(n, '', el('button', { textContent: 'Find streams', onclick: () => send({ what: 'find', game: n }) }),
    el('button', { textContent: '↑', ariaLabel: `Move ${n} up`, disabled: !i, onclick: () => { const x = [...g]; [x[i - 1], x[i]] = [x[i], x[i - 1]]; save({ games: x }); } }),
    el('button', { textContent: 'Remove', onclick: () => save({ games: g.filter((_, j) => j !== i) }) }))));
  $('all').replaceChildren(...allGames.map(value => el('option', { value })));
  $('set').replaceChildren(row('Minimize the stream window', 'It comes back small if progress stops moving', tog('Minimize', 'minimize', o.minimize)),
    row('Volume (%)', 'Quiet rather than muted', num('Volume', 'volume', o.volume, 0, 100)),
    row('Stop after (hours)', 'Only for streams you start yourself. For a listed drop it works out the time', num('Hours', 'hours', o.hours, 1, 12)),
    row('Claim finished drops for me', 'Presses Claim on your inventory page', tog('Claim', 'claim', o.claim)),
    row('Tell me when a streamer-only drop goes live', 'Checks every 20 minutes. You start it with one click', tog('Tell me', 'tell', o.tell)));
  const w = el('input', { type: 'text', value: o.skipWords, placeholder: 'directives, decals' }); w.ariaLabel = 'Words to skip'; w.onchange = () => save({ skipWords: w.value });
  $('skip').replaceChildren(row('Emotes', '', tog('Skip emotes', 'skipEmotes', o.skipEmotes)), row('Badges', '', tog('Skip badges', 'skipBadges', o.skipBadges)), row('Rewards containing', 'Separate words with commas', w));
  drawTg(tg, o);
  $('log').replaceChildren(...log.slice(0, 12).map(l => row(l.text, new Date(l.t).toLocaleString()))); if (!log.length) $('log').append(el('p', { className: 'dim', textContent: 'Nothing yet.' }));
}
let waiting;
function drawTg(t, o, msg = '') {
  const box = $('tg'), p = x => el('p', { className: 'dim', textContent: x }), off = el('button', { textContent: 'Disconnect', onclick: async () => { await send({ what: 'tgOff' }); draw(); } });
  if (t?.paired) return box.replaceChildren(row(`Connected to @${t.bot}`, 'Tap Watch in a message to start a stream', el('button', { textContent: 'Send a test', onclick: () => send({ what: 'tgTest' }) }), off), row('Send messages silently', 'You can also mute the chat in Telegram', tog('Silent', 'silent', o.silent)));
  if (t) {
    box.replaceChildren(p('Last step: in Telegram, open your bot and send it this code.'), el('div', { className: 'set' }, el('div', {}, el('b', { style: 'font-size:26px;letter-spacing:3px', textContent: t.code }), el('a', { href: `https://t.me/${t.bot}`, target: '_blank', textContent: `@${t.bot}` })), off));
    waiting ||= (async () => { for (let i = 0; i < 40; i++) { const x = await send({ what: 'tgPoll' }); if (!x || x.paired) break; await new Promise(r => setTimeout(r, 1500)); } waiting = null; draw(); })();
    return;
  }
  const i = el('input', { type: 'password', required: true, placeholder: 'Paste the bot’s key here', autocomplete: 'off' }); i.ariaLabel = 'Bot key';
  const f = el('form', { className: 'row' }, i, el('button', { className: 'p', style: 'flex:none', textContent: 'Connect' }));
  f.onsubmit = async e => { e.preventDefault(); f.lastChild.disabled = true; const r = await send({ what: 'tgConnect', token: i.value }); if (r?.error) drawTg(null, o, r.error); else draw(); };
  box.replaceChildren(p(msg || 'Get drop messages on your phone and start streams from there. In Telegram, message @BotFather, send /newbot, pick a name, and copy the key it gives you.'), f);
}
async function upd(force) { const u = await send({ what: 'update', force }), v = chrome.runtime.getManifest().version; $('upd').replaceChildren(u.available ? `Version ${u.latest} is out (you have ${v}). ` : u.error ? `${u.error}. You have ${v}.` : `You have the newest version, ${v}.`); if (u.available) $('upd').append(el('a', { href: downloadUrl('drops'), textContent: 'Download' })); }
$('add').onsubmit = async e => { e.preventDefault(); const n = $('game').value.trim(); if (!n) return; const { settings: o } = await send({ what: 'state' }); $('game').value = ''; if (!o.games.some(x => x.toLowerCase() === n.toLowerCase())) { await save({ games: [...o.games, n] }); send({ what: 'refresh' }); } };
$('check').onclick = () => upd(true); $('reload').onclick = () => chrome.runtime.reload();
draw(); upd(false);
