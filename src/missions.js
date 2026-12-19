// CalloutCore daily missions: one set per day for everyone, picked from a pool by a seed of the day.
// The daily question is always in; the rest rotates, never repeats yesterday's, and only contains what can really be done that day.
import crypto from 'node:crypto';

const DAY = 86400_000;
const topic = (id, cat, icon) => ({ id, group: 'topic', icon, n: 1, cat, match: (m, c) => c(m) === cat, en: `Call or update a ${cat} question`, de: `Tippe oder ändere eine ${cat}-Frage`, ja: `${cat}の質問を予想または更新`, zh: `预测或更新一个 ${cat} 问题`, nl: `Voorspel of wijzig een ${cat}-vraag` });
/** match: which questions count (progress = different questions touched today), or a special key counted by the caller. */
export const POOL = [
  { id: 'daily', icon: '🗓', n: 1, match: (m) => String(m.series || '').startsWith('d-'), en: "Call today's daily question", de: 'Tippe die Tagesfrage', ja: '今日の質問を予想する', zh: '预测今天的每日问题', nl: 'Voorspel de dagvraag van vandaag' },
  { id: 'touch3', group: 'touch', icon: '🎯', n: 3, match: () => true, en: 'Call or update 3 questions', de: 'Tippe oder ändere 3 Fragen', ja: '3つの質問を予想または更新', zh: '预测或更新 3 个问题', nl: 'Voorspel of wijzig 3 vragen' },
  { id: 'touch5', group: 'touch', icon: '🚀', n: 5, match: () => true, en: 'Call or update 5 questions', de: 'Tippe oder ändere 5 Fragen', ja: '5つの質問を予想または更新', zh: '预测或更新 5 个问题', nl: 'Voorspel of wijzig 5 vragen' },
  { id: 'reason', icon: '💬', n: 1, special: 'reasons', en: 'Write a reason for one of your calls', de: 'Schreib eine Begründung zu einem Tipp', ja: '予想に理由を1つ書く', zh: '为你的一个预测写下理由', nl: 'Schrijf een reden bij een van je voorspellingen' },
  { id: 'topics3', group: 'touch', icon: '🧭', n: 3, special: 'topics', en: 'Call or update questions from 3 different topics', de: 'Tippe oder ändere Fragen aus 3 verschiedenen Themen', ja: '3つの異なるトピックの質問を予想または更新', zh: '预测或更新 3 个不同主题的问题', nl: "Voorspel of wijzig vragen uit 3 verschillende thema's" },
  { id: 'update2', icon: '🔁', n: 2, special: 'updates', en: 'Rethink 2 of your calls and update them', de: 'Überdenke 2 deiner Tipps und ändere sie', ja: '自分の予想を2つ見直して更新', zh: '重新思考并更新你的 2 个预测', nl: 'Heroverweeg 2 van je voorspellingen en pas ze aan' },
  { id: 'number', icon: '🔢', n: 1, match: (m) => m.type === 'number', en: 'Call or update a number question', de: 'Tippe oder ändere eine Zahlenfrage', ja: '数字の質問を1つ予想または更新', zh: '预测或更新一个数值题', nl: 'Voorspel of wijzig een getalvraag' },
  { id: 'soon', icon: '⏳', n: 1, match: (m, c, at) => Date.parse(m.closesAt) - at <= 7 * DAY, en: 'Call or update a question that closes within 7 days', de: 'Tippe oder ändere eine Frage, die in den nächsten 7 Tagen schließt', ja: '7日以内に締め切られる質問を予想または更新', zh: '预测或更新一个 7 天内截止的问题', nl: 'Voorspel of wijzig een vraag die binnen 7 dagen sluit' },
  topic('t_xcb', 'XCB', '◆'), topic('t_ctn', 'CTN', '◇'), topic('t_dockie', 'dOckie', '🐕'), topic('t_qpon', 'QPON', '🎟'), topic('t_fun', 'Fun', '🎲'),
];
const byId = Object.fromEntries(POOL.map((x) => [x.id, x]));
/** Usually 3, sometimes 4, rarely 5. More missions = more bonus points. */
export const BONUS = { 3: 10, 4: 15, 5: 25 };

function rng(seed) { let i = 0; return () => crypto.createHash('sha256').update(seed + '|' + i++).digest().readUInt32BE(0) / 2 ** 32; }

/** Mission ids of a day. open = open questions, catOf(m) = topic, before = yesterday's ids. */
export function pickMissions(day, open, catOf, before = [], now = Date.now()) {
  const r = rng('missions|' + day); const x = r(); const want = x < 0.04 ? 5 : x < 0.16 ? 4 : 3;
  const safe = open.filter((m) => Date.parse(m.closesAt) > now + DAY); // still open when the day ends
  const can = (p) => p.special === 'topics' ? new Set(safe.map(catOf)).size >= 4 : p.special ? safe.length >= 3 : safe.filter((m) => p.match(m, catOf, now)).length >= p.n;
  const rest = POOL.filter((p) => p.id !== 'daily' && can(p)).map((p) => [r(), p]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const out = ['daily'], groups = new Set();
  for (const pass of [(p) => !before.includes(p.id), () => true]) for (const p of rest) {
    if (out.length >= want) break;
    if (out.includes(p.id) || (p.group && groups.has(p.group)) || !pass(p)) continue;
    out.push(p.id); if (p.group) groups.add(p.group);
  }
  return out;
}

/** Progress of one caller. touched = [{ m, at }] today, updated = set of question ids changed today, reasons = count. */
export function progress(ids, { touched, updated, reasons }, catOf) {
  return ids.map((id) => {
    const p = byId[id]; let v;
    if (p.special === 'reasons') v = reasons;
    else if (p.special === 'updates') v = updated.size;
    else if (p.special === 'topics') v = new Set(touched.map((t) => catOf(t.m))).size;
    else v = new Set(touched.filter((t) => p.match(t.m, catOf, t.at)).map((t) => t.m.id)).size;
    return { id, icon: p.icon, n: p.n, v: Math.min(p.n, v) };
  });
}
export const missionText = (id, lang) => byId[id][lang] || byId[id].en;
/** Does touching this question help the mission? (for the jump link) */
export const helps = (id, m, catOf, now = Date.now()) => { const p = byId[id]; return p.match ? p.match(m, catOf, now) : true; };
