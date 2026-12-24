import { checkUpdate } from './update.js';
import { onConsent } from './consent.js';
import * as tally from './tally.js';
import { LINK_RULES, LINK_IDS, cleanLink } from './links.js';
const dnr = chrome.declarativeNetRequest;
const GROUPS = {
  ads: ['ublock-filters', 'easylist', 'pgl'],
  trackers: ['easyprivacy'],
  malware: ['ublock-badware', 'urlhaus-full'],
  cookies: ['annoyances-cookies'],
  overlays: ['annoyances-overlays'],
  korean: ['kor-1'],
};
const DEFAULTS = {
  on: true,
  groups: { ads: true, trackers: true, malware: true, cookies: false, overlays: false, korean: false },
  askOnWall: true,
  extras: { consent: true, sponsor: true, selfpromo: false, links: true, wishlist: true },
  allowed: {},   // host -> 0 (always) or a timestamp when it ends
  hidden: {},    // host -> [css selector]
};
const ALLOW_ID = 1, REGEX_BASE = 1000;

async function getState() {
  const { state = {} } = await chrome.storage.local.get('state');
  return { ...DEFAULTS, ...state, groups: { ...DEFAULTS.groups, ...state.groups }, extras: { ...DEFAULTS.extras, ...state.extras } };
}
const live = s => Object.entries(s.allowed).filter(([, t]) => !t || t > Date.now()).map(([h]) => h);
const covers = (list, host) => list.find(h => host === h || host.endsWith('.' + h));
const hostOf = url => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; } };
const patterns = hosts => hosts.flatMap(h => {
  if (h.includes('*')) return [];                                   // "name.*" forms are not valid match patterns
  return /^[\d.]+$/.test(h) || !h.includes('.') || h.startsWith('[') ? [`*://${h}/*`] : [`*://*.${h}/*`];
});
const load = async p => (await fetch(chrome.runtime.getURL(p))).json();

// ---- applying settings -----------------------------------------------------
let queue = Promise.resolve();
const apply = (lists = false) => (queue = queue.then(() => applyNow(lists)).catch(e => console.error('Adios:', e)));

async function applyNow(lists) {
  const s = await getState(), allowed = live(s);
  const engine = await load('rulesets/engine.json');
  const on = new Set(s.on ? Object.entries(GROUPS).filter(([g]) => s.groups[g]).flatMap(([, ids]) => ids) : []);
  const active = engine.filter(e => on.has(e.id));

  if (lists) {
    const now = new Set(await dnr.getEnabledRulesets());
    await dnr.updateEnabledRulesets({
      enableRulesetIds: [...on].filter(i => !now.has(i)),
      disableRulesetIds: [...now].filter(i => !on.has(i)),
    });
    await loadRegexRules(active);
    const keep = {};
    for (const e of active) if (e.specific) keep[`css.specific.${e.id}`] = await load(`rulesets/scripting/specific/${e.id}.json`);
    await chrome.storage.local.set(keep);
    const stale = engine.map(e => `css.specific.${e.id}`).filter(k => !keep[k]);
    await chrome.storage.local.remove(stale);
  }

  // Sites where ads are allowed: one rule that outranks everything else.
  await dnr.updateSessionRules({ removeRuleIds: [ALLOW_ID] });
  await dnr.updateDynamicRules({
    removeRuleIds: [ALLOW_ID, ...LINK_IDS],
    addRules: allowed.length ? [{
      id: ALLOW_ID, priority: 2000000, action: { type: 'allowAllRequests' },
      condition: { requestDomains: allowed, resourceTypes: ['main_frame'] },
    }] : [],
  });
  if (s.extras.links) for (const r of LINK_RULES) await dnr.updateDynamicRules({ addRules: [r] }).catch(e => console.warn('Adios link rule', r.id, e.message));
  await chrome.storage.local.set({ filteringModeDetails: { none: allowed } });
  await clearCssCache();
  await registerScripts(s, active, allowed);
  await schedule(s);
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: s.on });
  if (!s.on) await chrome.action.setBadgeText({ text: 'off' }); else await chrome.action.setBadgeText({ text: '' });
}

async function loadRegexRules(active) {
  const old = (await dnr.getDynamicRules()).map(r => r.id).filter(i => i !== ALLOW_ID && !LINK_IDS.includes(i));
  const rules = [];
  for (const e of active) if (e.regex) for (const r of await load(`rulesets/regex/${e.id}.json`)) {
    const ok = await dnr.isRegexSupported({ regex: r.condition.regexFilter, isCaseSensitive: false, requireCapturing: !!r.action.redirect?.regexSubstitution });
    if (ok.isSupported) rules.push({ ...r, id: REGEX_BASE + rules.length });
  }
  await dnr.updateDynamicRules({ removeRuleIds: old });
  // One malformed rule would reject the whole batch, so fall back to adding them one at a time.
  try { await dnr.updateDynamicRules({ addRules: rules.slice(0, 1000) }); }
  catch { for (const r of rules.slice(0, 1000)) await dnr.updateDynamicRules({ addRules: [r] }).catch(() => {}); }
}

