// Messages with buttons through your own Telegram bot. Only the one chat you paired can control anything.
const get = async k => (await chrome.storage.local.get(k))[k];
const call = async (token, method, body = {}) => {
  try { return await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); } catch { return { ok: false, offline: true }; }
};
export const state = async () => { const t = await get('tg'); return t ? { bot: t.bot, code: t.chat ? '' : t.code, paired: !!t.chat } : null; };
export async function connect(token) {
  token = String(token).trim();
  if (!/^\d{6,}:[\w-]{30,}$/.test(token)) return { error: 'That doesn’t look like a bot key. It has numbers, a colon, then letters.' };
  const me = await call(token, 'getMe');
  if (!me.ok) return { error: me.offline ? 'Couldn’t reach Telegram. Try again.' : 'Telegram didn’t accept that key.' };
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
  await chrome.storage.local.set({ tg: { token, bot: me.result.username, code, chat: 0, offset: 0 } });
  await call(token, 'deleteWebhook');
  return { ok: true };
}
export const disconnect = () => chrome.storage.local.remove(['tg', 'tgOffers']);

// buttons: [{ text, go: { a: 'watch', ... } }], one per row. Telegram limits button data, so it only carries a short id.
export async function say(text, buttons = [], silent = false) {
  const t = await get('tg'); if (!t?.chat) return false;
  const offers = await get('tgOffers') || {}, rows = [];
  for (const b of buttons) { const id = crypto.randomUUID().slice(0, 8); offers[id] = { ...b.go, t: Date.now() }; rows.push([{ text: b.text, callback_data: id }]); }
  await chrome.storage.local.set({ tgOffers: Object.fromEntries(Object.entries(offers).sort((a, b) => b[1].t - a[1].t).slice(0, 60)) });
  const r = await call(t.token, 'sendMessage', { chat_id: t.chat, text, disable_notification: silent, link_preview_options: { is_disabled: true }, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
  return r.ok;
}

let polling = false;
export async function poll(handle) {
  if (polling) return; polling = true;
  try {
    const t = await get('tg'); if (!t) return;
    // Waits up to 20 seconds for a tap, so answers are quick without hammering Telegram
    const r = await call(t.token, 'getUpdates', { offset: t.offset, timeout: 20, allowed_updates: ['message', 'callback_query'] });
    for (const u of r.ok ? r.result : []) {
      const now = await get('tg'); if (now?.token !== t.token) return;
      await chrome.storage.local.set({ tg: { ...now, offset: u.update_id + 1 } });       // first, so a failure can't repeat an action
      const m = u.message, q = u.callback_query;
      if (m?.text && m.chat.type === 'private') {
        const text = m.text.trim();
        if (!now.chat) {
          if (text.split(/\s+/).pop() !== now.code) continue;
          await chrome.storage.local.set({ tg: { ...now, offset: u.update_id + 1, chat: m.chat.id, code: '' } });
          await say('Connected. I’ll message you here when a drop is ready to start.\n\n/drops what’s live now\n/status what’s playing\n/stop stop watching\n/quiet turn message sounds on or off');
        } else if (m.chat.id === now.chat && Date.now() / 1000 - m.date < 600) await handle({ command: text.toLowerCase().split(/[\s@]/)[0] });
      } else if (q && q.message?.chat.id === now.chat && q.from.id === now.chat) {
        const go = (await get('tgOffers') || {})[q.data], seen = await call(now.token, 'answerCallbackQuery', { callback_query_id: q.id, text: go ? 'On it' : 'That button is too old' });
        // Telegram refuses taps that waited too long (say, the computer was off): don't start something hours later
        if (go && seen.ok) await handle(go);
      }
    }
  } finally { polling = false; }
}
