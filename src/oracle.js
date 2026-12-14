// CalloutCore: free predictions about Core (no stake = no betting). Login shared with the Core License.
// Yes/no questions are answered as a probability (Brier score vs. a coin flip), number questions by closest guess.
// Some questions resolve themselves from chain data; the rest are resolved by the admin.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { authUser } from './quest.js';
import { adminOk, totalBurned, wallPostCount } from './wall.js';
import { rpc, callContract, TOPIC_TRANSFER } from './core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.ORACLE_DATA || path.join(HERE, '..', 'data', 'oracle.json');

// Starting questions (created once; later ones via the admin API).
const SEED = [
  { id: 'listing-jan', type: 'yesno', question: 'Will dOckie be listed in the official Core token registry by 31 January 2027?',
    detail: 'Resolves YES if dOckie appears in the bchainhub well-known token list by 31 Jan 2027, 23:59 CET.', closesAt: '2027-01-24T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'token_listed', address: 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6' } },
  { id: 'burn-silvester', type: 'number', unit: 'dOckie', question: 'How much dOckie will be burned on the dOckie Wall by New Year?',
    detail: 'Total dOckie sent to the burn address, as shown on the wall, at 31 Dec 2026, 23:59 CET. Closest guess wins.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'burn_total' } },
  { id: 'wall-10', type: 'yesno', question: 'Will the dOckie Wall have at least 10 posts by New Year?',
    detail: 'Counts visible posts at 31 Dec 2026, 23:59 CET.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'wall_posts_at_least', n: 10 } },
  { id: 'xcb-jan', type: 'number', unit: 'USD', question: 'What will 1 XCB cost in USD on 31 January 2027?',
    detail: 'XCB price on CoinGecko at 31 Jan 2027, 23:59 CET. Closest guess wins.', closesAt: '2027-01-17T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'xcb_price' } },
];

let db = { markets: [], tips: {}, profiles: {}, log: [], cert: {} }; // tips[marketId][coreId] = { value, at, crowdBefore, first }
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) }; } catch { /* fresh */ }
for (const s of SEED) if (!db.markets.some((m) => m.id === s.id)) db.markets.push({ ...s, status: 'open', createdAt: new Date().toISOString() });
const save = () => { fs.mkdirSync(path.dirname(DATA), { recursive: true }); fs.writeFileSync(DATA + '.tmp', JSON.stringify(db)); fs.renameSync(DATA + '.tmp', DATA); };
save();

const isOpen = (m) => m.status === 'open' && Date.now() < Date.parse(m.closesAt);

