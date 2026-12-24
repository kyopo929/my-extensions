import { downloadUrl } from '../update.js';
const $ = i => document.getElementById(i), send = m => chrome.runtime.sendMessage(m);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const NAMES = { ads: ['Ads', 'Banners, video ads and pop-ups'], trackers: ['Trackers', 'Companies that follow you between sites'], malware: ['Scam and malware sites', 'Known dangerous addresses'],
  cookies: ['Hide cookie notices', 'Only hides the boxes, without answering. Use this or “Refuse tracking cookies”, not both'], overlays: ['Newsletter and sign-up pop-ups', 'Hides boxes that cover the page'], korean: ['Korean sites', 'Extra rules for Korean-language sites'] };
const row = (a, b, c) => el('div', { className: 'set' }, el('div', {}, el('b', { textContent: a }), el('span', { className: 'dim', textContent: b })), c);
const toggle = (label, on, f) => { const c = el('input', { type: 'checkbox', checked: on }); c.ariaLabel = label; c.onchange = () => f(c.checked); return c; };
async function draw() {
  const s = await send({ what: 'state' }), i = await (await fetch('../rulesets/info.json')).json();
  $('info').textContent = `${i.total.toLocaleString()} filters, lists from ${i.built}`;
  $('groups').replaceChildren(...Object.entries(NAMES).map(([g, [a, b]]) => row(a, b, toggle(a, s.groups[g], on => send({ what: 'setGroup', group: g, on }).then(draw)))),
    row('Offer to allow ads when a site demands it', 'Shows a small box on “turn off your ad blocker” pages', toggle('Offer to allow ads', s.askOnWall, on => send({ what: 'setAsk', on }))));
  $('extras').replaceChildren(...[['consent', 'Refuse tracking cookies for me', 'Clicks “reject” on cookie pop-ups, or hides them. Never clicks accept'], ['sponsor', 'Skip sponsor segments on YouTube', 'Times are contributed by viewers through SponsorBlock'], ['selfpromo', 'Also skip self-promotion and “like and subscribe”', 'On YouTube'],
    ['links', 'Remove tracking codes from links', 'Strips things like utm_source and fbclid when a page opens'], ['wishlist', '“Save to Tally Wishlist” button on shop pages', 'Shows on product pages only']]
    .map(([k, a, b]) => row(a, b, toggle(a, s.extras[k], on => send({ what: 'setExtra', key: k, on }).then(draw)))));
  const sites = Object.entries(s.allowed).filter(([, t]) => !t || t > Date.now());
  $('sites').replaceChildren(...sites.map(([h, t]) => row(h, t ? `Until ${new Date(t).toLocaleString()}` : 'Always', el('button', { textContent: 'Block again', onclick: async () => { await send({ what: 'setSite', host: h, mode: 'block' }); draw(); } }))));
  if (!sites.length) $('sites').append(el('p', { className: 'dim', textContent: 'None yet.' }));
  const hid = Object.entries(s.hidden).flatMap(([h, l]) => l.map((c, index) => el('div', { className: 'set' }, el('div', {}, el('b', { textContent: h }), el('code', { textContent: c })), el('button', { textContent: 'Show again', onclick: async () => { await send({ what: 'unhide', host: h, index }); draw(); } }))));
  $('hidden').replaceChildren(...hid); if (!hid.length) $('hidden').append(el('p', { className: 'dim', textContent: 'Nothing yet. Use “Hide something on this page” in the Adios menu.' }));
}
async function upd(force) { const u = await send({ what: 'update', force }), v = chrome.runtime.getManifest().version; $('upd').replaceChildren(u.available ? `Version ${u.latest} is out (you have ${v}). ` : u.error ? `${u.error}. You have ${v}.` : `You have the newest version, ${v}.`); if (u.available) $('upd').append(el('a', { href: downloadUrl('adblock'), textContent: 'Download' })); }
$('add').onsubmit = async e => { e.preventDefault(); let h = $('site').value.trim().toLowerCase(); try { h = new URL(h.includes('://') ? h : 'https://' + h).hostname.replace(/^www\./, ''); } catch { h = ''; } if (!h.includes('.')) return $('site').focus(); await send({ what: 'setSite', host: h, mode: 'always' }); $('site').value = ''; draw(); };
$('save').onclick = async () => { const s = await send({ what: 'state' }); el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)])), download: 'adios-settings.json' }).click(); };
$('load').onclick = () => $('file').click();
$('file').onchange = async () => { try { const j = JSON.parse(await $('file').files[0].text()), state = {}; for (const k of ['on', 'groups', 'extras', 'askOnWall', 'allowed', 'hidden']) if (k in j) state[k] = j[k]; await send({ what: 'restore', state }); draw(); } catch { alert('That file is not an Adios settings file.'); } $('file').value = ''; };
$('check').onclick = () => upd(true); $('reload').onclick = () => chrome.runtime.reload();
draw(); upd(false);

let email = '';
async function drawTally(step = '', msg = '') {
  const who = await send({ what: 'tallyWho' }), box = $('tallybox'), p = t => el('p', { className: 'dim', textContent: t });
  if (who) return box.replaceChildren(row(who, 'Adios can add items to this Wishlist', el('button', { textContent: 'Sign out', onclick: async () => { await send({ what: 'tallyOut' }); drawTally(); } })));
  const input = el('input', { type: 'text', required: true, ...(step ? { placeholder: 'Paste the sign-in link', autocomplete: 'off' } : { placeholder: 'Your Tally email', inputMode: 'email', value: email }) });
  input.ariaLabel = input.placeholder;
  const f = el('form', { className: 'row' }, input, el('button', { className: 'p', style: 'flex:none', textContent: step ? 'Sign in' : 'Email me a link' }));
  f.onsubmit = async e => { e.preventDefault(); if (!step) email = input.value.trim(); f.lastChild.disabled = true;
    const r = await send(step ? { what: 'tallyVerify', email, code: input.value } : { what: 'tallyCode', email });
    if (r?.error) drawTally(step, r.error); else drawTally(step ? '' : 'code', step ? '' : `Email sent to ${email}. Don’t click Sign in there: right-click it, choose Copy link address, and paste it here.`); };
  box.replaceChildren(p(msg || 'Sign in once with the same email you use for Tally. The sign-in stays on this computer.'), f);
  if (step) box.append(el('button', { className: 'link', style: 'margin-top:8px', textContent: 'Use a different email', onclick: () => drawTally() }));
}
drawTally();
