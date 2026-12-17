// Daily fun questions (17.12., Flo: no pure luck, only things a player can judge). One a day, rotating through four
// topics by date; settles itself from prices and the call log. dOckie Hook only once, at Christmas (Flo).
const DAY = 86400_000;
let hook = null; // set by hook.js: (day 'YYYY-MM-DD', UTC) => { best } | null
export function setHookStats(fn) { hook = fn; }
export const isFun = (k) => String(k || '').startsWith('fun_');

const utcDay = (t) => new Date(t).toISOString().slice(0, 10);
const iso = (t) => new Date(t).toISOString();

/**
 * Questions for one slot. c: { settle: Date (20:00), when: 'Friday 18 December, 20:00', price(key), vol(key), newCallers(day), herd, name(uid) }
 * Returns a market without id/series, or null when the numbers for it are missing (the next one of the slot is used then).
 */
const SLOTS = {
  'd-fun-a': [
    async function race(c) {
      const x = await c.price('xcb'), n = await c.price('ctn'); if (!x || !n) return null;
      return { type: 'yesno', question: `Daily: Dog race: will XCB do better than CTN until ${c.when}?`, detail: 'Price change in percent from the opening of this question to the settle time, both on Ping (median of the last hour). A tie counts as NO.', closesAt: iso(c.settle - 8 * 3600_000), resolvesAt: iso(c.settle), resolver: { kind: 'fun_race', xcb: x, ctn: n } };
    },
    async function herd(c) {
      const t = c.settle - 8 * 3600_000;
      return { type: 'number', unit: 'players', question: `Daily: Herd check: how many players will call this question before ${c.closeWhen}?`, detail: 'Counts the players with a call on this question when it closes, yours included. Closest guess wins.', closesAt: iso(t), resolvesAt: iso(c.settle), resolver: { kind: 'fun_herd', guess: c.herd } };
    },
    async function sleepy(c) {
      const x = await c.price('xcb'), v = c.vol('xcb'); if (!x || !v) return null; const n = Math.max(0.5, Math.round(v * 0.7 * 200) / 2);
      return { type: 'yesno', question: `Daily: Sleepy chart: will XCB move less than ${n} % until ${c.when}?`, detail: 'Up or down does not matter, only the distance from the price when this question opened. XCB price on Ping (median of the last hour).', closesAt: iso(c.settle - 8 * 3600_000), resolvesAt: iso(c.settle), resolver: { kind: 'fun_sleepy', xcb: x, n } };
    },
    async function rookies(c) {
      return { type: 'number', unit: 'players', question: `Daily: Fresh paws: how many new callers will join CalloutCore until ${c.when}?`, detail: 'Counts players who make their very first call between the opening of this question and the settle time. Closest guess wins.', closesAt: iso(c.settle - 8 * 3600_000), resolvesAt: iso(c.settle), resolver: { kind: 'fun_rookies', from: iso(Date.now()), guess: c.rookies } };
    },
  ],
  // once a year: open 22 to 24 December, about the course of Christmas Day
  'fun-xmas': [
    async function xmas(c) {
      const now = new Date(), y = now.getUTCFullYear(); if (now.getUTCMonth() !== 11 || now.getUTCDate() < 22 || now.getUTCDate() > 24) return null;
      const day = `${y}-12-25`, t = Date.parse(day + 'T00:00:00Z'), b = c.recent.map((d) => d.best).filter((x) => x != null); if (!b.length) return null;
      return { type: 'number', unit: 's', question: `Christmas special: what will be the best time in dOckie Hook on 25 December ${y}?`, detail: `In seconds, best finish on the course of Christmas Day (midnight to midnight UTC). Recent best times: ${b.map((x) => x.toFixed(2)).join(', ')} s. Nobody finishes = cancelled. Closest guess wins.`,
        closesAt: iso(t), resolvesAt: iso(t + DAY + 15 * 60_000), resolver: { kind: 'fun_xmas', day, guess: Math.round(b.reduce((x, z) => x + z, 0) / b.length * 100) / 100 } }; // runs of a day are accepted until 00:10
    },
  ],
};
export const FUN_SLOTS = Object.keys(SLOTS);

export async function funQuestion(slot, c) {
  const day = utcDay(c.settle), now = Date.now(); const L = SLOTS[slot], i = Math.floor(c.settle / DAY);
  const st = (k) => { try { return hook?.(utcDay(now - k * DAY)) || null; } catch { return null; } };
  const ctx = { ...c, day, recent: [0, 1, 2].map(st).filter(Boolean) };
  for (let k = 0; k < L.length; k++) {
    const q = await L[(i + k) % L.length](ctx); if (q && Date.parse(q.closesAt) > now + 3600_000) return { id: `${slot}-${day}`, series: slot, ...q };
  }
  return null;
}

/** Outcome: yes/no as 1/0, numbers as they are; null = not available yet. median(key, at) = settle price. */
export async function funMeasure(m, { median, tips, newCallers }) {
  const r = m.resolver, at = Date.parse(m.resolvesAt);
  if (r.kind === 'fun_herd') return tips;
  if (r.kind === 'fun_rookies') return newCallers(Date.parse(r.from), at);
  if (r.kind === 'fun_race') { const x = await median('xcb', at), n = await median('ctn', at); return x === null || n === null ? null : x / r.xcb > n / r.ctn * (1 + 1e-9) ? 1 : 0; }
  if (r.kind === 'fun_sleepy') { const x = await median('xcb', at); return x === null ? null : Math.abs(x / r.xcb - 1) * 100 < r.n ? 1 : 0; }
  if (r.kind === 'fun_xmas') return hook?.(r.day)?.best ?? null;
  return null;
}