// ---------- certified accounts (CorePass Connector: is an ID document verified? yes/no only, no personal data) ----------
// Read lazily: http.js loads .env after the imports have been evaluated.
const cpKey = () => process.env.COREPASS_API_KEY || '';
const kycMode = () => (cpKey() ? 'required' : 'preview'); // preview: open beta until the API key is set
const DOC_FIELDS = ['IDCARD_DOCUMENT_NUMBER', 'PASSPORT_DOCUMENT_NUMBER', 'RESIDENCE_PERMIT_DOCUMENT_NUMBER', 'DRIVER_LICENSE_DOCUMENT_NUMBER'];
async function certified(id) {
  if (!cpKey()) return null;
  const c = db.cert[id];
  if (c && Date.now() - c.at < (c.ok ? 7 : 1) * 86400_000) return c.ok;
  const q = new URLSearchParams({ user: id }); for (const f of DOC_FIELDS) q.append('items', f);
  const r = await fetch('https://auth.corepass.net/api/v1/blockchain/verified?' + q, { headers: { authorization: cpKey() }, signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!j.success) throw new Error('Verification service unavailable, try again in a minute.');
  const ok = (j.data?.verifiedItems || []).some((f) => DOC_FIELDS.includes(f));
  db.cert[id] = { ok, at: Date.now() }; save();
  return ok;
}
async function requireCertified(u) {
  if (kycMode() !== 'required') return;
  if (!(await certified(u.id))) throw new Error('CalloutCore is for verified CorePass accounts. Complete the identity verification (ID card, passport, residence permit or driver license) in your CorePass app, then try again.');
}

// ---------- profiles ----------
export const AVATARS = ['🐕', '🦊', '🐺', '🐱', '🦁', '🐯', '🐸', '🐼', '🦉', '🐙', '🦄', '🐲', '🤖', '👽', '💎', '🚀', '🔮', '⚡', '🎯', '🧠'];
export const COLORS = ['#facc15', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#0ea5e9', '#14b8a6', '#22c55e', '#64748b'];
const RESERVED = /^(admin|mod|moderator|coredrop|dockie|core|corepass|official|support|callout|calloutcore|team|system)$/i;
const short = (id) => id.slice(0, 6) + '…' + id.slice(-4);
function profileOf(id) {
  const p = db.profiles[id] || {};
  return { name: p.name || short(id), named: !!p.name, avatar: AVATARS[p.avatar ?? (parseInt(id.slice(-2), 16) % AVATARS.length)], color: COLORS[p.color ?? (parseInt(id.slice(-4, -2), 16) % COLORS.length)], verified: db.cert[id]?.ok === true };
}
function setProfile(id, b) {
  const p = db.profiles[id] ||= {};
  if (b.name !== undefined) {
    const n = String(b.name).trim();
    if (!/^[A-Za-z0-9_.-]{3,20}$/.test(n)) throw new Error('Name: 3–20 characters, letters, numbers, _ . -');
    if (RESERVED.test(n)) throw new Error('That name is reserved.');
    const taken = Object.entries(db.profiles).some(([k, v]) => k !== id && v.name?.toLowerCase() === n.toLowerCase());
    if (taken) throw new Error('That name is taken.');
    if (p.name !== n && p.renamedAt && Date.now() - Date.parse(p.renamedAt) < 7 * 86400_000) throw new Error('You can change your name once a week.');
    if (p.name !== n) { p.name = n; p.renamedAt = new Date().toISOString(); }
  }
  if (b.avatar !== undefined) { const a = Number(b.avatar); if (!(a >= 0 && a < AVATARS.length)) throw new Error('Unknown avatar'); p.avatar = a; }
  if (b.color !== undefined) { const c = Number(b.color); if (!(c >= 0 && c < COLORS.length)) throw new Error('Unknown color'); p.color = c; }
  save();
}
const findUser = (key) => {
  const k = String(key || '').toLowerCase();
  if (/^cb[0-9a-f]{42}$/.test(k)) return k;
  return Object.entries(db.profiles).find(([, v]) => v.name?.toLowerCase() === k)?.[0] || null;
};

// ---------- tamper-evident call log (hash chain; the head gets anchored on Core) ----------
function logCall(entry) {
  const prev = db.log.length ? db.log[db.log.length - 1].hash : '0'.repeat(64);
  const rec = { i: db.log.length, ...entry, prev };
  rec.hash = crypto.createHash('sha256').update(JSON.stringify(rec)).digest('hex');
  db.log.push(rec);
  return rec;
}

// ---------- scoring ----------
/** Points for one tip on a resolved market. Yes/no: Brier vs. coin flip, +100 perfect, 0 for 50 %, -300 fully wrong. */
function score(m, value, allTips) {
  if (m.type === 'yesno') { const o = m.outcome ? 1 : 0; const p = value / 100; return Math.round(400 * (0.25 - (p - o) ** 2)); }
  // number: rank by distance; best 100, then down to 10 for the rest of the top half, 0 below
  const dists = allTips.map((t) => Math.abs(t - m.outcome)).sort((a, b) => a - b);
  const rank = dists.indexOf(Math.abs(value - m.outcome));
  const n = dists.length;
  if (rank === 0) return 100;
  return rank < Math.ceil(n / 2) ? Math.max(10, Math.round(100 * (1 - rank / Math.ceil(n / 2)))) : 0;
}

const brierBase = (p, o) => 400 * (0.25 - (p / 100 - (o ? 1 : 0)) ** 2);

/** A caller's call history on one question (from the log), oldest first. */
function segments(m, uid) {
  const seg = db.log.filter((e) => e.market === m.id && e.who === uid).map((e) => ({ at: Date.parse(e.at), value: e.value }));
  if (!seg.length && db.tips[m.id]?.[uid]) seg.push({ at: Date.parse(db.tips[m.id][uid].at), value: db.tips[m.id][uid].value });
  return seg;
}

/**
 * Points are averaged over the whole time a question was open (like Metaculus): before your first call you sit at
 * a coin flip (0 points), so early, right and updated calls earn the most and copying the crowd at the end earns little.
 */
function pointsFor(m, uid) {
  if (m.scores && uid in m.scores) return m.scores[uid];
  const start = Date.parse(m.createdAt), end = Math.min(Date.parse(m.closesAt), Date.parse(m.resolvedAt || m.closesAt));
  const total = Math.max(1, end - start);
  const seg = segments(m, uid);
  if (!seg.length) return 0;
  if (m.type === 'yesno') {
    let sum = 0;
    seg.forEach((x, i) => { const a = Math.max(start, Math.min(end, x.at)); const b = i + 1 < seg.length ? Math.max(start, Math.min(end, seg[i + 1].at)) : end; sum += brierBase(x.value, m.outcome) * Math.max(0, b - a); });
    return Math.round(sum / total);
  }
  const all = Object.values(db.tips[m.id] || {}).map((x) => x.value);
  const coverage = Math.max(0, end - Math.max(start, Math.min(end, seg[0].at))) / total;
  return Math.round(score(m, db.tips[m.id][uid].value, all) * (0.5 + 0.5 * coverage)); // numbers: closeness counts most, being early adds up to 2x
}

/** Freeze everyone's points when a question settles. */
function settle(m) {
  m.scores = {};
  for (const uid of Object.keys(db.tips[m.id] || {})) m.scores[uid] = pointsFor(m, uid);
  const c = crowd(m); m.crowdFinal = m.type === 'yesno' ? c.yes : c.median;
}

/** How the crowd moved over time (from the log), for the little chart. */
function crowdSeries(m) {
  const latest = {}; const out = [];
  for (const e of db.log) {
    if (e.market !== m.id) continue;
    latest[e.who] = e.value;
    const v = Object.values(latest);
    out.push([Date.parse(e.at), m.type === 'yesno' ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]]);
  }
  if (out.length <= 40) return out;
  const step = out.length / 40; return Array.from({ length: 40 }, (_, i) => out[Math.floor(i * step)]).concat([out[out.length - 1]]);
}

function crowd(m) {
  const t = Object.values(db.tips[m.id] || {}).map((x) => x.value);
  if (!t.length) return { tips: 0 };
  if (m.type === 'yesno') return { tips: t.length, yes: Math.round(t.reduce((s, v) => s + v, 0) / t.length) };
  const s = [...t].sort((a, b) => a - b);
  return { tips: t.length, median: s[Math.floor(s.length / 2)] };
}

function categoryOf(m) {
  const k = m.resolver?.kind || '';
  if (k.startsWith('xcb')) return 'XCB';
  if (k === 'token_listed') return 'Listings';
  if (k.startsWith('dockie_price')) return 'Market';
  return 'dOckie';
}

function pub(m, uid) {
  const mine = uid ? db.tips[m.id]?.[uid] : null;
  return {
    id: m.id, type: m.type, unit: m.unit, category: categoryOf(m), community: !!m.by, question: m.question, detail: m.detail, closesAt: m.closesAt, resolvesAt: m.resolvesAt,
    status: isOpen(m) ? 'open' : m.status === 'resolved' ? 'resolved' : 'closed', auto: m.resolver?.kind !== 'manual',
    outcome: m.status === 'resolved' ? m.outcome : undefined, by: m.by ? profileOf(m.by).name : 'CalloutCore', series: m.series,
    ...(isOpen(m) && !mine ? { crowd: { tips: crowd(m).tips, hidden: true } } : { crowd: crowd(m), history: crowdSeries(m) }),
    mine: mine ? { value: mine.value, updates: segments(m, uid).length - 1, points: m.status === 'resolved' ? pointsFor(m, uid) : undefined } : null,
  };
}

const RANKS = [[0, 'Rookie'], [100, 'Caller'], [300, 'Sharp'], [700, 'Prophet'], [1500, 'Oracle']];
const rankOf = (pts) => (RANKS.filter(([min]) => pts >= min).pop() || RANKS[0])[1];
const monthKey = (iso) => String(iso).slice(0, 7);
export const MIN_SETTLED = 3; // settled calls in a month to qualify for the monthly prize

/** Everything about one caller, computed from settled questions. */
function statsOf(id, month) {
  const out = { points: 0, monthPoints: 0, monthSettled: 0, monthRight: 0, vsCrowd: 0, calls: 0, settled: 0, right: 0, streak: 0, bestStreak: 0, updates: 0, dayStreak: 0, badges: [], history: [] };
  const mine = db.log.filter((e) => e.who === id);
  const seen = new Set(); for (const e of mine) { if (seen.has(e.market)) out.updates++; seen.add(e.market); }
  const days = new Set(mine.map((e) => new Date(e.at).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' })));
  const dayKey = (t) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
  let t = Date.now(); if (!days.has(dayKey(t))) t -= 86400_000; // today not yet played: streak still alive from yesterday
  while (days.has(dayKey(t))) { out.dayStreak++; t -= 86400_000; }
  const created = db.markets.filter((m) => m.by === id);
  const resolved = db.markets.filter((m) => m.status === 'resolved').sort((a, b) => Date.parse(a.resolvedAt) - Date.parse(b.resolvedAt));
  for (const m of db.markets) if (db.tips[m.id]?.[id]) out.calls++;
  let bold = false, contrarian = false, early = 0;
  for (const m of resolved) {
    const t = db.tips[m.id]?.[id]; if (!t) continue;
    const pts = pointsFor(m, id);
    const right = m.type === 'yesno' ? (t.value > 50) === !!m.outcome && t.value !== 50 : pts >= 50;
    out.points += pts; out.settled++;
    if (m.type === 'yesno' && typeof m.crowdFinal === 'number') out.vsCrowd += Math.round(brierBase(t.value, m.outcome) - brierBase(m.crowdFinal, m.outcome));
    if (monthKey(m.resolvedAt) === month) { out.monthPoints += pts; out.monthSettled++; if (right) out.monthRight++; }
    if (right) { out.right++; out.streak++; out.bestStreak = Math.max(out.bestStreak, out.streak); } else out.streak = 0;
    if (right && m.type === 'yesno' && (t.value >= 90 || t.value <= 10)) bold = true;
    if (right && m.type === 'yesno' && typeof t.crowdBefore === 'number' && ((m.outcome && t.crowdBefore < 35) || (!m.outcome && t.crowdBefore > 65))) contrarian = true;
    if (right && t.first) early++;
    out.history.push({ id: m.id, question: m.question, type: m.type, unit: m.unit, call: t.value, outcome: m.outcome, points: pts, right, at: m.resolvedAt });
  }
  out.history.reverse();
  out.accuracy = out.settled ? Math.round((100 * out.right) / out.settled) : null;
  out.rank = rankOf(out.points);
  const B = (id_, name, desc) => out.badges.push({ id: id_, name, desc });
  if (out.calls >= 1) B('first', '🎙️ First Call', 'Made a first call');
  if (out.calls >= 10) B('regular', '📣 Regular', '10 calls made');
  if (out.bestStreak >= 3) B('hot', '🔥 Hot Hand', '3 right calls in a row');
  if (out.bestStreak >= 7) B('unstoppable', '☄️ Unstoppable', '7 right calls in a row');
  if (bold) B('bold', '🎯 Bold & Right', 'Called 90 %+ (or 10 %-) and was right');
  if (contrarian) B('contrarian', '🦅 Contrarian', 'Right against a clear crowd');
  if (early >= 1) B('early', '🌅 Early Bird', 'First caller on a question and right');
  if (created.some((m) => Object.keys(db.tips[m.id] || {}).length >= 10)) B('host', '🎤 Crowd Puller', 'Asked a question with 10+ callers');
  if (out.settled >= 10 && out.accuracy >= 70) B('sharp', '🧠 Sharp Mind', '70 %+ right over 10+ settled calls');
  if (out.dayStreak >= 7) B('daily', '📅 Daily Caller', 'Made or updated a call 7 days in a row');
  if (out.updates >= 5) B('updater', '🔁 Updater', 'Updated calls 5 times: good forecasters change their mind');
  if (out.settled >= 5 && out.vsCrowd > 0) B('crowdbeater', '🏆 Beats the Crowd', 'Better than the crowd average over 5+ settled calls');
  out.eligible = out.monthSettled >= MIN_SETTLED && (kycMode() !== 'required' || db.cert[id]?.ok === true);
  return out;
}

function leaderboard(period, month = monthKey(new Date().toISOString())) {
  const ids = new Set(); for (const m of db.markets) for (const id of Object.keys(db.tips[m.id] || {})) ids.add(id);
  return [...ids].map((id) => { const st = statsOf(id, month); return { id, ...profileOf(id), points: period === 'month' ? st.monthPoints : st.points, settled: period === 'month' ? st.monthSettled : st.settled, accuracy: period === 'month' ? (st.monthSettled ? Math.round((100 * st.monthRight) / st.monthSettled) : null) : st.accuracy, streak: st.streak, dayStreak: st.dayStreak, vsCrowd: st.vsCrowd, eligible: st.eligible, rank: st.rank, badges: st.badges.length }; })
    .filter((r) => r.settled > 0 || period !== 'month')
    .sort((a, b) => b.points - a.points || (b.accuracy ?? -1) - (a.accuracy ?? -1))
    .map((r, i) => ({ place: i + 1, ...r }));
}

// ---------- leagues: placement from last month's finish (top 20 % Gold, next 30 % Silver, rest Bronze) ----------
export const LEAGUE_MIN = 30; // leagues start once this many callers finished a month with settled calls
const LEAGUES = ['Gold', 'Silver', 'Bronze'];
const prevMonth = (mk) => { const [y, m] = mk.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 7); };
let leagueCache = { key: '', at: 0, map: null, size: 0 };
function leagueTable(month) {
  if (leagueCache.key === month && Date.now() - leagueCache.at < 60_000) return leagueCache;
  const rows = leaderboard('month', prevMonth(month));
  const map = new Map();
  rows.forEach((r, i) => map.set(r.id, i / rows.length < 0.2 ? 'Gold' : i / rows.length < 0.5 ? 'Silver' : 'Bronze'));
  leagueCache = { key: month, at: Date.now(), map, size: rows.length };
  return leagueCache;
}
function leagueOf(id, month = monthKey(new Date().toISOString())) {
  const t = leagueTable(month);
  if (t.size < LEAGUE_MIN) return { active: false, name: 'Open', needed: LEAGUE_MIN - t.size };
  return { active: true, name: t.map.get(id) || 'Bronze' };
}

/** A caller's month in one picture: place, points, accuracy, league. */
function seasonOf(id, month) {
  const st = statsOf(id, month);
  const board = leaderboard('month', month);
  const row = board.find((r) => r.id === id);
  return { id, ...profileOf(id), month, place: row ? row.place : null, of: board.length, points: st.monthPoints, settled: st.monthSettled, right: st.monthRight,
    accuracy: st.monthSettled ? Math.round((100 * st.monthRight) / st.monthSettled) : null, rank: st.rank, badges: st.badges, league: leagueOf(id, month).name };
}

function compare(a, b) {
  const month = monthKey(new Date().toISOString());
  const sa = statsOf(a, month), sb = statsOf(b, month);
  const shared = db.markets.filter((m) => db.tips[m.id]?.[a] && db.tips[m.id]?.[b]).map((m) => {
    const r = { id: m.id, question: m.question, type: m.type, unit: m.unit, status: m.status, a: db.tips[m.id][a].value, b: db.tips[m.id][b].value };
    if (m.status === 'resolved') { r.outcome = m.outcome; r.aPoints = pointsFor(m, a); r.bPoints = pointsFor(m, b); }
    return r;
  });
  const wins = shared.filter((x) => x.aPoints !== undefined).reduce((w, x) => { if (x.aPoints > x.bPoints) w.a++; else if (x.bPoints > x.aPoints) w.b++; else w.tie++; return w; }, { a: 0, b: 0, tie: 0 });
  const pick = (st) => ({ vsCrowd: st.vsCrowd, dayStreak: st.dayStreak, points: st.points, monthPoints: st.monthPoints, accuracy: st.accuracy, settled: st.settled, calls: st.calls, bestStreak: st.bestStreak, rank: st.rank, badges: st.badges });
  return { a: { id: a, ...profileOf(a), ...pick(sa) }, b: { id: b, ...profileOf(b), ...pick(sb) }, headToHead: wins, shared };
}

// ---------- data sources (every question resolves itself from one of these) ----------
async function xcbPrice() {
  const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=core-blockchain&vs_currencies=usd', { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'coredrop-oracle' } });
  const v = (await r.json())?.['core-blockchain']?.usd;
  return typeof v === 'number' ? v : null;
}
async function tokenListed(address) {
  const r = await fetch(`https://coreblockchain.net/.well-known/tokens/${address}.json`, { signal: AbortSignal.timeout(10000) });
  if (r.status === 200) return 1;
  if (r.status === 404) return 0;
  return null;
}
const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const DOCKIE_POOL = 'cb42ba3c5692ab15c683df5dbf5fb99638b94017ac84'; // dOckie/CTN
let holderCache = { at: 0, n: null };
/** Addresses holding more than 0 dOckie, from all Transfer logs (fast: ~1k logs). */
async function dockieHolders() {
  if (Date.now() - holderCache.at < 5 * 60_000 && holderCache.n !== null) return holderCache.n;
  const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: DOCKIE, topics: [TOPIC_TRANSFER] }]);
  const bal = new Map();
  for (const l of logs) {
    const v = BigInt(String(l.data).slice(0, 66)); const f = l.topics[1].slice(-44), t = l.topics[2].slice(-44);
    bal.set(f, (bal.get(f) || 0n) - v); bal.set(t, (bal.get(t) || 0n) + v);
  }
  bal.delete('0'.repeat(44)); bal.delete('cb79000000000000000000000000000000000000dead');
  holderCache = { at: Date.now(), n: [...bal.values()].filter((v) => v > 0n).length };
  return holderCache.n;
}
/** Price of 1,000 dOckie in CTN from the dOckie/CTN pool reserves. */
async function dockiePriceCtn() {
  const [{ values: r }, { values: t0 }] = await Promise.all([callContract(DOCKIE_POOL, 'getReserves()', [], ['uint112', 'uint112', 'uint32']), callContract(DOCKIE_POOL, 'token0()', [], ['address'])]);
  const [rd, rc] = t0[0] === DOCKIE ? [r[0], r[1]] : [r[1], r[0]];
  return Math.round((Number(BigInt(rc) * 10n ** 10n / BigInt(rd)) / 1e10) * 1000 * 1e4) / 1e4;
}

