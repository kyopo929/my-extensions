// Decides which drop to offer first. Pure functions, no Chrome APIs.
export const keyOf = c => [c.game, c.title, c.end].join('|').toLowerCase();
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const minutes = t => [...String(t).matchAll(/(\d+(?:\.\d+)?)\s*(day|hour|hr|minute|min)/gi)].reduce((n, m) => n + m[1] * ({ d: 1440, h: 60, m: 1 })[m[2][0].toLowerCase()], 0);

// Every open drop still to earn, best first. The ones not worth starting carry a "why".
export function rankAll({ list, live, done, got, claimed, open, games, now, progress = [], skip = {} }) {
  const order = games.map(g => g.toLowerCase()), words = (skip.words || []).map(w => w.toLowerCase()).filter(Boolean);
  return list.map(c => {
    const key = keyOf(c), mine = got[key] || [], left = c.rewards.filter((r, i) => !mine.includes(i));
    // Twitch's claimed list only has the reward's name, and several drops can share one.
    // Claimed since this drop began + nobody else gives that reward = certainly this one. Otherwise only "maybe".
    const hit = r => claimed.filter(x => same(x.name, r.name) && c.start && x.at >= c.start).length;
    const shared = r => list.filter(o => o.game === c.game && o.rewards.some(x => same(x.name, r.name))).length > 1;
    const still = left.filter(r => !(hit(r) && !shared(r)));
    const unwanted = r => (skip.emotes && /emote/i.test(r.type || '')) || (skip.badges && /badge/i.test(r.type || '')) || words.some(w => r.name.toLowerCase().includes(w));
    const wanted = still.filter(r => !unwanted(r));
    // Time still needed; progress only counts when the reward's name can't mean another drop
    const need = r => { const p = !shared(r) && progress.find(x => same(x.name, r.name)); return minutes(r.time) * (p ? 1 - Math.min(p.pct, 100) / 100 : 1); };
    const doable = wanted.filter(r => now + need(r) * 60e3 <= c.end);
    const pool = c.channels.length ? c.channels : open[c.game] || [], on = pool.filter(x => live[x.login]);
    const why = c.unlinked ? 'game account not linked' : !wanted.length ? 'rewards you skip' : !doable.length ? 'not enough time left' : '';
    const show = why ? (wanted.length ? wanted : still) : doable;
    return { ...c, key, why, only: c.channels.length > 0, pool: pool.map(x => x.login), pick: on[0] ? { login: on[0].login, name: on[0].name } : null, still: still.length, maybe: still.some(r => hit(r) && shared(r)),
      need: Math.max(0, ...show.map(need)), reward: show.map(r => r.name).join(', ') || c.title, time: show.at(-1)?.time || '' };
  }).filter(c => c.still && !done[c.key] && c.end > now && (!c.start || c.start <= now) && order.includes(c.game.toLowerCase()))
    .sort((a, b) => !!b.pick - !!a.pick || a.maybe - b.maybe || order.indexOf(a.game.toLowerCase()) - order.indexOf(b.game.toLowerCase()) || b.only - a.only || a.end - b.end);
}
export const rank = x => rankAll(x).filter(c => !c.why);
// Another drop the streamer you're already watching can give
export const sameStreamer = (drops, login, game) => drops.find(c => !c.maybe && c.game.toLowerCase() === game.toLowerCase() && (c.only ? c.pool.includes(login) : true));

// After claims: note which rewards of the drop being watched are finished
export function collectClaims({ list, got, done, names, drop, channel }) {
  for (const name of names) {
    const fits = list.filter(c => c.rewards.some((r, i) => same(r.name, name) && !(got[keyOf(c)] || []).includes(i)));
    const c = fits.find(c => keyOf(c) === drop) || fits.find(c => c.channels.some(x => x.login === channel)) || (fits.length === 1 ? fits[0] : null);
    if (!c) continue;
    const k = keyOf(c), i = c.rewards.findIndex((r, i) => same(r.name, name) && !(got[k] || []).includes(i));
    got[k] = [...(got[k] || []), i];
    if (got[k].length >= c.rewards.length) done[k] = Date.now();
  }
  return { got, done };
}

// Minutes still to watch for each unfinished reward of the drop that's playing. Twitch's progress is read every
// 10 minutes, so the time watched since then is taken off as well.
export function timeLeft({ drop, got = [], items = [], readAt = 0, started, now, paused = false }) {
  return drop.rewards.filter((r, i) => !got.includes(i)).map(r => {
    const p = items.find(x => same(x.name, r.name)), fresh = p && readAt >= started, total = minutes(r.time);
    const since = paused ? 0 : (now - (fresh ? readAt : started)) / 60e3;
    return { name: r.name, pct: p?.pct ?? null, left: Math.max(0, Math.round(total * (p ? 1 - Math.min(p.pct, 100) / 100 : 1) - since)) };
  });
}
export const spell = min => { min = Math.round(min); const h = Math.floor(min / 60), m = min % 60; return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' '); };
