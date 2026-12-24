// Adds products to Tally's Wishlist (table wish_links; the Tally Windows app then reads the price on its hourly check).
const URL_ = 'https://tvygsmhbrjsjgnnvdgns.supabase.co', KEY = 'sb_publishable_Ni3DpOM242PEEpRIa-Ss9w_tMCjInmR';

// ---- the address Tally keeps for a link. Must match cleanUrl / storeOf / linkKey in Tally's src/wish.js
const AMZ = /^(?:www\.)?amazon\.([a-z.]+)$/i, ASIN = /\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin)\/([A-Z0-9]{10})(?:[/?#]|$)/i;
const DROP = /^(utm_.*|ref|ref_|tag|psc|smid|spm|fbclid|gclid|_encoding|pd_rd_.*|pf_rd_.*|content-id|qid|sr|keywords|crid|sprefix|th|linkcode|linkid|camp|creative|ascsubtag|srsltid|_pos|_sid|_ss|_psq|_v)$/i;
export function cleanUrl(u) {
  const x = new URL(u), m = AMZ.test(x.hostname) && x.pathname.match(ASIN);
  if (m) return 'https://' + x.hostname.replace(/^(?!www\.)/, 'www.') + '/dp/' + m[1].toUpperCase();
  [...x.searchParams.keys()].forEach(k => { if (DROP.test(k)) x.searchParams.delete(k); });
  x.hash = ''; return x.href.replace(/\?$/, '');
}
export const storeOf = u => new URL(u).hostname.replace(/^www\./, '').toLowerCase();
export function linkKey(u) {
  const x = new URL(u), m = AMZ.test(x.hostname) && x.pathname.match(ASIN);
  if (m) return 'amz:' + x.hostname.match(AMZ)[1].replace(/^com\./, '') + ':' + m[1].toUpperCase();
  return cleanUrl(u).replace(/^https?:\/\/(www\.)?/i, '').toLowerCase();
}

// ---- sign-in. Kept in the extension's own database, which web pages and page scripts can't reach.
const db = () => new Promise((ok, no) => { const r = indexedDB.open('tally', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, f) => { const d = await db(); try { return await new Promise((ok, no) => { const r = f(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
const getS = () => kv('readonly', o => o.get('session')), setS = v => kv('readwrite', o => v ? o.put(v, 'session') : o.delete('session'));
const auth = async (path, body) => {
  const r = await fetch(`${URL_}/auth/v1/${path}`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j };
};
const keep = j => setS({ access: j.access_token, refresh: j.refresh_token, until: Date.now() + (j.expires_in - 60) * 1000, email: j.user?.email || '' });
const offline = { error: 'Couldn’t reach Tally. Try again.' };
export const who = async () => (await getS())?.email || '';
export async function sendCode(email) {
  try { const r = await auth('otp', { email, create_user: false }); return r.ok ? { ok: true } : { error: r.status === 429 ? 'Too many emails asked for. Wait a minute and try again.' : 'Tally didn’t accept that email.' }; } catch { return offline; }
}
export async function verify(email, code) {
  // The email holds a link; its token works here without opening it. A plain code works too.
  let body = { type: 'email', email, token: String(code).replace(/\s/g, '') };
  if (/token/.test(body.token)) try { const q = new URL(body.token).searchParams, h = q.get('token_hash') || q.get('token'); if (!h) throw 0; body = { type: q.get('type') || 'email', token_hash: h }; } catch { return { error: 'That isn’t the whole link. Copy it again.' }; }
  try { const r = await auth('verify', body); if (!r.ok || !r.j.access_token) return { error: 'That link has expired or was already used. Ask for a new one.' }; await keep(r.j); return { ok: true }; } catch { return offline; }
}
export async function signOut() {
  const s = await getS(); await setS(null);
  if (s) await fetch(`${URL_}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${s.access}` } }).catch(() => {});
}
let refreshing;
async function token() {
  const s = await getS(); if (!s) return '';
  if (Date.now() < s.until) return s.access;
  refreshing ||= (async () => {
    const r = await auth('token?grant_type=refresh_token', { refresh_token: s.refresh });
    if (r.ok) { await keep(r.j); return r.j.access_token; }
    if (r.status >= 400 && r.status < 500 && r.status !== 429) await setS(null);
    return '';
  })().finally(() => { refreshing = null; });
  return refreshing;
}
export async function save({ url, name, img }) {
  try {
    const t = await token(); if (!t) return { error: 'Sign in to Tally first', signIn: true };
    const id = linkKey(url), row = { id, item: id, url: cleanUrl(url), store: storeOf(url), name: String(name || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null, img: /^https:/.test(img || '') ? img : null, meta: { src: 'manual' } };
    const r = await fetch(`${URL_}/rest/v1/wish_links?on_conflict=user_id,id`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${t}`, 'content-type': 'application/json', prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(row) });
    if (!r.ok) return { error: 'Tally couldn’t save it' };
    return { ok: (await r.json()).length ? 'Saved to your Wishlist' : 'Already on your Wishlist' };
  } catch { return offline; }
}