async function measure(r) {
  try {
    if (r.kind === 'burn_total') return Math.round(Number(await totalBurned()));
    if (r.kind === 'wall_posts_at_least' || r.kind === 'wall_posts') return wallPostCount();
    if (r.kind === 'xcb_price' || r.kind === 'xcb_price_at_least') return await xcbPrice();
    if (r.kind === 'burn_at_least') return Math.round(Number(await totalBurned()));
    if (r.kind === 'token_listed') return await tokenListed(r.address);
    if (r.kind === 'dockie_holders' || r.kind === 'dockie_holders_at_least') return await dockieHolders();
    if (r.kind === 'dockie_price' || r.kind === 'dockie_price_at_least') return await dockiePriceCtn();
    if (r.kind === 'burn_delta') return Math.round(Number(await totalBurned())) - (r.base || 0);
  } catch { /* retry */ }
  return null;
}

// Templates the community can use to add questions; all resolve automatically.
const fmtUsd = (x) => '$' + Number(x).toLocaleString('en', { maximumFractionDigits: 4 });
const fmtN = (x) => Number(x).toLocaleString('en');
export const TEMPLATES = {
  xcb_price_at_least: { type: 'yesno', needs: 'usd', q: (a, d) => `Will 1 XCB cost at least ${fmtUsd(a.n)} on ${d}?`, detail: 'XCB price on CoinGecko at the resolution time.' },
  xcb_price: { type: 'number', unit: 'USD', q: (a, d) => `What will 1 XCB cost in USD on ${d}?`, detail: 'XCB price on CoinGecko at the resolution time. Closest guess wins.' },
  burn_at_least: { type: 'yesno', needs: 'amount', q: (a, d) => `Will at least ${fmtN(a.n)} dOckie be burned on the dOckie Wall by ${d}?`, detail: 'Total dOckie sent to the burn address, as shown on the wall.' },
  burn_total: { type: 'number', unit: 'dOckie', q: (a, d) => `How much dOckie will be burned on the dOckie Wall by ${d}?`, detail: 'Total dOckie sent to the burn address. Closest guess wins.' },
  wall_posts_at_least: { type: 'yesno', needs: 'count', q: (a, d) => `Will the dOckie Wall have at least ${fmtN(a.n)} posts by ${d}?`, detail: 'Visible posts on the dOckie Wall at the resolution time.' },
  dockie_holders_at_least: { type: 'yesno', needs: 'count', q: (a, d) => `Will dOckie have at least ${fmtN(a.n)} holders by ${d}?`, detail: 'Addresses holding any dOckie, counted from the token\'s on-chain transfers (burn address excluded).' },
  dockie_holders: { type: 'number', unit: 'holders', q: (a, d) => `How many dOckie holders will there be on ${d}?`, detail: 'Addresses holding any dOckie, counted on chain. Closest call wins.' },
  dockie_price_at_least: { type: 'yesno', needs: 'ctn', q: (a, d) => `Will 1,000 dOckie cost at least ${fmtN(a.n)} CTN on ${d}?`, detail: 'Price from the dOckie/CTN pool reserves on Core at the settle time.' },
  dockie_price: { type: 'number', unit: 'CTN', q: (a, d) => `What will 1,000 dOckie cost in CTN on ${d}?`, detail: 'Price from the dOckie/CTN pool reserves on Core. Closest call wins.' },
  token_listed: { type: 'yesno', needs: 'address', q: (a, d) => `Will the token ${a.label || a.address.slice(0, 8) + '…'} be in the official Core token registry by ${d}?`, detail: 'Checked against coreblockchain.net/.well-known/tokens.' },
};

