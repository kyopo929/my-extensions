import { checkUpdate } from './update.js';
import { rankAll, keyOf, collectClaims, sameStreamer, timeLeft, spell } from './rank.js';
import * as tg from './telegram.js';
const DEFAULTS = { games: [], hours: 4, minimize: true, volume: 3, claim: true, tell: true, silent: false, skipEmotes: false, skipBadges: false, skipWords: '' };
const get = async k => (await chrome.storage.local.get(k))[k];
const settings = async () => ({ ...DEFAULTS, ...await get('settings') });
const session = () => get('session');
const setSession = s => s ? chrome.storage.local.set({ session: s }) : chrome.storage.local.remove('session');
const INVENTORY = 'https://www.twitch.tv/drops/inventory';
const slug = g => g.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.:!?,&]/g, m => m === '&' ? 'and' : '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const gameUrl = g => `https://www.twitch.tv/directory/category/${encodeURIComponent(slug(g))}?filter=drops`;
const RESERVED = new Set(['directory', 'drops', 'settings', 'videos', 'search', 'downloads', 'jobs', 'turbo', 'subscriptions', 'wallet', 'inventory', 'p', 'login', 'signup', 'following', 'friends', 'prime']);
const channelOf = url => { try { const u = new URL(url), p = u.pathname.split('/').filter(Boolean); return u.hostname === 'www.twitch.tv' && p.length === 1 && !RESERVED.has(p[0].toLowerCase()) ? p[0].toLowerCase() : ''; } catch { return ''; } };
const notify = (id, title, message, buttons = []) => chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/128.png', title, message, buttons, requireInteraction: buttons.length > 0 });
const awake = on => { try { on ? chrome.power.requestKeepAwake('system') : chrome.power.releaseKeepAwake(); } catch {} };   // the screen may still turn off or lock
const message = async (text, buttons, quiet = false) => tg.say(text, buttons, quiet || (await settings()).silent);
// Enough time for the drop plus slack for ads and hiccups
const limitFor = (need, hours) => Date.now() + (need ? need * 1.25 * 60e3 + 45 * 60e3 : hours * 3600e3);
const log = async text => { const l = await get('log') || []; l.unshift({ t: Date.now(), text }); await chrome.storage.local.set({ log: l.slice(0, 40) }); };

async function start({ tabId, login, game = '', drop = '' }) {
  const o = await settings();
  if (login && !/^\w{2,30}$/.test(login)) throw new Error('That is not a channel name');
  let windowId, channel = login;
  if (login) {
    if (await session()) await stop(`Switched to ${login}`, { close: true });
    const w = await chrome.windows.create({ url: `https://www.twitch.tv/${login}`, width: 720, height: 520, focused: false });
    windowId = w.id; tabId = w.tabs[0].id;
  } else {
    const tab = await chrome.tabs.get(tabId); channel = channelOf(tab.url);
    if (!channel) throw new Error('Open a live channel first');
    if (await session()) await stop('Switched to another stream');
    windowId = tab.windowId;
    if ((await chrome.tabs.query({ windowId })).length > 1) windowId = (await chrome.windows.create({ tabId, width: 720, height: 520, focused: false })).id;
  }
  await chrome.tabs.update(tabId, { autoDiscardable: false });
  const target = drop && (await ranked()).find(c => c.key === drop);
  // The window is only minimized once the video is really playing
  await setSession({ tabId, windowId, own: !!login, channel, game, drop, tuck: o.minimize, started: Date.now(), ends: limitFor(target?.need, o.hours), title: target?.reward || '', lastMove: Date.now(), beat: Date.now(), seen: {} });
  chrome.tabs.sendMessage(tabId, { what: 'quiet', volume: o.volume }).catch(() => {});
  awake(true);
  chrome.alarms.create('beat', { periodInMinutes: 1 });
  chrome.alarms.create('inventory', { delayInMinutes: 2, periodInMinutes: 10 });
  chrome.action.setBadgeBackgroundColor({ color: '#17635f' }); chrome.action.setBadgeText({ text: 'on' });
  await log(`Started watching ${channel}`);
}
async function stop(why, { tell = false, close = false, byUser = false } = {}) {
  const s = await session(); if (!s) return;
  await setSession(null); awake(false);
  await chrome.alarms.clear('beat'); await chrome.alarms.clear('inventory');
  if (s.invTab) await chrome.tabs.remove(s.invTab).catch(() => {});
  // Streams the extension opened are closed. One of your own tabs is paused, never turned up, unless you pressed Stop yourself.
  if (close || s.own) await chrome.tabs.remove(s.tabId).catch(() => {}); else chrome.tabs.sendMessage(s.tabId, { what: byUser ? 'loud' : 'pause' }).catch(() => {});
  chrome.action.setBadgeText({ text: '' }); await log(why);
  if (tell) await offerNext(why);
}

