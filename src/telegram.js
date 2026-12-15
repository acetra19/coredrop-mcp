// Telegram bot for CalloutCore notifications. Starts only when TELEGRAM_BOT_TOKEN is set (read at runtime, .env loads late).
// Long polling (getUpdates), no webhook and no extra port. Optional public channel: TELEGRAM_CHANNEL (@name or -100… id).
// The bot never asks for or stores anything but the chat id of people who linked themselves with a one-time code.
const API = () => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}`;
export const tgEnabled = () => !!process.env.TELEGRAM_BOT_TOKEN;
let me = null;
export const botName = () => me?.username || null;

async function call(method, body) {
  const r = await fetch(`${API()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(method === 'getUpdates' ? 40_000 : 12_000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) { const e = new Error(j.description || `Telegram ${method} failed`); e.code = j.error_code; e.retry = j.parameters?.retry_after; throw e; }
  return j.result;
}

const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export { esc as tgEsc };

// Outgoing queue: at most ~20 messages a second overall, one at a time; a blocked bot (403) reports back so the link is dropped.
const queue = []; let sending = false; let onBlocked = () => {};
export function send(chat, html, buttons) {
  if (!tgEnabled() || !chat) return;
  queue.push({ chat, html, buttons });
  if (!sending) drain();
}
async function drain() {
  sending = true;
  while (queue.length) {
    const m = queue.shift();
    try {
      await call('sendMessage', { chat_id: m.chat, text: m.html.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true, ...(m.buttons ? { reply_markup: { inline_keyboard: m.buttons } } : {}) });
    } catch (e) {
      if (e.code === 429) { queue.unshift(m); await new Promise((ok) => setTimeout(ok, (e.retry || 3) * 1000)); continue; }
      if (e.code === 403 || e.code === 400) onBlocked(m.chat);
      else console.log('[tg] send', e.message);
    }
    await new Promise((ok) => setTimeout(ok, 60));
  }
  sending = false;
}
export const channel = (html, buttons) => { if (process.env.TELEGRAM_CHANNEL) send(process.env.TELEGRAM_CHANNEL, html, buttons); };

/** Start polling. handlers: { start(chat, code, from), stop(chat), me(chat), open(chat), blocked(chat) } */
export async function startBot(handlers) {
  if (!tgEnabled()) return false;
  onBlocked = handlers.blocked || onBlocked;
  try { me = await call('getMe'); } catch (e) { console.log('[tg] token rejected:', e.message); return false; }
  await call('setMyCommands', { commands: [
    { command: 'open', description: 'Open questions you have not called yet' },
    { command: 'me', description: 'Your points, place and streak' },
    { command: 'settings', description: 'What I notify you about' },
    { command: 'stop', description: 'Unlink and stop all messages' },
  ] }).catch(() => {});
  console.log(`[tg] bot @${me.username} running`);
  let offset = 0;
  (async function loop() {
    for (;;) {
      try {
        const ups = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
        for (const u of ups) {
          offset = u.update_id + 1;
          try {
            if (u.callback_query) { const q = u.callback_query; await handlers.button?.(q.message?.chat?.id, q.data); call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {}); continue; }
            const msg = u.message; if (!msg?.text || msg.chat?.type !== 'private') continue;
            const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
            const c = cmd.toLowerCase().replace(/@.*$/, '');
            if (c === '/start') await handlers.start(msg.chat.id, arg || '');
            else if (c === '/stop') await handlers.stop(msg.chat.id);
            else if (c === '/me') await handlers.me(msg.chat.id);
            else if (c === '/open') await handlers.open(msg.chat.id);
            else if (c === '/settings') await handlers.settings(msg.chat.id);
            else await handlers.help(msg.chat.id);
          } catch (e) { console.log('[tg] handler', e.message); }
        }
      } catch (e) {
        if (e.code === 401) { console.log('[tg] token no longer valid, bot stopped'); return; }
        await new Promise((ok) => setTimeout(ok, 5000));
      }
    }
  })();
  return true;
}