export function funBot(m) {
  const r = m.resolver;
  return {
    fun_race: { value: 48, why: 'Both coins move about the same on a normal day.' }, fun_sleepy: { value: 52, why: 'The line sits close to a typical daily move of XCB.' },
    fun_herd: { value: r.guess, why: 'The average of recent questions.' }, fun_rookies: { value: r.guess, why: 'The average of the last days.' },
    fun_xmas: { value: r.guess, why: 'The average of the recent best times.' },
  }[r.kind] || null;
}

// ---------- German and Japanese (used by i18n.js) ----------
const de = (a, b) => (m, lang) => (lang === 'de' ? a(m) : b(m)); const c = (s) => String(s).replace('.', ',');
export const FUN_Q = [ // [regex without the "Daily: " prefix, (match, date(i), lang), date group]
  [/^Dog race: will XCB do better than CTN until (.+)\?$/, (m, d, l) => (l === 'de' ? `Hunderennen: Läuft XCB bis ${d(1).de} besser als CTN?` : `ドッグレース：${d(1).ja}までにXCBはCTNより良い成績？`), 1],
  [/^Herd check: how many players will call this question before (.+)\?$/, (m, d, l) => (l === 'de' ? `Rudel-Check: Wie viele Spieler tippen vor ${d(1).de} auf diese Frage?` : `群れチェック：${d(1).ja}までにこの質問を予想する人は何人？`), 1],
  [/^Sleepy chart: will XCB move less than ([\d.]+) % until (.+)\?$/, (m, d, l) => (l === 'de' ? `Schlafender Chart: Bewegt sich XCB bis ${d(2).de} um weniger als ${c(m[1])} %?` : `眠いチャート：${d(2).ja}までのXCBの変動は${m[1]}%未満？`), 2],
  [/^Fresh paws: how many new callers will join CalloutCore until (.+)\?$/, (m, d, l) => (l === 'de' ? `Frische Pfoten: Wie viele neue Caller kommen bis ${d(1).de} zu CalloutCore?` : `新しい足あと：${d(1).ja}までにCalloutCoreに新しく参加する人は何人？`), 1],
  [/^Christmas special: what will be the best time in dOckie Hook on (.+)\?$/, (m, d, l) => (l === 'de' ? `Weihnachts-Spezial: Wie schnell ist die Bestzeit in dOckie Hook am ${d(1).de}?` : `クリスマス特別編：${d(1).ja}のdOckie Hookのベストタイムは？`), 1],
];
export const FUN_S = [ // detail and bot sentences
  [/^Price change in percent from the opening of this question to the settle time, both on Ping \(median of the last hour\)\.$/, de(() => 'Kursänderung in Prozent vom Start dieser Frage bis zur Auflösung, beide auf Ping (Median der letzten Stunde).', () => 'この質問の開始時から確定時刻までの価格変動率(どちらもPing、直前1時間の中央値)。')],
  [/^A tie counts as NO\.$/, de(() => 'Gleichstand zählt als NEIN.', () => '同率はNOになります。')],
  [/^Counts the players with a call on this question when it closes, yours included\.$/, de(() => 'Zählt die Spieler mit einem Tipp auf diese Frage, wenn sie schließt, deinen eingeschlossen.', () => '締め切り時にこの質問を予想している人数(あなたも含む)。')],
  [/^Up or down does not matter, only the distance from the price when this question opened\.$/, de(() => 'Hoch oder runter ist egal, es zählt nur der Abstand zum Kurs beim Start dieser Frage.', () => '上下は関係なく、この質問の開始時の価格からの差だけが対象です。')],
  [/^XCB price on Ping \(median of the last hour\)\.$/, de(() => 'XCB-Kurs auf Ping (Median der letzten Stunde).', () => 'PingでのXCB価格(直前1時間の中央値)。')],
  [/^Counts players who make their very first call between the opening of this question and the settle time\.$/, de(() => 'Zählt Spieler, die zwischen dem Start dieser Frage und der Auflösung ihren allerersten Tipp abgeben.', () => 'この質問の開始から確定時刻までに初めて予想した人数。')],
  [/^Recent best times: ([\d., ]+) s\.$/, de((m) => `Letzte Bestzeiten: ${m[1].split(', ').map(c).join(' / ')} s.`, (m) => `最近のベストタイム：${m[1]}秒。`)],
  [/^In seconds, best finish on the course of Christmas Day \(midnight to midnight UTC\)\.$/, de(() => 'In Sekunden, schnellster Zieleinlauf auf der Strecke des 25. Dezember (Mitternacht bis Mitternacht UTC).', () => '秒単位。12月25日のコースの最速ゴールタイム(UTC 0時〜24時)。')],
  [/^Nobody finishes = cancelled\.$/, de(() => 'Kommt niemand ins Ziel, wird die Frage annulliert.', () => '誰もゴールしない場合は無効になります。')],
  [/^Both coins move about the same on a normal day\.$/, de(() => 'An normalen Tagen bewegen sich beide Coins etwa gleich.', () => '普段は両方ともほぼ同じように動きます。')],
  [/^The line sits close to a typical daily move of XCB\.$/, de(() => 'Die Grenze liegt nah an einer typischen Tagesbewegung von XCB.', () => '基準はXCBの典型的な1日の変動に近い値です。')],
  [/^The average of recent questions\.$/, de(() => 'Der Durchschnitt der letzten Fragen.', () => '最近の質問の平均です。')],
  [/^The average of the last days\.$/, de(() => 'Der Durchschnitt der letzten Tage.', () => 'ここ数日の平均です。')],
  [/^The average of the recent best times\.$/, de(() => 'Der Schnitt der letzten Bestzeiten.', () => '最近のベストタイムの平均です。')],
];