// ---------- auto resolve ----------
async function autoResolve() {
  for (const m of db.markets) {
    if (m.status !== 'open' || Date.now() < Date.parse(m.resolvesAt)) continue;
    const r = m.resolver || {};
    const v = await measure(r);
    if (v === null) continue; // source unavailable: retry next minute
    m.outcome = m.type === 'yesno' ? (r.kind === 'token_listed' ? !!v : v >= r.n) : v;
    m.measured = v;
    m.status = 'resolved'; m.resolvedAt = new Date().toISOString(); settle(m); save();
    console.log('[callout] auto-resolved', m.id, m.outcome);
  }
}
setInterval(() => autoResolve().catch((e) => console.log('[callout]', e.message)), 60_000).unref();

// ---------- recurring questions: always something fresh to call, nobody has to create it ----------
function nextSunday(minDays) {
  const d = new Date(Date.now() + minDays * 86400_000);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7)); d.setUTCHours(19, 0, 0, 0); // Sunday 20:00 CET
  return d;
}
const berlinDay = (d, opt = { weekday: 'long', day: 'numeric', month: 'long' }) => d.toLocaleDateString('en-GB', { ...opt, timeZone: 'Europe/Berlin' });
function lastDayOfMonth(minDays) {
  const n = new Date(Date.now() + minDays * 86400_000);
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0, 19, 0, 0)); // last day, 20:00 CET
}
function addSeries(m) { db.markets.push({ status: 'open', createdAt: new Date().toISOString(), ...m }); save(); }
async function recurring() {
  const openSeries = (k) => db.markets.some((m) => m.series === k && isOpen(m));
  const nowIso = new Date().toISOString();
  // weekly (Sunday 20:00, calls close Thursday)
  const wk = nextSunday(4), wkClose = new Date(wk.getTime() - 3 * 86400_000).toISOString(), wkDay = berlinDay(wk), wkId = wk.toISOString().slice(0, 10);
  if (!openSeries('wk-xcb')) addSeries({ id: 'wk-xcb-' + wkId, series: 'wk-xcb', type: 'number', unit: 'USD', question: `Weekly: what will 1 XCB cost in USD on ${wkDay}, 20:00?`, detail: 'XCB price on CoinGecko at the settle time. Closest call wins. A new weekly question opens every week.', closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'xcb_price' } });
  if (!openSeries('wk-xcb-up')) { const now = await xcbPrice().catch(() => null); if (now) addSeries({ id: 'wk-xcb-up-' + wkId, series: 'wk-xcb-up', type: 'yesno', question: `Weekly: will 1 XCB cost at least ${fmtUsd(now)} (today's price) on ${wkDay}, 20:00?`, detail: 'Up or down? XCB price on CoinGecko at the settle time vs. the price when this question opened.', closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'xcb_price_at_least', n: now } }); }
  if (!openSeries('wk-dockie')) addSeries({ id: 'wk-dockie-' + wkId, series: 'wk-dockie', type: 'number', unit: 'CTN', question: `Weekly: what will 1,000 dOckie cost in CTN on ${wkDay}, 20:00?`, detail: 'Price from the dOckie/CTN pool reserves on Core at the settle time. Closest call wins.', closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'dockie_price' } });
  // daily (tomorrow 20:00, calls close 8 h before)
  const dd = new Date(Date.now() + 20 * 3600_000); dd.setUTCHours(19, 0, 0, 0); if (dd.getTime() < Date.now() + 20 * 3600_000) dd.setUTCDate(dd.getUTCDate() + 1);
  if (!openSeries('d-xcb-up')) { const now = await xcbPrice().catch(() => null); if (now) addSeries({ id: 'd-xcb-up-' + dd.toISOString().slice(0, 10), series: 'd-xcb-up', type: 'yesno', question: `Daily: will 1 XCB cost at least ${fmtUsd(now)} on ${berlinDay(dd)}, 20:00?`, detail: 'Quick daily call: XCB price on CoinGecko at the settle time vs. the price when this question opened. A new one opens every day.', closesAt: new Date(dd.getTime() - 8 * 3600_000).toISOString(), resolvesAt: dd.toISOString(), resolver: { kind: 'xcb_price_at_least', n: now } }); }
  // monthly (last day 20:00, calls close a week before)
  const mo = lastDayOfMonth(9), moClose = new Date(mo.getTime() - 7 * 86400_000).toISOString(), moName = berlinDay(mo, { month: 'long', year: 'numeric' }), moId = mo.toISOString().slice(0, 7);
  if (!openSeries('mo-burn')) { const base = Math.round(Number(await totalBurned().catch(() => NaN))); if (Number.isFinite(base)) addSeries({ id: 'mo-burn-' + moId, series: 'mo-burn', type: 'number', unit: 'dOckie', question: `Monthly: how much dOckie will be burned on the dOckie Wall from now until the end of ${moName}?`, detail: `Burned dOckie between ${berlinDay(new Date(), { day: 'numeric', month: 'long' })} and the last day of the month, 20:00 CET (total then minus ${fmtN(base)} now).`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'burn_delta', base } }); }
  if (!openSeries('mo-holders')) addSeries({ id: 'mo-holders-' + moId, series: 'mo-holders', type: 'number', unit: 'holders', question: `Monthly: how many dOckie holders will there be at the end of ${moName}?`, detail: `Addresses holding any dOckie, counted on chain on the last day of the month, 20:00 CET. Today: ${fmtN(await dockieHolders().catch(() => 0))}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'dockie_holders' } });
  void nowIso;
}
setTimeout(() => recurring().catch((e) => console.log('[callout] recurring', e.message)), 5000).unref();
setInterval(() => recurring().catch((e) => console.log('[callout] recurring', e.message)), 30 * 60_000).unref();

/** Live facts for one question, so an AI can help a user think it through (crowd stays hidden). */
export async function questionContext(id) {
  const m = db.markets.find((x) => x.id === id);
  if (!m) throw new Error('Unknown question id. Use callout_questions first.');
  const r = m.resolver || {};
  const now = await measure(r);
  const ctx = { id: m.id, question: m.question, detail: m.detail, type: m.type, status: isOpen(m) ? 'open' : m.status, closes: m.closesAt, settles: m.resolvesAt,
    hoursToSettle: Math.round((Date.parse(m.resolvesAt) - Date.now()) / 3600_000), currentValue: now, unit: m.unit || null, callers: crowd(m).tips };
  if (r.n !== undefined) ctx.threshold = r.n;
  if (r.kind === 'burn_delta') ctx.burnedSinceOpen = now;
  if (r.kind?.startsWith('xcb_price')) {
    try { const j = await (await fetch('https://api.coingecko.com/api/v3/coins/core-blockchain/market_chart?vs_currency=usd&days=30', { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'coredrop-oracle' } })).json();
      const pr = (j.prices || []).map((p) => p[1]); if (pr.length) ctx.xcb30d = { min: Math.min(...pr), max: Math.max(...pr), first: pr[0], last: pr[pr.length - 1], changePct: Math.round(((pr[pr.length - 1] - pr[0]) / pr[0]) * 1000) / 10 };
    } catch { /* optional */ }
  }
  if (m.status === 'resolved') ctx.outcome = m.outcome;
  ctx.note = 'Facts only. Help the user reason; the user makes the call on https://dockie.coredrop.fun/callout/.';
  return ctx;
}

/** Open questions for the MCP (crowd numbers stay hidden so AI answers do not herd callers). */
export function openQuestions() {
  return db.markets.filter(isOpen).map((m) => ({ id: m.id, question: m.question, type: m.type === 'yesno' ? 'probability 1-99 % yes' : 'number' + (m.unit ? ' (' + m.unit + ')' : ''), detail: m.detail, closes: m.closesAt, settles: m.resolvesAt, callers: crowd(m).tips, link: 'https://dockie.coredrop.fun/callout/' }));
}

// ---------- http ----------
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
function readJson(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const ch = [];
    req.on('data', (c) => { n += c.length; if (n > 16384) { reject(new Error('too large')); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', reject);
  });
}

export async function handleOracle(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/callout')) return false;
  try {
    const u = authUser(req);
    if (p === '/callout/api/markets' && req.method === 'GET') {
      const list = db.markets.filter((m) => m.status !== 'void').map((m) => pub(m, u?.id)).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || Date.parse(a.closesAt) - Date.parse(b.closesAt));
      json(res, 200, { markets: list, me: u ? u.id : null });
      return true;
    }
    if (p === '/callout/api/leaderboard' && req.method === 'GET') {
      const period = url.searchParams.get('period') === 'month' ? 'month' : 'all';
      const month = monthKey(new Date().toISOString());
      let rows = leaderboard(period, month).map((r) => ({ ...r, league: leagueOf(r.id, month).name }));
      const lg = url.searchParams.get('league');
      if (lg && LEAGUES.includes(lg)) rows = rows.filter((r) => r.league === lg).map((r, i) => ({ ...r, place: i + 1 }));
      const lt = leagueTable(month);
      json(res, 200, { period, month, leagues: { active: lt.size >= LEAGUE_MIN, needed: Math.max(0, LEAGUE_MIN - lt.size), promote: 'Top 20 % move up, bottom 50 % of Gold and Silver move down next month' }, leaderboard: rows.slice(0, 100) }); return true;
    }
    if (p === '/callout/api/pulse' && req.method === 'GET') {
      const open = db.markets.filter(isOpen);
      const callers = new Set(db.log.map((e) => e.who)).size;
      const next = db.markets.filter((m) => m.status === 'open').sort((a, b) => Date.parse(a.resolvesAt) - Date.parse(b.resolvesAt))[0];
      // recent activity: who called which question (values of open questions stay hidden)
      const seen = new Set(); const activity = [];
      for (let i = db.log.length - 1; i >= 0 && activity.length < 20; i--) {
        const e = db.log[i]; const m = db.markets.find((x) => x.id === e.market); if (!m) continue;
        const k = e.who + e.market; const update = seen.has(k) || db.log.slice(0, i).some((x) => x.who === e.who && x.market === e.market); seen.add(k);
        activity.push({ who: profileOf(e.who), question: m.question, id: m.id, update, at: e.at });
      }
      const settled = db.markets.filter((m) => m.status === 'resolved').sort((a, b) => Date.parse(b.resolvedAt) - Date.parse(a.resolvedAt)).slice(0, 5)
        .map((m) => ({ id: m.id, question: m.question, outcome: m.outcome, type: m.type, unit: m.unit, at: m.resolvedAt, top: Object.entries(m.scores || {}).sort((a, b) => b[1] - a[1])[0] }))
        .map((x) => ({ ...x, top: x.top ? { ...profileOf(x.top[0]), points: x.top[1] } : null }));
      json(res, 200, { open: open.length, callers, calls: db.log.length, nextSettle: next ? { id: next.id, question: next.question, at: next.resolvesAt } : null, activity, settled });
      return true;
    }
    if (p === '/callout/api/duel' && req.method === 'GET') {
      const m = db.markets.find((x) => x.id === url.searchParams.get('market'));
      if (!m) throw new Error('Unknown question');
      const vs = url.searchParams.get('vs') ? findUser(url.searchParams.get('vs')) : null;
      if (!vs) { json(res, 200, { market: pub(m, u?.id), challenger: null }); return true; }
      const theirs = db.tips[m.id]?.[vs];
      const mine = u ? db.tips[m.id]?.[u.id] : null;
      const reveal = !!mine || !isOpen(m) || (u && u.id === vs);
      const out = { market: pub(m, u?.id), challenger: { id: vs, ...profileOf(vs) }, challengerCalled: !!theirs, reveal };
      if (reveal && theirs) out.challengerCall = theirs.value;
      if (m.status === 'resolved') { out.challengerPoints = theirs ? pointsFor(m, vs) : null; out.myPoints = mine ? pointsFor(m, u.id) : null; }
      json(res, 200, out); return true;
    }
    if (p.startsWith('/callout/api/season/') && req.method === 'GET') {
      const id = findUser(decodeURIComponent(p.split('/').pop()));
      if (!id) { json(res, 404, { error: 'Caller not found' }); return true; }
      const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : monthKey(new Date().toISOString());
      json(res, 200, seasonOf(id, month)); return true;
    }
    if (p === '/callout/api/config' && req.method === 'GET') { json(res, 200, { kyc: kycMode(), avatars: AVATARS, colors: COLORS, ranks: RANKS }); return true; }
    if (p === '/callout/api/me' && req.method === 'GET') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      let cert = null; try { cert = await certified(u.id); } catch { /* shown as unknown */ }
      const st = statsOf(u.id, monthKey(new Date().toISOString()));
      json(res, 200, { id: u.id, ...profileOf(u.id), raw: db.profiles[u.id] || {}, kyc: kycMode(), certified: cert, league: leagueOf(u.id), ...st }); return true;
    }
    if (p === '/callout/api/profile' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      await requireCertified(u);
      setProfile(u.id, await readJson(req));
      json(res, 200, { ok: true, profile: profileOf(u.id) }); return true;
    }
    if (p.startsWith('/callout/api/user/') && req.method === 'GET') {
      const id = findUser(decodeURIComponent(p.split('/').pop()));
      if (!id) { json(res, 404, { error: 'Caller not found' }); return true; }
      const st = statsOf(id, monthKey(new Date().toISOString()));
      json(res, 200, { id, ...profileOf(id), ...st }); return true;
    }
    if (p === '/callout/api/compare' && req.method === 'GET') {
      const a = findUser(url.searchParams.get('a')), b = findUser(url.searchParams.get('b'));
      if (!a || !b) throw new Error('Caller not found');
      json(res, 200, compare(a, b)); return true;
    }
    if (p === '/callout/api/log' && req.method === 'GET') {
      const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
      json(res, 200, { head: db.log.length ? db.log[db.log.length - 1].hash : null, count: db.log.length, anchors: db.anchors || [], entries: db.log.slice(from, from + 500) }); return true;
    }
    if (p === '/callout/api/tip' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      const b = await readJson(req);
      const m = db.markets.find((x) => x.id === b.market);
      if (!m) throw new Error('Unknown question');
      if (!isOpen(m)) throw new Error('This question is closed.');
      let v = Number(b.value);
      if (!Number.isFinite(v)) throw new Error('Invalid value');
      if (m.type === 'yesno') { v = Math.round(v); if (v < 1 || v > 99) throw new Error('Choose between 1 % and 99 %.'); }
      else { if (v < 0 || v > 1e12) throw new Error('Invalid number'); v = Math.round(v * 1e4) / 1e4; }
      await requireCertified(u);
      const tips = (db.tips[m.id] ||= {});
      const prev = tips[u.id];
      const before = crowd(m);
      tips[u.id] = { value: v, at: new Date().toISOString(), crowdBefore: prev ? prev.crowdBefore : (m.type === 'yesno' ? (before.tips ? before.yes : 50) : before.median), first: prev ? prev.first : before.tips === 0 };
      const rec = logCall({ market: m.id, who: u.id, value: v, at: tips[u.id].at });
      save();
      json(res, 200, { ok: true, market: pub(m, u.id), receipt: rec.hash });
      return true;
    }
    if (p === '/callout/api/templates' && req.method === 'GET') {
      json(res, 200, { templates: Object.entries(TEMPLATES).map(([k, t]) => ({ kind: k, type: t.type, needs: t.needs || null, example: t.q({ n: 1, address: 'cb…', label: 'TOKEN' }, 'DATE') })) });
      return true;
    }
    if (p === '/callout/api/create' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      await requireCertified(u);
      const b = await readJson(req);
      const t = TEMPLATES[b.kind];
      if (!t) throw new Error('Unknown template');
      const resolvesAt = Date.parse(b.resolvesAt);
      const day = 86400_000;
      if (!resolvesAt || resolvesAt < Date.now() + 3 * day || resolvesAt > Date.now() + 180 * day) throw new Error('Pick a date between 3 and 180 days from now.');
      const mine = db.markets.filter((m) => m.by === u.id && Date.now() - Date.parse(m.createdAt) < day).length;
      if (mine >= 2) throw new Error('You can add 2 questions per day.');
      if (db.markets.filter((m) => m.status === 'open').length >= 60) throw new Error('Too many open questions right now. Try again later.');
      const r = { kind: b.kind };
      if (['usd', 'amount', 'count', 'ctn'].includes(t.needs)) {
        r.n = Number(b.n);
        if (!Number.isFinite(r.n) || r.n <= 0 || r.n > 1e12) throw new Error('Enter a positive number.');
        if (t.needs !== 'usd' && t.needs !== 'ctn') r.n = Math.round(r.n);
      }
      if (t.needs === 'address') {
        r.address = String(b.address || '').toLowerCase().trim();
        if (!/^cb[0-9a-f]{42}$/.test(r.address)) throw new Error('Enter a Core token address (cb…).');
        if (await tokenListed(r.address)) throw new Error('This token is already listed.');
      }
      const dateStr = new Date(resolvesAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
      const question = t.q({ ...r, label: String(b.label || '').replace(/[^\w$ .-]/g, '').slice(0, 20) }, dateStr);
      if (db.markets.some((m) => m.status === 'open' && m.question === question)) throw new Error('That question already exists.');
      // tipping closes at 25 % of the remaining time before resolution (min 1 day), so late tippers cannot just read the answer
      const closesAt = new Date(resolvesAt - Math.max(day, (resolvesAt - Date.now()) * 0.25)).toISOString();
      const m = { id: crypto.randomBytes(4).toString('hex'), type: t.type, unit: t.unit, question, detail: t.detail, closesAt, resolvesAt: new Date(resolvesAt).toISOString(), resolver: r, status: 'open', by: u.id, createdAt: new Date().toISOString() };
      db.markets.push(m); save();
      json(res, 200, { ok: true, market: pub(m, u.id) });
      return true;
    }
    // ---- admin (only for emergencies: void a broken question) ----
    if (p.startsWith('/callout/api/admin/') && req.method === 'POST') {
      const b = await readJson(req);
      if (!adminOk(b.token)) { json(res, 403, { error: 'Forbidden' }); return true; }
      if (p === '/callout/api/admin/create') {
        const id = String(b.id || crypto.randomBytes(4).toString('hex')).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
        if (db.markets.some((m) => m.id === id)) throw new Error('id exists');
        if (!['yesno', 'number'].includes(b.type) || !b.question || !Date.parse(b.closesAt) || !Date.parse(b.resolvesAt)) throw new Error('type, question, closesAt, resolvesAt required');
        const m = { id, type: b.type, unit: b.unit, question: String(b.question).slice(0, 200), detail: String(b.detail || '').slice(0, 500), closesAt: b.closesAt, resolvesAt: b.resolvesAt, resolver: { kind: 'manual' }, status: 'open', createdAt: new Date().toISOString() };
        db.markets.push(m); save(); json(res, 200, { ok: true, market: pub(m) }); return true;
      }
      if (p === '/callout/api/admin/resolve') {
        const m = db.markets.find((x) => x.id === b.market);
        if (!m) throw new Error('Unknown question');
        m.outcome = m.type === 'yesno' ? !!b.outcome : Number(b.outcome);
        m.status = 'resolved'; m.resolvedAt = new Date().toISOString(); m.scores = null; settle(m); save();
        json(res, 200, { ok: true, market: pub(m) }); return true;
      }
      if (p === '/callout/api/admin/void') {
        const m = db.markets.find((x) => x.id === b.market);
        if (!m) throw new Error('Unknown question');
        m.status = 'void'; save(); json(res, 200, { ok: true }); return true;
      }
    }
  } catch (e) { json(res, 400, { error: String(e?.message || e) }); return true; }
  return false;
}

// ---------- read helpers for share images ----------
export const calloutRead = {
  findUser, profileOf, seasonOf, leagueOf, statsOf: (id) => statsOf(id, monthKey(new Date().toISOString())),
  market: (id) => { const m = db.markets.find((x) => x.id === id); return m ? pub(m, null) : null; },
  tipOf: (marketId, id) => db.tips[marketId]?.[id] || null,
  monthNow: () => monthKey(new Date().toISOString()),
};