// ---- which streamers count -------------------------------------------------
const CAMPAIGNS = 'https://www.twitch.tv/drops/campaigns', SCAN_EVERY = 6 * 3600e3, LIVE_EVERY = 4 * 60e3;
// Opens Twitch's own campaigns page in a background tab; twitch.js reads it and the tab closes again.
async function scan(force = false) {
  const { games } = await settings(), c = await get('campaigns');
  if (!force && c && Date.now() - c.t < SCAN_EVERY && games.every(g => c.for.includes(g))) return;
  const busy = await get('scan'); if (busy && Date.now() - busy.t < 90e3) return;
  const tab = await chrome.tabs.create({ url: CAMPAIGNS, active: false });
  await chrome.storage.local.set({ scan: { tabId: tab.id, t: Date.now(), for: games } });
  chrome.alarms.create('scan-timeout', { delayInMinutes: 1.5 });
}
async function scanned(m, tabId) {
  const b = await get('scan'); if (b?.tabId !== tabId) return;
  if (m.page === 'campaigns') {
    if (m.signedOut || !m.allGames.length) { await chrome.storage.local.set({ scanError: m.signedOut ? 'Sign in to Twitch, then refresh.' : 'Couldn’t read Twitch’s campaigns page. Its layout may have changed.' }); return endScan(tabId); }
    await chrome.storage.local.set({ campaigns: { t: Date.now(), for: b.for, list: m.list }, allGames: m.allGames, scanError: '' });
    // Drops any streamer can give: look up a few live channels in each of those games
    const todo = [...new Map(m.list.filter(c => !c.channels.length && c.dir).map(c => [c.game, c.dir])).entries()].slice(0, 6);
    await chrome.storage.local.set({ scan: { ...b, t: Date.now(), todo }, open: {} });
    return nextDir(tabId);
  }
  if (m.page === 'directory' && b.now) {
    const open = await get('open') || {}; open[b.now] = m.channels; await chrome.storage.local.set({ open, openAt: Date.now() });
    return nextDir(tabId);
  }
}
async function nextDir(tabId) {
  const b = await get('scan'), n = b?.todo?.shift(); if (!n) return endScan(tabId);
  await chrome.storage.local.set({ scan: { ...b, t: Date.now(), now: n[0] } });
  await chrome.tabs.update(tabId, { url: n[1] });
}
async function endScan(tabId) {
  const b = await get('scan');
  await chrome.alarms.clear('scan-timeout'); await chrome.storage.local.remove('scan');
  if (tabId) await chrome.tabs.remove(tabId).catch(() => {});
  await checkLive(true);
  // A game added while the page was being read needs another look
  if (b && (await settings()).games.some(g => !b.for.includes(g))) await scan(true);
}
async function checkLive(force = false) {
  const old = await get('live') || { t: 0, on: {} };
  if (!force && Date.now() - old.t < LIVE_EVERY) return old;
  const { campaigns, done = {}, open = {} } = await chrome.storage.local.get(['campaigns', 'done', 'open']);
  const names = [...new Set([...(campaigns?.list || []).filter(c => !done[keyOf(c)] && c.end > Date.now()).flatMap(c => c.channels.map(x => x.login)), ...Object.values(open).flat().map(x => x.login)])].slice(0, 60);
  const on = {}, q = names.slice();
  await Promise.all(Array.from({ length: 5 }, async () => { for (let n; (n = q.shift());) try { on[n] = (await (await fetch(`https://www.twitch.tv/${n}`, { credentials: 'omit' })).text()).includes('isLiveBroadcast'); } catch { on[n] = old.on[n] || false; } }));
  const live = { t: Date.now(), on }; await chrome.storage.local.set({ live }); return live;
}
async function allRanked() {
  const x = await chrome.storage.local.get(['campaigns', 'live', 'done', 'got', 'claimed', 'open', 'progress']), o = await settings();
  return rankAll({ list: x.campaigns?.list || [], live: x.live?.on || {}, done: x.done || {}, got: x.got || {}, claimed: x.claimed || [], open: x.open || {}, games: o.games, now: Date.now(), progress: x.progress?.items || [], skip: { emotes: o.skipEmotes, badges: o.skipBadges, words: o.skipWords.split(',').map(w => w.trim()) } });
}
const ranked = async () => (await allRanked()).filter(c => !c.why);
const nice = spell;
async function remaining() {
  const s = await session(); if (!s?.drop) return [];
  const x = await chrome.storage.local.get(['campaigns', 'got', 'progress']), drop = x.campaigns?.list.find(c => keyOf(c) === s.drop);
  return drop ? timeLeft({ drop, got: x.got?.[s.drop], items: x.progress?.items, readAt: x.progress?.t, started: s.since || s.started, now: Date.now(), paused: !!s.down }) : [];
}
const buttonFor = c => ({ text: `Watch ${c.pick.name}: ${c.reward}`.slice(0, 60), go: { a: 'watch', login: c.pick.login, game: c.game, drop: c.key } });
async function offer(id, title, body, list) {
  const c = list[0];
  await chrome.storage.local.set({ [`offer.${id}`]: buttonFor(c).go });
  notify(id, title, body, [{ title: `Watch ${c.pick.name}` }]);
  await message(`${title}\n${body}`, list.slice(0, 3).map(buttonFor));
}
async function offerNext(why) {
  await checkLive(true); const list = (await ranked()).filter(x => x.pick), c = list[0];
  if (c) return offer('next', why, `Next: ${c.reward} (${c.game}) on ${c.pick.name}, about ${nice(c.need)}.`, list);
  notify('ended', why, 'No other eligible streamer for your games is live right now.');
  await message(`${why}\nNothing else is live for your games right now. I’ll tell you when something is.`);
}
// Taps and commands from Telegram
async function onPhone(m) {
  if (m.a === 'stop' || m.command === '/stop') { const s = await session(); await stop('Stopped from your phone'); return message(s ? 'Stopped.' : 'Nothing was playing.'); }
  if (m.a === 'watch') {
    const on = (await checkLive(true)).on[m.login];
    if (!on) { const list = (await ranked()).filter(c => c.pick); return message(`${m.login} is no longer live.${list.length ? ' These are:' : ''}`, list.slice(0, 4).map(buttonFor)); }
    if ((await get('done') || {})[m.drop]) return message('You already have that drop.');
    try { await start(m); } catch (e) { return message(`Couldn’t start it: ${e.message}`); }
    return message(`Watching ${m.login}. I’ll tell you when it’s done.`, [{ text: 'Stop', go: { a: 'stop' } }], true);
  }
  if (m.command === '/status') {
    const s = await session(), left = await remaining(), clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (!s) return message('Nothing is playing. Send /drops to see what’s live.');
    const lines = [`Watching ${s.channel}${s.title ? ` for ${s.title}` : ''}.`];
    for (const x of left) lines.push('', ...(left.length > 1 ? [x.name] : []), x.left > 0 ? `About ${spell(x.left)} left, done around ${clock(Date.now() + x.left * 60e3)}` : 'Should be done. I’ll claim it at the next check.', ...(x.pct != null ? [`${x.pct}% at Twitch’s last count`] : []));
    if (!left.length) lines.push('', `You started this one yourself, so I don’t know which drop it’s for. It stops at ${clock(s.ends)}.`);
    if (s.down) lines.push('', 'The stream isn’t playing right now, so the time isn’t counting. I’m waiting for it to come back.');
    return message(lines.join('\n'), [{ text: 'Stop', go: { a: 'stop' } }]);
  }
  if (m.command === '/drops') {
    await scan(); await checkLive();
    const list = (await ranked()).filter(c => c.pick);
    return message(list.length ? 'Live now:\n' + list.slice(0, 6).map(c => `• ${c.reward} (${c.game}), ${nice(c.need)}, ends ${new Date(c.end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`).join('\n') : 'Nothing for your games is live right now.', list.slice(0, 6).map(buttonFor));
  }
  if (m.command === '/quiet') { const o = await settings(); await chrome.storage.local.set({ settings: { ...o, silent: !o.silent } }); return message(o.silent ? 'Message sounds are on.' : 'Messages will arrive silently.'); }
  if (m.command) return message('/drops what’s live now\n/status what’s playing\n/stop stop watching\n/quiet turn message sounds on or off');
}
// While nothing is playing: say so when a streamer-only drop becomes available
async function watchOut() {
  const o = await settings(); if (!o.tell || !o.games.length || await session()) return;
  await scan(); await checkLive();
  const told = await get('told') || {}, list = (await ranked()).filter(x => x.pick), c = list.find(x => x.only && !(Date.now() - told[x.key] < 12 * 3600e3));
  if (!c) return;
  await chrome.storage.local.set({ told: { ...told, [c.key]: Date.now() } });
  await offer('live', `${c.pick.name} is live`, `${c.reward} (${c.game}) only drops on ${c.channels.length === 1 && !c.more ? 'this channel' : 'certain channels'}. About ${nice(c.need)}.`, [c]);
}
// The stream went quiet: give the same streamer 15 minutes to come back before giving up
async function checkOn(s) {
  const down = s.down || Date.now(), tries = s.tries || 0;
  if (Date.now() - down > 15 * 60e3 || tries >= 4) return stop(`${s.channel} is no longer playing`, { tell: true });
  let on = false; try { on = (await (await fetch(`https://www.twitch.tv/${s.channel}`, { credentials: 'omit' })).text()).includes('isLiveBroadcast'); } catch {}
  const again = on && Date.now() - (s.retried || 0) > 3 * 60e3;
  const cur = await session(); if (cur?.tabId !== s.tabId) return;
  await setSession({ ...cur, down, tries: tries + (again ? 1 : 0), ...(again ? { retried: Date.now() } : {}) });
  if (again) { await log(`Reloading ${s.channel}`); await chrome.tabs.reload(s.tabId).catch(() => {}); }
}
async function openInventory() {
  const s = await session(); if (!s) return;
  if (s.invTab) await chrome.tabs.remove(s.invTab).catch(() => {});
  const tab = await chrome.tabs.create({ windowId: s.windowId, url: INVENTORY, active: false });
  await setSession({ ...await session(), invTab: tab.id });
}
async function onInventory(m, tabId) {
  const s = await session(), o = await settings();
  if (m.items.length) await chrome.storage.local.set({ progress: { t: Date.now(), items: m.items } });
  if (m.signedOut) notify('login', 'Sign in to Twitch', 'Drops only count while you are signed in.');
  if (m.done.length) await chrome.storage.local.set({ claimed: m.done });
  if (m.claimed.length) {
    const x = await chrome.storage.local.get(['campaigns', 'got', 'done']);
    await chrome.storage.local.set(collectClaims({ list: x.campaigns?.list || [], got: x.got || {}, done: x.done || {}, names: m.claimed, drop: s?.drop, channel: s?.channel }));
  }
  for (const name of m.claimed) { await log(`Claimed ${name}`); notify('c' + Date.now(), 'Drop claimed', name); await message(`Claimed: ${name}`, [], true); }
  if (m.waiting && !m.claimed.length) notify('ready', 'A drop is ready to claim', 'Open your inventory to claim it.', [{ title: 'Open inventory' }]);
  if (!s || s.invTab !== tabId) return;
  const seen = Object.fromEntries(m.items.map(i => [i.name, i.pct]));
  const moved = !m.items.length || Object.entries(seen).some(([k, v]) => s.seen[k] !== v);
  const next = { ...s, seen, invTab: null, lastMove: moved ? Date.now() : s.lastMove };
  if (!moved && Date.now() - s.lastMove > 25 * 60e3 && !s.warned) {
    next.warned = true;
    // Some campaigns ignore a minimized window: bring it back small, without stealing focus.
    await chrome.windows.update(s.windowId, { state: 'normal', focused: false }).catch(() => {});
    await chrome.tabs.update(s.tabId, { active: true }).catch(() => {});
    notify('stall', 'Drop progress is not moving', 'I brought the stream window back in case Twitch ignores it while minimized. The channel may also not have drops on.', []);
    await message(`Progress on ${s.channel} isn’t moving. I brought its window back in case Twitch ignores it while minimized.`, [{ text: 'Stop', go: { a: 'stop' } }]);
    await log('Progress stopped moving');
  }
  await setSession(next); await chrome.tabs.remove(tabId).catch(() => {});
  if (s.drop && (await get('done') || {})[s.drop]) {
    const more = sameStreamer(await ranked(), s.channel, s.game);              // same streamer, so nothing to ask
    if (!more) return stop(`Finished: ${s.title || 'that drop'}`, { tell: true });
    await setSession({ ...await session(), drop: more.key, title: more.reward, since: Date.now(), ends: limitFor(more.need), lastMove: Date.now(), warned: false });
    await log(`Staying on ${s.channel} for ${more.reward}`);
    await message(`Staying on ${s.channel} for ${more.reward}, about ${nice(more.need)} more.`, [], true);
  }
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  const tabId = sender.tab?.id;
  const run = {
    hello: async () => { const s = await session(), o = await settings(), b = await get('scan'); return { quiet: s?.tabId === tabId ? o.volume : null, claim: o.claim, games: o.games, scan: b?.tabId === tabId }; },
    beat: async () => {
      const s = await session(); if (s?.tabId !== tabId) return;
      if (channelOf(m.url) !== s.channel) return stop(`${s.channel} ended or sent you to another page`, { tell: true });
      if (!m.playing) return;
      const next = { ...s, beat: Date.now(), tuck: false, down: 0, ...(s.down ? {} : { tries: 0 }) };
      if (s.game && m.game && m.game.toLowerCase() !== s.game.toLowerCase() && !s.other) { next.other = true; notify('other', `${s.channel} is playing ${m.game}`, `Your drop needs ${s.game}, so this may not count.`); }
      await setSession(next);
      if (s.tuck) await chrome.windows.update(s.windowId, { state: 'minimized' }).catch(() => {});
    },
    inventory: () => onInventory(m, tabId),
    scanned: () => scanned(m, tabId),
    state: async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return { settings: await settings(), session: await session(), progress: await get('progress'), drops: await allRanked(), left: await remaining(), tg: await tg.state(), allGames: await get('allGames') || [], scanning: !!await get('scan'), scanError: await get('scanError') || '', scannedAt: (await get('campaigns'))?.t, log: await get('log') || [], tabId: tab?.id, channel: channelOf(tab?.url || '') };
    },
    start: () => start(m).then(() => true),
    refresh: () => scan(m.force),
    tgConnect: async () => { const x = await tg.connect(m.token); if (x.ok) tg.poll(onPhone); return x; },
    tgOff: tg.disconnect, tgPoll: () => tg.poll(onPhone).then(() => tg.state()),
    tgTest: () => message('Test from Drops Helper. It works.'),
    checkLive: () => checkLive(),
    done: async () => { const done = await get('done') || {}; if (m.on) done[m.key] = Date.now(); else delete done[m.key]; await chrome.storage.local.set({ done }); },
    stop: () => stop('Stopped by you', { byUser: true }),
    show: async () => { const s = await session(); if (s) await chrome.windows.update(s.windowId, { state: 'normal', focused: true }); },
    find: async () => { const c = (await get('campaigns'))?.list.find(x => x.game.toLowerCase() === m.game.toLowerCase() && x.dir); await chrome.tabs.create({ url: c?.dir || gameUrl(m.game) }); },
    openInventory: () => chrome.tabs.create({ url: INVENTORY }),
    save: async () => chrome.storage.local.set({ settings: { ...await settings(), ...m.settings } }),
    update: () => checkUpdate(m.force),
  }[m.what];
  if (!run) return;
  Promise.resolve().then(run).then(r => reply(r ?? null), e => reply({ error: e.message }));
  return true;
});
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name === 'update') return checkUpdate();
  if (a.name === 'watch-out') return watchOut();
  if (a.name === 'scan-timeout') { const b = await get('scan'); return b && endScan(b.tabId); }
  if (a.name === 'phone') return tg.poll(onPhone);
  const s = await session(); if (!s) return;
  awake(true);
  if (Date.now() > s.ends) return stop('Time limit reached', { tell: true });
  if (a.name === 'beat' && Date.now() - s.beat > 3 * 60e3) return checkOn(s);
  if (a.name === 'inventory') await openInventory();
});
chrome.tabs.onRemoved.addListener(async id => { if ((await session())?.tabId === id) await stop('The stream tab was closed'); });
chrome.notifications.onButtonClicked.addListener(async id => {
  chrome.notifications.clear(id);
  if (id === 'ready') return chrome.tabs.create({ url: INVENTORY });
  const o = await get(`offer.${id}`); if (o) await start(o);
});
const alarms = () => {
  chrome.alarms.create('phone', { periodInMinutes: 0.5 });
  chrome.alarms.create('watch-out', { delayInMinutes: 2, periodInMinutes: 20 });
  chrome.alarms.create('update', { delayInMinutes: 1, periodInMinutes: 720 });
  chrome.storage.local.remove('scan');
};
chrome.runtime.onStartup.addListener(async () => { alarms(); await stop('Chrome was restarted'); });
chrome.runtime.onInstalled.addListener(async d => {
  alarms();
  if (d.reason === 'install') chrome.runtime.openOptionsPage();     // asks which games you want
  // Coming from an older version: read the campaigns again, since newer ones note more about each drop
  else if ((await settings()).games.length) await scan(true);
});
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });     // the bot key stays out of reach of page scripts
