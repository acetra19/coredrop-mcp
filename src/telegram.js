// Telegram bot for CalloutCore notifications. Starts only when TELEGRAM_BOT_TOKEN is set (read at runtime, .env loads late).
// Long polling (getUpdates), no webhook and no extra port. Optional public channel: TELEGRAM_CHANNEL (@name or -100… id).
// The bot never asks for or stores anything but the chat id of people who linked themselves with a one-time code.
const API = () => `${process.env.TELEGRAM_API_BASE || "https://api.telegram.org"}/bot${process.env.TELEGRAM_BOT_TOKEN}`; // base override only for local tests
export const tgEnabled = () => !!process.env.TELEGRAM_BOT_TOKEN;
let me = null;
export const botName = () => me?.username || null;

async function call(method, body) {
  const r = await fetch(`${API()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(method === 'getUpdates' ? 40_000 : 12_000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) { const e = new Error(j.description || `Telegram ${method} failed`); e.code = j.error_code; e.retry = j.parameters?.retry_after; throw e; }
  return j.result;
}

export const tgCall = (method, body) => call(method, body);
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export { esc as tgEsc };

// Outgoing queue: at most ~20 messages a second overall, one at a time; a blocked bot (403) reports back so the link is dropped.
const queue = []; let sending = false; let onBlocked = () => {};
export function send(chat, html, buttons) {
  if (!tgEnabled() || !chat) return;
  queue.push({ chat, html, buttons });
  if (!sending) drain();
}
/** A looping video (GIF style) with an HTML caption. Telegram fetches the URL once; later sends reuse its file_id. */
const animIds = new Map();
export function sendAnim(chat, url, html, buttons) {
  if (!tgEnabled() || !chat) return;
  queue.push({ chat, html, buttons, anim: url });
  if (!sending) drain();
}
async function drain() {
  sending = true;
  while (queue.length) {
    const m = queue.shift();
    try {
      const kb = m.buttons ? { reply_markup: { inline_keyboard: m.buttons } } : {};
      if (m.anim) {
        const r = await call('sendAnimation', { chat_id: m.chat, animation: animIds.get(m.anim) || m.anim, caption: m.html.slice(0, 1000), parse_mode: 'HTML', ...kb });
        const id = r?.animation?.file_id || r?.document?.file_id || r?.video?.file_id; if (id) animIds.set(m.anim, id);
      } else await call('sendMessage', { chat_id: m.chat, text: m.html.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true, ...kb });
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
const COMMANDS = {
  en: [{ command: 'open', description: 'Open questions you have not called yet' }, { command: 'me', description: 'Your points, place and streak' }, { command: 'settings', description: 'What I notify you about, language' }, { command: 'stop', description: 'Unlink and stop all messages' }],
  de: [{ command: 'open', description: 'Offene Fragen, die du noch nicht getippt hast' }, { command: 'me', description: 'Deine Punkte, Platz und Serie' }, { command: 'settings', description: 'Benachrichtigungen und Sprache' }, { command: 'stop', description: 'Trennen und keine Nachrichten mehr' }],
  ja: [{ command: 'open', description: 'まだ予想していない受付中の質問' }, { command: 'me', description: 'ポイント・順位・連続記録' }, { command: 'settings', description: '通知の設定と言語' }, { command: 'stop', description: '連携を解除して通知を停止' }],
  zh: [{ command: 'open', description: '你还没有预测的进行中问题' }, { command: 'me', description: '你的积分、排名和连续天数' }, { command: 'settings', description: '通知设置和语言' }, { command: 'stop', description: '解除连接并停止所有消息' }],
  nl: [{ command: 'open', description: 'Open vragen die je nog niet hebt voorspeld' }, { command: 'me', description: 'Je punten, plek en reeks' }, { command: 'settings', description: 'Meldingen en taal' }, { command: 'stop', description: 'Ontkoppelen en geen berichten meer' }],
};
const DESCRIPTIONS = {
  de: ['CalloutCore: Ergebnisse, Auszahlungen und Erinnerungen für deine Tipps auf Core.', 'Der CalloutCore-Bot schickt dir deine Ergebnisse, Preisauszahlungen und eine Erinnerung, bevor Fragen schließen. Verbinden: callout.coredrop.fun öffnen, mit CorePass anmelden und auf 🔔 Telegram tippen.'],
  ja: ['CalloutCore:Coreでのあなたの予想の結果・賞金・リマインダー。', 'CalloutCore Botは予想の結果、賞金の支払い、締切前のリマインダーを送ります。連携するには callout.coredrop.fun を開き、CorePassでログインして🔔 Telegramをタップしてください。'],
  zh: ['CalloutCore：你在 Core 上的预测结果、奖金和提醒。', 'CalloutCore Bot 会向你发送预测结果、奖金发放和问题截止前的提醒。连接方法：打开 callout.coredrop.fun，用 CorePass 登录，然后点击 🔔 Telegram。'],
  nl: ['CalloutCore: uitslagen, uitbetalingen en herinneringen voor je voorspellingen op Core.', 'De CalloutCore-bot stuurt je uitslagen, prijsuitbetalingen en een herinnering voordat vragen sluiten. Koppelen: open callout.coredrop.fun, log in met CorePass en tik op 🔔 Telegram.'],
};

export async function startBot(handlers) {
  if (!tgEnabled()) return false;
  onBlocked = handlers.blocked || onBlocked;
  try { me = await call('getMe'); } catch (e) { console.log('[tg] token rejected:', e.message); return false; }
  for (const [lang, c] of Object.entries(COMMANDS)) {
    await call('setMyCommands', { commands: c, ...(lang === 'en' ? {} : { language_code: lang }) }).catch(() => {});
    if (lang !== 'en') {
      await call('setMyShortDescription', { short_description: DESCRIPTIONS[lang][0], language_code: lang }).catch(() => {});
      await call('setMyDescription', { description: DESCRIPTIONS[lang][1], language_code: lang }).catch(() => {});
    }
  }
  console.log(`[tg] bot @${me.username} running`);
  let offset = 0;
  (async function loop() {
    for (;;) {
      try {
        const ups = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
        for (const u of ups) {
          offset = u.update_id + 1;
          try {
            if (u.callback_query) { const q = u.callback_query; await handlers.button?.(q.message?.chat?.id, q.data, q.from?.language_code); call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {}); continue; }
            const msg = u.message; if (!msg?.text || msg.chat?.type !== 'private') continue;
            const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
            const c = cmd.toLowerCase().replace(/@.*$/, '');
            const lc = msg.from?.language_code;
            if (c === '/start') await handlers.start(msg.chat.id, arg || '', lc);
            else if (c === '/stop') await handlers.stop(msg.chat.id, lc);
            else if (c === '/me') await handlers.me(msg.chat.id, lc);
            else if (c === '/open') await handlers.open(msg.chat.id, lc);
            else if (c === '/settings') await handlers.settings(msg.chat.id, lc);
            else await handlers.help(msg.chat.id, lc);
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