async function registerScripts(s, active, allowed) {
  const ex = patterns(allowed), all = ['<all_urls>'], add = [];
  const R = 'rulesets/scripting/', J = 'js/scripting/';
  const put = (id, js, o = {}) => add.push({ id, js, matches: all, excludeMatches: ex, allFrames: true, runAt: 'document_start', persistAcrossSessions: true, ...o });
  const files = (k, dir) => active.filter(e => e[k]).map(e => `${R}${dir}/${e.id}.js`);
  for (const w of ['main', 'isolated']) {
    const js = files(w, `scriptlet/${w}`), d = `${R}scriptlet/${w}/scriptlet-`;
    if (js.length) put(`scriptlets-${w}`, [`${d}begin.js`, ...js, `${d}end.js`], { world: w.toUpperCase(), matchOriginAsFallback: true });
  }
  const base = [`${J}css-api.js`, `${J}isolated-api.js`];
  const spec = files('specific', 'specific');
  if (spec.length) put('css-specific', [...base, ...spec, `${J}css-specific.js`]);
  const gen = files('generic', 'generic');
  if (gen.length) {
    const js = [...base, ...gen, `${J}css-generic.js`], unhide = [...new Set(active.flatMap(e => e.unhide))];
    put('css-generic', js, { runAt: 'document_idle', excludeMatches: [...ex, ...patterns(unhide)] });
  }
  const pop = files('popup', 'popup');
  if (pop.length) put('popups', [...pop, `${J}prevent-popup-target.js`, `${J}prevent-popup.js`], { allFrames: false });
  if (s.on) {
    put('my-hides', ['my-hides.js']);
    if (s.askOnWall) put('wall', ['wall.js'], { allFrames: false, runAt: 'document_idle' });
  }
  if (s.extras.consent) put('consent', ['consent/content.js']);
  if (s.extras.sponsor || s.extras.selfpromo) put('sponsor', ['sponsor.js'], { matches: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'], excludeMatches: [], runAt: 'document_idle' });
  if (s.extras.wishlist) put('shop', ['shop.js'], { matches: ['https://*/*'], excludeMatches: ['https://store.steampowered.com/*', 'https://tally-ntqo.vercel.app/*'], allFrames: false, runAt: 'document_idle' });
  await chrome.scripting.unregisterContentScripts();
  for (const d of add) await chrome.scripting.registerContentScripts([d]).catch(e => console.error('Adios script', d.id, e.message));
}

async function clearCssCache() {
  const all = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(all).filter(k => k.startsWith('cache.css.')));
}
async function schedule(s) {
  const next = Math.min(...Object.values(s.allowed).filter(t => t > Date.now()));
  await chrome.alarms.clear('expire');
  if (Number.isFinite(next)) await chrome.alarms.create('expire', { when: next + 500 });
}

// ---- actions ---------------------------------------------------------------
async function save(change, lists = false) {
  const s = await getState(); change(s);
  await chrome.storage.local.set({ state: s });
  await apply(lists); return s;
}
async function setSite(host, mode, tabId) {   // mode: 'block' | 'always' | number of minutes
  await save(s => {
    const hit = covers(Object.keys(s.allowed), host);
    if (hit) delete s.allowed[hit];
    if (mode !== 'block') s.allowed[host] = mode === 'always' ? 0 : Date.now() + mode * 60000;
  });
  if (tabId) await chrome.tabs.reload(tabId);
}
async function info(tab) {
  const s = await getState(), host = hostOf(tab?.url || ''), hit = host && covers(live(s), host);
  let blocked = null;
  try {
    const { rulesMatchedInfo } = await dnr.getMatchedRules({ tabId: tab.id });
    const n = ids => rulesMatchedInfo.filter(r => ids.includes(r.rule.rulesetId)).length;
    blocked = { ads: n([...GROUPS.ads, ...GROUPS.korean, '_dynamic']), trackers: n(GROUPS.trackers), other: n([...GROUPS.malware, ...GROUPS.cookies, ...GROUPS.overlays]) };
  } catch {}
  return { state: s, host, allowed: !!hit, until: hit ? s.allowed[hit] : null, blocked, hidden: (s.hidden[host] || []).length, tabId: tab?.id, consent: (await chrome.storage.session.get(`consent.${tab?.id}`))[`consent.${tab?.id}`] };
}

const sha = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
// Sponsor times come from SponsorBlock. Only the first 4 characters of the video's hash are sent, never the video itself.
async function segments(id) {
  if (!/^[\w-]{11}$/.test(id)) return [];
  const { extras } = await getState(), hash = await sha(id);
  const cats = [...(extras.sponsor ? ['sponsor'] : []), ...(extras.selfpromo ? ['selfpromo', 'interaction'] : [])];
  const r = await fetch(`https://sponsor.ajay.app/api/skipSegments/${hash.slice(0, 4)}?categories=${encodeURIComponent(JSON.stringify(cats))}&actionTypes=${encodeURIComponent('["skip"]')}`);
  if (!r.ok) return [];
  return ((await r.json()).find(v => v.videoID === id)?.segments || []).filter(x => x.actionType === 'skip' && x.votes > -2 && x.segment[1] - x.segment[0] > 1).map(x => ({ from: x.segment[0], to: x.segment[1], kind: x.category }));
}
// What the page says the product is called (runs inside the page)
const readProduct = () => {
  const q = (s, a) => document.querySelector(s)?.[a]?.trim() || '';
  return { url: location.href, name: q('#productTitle', 'textContent') || q('meta[property="og:title"]', 'content') || document.title, img: q('meta[property="og:image"]', 'content') || q('#landingImage', 'src') };
};
async function menus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'copy-clean', title: 'Copy link without tracking', contexts: ['link'] });
}
chrome.contextMenus.onClicked.addListener((i, tab) => chrome.scripting.executeScript({ target: { tabId: tab.id }, func: t => navigator.clipboard.writeText(t), args: [cleanLink(i.linkUrl)] }).catch(() => {}));

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type && !m.what) { onConsent(m, sender).catch(e => console.warn('Adios consent', e.message)); return; }
  const tabId = sender.tab?.id, frame = { tabId, frameIds: [sender.frameId] };
  const fromUi = sender.url?.startsWith(chrome.runtime.getURL(''));
  const senderHost = hostOf(sender.tab?.url || '');
  const run = {
    // used by the page-side engine
    insertCSS: () => chrome.scripting.insertCSS({ target: frame, css: m.css, origin: 'USER' }),
    removeCSS: () => chrome.scripting.removeCSS({ target: frame, css: m.css, origin: 'USER' }),
    injectCSSProceduralAPI: () => chrome.scripting.executeScript({ files: ['js/scripting/css-procedural-api.js'], target: frame, injectImmediately: true }).then(() => true),
    // used by the wall banner and the hide tool: they can only ever affect their own site
    allowHere: () => setSite(senderHost, m.mode, tabId),
    hideHere: () => save(s => { (s.hidden[senderHost] ||= []).push(String(m.selector)); }),
    myHides: async () => { const s = await getState(); return s.on ? Object.entries(s.hidden).filter(([h]) => covers([h], senderHost)).flatMap(([, v]) => v) : []; },
    segments: () => segments(m.id),
    wishSave: async () => {
      if (!/^https:/.test(sender.tab?.url || '')) return { error: 'This page can’t be saved' };
      return tally.save({ url: sender.tab.url, name: m.name, img: m.img });
    },
    openTally: () => chrome.tabs.create({ url: chrome.runtime.getURL('ui/options.html#tally') }).then(() => true),
    ...(fromUi ? {
      setExtra: () => save(s => { if (m.key in DEFAULTS.extras) s.extras[m.key] = m.on; if (m.key === 'consent' && m.on) s.groups.cookies = false; }, m.key === 'consent'),
      wishTab: async () => { const [x] = await chrome.scripting.executeScript({ target: { tabId: m.tabId }, func: readProduct }); return tally.save(x.result); },
      tallyWho: tally.who, tallyCode: () => tally.sendCode(m.email), tallyVerify: () => tally.verify(m.email, m.code), tallyOut: tally.signOut,
      info: async () => info((await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]),
      state: getState,
      setSite: () => setSite(m.host, m.mode, m.tabId),
      setOn: () => save(s => { s.on = m.on; }, true),
      setGroup: () => save(s => { if (m.group in GROUPS) s.groups[m.group] = m.on; if (m.group === 'cookies' && m.on) s.extras.consent = false; }, true),
      setAsk: () => save(s => { s.askOnWall = m.on; }),
      unhide: () => save(s => { if (m.index == null) delete s.hidden[m.host]; else { s.hidden[m.host].splice(m.index, 1); if (!s.hidden[m.host].length) delete s.hidden[m.host]; } }),
      restore: () => save(s => { Object.assign(s, m.state); }, true),
      pick: () => chrome.scripting.executeScript({ target: { tabId: m.tabId }, files: ['picker.js'] }).then(() => true),
      update: () => checkUpdate(m.force),
    } : {}),
  }[m.what];
  if (!run) return;
  Promise.resolve().then(run).then(r => reply(r ?? null), e => { console.warn('Adios', m.what, e.message); reply(null); });
  return true;
});

chrome.commands.onCommand.addListener(async () => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }), i = await info(tab);
  if (i.host) await setSite(i.host, i.allowed ? 'block' : 'always', tab.id);
});
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name === 'expire') await save(s => { for (const [h, t] of Object.entries(s.allowed)) if (t && t <= Date.now()) delete s.allowed[h]; });
  if (a.name === 'update') await checkUpdate();
  if (a.name === 'prune' && Object.keys(await chrome.storage.session.get(null)).length > 300) await clearCssCache();
});
async function start(lists) {
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  chrome.alarms.create('update', { delayInMinutes: 1, periodInMinutes: 720 });
  chrome.alarms.create('prune', { periodInMinutes: 15 });
  await chrome.action.setBadgeBackgroundColor({ color: '#c8451f' });
  await menus();
  await apply(lists);
}
chrome.runtime.onInstalled.addListener(() => start(true));
chrome.runtime.onStartup.addListener(() => start(false));
