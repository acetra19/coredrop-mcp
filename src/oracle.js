// CalloutCore: free predictions about Core (no stake = no betting). Login shared with the Core License.
// Yes/no questions are answered as a probability (Brier score vs. a coin flip), number questions by closest guess.
// Some questions resolve themselves from chain data; the rest are resolved by the admin.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { authUser, setVerifier, farmOf, sharedConnection } from './quest.js';
import { adminOk, totalBurned, wallPostCount } from './wall.js';
import { rpc, TOPIC_TRANSFER } from './core.js';
import { tr as i18n, LANGS } from './i18n.js';
import { tgEnabled, startBot, send as tgSend, channel as tgChannel, tgEsc, botName } from './telegram.js';
import { sendDockie, receipt, balances, payoutReady, payoutEnabled } from './payout.js';
import { rules as reasonRules, moderate, moderateImage, aiEnabled, REPORTS_TO_HIDE } from './reasons.js';
import { pickMissions, progress, missionText, helps, BONUS } from './missions.js';
import { FUN_SLOTS, funQuestion, funMeasure, isFun } from './fun.js';
import { dailyVol, live, latest, settleValue, history, supply, botCall, feedFor, isMcap, ytFeed, isShort, ytChannelId } from './feeds.js';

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
  { id: 'ping-cmc-2026', type: 'yesno', question: 'Will Ping Exchange be listed on CoinMarketCap by 31 December 2026?',
    detail: 'Resolves YES if Ping (the exchange where XCB and CTN trade) appears in the CoinMarketCap exchange list by 31 Dec 2026, 23:59 CET.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'cmc_exchange', match: 'ping' }, pin: true },
  // Core ecosystem (16.12., Flo, after the CoDeTech "Release First, Then Make Noise" short): no feed can tell, resolved by hand
  { id: 'core-campaign-2027-01', type: 'yesno', question: "Will Core's big marketing campaign start before 31 January 2027?",
    detail: 'YES if a new public marketing campaign for Core that reaches beyond the crypto community (like the planned street campaigns) has visibly started by 31 January 2027, 23:59 CET. Resolved by hand by the CalloutCore team, based on official Core channels.', closesAt: '2027-01-24T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'manual' } },
  // 17.12. (Flo): short-term sister question after the CorePort teaser (17.12.)
  { id: 'coreport-live-2026-12', type: 'yesno', question: 'Will CorePort go live for everyone before the end of 2026?',
    detail: 'YES if CorePort is publicly released and usable by anyone by 31 December 2026, 23:59 CET (a closed beta or a teaser does not count). Resolved by hand by the CalloutCore team, based on official Core channels.', closesAt: '2026-12-29T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'manual' } },
  { id: 'coreport-live-2027-01', type: 'yesno', question: 'Will CorePort go live for everyone before 31 January 2027?',
    detail: 'YES if CorePort is publicly released and usable by anyone by 31 January 2027, 23:59 CET (a closed beta does not count). Resolved by hand by the CalloutCore team, based on official Core channels.', closesAt: '2027-01-24T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'manual' } },
  { id: 'wallmoney-cards-2027-02', type: 'yesno', question: 'Will physical Wall Money cards be shipped by 28 February 2027?',
    detail: 'YES if the first physical Wall Money cards have been sent out to customers by 28 February 2027, 23:59 CET (virtual cards and test cards for the team do not count). Resolved by hand by the CalloutCore team, based on official Core channels.', closesAt: '2027-02-21T22:59:00Z', resolvesAt: '2027-02-28T22:59:00Z', resolver: { kind: 'manual' } },
  { id: 'callers-2026', type: 'number', unit: 'callers', question: 'How many callers will CalloutCore have by 31 December 2026?',
    detail: 'Counts every player who has made at least one call on CalloutCore by 31 Dec 2026, 23:59 CET. Closest guess wins.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'callers_total' } },
  // fun questions (15.12., Flo): all settle automatically, on chain or from the game itself
  { id: 'fun-crowd-2026-12', type: 'number', unit: 'players', question: 'How many players will call this very question before Sunday 27 December, 23:59?',
    detail: 'Counts the players with a call on this question when it closes. Yes, your call counts too. Closest guess wins.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-27T22:59:00Z', resolver: { kind: 'crowd_count', guess: 12 } },
  { id: 'fun-lucky7-2026-12-20', type: 'yesno', question: 'Lucky 7: will the XCB price on Sunday 20 December, 20:00 end in a 7?',
    detail: 'XCB price on Ping, median of the last hour before Sunday 20 December, 20:00, rounded to 4 decimals. YES if the last digit is a 7 (like $0.0287).', closesAt: '2026-12-19T22:59:00Z', resolvesAt: '2026-12-20T19:00:00Z', resolver: { kind: 'digit_xcb', digit: 7 } },
  { id: 'fun-block-20m3', type: 'yesno', question: 'Block race: will Core reach block 20,290,000 before New Year?',
    detail: 'YES if block 20,290,000 is mined before 1 January 2027, 00:00 CET (Berlin), read straight from the chain. One block takes about 7.3 seconds, so it is close.', closesAt: '2026-12-27T22:59:00Z', resolvesAt: '2026-12-31T23:00:00Z', resolver: { kind: 'block_by', n: 20290000 } },
  { id: 'fun-nye-parity', type: 'yesno', question: 'New Year coin flip: will the first Core block of 2027 have an even number?',
    detail: 'The first block mined at or after 1 January 2027, 00:00 CET (Berlin). YES if its number is even. Pure luck, so 50 % is the honest call.', closesAt: '2026-12-31T22:00:00Z', resolvesAt: '2026-12-31T23:00:00Z', resolver: { kind: 'block_parity' } },
  // 19.12. (Flo): ARAX (ARAT) filed its 2024 10-K in June 2026 and announced the 2025 one for "six to eight weeks" later; not on EDGAR yet (CIK 1566243)
  { id: 'arax-10k-2025', cat: 'Core', type: 'yesno', question: 'Will ARAX file its 2025 annual report (10-K) with the SEC before the end of 2026?',
    detail: 'ARAX Holdings (ARAT) is the listed company behind Core. YES if its Form 10-K for the fiscal year ended 31 October 2025 shows a filing date of 31 December 2026 or earlier on SEC EDGAR. Quarterly reports, late-filing notices and announcements do not count. Resolved by hand by the CalloutCore team, based on SEC EDGAR.', closesAt: '2026-12-29T22:59:00Z', resolvesAt: '2026-12-31T22:59:00Z', resolver: { kind: 'manual' } },
  // 19.12. (Flo): predictions for the end of 2027
  ...((c) => [
    { id: 'y27-xcb-10c', type: 'yesno', question: 'End of year: will 1 XCB cost at least $0.1 on 31 December 2027?', detail: 'XCB price on Ping (the exchange where XCB and CTN trade), median of the last hour before the settle time. Today: $0.02895.', ...c, resolver: { kind: 'xcb_price_at_least', n: 0.1 } },
    { id: 'y27-ctn-2c', type: 'yesno', question: 'End of year: will 1 CTN cost at least $0.02 on 31 December 2027?', detail: 'CTN price on Ping (the exchange where XCB and CTN trade), median of the last hour before the settle time. Today: $0.0061.', ...c, resolver: { kind: 'ctn_price_at_least', n: 0.02 } },
    { id: 'y27-duel-xcb-ctn', cat: 'Market', type: 'yesno', question: 'XCB vs CTN: will XCB gain more than CTN (in %) until 31 December 2027?', detail: "Start prices: XCB $0.02895, CTN $0.0061 (19 Dec 2026). YES if XCB's change in % up to 31 December 2027, 23:59 CET is bigger than CTN's (median of the last hour for both). If both fall, the smaller loss wins.", ...c, resolver: { kind: 'duel_xcb_ctn', bx: 0.02895, bc: 0.0061 } },
    { id: 'y27-holders', type: 'number', unit: 'holders', question: 'End of year: how many dOckie holders will there be on 31 December 2027?', detail: 'Addresses holding any dOckie, counted on chain. Today: 476. Closest guess wins.', ...c, resolver: { kind: 'dockie_holders' } },
    { id: 'y27-qpon', type: 'number', unit: 'QPON', question: 'End of year: how many QPON coupons will be issued from now until 31 December 2027?', detail: 'New QPON minted on the Load Qpon contract (cb7177…0d51e830) until then (total then minus 52 now). Closest guess wins.', ...c, resolver: { kind: 'qpon_delta', base: 52 } },
    { id: 'y27-callers', type: 'number', unit: 'callers', question: 'How many callers will CalloutCore have by 31 December 2027?', detail: 'Counts every player who has made at least one call on CalloutCore by 31 Dec 2027, 23:59 CET. Closest guess wins.', ...c, resolver: { kind: 'callers_total' } },
    { id: 'y27-eth-bridge', type: 'yesno', question: 'Will the Ethereum ↔ XCB bridge be open to everyone before the end of 2027?', detail: 'YES if anyone can move assets between Ethereum and Core over an official Core bridge (like the one teased for Swaptopia) by 31 December 2027, 23:59 CET (a closed test does not count). Resolved by hand by the CalloutCore team, based on official Core channels.', ...c, resolver: { kind: 'manual' } },
    { id: 'y27-xcb-exchange', cat: 'Listings', type: 'yesno', question: 'Will another exchange besides Ping start trading XCB in 2027?', detail: 'YES if a centralized exchange other than Ping opens spot trading for XCB between 1 January and 31 December 2027, 23:59 CET. An announcement alone or a DEX pool does not count. Resolved by hand by the CalloutCore team, based on official Core channels.', ...c, resolver: { kind: 'manual' } },
  ])({ closesAt: '2027-12-24T22:59:00Z', resolvesAt: '2027-12-31T22:59:00Z' }),
  // 17.12. (Flo): the server spots the video and closes the calls; yes/no is decided by listening (YouTube blocks caption downloads)
  { id: 'derek-chronicles-1', type: 'yesno', question: 'Will Derek be mentioned in the next Core Chronicles?',
    detail: 'Counts for the next upload on the CoDeTech YouTube channel with Core Chronicle(s) or Core Minute in the title, short or long. YES if the name Derek is spoken, shown on screen or written in the title or description. Calls close the moment the video is published. Resolved by hand by the CalloutCore team.', closesAt: '2027-01-31T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'manual', watch: { channel: 'UCRvIwSXU04Yaw4rkRzkJNHQ', title: 'core (chronicle|minute)' } } },
  { id: 'xcb-jan', type: 'number', unit: 'USD', question: 'What will 1 XCB cost in USD on 31 January 2027?',
    detail: 'XCB price on Ping (the exchange where XCB trades), median of the last hour before 31 Jan 2027, 23:59 CET. Closest guess wins.', closesAt: '2027-01-17T22:59:00Z', resolvesAt: '2027-01-31T22:59:00Z', resolver: { kind: 'xcb_price' } },
];

let db = { markets: [], tips: {}, profiles: {}, log: [], cert: {} }; // tips[marketId][coreId] = { value, at, crowdBefore, first }
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) }; } catch { /* fresh */ }
const WALL_QUESTIONS = false;
const isWallQ = (m) => /^(burn|wall)/.test(m.resolver?.kind || '') || /^(wk-wall-post|mo-burn)/.test(m.series || '') || ['burn-silvester', 'wall-10'].includes(m.id);
for (const s of SEED) if (!db.markets.some((m) => m.id === s.id) && (WALL_QUESTIONS || !isWallQ(s))) db.markets.push({ ...s, status: 'open', createdAt: new Date().toISOString() });
// migration 15.12.: CoinGecko's XCB price was frozen (since Feb 2026). Up/down questions opened on that stale
// price ($0.0699) go away while nobody has called them yet; texts point to Ping now.
db.markets = db.markets.filter((m) => !(m.status === 'open' && m.resolver?.kind === 'xcb_price_at_least' && m.resolver.n === 0.0699 && !Object.keys(db.tips[m.id] || {}).length));
// migration 17.12.: new price series read "be above" and count a tie as No (resolver.gt). Questions opened before keep
// "cost at least" (a tie counts as Yes, the rule their calls were made under) but show their exact price.
for (const m of db.markets) if (m.status === 'open' && /^(wk|d|mo)-(xcb|ctn)-(up|round)/.test(m.series || '') && m.resolver && !m.resolver.gt) m.question = m.question.replace(/ be above \$/, ' cost at least $').replace(/(cost at least )\$[\d.,]+/, (_, a) => a + '$' + Number(m.resolver.n).toLocaleString('en', { maximumFractionDigits: 6 }));
for (const m of db.markets) if (m.status === 'open' && /CoinGecko/.test(m.detail || '') && m.resolver?.kind?.startsWith('xcb')) m.detail = m.detail.replace(/XCB price on CoinGecko/g, 'XCB price on Ping (median of the last hour)');
// 15.12.: block race target 20,290,000 (20.3M was out of reach), only while nobody has called it
{ const br = db.markets.find((m) => m.id === 'fun-block-20m3'); const sd = SEED.find((x) => x.id === 'fun-block-20m3'); if (br && br.resolver.n !== 20290000 && !Object.keys(db.tips[br.id] || {}).length) { br.resolver.n = 20290000; br.question = sd.question; br.detail = sd.detail; br.bot = []; } }
// 15.12. (Flo): Ping listing question pinned on top as #1
{ const pg = db.markets.find((m) => m.id === 'ping-cmc-2026'); if (pg) pg.pin = true; }
// 15.12. (Flo): dOckie Wall questions off for now (wall not convincing yet). Switch back on with WALL_QUESTIONS = true.
if (!WALL_QUESTIONS) {
  db.markets = db.markets.filter((m) => !(m.status === 'open' && isWallQ(m) && !Object.keys(db.tips[m.id] || {}).length));
  for (const m of db.markets) if (m.status === 'open' && isWallQ(m)) { m.status = 'void'; m.voidReason = 'Wall questions are paused.'; }
}
// migration 15.12.: the dOckie/CTN pool is only a test pool, so no dOckie price questions for now
db.markets = db.markets.filter((m) => !(m.status === 'open' && m.resolver?.kind?.startsWith('dockie_price') && !Object.keys(db.tips[m.id] || {}).length));
for (const m of db.markets) if (m.status === 'open' && m.resolver?.kind?.startsWith('dockie_price')) { m.status = 'void'; m.voidReason = 'dOckie has no real market price yet.'; }
const save = () => { db.seq = db.seq || 0; for (const m of [...db.markets].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))) if (!m.no) m.no = ++db.seq; fs.mkdirSync(path.dirname(DATA), { recursive: true }); fs.writeFileSync(DATA + '.tmp', JSON.stringify(db)); fs.renameSync(DATA + '.tmp', DATA); };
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
setVerifier(certified); // Core License pays levels only to verified IDs (null while the CorePass key is missing)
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
  return { name: p.name || short(id), named: !!p.name, img: p.img ? `/callout/av/${id}?v=${p.img}` : undefined, avatar: AVATARS[p.avatar ?? (parseInt(id.slice(-2), 16) % AVATARS.length)], color: COLORS[p.color ?? (parseInt(id.slice(-4, -2), 16) % COLORS.length)], verified: db.cert[id]?.ok === true };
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
  // 18.12. (Flo): number questions from now on are averaged over time like yes/no, so a last-minute update only counts
  // for the few minutes it stood (before, only the final value counted). Older questions keep the old rule.
  if (Date.parse(m.createdAt) >= Date.parse('2026-12-18T15:30:00Z')) {
    let sum = 0;
    seg.forEach((x, i) => { const a = Math.max(start, Math.min(end, x.at)); const b = i + 1 < seg.length ? Math.max(start, Math.min(end, seg[i + 1].at)) : end; sum += score(m, x.value, all) * Math.max(0, b - a); });
    return Math.round(sum / total);
  }
  const coverage = Math.max(0, end - Math.max(start, Math.min(end, seg[0].at))) / total;
  return Math.round(score(m, db.tips[m.id][uid].value, all) * (0.5 + 0.5 * coverage)); // numbers: closeness counts most, being early adds up to 2x
}

/** Freeze everyone's points when a question settles. */
function botPoints(m) {
  const seg = (m.bot || []).map(([at, value]) => ({ at, value })).filter((x) => x.value !== null && x.value !== undefined);
  if (!seg.length) return null;
  const start = Date.parse(m.createdAt), end = Math.min(Date.parse(m.closesAt), Date.parse(m.resolvedAt || m.closesAt)); const total = Math.max(1, end - start);
  if (m.type === 'yesno') { let sum = 0; seg.forEach((x, i) => { const a = Math.max(start, Math.min(end, x.at)); const b = i + 1 < seg.length ? Math.max(start, Math.min(end, seg[i + 1].at)) : end; sum += brierBase(x.value, m.outcome) * Math.max(0, b - a); }); return Math.round(sum / total); }
  const last = seg.filter((x) => x.at <= end).pop() || seg[0];
  const all = Object.values(db.tips[m.id] || {}).map((x) => x.value).concat([last.value]);
  return score(m, last.value, all);
}
function settle(m) {
  m.botScore = botPoints(m);
  m.scores = {};
  for (const uid of Object.keys(db.tips[m.id] || {})) m.scores[uid] = pointsFor(m, uid);
  const c = crowd(m); m.crowdFinal = m.type === 'yesno' ? c.yes : c.median;
  tgSettled(m);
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

/** 1 if an exchange whose name or slug contains `match` is in CoinMarketCap's exchange list, 0 if not, null if CMC is unreachable. */
async function cmcExchange(match) {
  const want = String(match || '').toLowerCase(); if (!want) return null;
  try {
    let seen = 0;
    for (const type of ['all', 'spot']) for (let start = 1; start <= 4001; start += 1000) {
      const r = await fetch(`https://api.coinmarketcap.com/data-api/v3/exchange/listing?start=${start}&limit=1000&sortBy=score&sortType=desc&marketType=${type}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) break; const ex = (await r.json())?.data?.exchanges || []; seen += ex.length;
      if (ex.some((e) => { const n = String(e.name || '').toLowerCase(), sl = String(e.slug || '').toLowerCase(); return n === want || n.startsWith(want + ' ') || sl === want || sl.startsWith(want + '-'); })) return 1;
      if (ex.length < 1000) break;
    }
    return seen ? 0 : null;
  } catch { return null; }
}

function categoryOf(m) {
  if (m.cat) return m.cat; // set by hand on creation
  const k = m.resolver?.kind || '';
  if (k.startsWith('xcb')) return 'XCB';
  if (k.startsWith('ctn')) return 'CTN';
  if (k.startsWith('yt_')) return 'Video';
  if (k === 'token_listed' || k === 'cmc_exchange') return 'Listings';
  if (FUN.has(k) || isFun(k)) return 'Fun';
  if (m.resolver?.watch) return 'Video';
  if (k === 'manual') return 'Core';
  if (k.startsWith('qpon')) return 'QPON';
  if (k.startsWith('dockie_price')) return 'Market';
  return 'dOckie';
}

/** Current value and distance to the target, so a card reads like news (facts only, no crowd). */
function liveNow(m) {
  if (m.resolver?.kind === 'callers_total' && m.status === 'open') return { value: callersTotal(), unit: m.unit };
  if (m.resolver?.kind === 'raiders_total' && m.status === 'open') { const v = raidersTotal(); return v === null ? undefined : { value: v, unit: m.unit }; }
  const r = m.resolver || {}; const f = feedFor(r.kind || ''); if (!f || m.status !== 'open') return undefined;
  let v = latest(f); if (v === null) return undefined;
  if (isMcap(r.kind)) v = v * supply()[f];
  if (r.kind === 'burn_delta' || r.kind === 'qpon_delta') v = v - (r.base || 0);
  const out = { value: v >= 1000 ? Math.round(v) : Math.round(v * 1e6) / 1e6, unit: f === 'xcb' || f === 'ctn' ? 'USD' : m.unit };
  if (typeof r.n === 'number' && r.n > 0) { if (f === 'xcb' || f === 'ctn') { if (v > 0) out.gapPct = Math.round(((r.n - v) / v) * 1000) / 10; } else out.gapAbs = Math.round(r.n - v); }
  return out;
}
function pub(m, uid) {
  const mine = uid ? db.tips[m.id]?.[uid] : null;
  return {
    id: m.id, no: m.no, pin: m.pin || undefined, type: m.type, unit: m.unit, category: categoryOf(m), community: !!m.by, question: m.question, detail: m.detail, closesAt: m.closesAt, resolvesAt: m.resolvesAt,
    createdAt: m.createdAt,
    status: isOpen(m) ? 'open' : m.status === 'resolved' ? 'resolved' : m.status === 'void' ? 'void' : 'closed', voidReason: m.status === 'void' ? m.voidReason || 'Cancelled' : undefined, auto: m.resolver?.kind !== 'manual',
    cta: m.cta, outcome: m.status === 'resolved' ? m.outcome : undefined, by: m.by ? profileOf(m.by).name : 'CalloutCore', series: m.series,
    ...(isOpen(m) && !mine ? { crowd: { tips: crowd(m).tips, hidden: true } } : { crowd: { ...crowd(m), ...(m.type === 'number' ? { dist: Object.values(db.tips[m.id] || {}).map((x) => x.value).sort((a, b) => a - b).slice(0, 300) } : {}) }, history: crowdSeries(m) }),
    bot: (mine || !isOpen(m)) && m.bot?.length ? { value: m.bot[m.bot.length - 1][1], why: m.bot[m.bot.length - 1][2], points: m.status === 'resolved' ? m.botScore : undefined, series: m.bot.map((x) => [x[0], x[1]]) } : m.bot?.length ? { hidden: true } : null,
    now: liveNow(m),
    feed: feedFor(m.resolver?.kind || '') && !/_delta$/.test(m.resolver.kind) ? { key: feedFor(m.resolver.kind), mcap: isMcap(m.resolver.kind) } : null, video: m.video || undefined,
    reasons: (mine || !isOpen(m)) ? reasonsOf(m, uid) : undefined, reasonCount: Object.values(db.reasons?.[m.id] || {}).filter((r) => r.status === 'ok').length,
    mine: mine ? { value: mine.value, updates: segments(m, uid).length - 1, points: m.status === 'resolved' ? pointsFor(m, uid) : undefined } : null,
  };
}

const RANKS = [[0, 'Rookie'], [100, 'Caller'], [300, 'Sharp'], [700, 'Prophet'], [1500, 'Oracle']];
const rankOf = (pts) => (RANKS.filter(([min]) => pts >= min).pop() || RANKS[0])[1];
const monthKey = (iso) => String(iso).slice(0, 7);
export const MIN_SETTLED = 3; // settled calls in a month to qualify for the monthly prize

/** Everything about one caller, computed from settled questions. */
const dayKeyB = (t) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
/** Today's mission ids (missions.js), fixed once per day so they never change under a player. */
function missionsToday() {
  const day = dayKeyB(Date.now());
  if (db.missions?.day !== day) { db.missions = { day, ids: pickMissions(day, db.markets.filter(isOpen), categoryOf, db.missions?.ids) }; save(); }
  return db.missions.ids;
}
const dailyBonus = () => BONUS[missionsToday().length] || BONUS[3]; // points for finishing all missions, counts for the month board
/** Award the daily bonus once all missions of today are done; stored, so later edits never take it away. */
function checkDaily(uid) {
  const k = dayKeyB(Date.now()); if (db.daily?.[uid]?.[k]) return false;
  const T = statsOf(uid, monthKey(new Date().toISOString())).today;
  if (T.missions.some((x) => x.v < x.n)) return false;
  ((db.daily ||= {})[uid] ||= {})[k] = dailyBonus(); save(); return true;
}
function statsOf(id, month) {
  const out = { points: 0, monthPoints: 0, monthSettled: 0, monthRight: 0, vsCrowd: 0, calls: 0, settled: 0, right: 0, streak: 0, bestStreak: 0, updates: 0, dayStreak: 0, badges: [], history: [] };
  const mine = db.log.filter((e) => e.who === id);
  const seen = new Set(); for (const e of mine) { if (seen.has(e.market)) out.updates++; seen.add(e.market); }
  const days = new Set(mine.map((e) => new Date(e.at).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' })));
  const dayKey = (t) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
  let t = Date.now(); if (!days.has(dayKey(t))) t -= 86400_000; // today not yet played: streak still alive from yesterday
  while (days.has(dayKey(t))) { out.dayStreak++; t -= 86400_000; }
  // best day streak ever (badges stay once earned)
  let bestDay = 0; { const sorted = [...days].sort(); let run = 0, prev = null; for (const d of sorted) { const cur = Date.parse(d + 'T12:00:00Z'); run = prev !== null && cur - prev <= 86400_000 + 3600_000 ? run + 1 : 1; prev = cur; bestDay = Math.max(bestDay, run); } }
  out.bestDayStreak = bestDay;
  const todayK = dayKey(Date.now()); const todayLog = mine.filter((e) => dayKey(e.at) === todayK);
  const firstSeen = new Set(); const todayCalls = new Set(), todayCats = new Set(), touched = [], updated = new Set(); let todayUpd = 0;
  for (const e of mine) { const m = db.markets.find((x) => x.id === e.market); if (dayKey(e.at) === todayK) { if (firstSeen.has(e.market)) { todayUpd++; updated.add(e.market); } else todayCalls.add(e.market); if (m) { todayCats.add(categoryOf(m)); touched.push({ m, at: Date.parse(e.at) }); } } firstSeen.add(e.market); }
  out.today = { calls: todayCalls.size, updates: todayUpd, categories: todayCats.size, actions: todayLog.length };
  // daily missions: rotating set of the day (missions.js), all done → stored bonus
  out.today.touched = new Set(todayLog.map((e) => e.market)).size;
  out.today.daily = todayLog.some((e) => String(db.markets.find((x) => x.id === e.market)?.series || '').startsWith('d-'));
  out.today.reasons = Object.values(db.reasons || {}).filter((r) => r[id] && r[id].status !== 'hidden' && dayKey(r[id].at) === todayK).length;
  out.today.bonus = db.daily?.[id]?.[todayK] || 0; out.today.bonusSize = dailyBonus();
  out.today.missions = progress(missionsToday(), { touched, updated, reasons: out.today.reasons }, categoryOf);
  const created = db.markets.filter((m) => m.by === id);
  const resolved = db.markets.filter((m) => m.status === 'resolved').sort((a, b) => Date.parse(a.resolvedAt) - Date.parse(b.resolvedAt));
  for (const m of db.markets) if (db.tips[m.id]?.[id]) out.calls++;
  let bold = false, contrarian = false, early = 0, botBeat = 0;
  for (const m of resolved) {
    const t = db.tips[m.id]?.[id]; if (!t) continue;
    const pts = pointsFor(m, id);
    const right = m.type === 'yesno' ? (t.value > 50) === !!m.outcome && t.value !== 50 : pts >= 50;
    out.points += pts; out.settled++;
    if (m.type === 'yesno' && typeof m.crowdFinal === 'number') out.vsCrowd += Math.round(brierBase(t.value, m.outcome) - brierBase(m.crowdFinal, m.outcome));
    if (monthKey(m.resolvesAt) === month) { out.monthPoints += pts; out.monthSettled++; if (right) out.monthRight++; }
    if (right) { out.right++; out.streak++; out.bestStreak = Math.max(out.bestStreak, out.streak); } else out.streak = 0;
    if (right && m.type === 'yesno' && (t.value >= 90 || t.value <= 10)) bold = true;
    if (right && m.type === 'yesno' && typeof t.crowdBefore === 'number' && ((m.outcome && t.crowdBefore < 35) || (!m.outcome && t.crowdBefore > 65))) contrarian = true;
    if (right && t.first) early++;
    if (typeof m.botScore === 'number' && pts > m.botScore) botBeat++;
    out.history.push({ id: m.id, question: m.question, category: categoryOf(m), bot: m.botScore ?? null, type: m.type, unit: m.unit, call: t.value, outcome: m.outcome, points: pts, right, at: m.resolvedAt });
  }
  out.history.reverse();
  out.bonus = 0; for (const [d, b] of Object.entries(db.daily?.[id] || {})) { out.bonus += b; out.points += b; if (d.slice(0, 7) === month) out.monthPoints += b; }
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
  if (bestDay >= 3) B('daily3', '✨ 3-Day Streak', 'Called 3 days in a row');
  if (bestDay >= 14) B('daily14', '🌙 Two Weeks Strong', 'Called 14 days in a row');
  if (bestDay >= 30) B('daily30', '📆 Month of Calls', 'Called 30 days in a row');
  if (bestDay >= 7) B('daily', '📅 Daily Caller', 'Made or updated a call 7 days in a row');
  if (out.updates >= 5) B('updater', '🔁 Updater', 'Updated calls 5 times: good forecasters change their mind');
  if (botBeat >= 5) B('botbeater', '🤖 Beat the Bot', 'Scored more than the dOckie Bot on 5 questions');
  out.botBeat = botBeat;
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

// Monthly pot (Flo 15.12.): 250k dOckie + 25k per qualified caller, at most 2M. Fewer than 5 qualified: the pot rolls over.
export const POT = { base: 250_000, perPlayer: 25_000, max: 2_000_000, minPlayers: 5, start: '2026-12' };
// Team accounts (same list as dOckie Hook): ranked and counted, but never paid; their share goes to the other winners (Flo 02.01.)
const noPrize = (id) => (process.env.HOOK_NO_PRIZE || '').toLowerCase().split(/[\s,]+/).filter(Boolean).includes(String(id).toLowerCase());
function potOf(month) {
  const frozen = db.payouts?.[month];
  if (frozen) return frozen.pot; // a finished month is never recomputed
  const qualified = leaderboard('month', month).filter((r) => r.eligible).length;
  const own = Math.min(POT.max, POT.base + POT.perPlayer * qualified);
  let carry = 0;
  if (month > POT.start) { const prev = potOf(prevMonth(month)); if (!prev.paid) carry = prev.amount; }
  return { month, qualified, own, carry, amount: own + carry, paid: qualified >= POT.minPlayers, minPlayers: POT.minPlayers, ...POT };
}
// ---------- automatic monthly payout from the prize wallet (payout.js) ----------
// A month is frozen once it is over for a day and every question settling in it is resolved (at the latest after 10 days).
// Frozen = list of winners and amounts stored for good; then paid one transfer at a time, each confirmed on chain before
// the next. A transfer that was sent is never sent again: unclear cases stop the month ("blocked") for a look.
const nextMonthStart = (mk) => { const [y, m] = mk.split('-').map(Number); return Date.UTC(y, m, 1); };
function monthReady(mk) {
  const end = nextMonthStart(mk);
  if (Date.now() < end + 86400_000) return false;
  const open = db.markets.some((m) => monthKey(m.resolvesAt) === mk && m.status !== 'resolved' && m.status !== 'void');
  return !open || Date.now() > end + 10 * 86400_000;
}
function freezeMonth(mk) {
  const pot = potOf(mk);
  const rec = { month: mk, frozenAt: new Date().toISOString(), pot, items: [], status: pot.paid ? 'paying' : 'rolled' };
  if (pot.paid) {
    const pool = leaderboard('month', mk).filter((r) => r.eligible && r.points > 0 && !noPrize(r.id));
    const sum = pool.reduce((a, r) => a + r.points ** 2, 0);
    for (const r of pool) { const amount = Math.floor((pot.amount * r.points ** 2) / sum); if (amount >= 1) rec.items.push({ id: r.id, name: r.name, place: r.place, points: r.points, amount, status: 'pending' }); }
  }
  (db.payouts ||= {})[mk] = rec; save();
  console.log(`[payout] ${mk} frozen: ${rec.status}, pot ${pot.amount}, ${rec.items.length} winners`);
  return rec;
}
let payBusy = false;
async function payMonth(rec) {
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  for (const it of rec.items) {
    if (it.status === 'ok') continue;
    if (it.status === 'sent') {
      let r = null; for (let k = 0; k < 24 && !r; k++) { r = await receipt(it.tx); if (!r) await wait(5000); }
      if (!r) { if (Date.now() - Date.parse(it.at) > 2 * 3600_000) { rec.status = 'blocked'; rec.note = `Transfer to ${it.name} not confirmed after 2 h (${it.tx})`; save(); } return; }
      it.status = r.status; it.block = r.block; save();
      if (r.status !== 'ok') { rec.status = 'blocked'; rec.note = `Transfer to ${it.name} failed on chain`; save(); return; }
      continue;
    }
    if (it.status === 'sending') { rec.status = 'blocked'; rec.note = `Interrupted while sending to ${it.name}: check the prize wallet on chain, then mark it ok or resume`; save(); return; }
    if (it.status !== 'pending') { rec.status = 'blocked'; rec.note = `Item for ${it.name} is ${it.status}`; save(); return; }
    const left = rec.items.filter((x) => x.status === 'pending').reduce((a, x) => a + BigInt(x.amount), 0n) * 10n ** 18n;
    const b = await balances();
    if (b.dockie < left || b.xcb < 10n ** 16n) { rec.status = 'blocked'; rec.note = `Prize wallet too low: needs ${left / 10n ** 18n} dOckie and gas`; save(); return; }
    // "sending" is written before the transfer leaves: if the process dies in between, the next round stops instead of paying twice
    it.status = 'sending'; it.at = new Date().toISOString(); save();
    try { it.tx = await sendDockie(it.id, it.amount); it.status = 'sent'; save(); }
    catch (e) { it.status = e.unknown ? 'sending' : 'failed'; it.error = e.message; rec.status = 'blocked'; rec.note = `Sending to ${it.name}: ${e.message}`; save(); return; }
    let r = null; for (let k = 0; k < 24 && !r; k++) { await wait(5000); r = await receipt(it.tx); }
    if (!r) return; // checked again next round
    it.status = r.status; it.block = r.block; save();
    if (r.status !== 'ok') { rec.status = 'blocked'; rec.note = `Transfer to ${it.name} failed on chain`; save(); return; }
    console.log(`[payout] ${rec.month}: ${it.amount} dOckie to ${it.name} ok`);
    { const L = tgL(it.id); tgNotify(it.id, 'payouts', tt(L, 'won', { a: it.amount.toLocaleString('en'), m: rec.month, p: it.place }), [[{ text: tt(L, 'see_tx'), url: 'https://blockindex.net/tx/' + it.tx }]]); }
  }
  rec.status = 'done'; rec.doneAt = new Date().toISOString(); save();
  console.log(`[payout] ${rec.month} done`);
}
async function payoutRound() {
  if (payBusy || !payoutReady()) return;
  payBusy = true;
  try {
    let mk = POT.start; const now = monthKey(new Date().toISOString());
    while (mk < now) {
      let rec = db.payouts?.[mk];
      if (!rec) { if (!monthReady(mk)) break; rec = freezeMonth(mk); }
      if (rec.status === 'paying' && payoutEnabled()) await payMonth(rec);
      if (rec.status === 'paying' || rec.status === 'blocked') break; // later months wait, the carry-over depends on this one
      const [y, m] = mk.split('-').map(Number); mk = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
    }
  } finally { payBusy = false; }
}
setTimeout(() => payoutRound().catch((e) => console.log('[payout]', e.message)), 40_000).unref();
setInterval(() => payoutRound().catch((e) => console.log('[payout]', e.message)), 30 * 60_000).unref();
const payoutsPub = () => Object.values(db.payouts || {}).sort((a, b) => b.month.localeCompare(a.month)).map((r) => ({ month: r.month, status: r.status === 'blocked' ? 'paying' : r.status, pot: r.pot.amount, carry: r.pot.carry, qualified: r.pot.qualified, doneAt: r.doneAt, winners: r.items.map((i) => ({ name: i.name, place: i.place, amount: i.amount, tx: i.status === 'ok' ? i.tx : undefined, paid: i.status === 'ok' })) }));

// ---------- refer a friend (16.12., Flo): 20,000 dOckie to the referrer once the friend has called 100 questions ----------
// Only between verified CorePass identities; shared connection or farm signals → admin review; total budget and per-person cap.
const REF = { reward: () => Number(process.env.REF_REWARD || 20000), calls: () => Number(process.env.REF_CALLS || 100), budget: () => Number(process.env.REF_BUDGET || 1000000), daily: () => Number(process.env.REF_DAILY || 100000), max: () => Number(process.env.REF_MAX || 10) };
const refDb = () => (db.ref ||= { codes: {}, by: {} });
const refCode = (id) => crypto.createHmac('sha256', process.env.QUEST_SECRET || 'callout-ref').update('ref:' + id).digest('hex').slice(0, 8);
function refMine(id) {
  const R = refDb(); const code = refCode(id); if (R.codes[code] !== id) { R.codes[code] = id; save(); }
  const mine = Object.entries(R.by).filter(([, e]) => e.ref === id);
  const friends = mine.map(([fid, e]) => ({ name: profileOf(fid).name, calls: Math.min(statsOf(fid, monthKey(new Date().toISOString())).calls, REF.calls()), status: e.status || 'counting', at: e.at })).sort((a, b) => b.calls - a.calls);
  const earned = mine.filter(([, e]) => e.status === 'ok').reduce((a, [, e]) => a + (e.amount || 0), 0);
  return { code, link: APP + '?ref=' + code, reward: REF.reward(), need: REF.calls(), max: REF.max(), friends, earned, visits: R.visits?.[code] || 0, pct: pctMine(id), invitedBy: R.by[id] ? profileOf(R.by[id].ref).name : null };
}
function refClaim(uid, code) {
  const R = refDb(); const owner = R.codes[String(code || '').toLowerCase()];
  if (!owner) throw new Error('Unknown invite link.');
  if (owner === uid) throw new Error('That is your own invite link.');
  if (R.by[uid]) return { ok: true, already: true };
  if (R.by[owner]?.ref === uid) throw new Error('You invited this player yourself.');
  const first = db.log.find((e) => e.who === uid);
  if (first && Date.now() - Date.parse(first.at) > 48 * 3600_000) throw new Error('Invite links only work for new players.');
  R.by[uid] = { ref: owner, at: new Date().toISOString(), status: 'counting', calls: 0 }; save();
  return { ok: true, by: profileOf(owner).name };
}
let refBusy = false;
const refSeen = new Map(); // visit dedupe, in memory
setInterval(() => { const t = Date.now() - 86400_000; for (const [k, v] of refSeen) if (v < t) refSeen.delete(k); }, 3600_000).unref();
async function refRound() {
  if (refBusy) return; refBusy = true;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    const R = refDb(); const all = Object.values(R.by);
    for (const [fid, e] of Object.entries(R.by)) {
      if (e.status === 'ok' || e.status === 'blocked' || noPrize(e.ref)) continue;
      e.calls = statsOf(fid, monthKey(new Date().toISOString())).calls;
      if (e.calls < REF.calls()) { e.status = 'counting'; continue; }
      if (e.status === 'sent') { const r = await receipt(e.tx); if (r) { e.status = r.status === 'ok' ? 'ok' : 'failed'; e.block = r.block; } continue; }
      if (e.status === 'sending' || e.status === 'failed') { e.hold = 'admin'; continue; } // never resend blindly
      if (!payoutEnabled()) { e.status = 'ready'; continue; }
      if (all.filter((x) => x.ref === e.ref && ['ok', 'sent', 'sending'].includes(x.status)).length >= REF.max()) { e.status = 'max'; continue; }
      let a = null, b = null; try { a = await certified(e.ref); b = await certified(fid); } catch { /* source down */ }
      // 28.12. (Flo): without the CorePass key the check is unknown (null) → an admin 'approve' pays anyway (farm check done by hand)
      if ((a === null || b === null) && e.review !== 'approved') { e.status = 'waiting_verification'; continue; }
      if ((a !== null && !a) || (b !== null && !b)) { e.status = 'not_verified'; continue; }
      if (e.review !== 'approved') {
        const flags = [...(await farmOf(fid)).flags]; if (sharedConnection(fid, e.ref)) flags.push('shared_connection_with_referrer');
        if (flags.length) { e.status = 'review'; e.flags = flags; continue; }
      }
      const day = Date.now() - 86400_000; const live_ = all.filter((x) => ['ok', 'sent', 'sending'].includes(x.status));
      if (live_.length * REF.reward() + REF.reward() > REF.budget()) { e.status = 'budget'; continue; }
      if (live_.filter((x) => Date.parse(x.sentAt || 0) > day).length * REF.reward() + REF.reward() > REF.daily()) { e.status = 'daily_limit'; continue; }
      const bal = await balances(); if (bal.dockie < BigInt(REF.reward()) * 10n ** 18n || bal.xcb < 10n ** 16n) { e.status = 'wallet_low'; console.log('[ref] prize wallet too low'); break; }
      e.amount = REF.reward(); e.status = 'sending'; e.sentAt = new Date().toISOString(); save(); // written before sending: a crash leaves 'sending' → admin
      try { e.tx = await sendDockie(e.ref, e.amount); e.status = 'sent'; save(); }
      catch (err) { e.status = err.unknown ? 'sending' : 'failed'; e.error = err.message; save(); console.log('[ref] send failed', err.message); break; }
      let r = null; for (let k = 0; k < 24 && !r; k++) { await wait(5000); r = await receipt(e.tx); }
      if (r) { e.status = r.status === 'ok' ? 'ok' : 'failed'; e.block = r.block; }
      if (e.status === 'ok') { console.log(`[ref] ${e.amount} dOckie to ${e.ref.slice(0, 8)} for friend ${fid.slice(0, 8)}`); const L = tgL(e.ref); tgNotify(e.ref, 'payouts', tt(L, 'ref_paid', { a: e.amount.toLocaleString('en'), n: tgEsc(profileOf(fid).name) }), [[{ text: tt(L, 'see_tx'), url: 'https://blockindex.net/tx/' + e.tx }]]); }
    }
    save();
  } finally { refBusy = false; }
}

// ---------- referral tiers (21.12., Flo): on top of the fixed reward, a share of everything invited players win ----------
// Tier 1 = your friend, tier 2 = their friends, tier 3 = one level more. Paid by us from the prize wallet, the friend keeps 100 %.
// Source = every dOckie transfer out of the prize wallet (CalloutCore, Hook, License, Core Raiders …), read on chain;
// referral payouts themselves never count. Credited at once, paid every Monday from 11:00 Berlin (min. REF_PCT_MIN).
export const REF_RATES = [10, 5, 2];
const PCT = { budget: () => Number(process.env.REF_PCT_BUDGET || 2_000_000), min: () => Number(process.env.REF_PCT_MIN || 100) };
const DOCKIE_TOKEN = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const pctDb = () => { const R = refDb(); return (R.pct ||= { block: null, credit: {}, log: [], pay: [], seen: {} }); };
const refChain = (fid) => { const R = refDb(), out = [], seen = new Set([fid]); let x = fid; for (let i = 0; i < REF_RATES.length; i++) { const up = R.by[x]?.ref; if (!up || seen.has(up)) break; out.push(up); seen.add(up); x = up; } return out; };
const ownTx = () => { const R = refDb(), P = pctDb(); return new Set([...Object.values(R.by).map((e) => e.tx), ...P.pay.map((p) => p.tx)].filter(Boolean).map((h) => h.toLowerCase())); };
let pctBusy = false;
async function pctScan() {
  const from = process.env.PRIZE_ADDRESS; if (!from) return;
  const P = pctDb(); const head = Number(BigInt(await rpc('xcb_blockNumber', [])));
  if (P.block === null) { P.block = head; save(); console.log('[ref%] counting from block', head); return; } // only wins from now on
  if (head <= P.block) return;
  const skip = ownTx(); const pad = '0x' + from.toLowerCase().padStart(64, '0'); const none = new Set(String(process.env.HOOK_NO_PRIZE || '').toLowerCase().split(',').filter(Boolean));
  for (let a = P.block + 1; a <= head; a += 5000) {
    const b = Math.min(head, a + 4999);
    const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), address: DOCKIE_TOKEN, topics: [TOPIC_TRANSFER, pad] }]);
    for (const l of logs) {
      const tx = String(l.transactionHash).toLowerCase(); const key = tx + ':' + l.logIndex;
      if (P.seen[key] || skip.has(tx)) continue; P.seen[key] = 1;
      const to = String(l.topics[2]).slice(-44).toLowerCase(); if (none.has(to)) continue;
      const amount = Number(BigInt(l.data) / 10n ** 18n); if (amount <= 0) continue;
      refChain(to).forEach((up, i) => { const c = Math.floor(amount * REF_RATES[i] / 100); if (c <= 0) return; P.credit[up] = (P.credit[up] || 0) + c; P.log.push({ at: new Date().toISOString(), up, from: to, tier: i + 1, win: amount, c, tx }); });
    }
    P.block = b; save();
  }
  if (P.log.length > 5000) P.log = P.log.slice(-5000);
}
async function pctRound(force = false) {
  if (pctBusy) return; pctBusy = true;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    await pctScan();
    const P = pctDb();
    for (const it of P.pay.filter((x) => x.status === 'sent')) { const r = await receipt(it.tx); if (r) { it.status = r.status === 'ok' ? 'ok' : 'failed'; it.block = r.block; save(); } }
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Berlin' }));
    if (!payoutEnabled() || (!force && !(now.getDay() === 1 && now.getHours() >= 11))) return;
    const week = now.toLocaleDateString('sv');
    const spent = P.pay.filter((x) => ['ok', 'sent', 'sending'].includes(x.status)).reduce((a, x) => a + x.amount, 0);
    let left = PCT.budget() - spent;
    for (const [id, amount] of Object.entries(P.credit)) {
      if (amount < PCT.min() || noPrize(id)) continue;
      if (P.pay.some((x) => x.id === id && (x.status === 'sending' || x.status === 'failed'))) continue; // admin first
      if (P.pay.some((x) => x.id === id && x.week === week && x.status !== 'void')) continue;
      if (refDb().hold?.[id] === 'blocked') continue;
      let ok = null; try { ok = await certified(id); } catch { continue; }
      if (ok === false) continue; // null = CorePass key not set yet: paid like the Hook prizes (Flo 17.12.)
      if (amount > left) { console.log('[ref%] budget used up'); break; }
      const bal = await balances(); if (bal.dockie < BigInt(amount) * 10n ** 18n || bal.xcb < 10n ** 16n) { console.log('[ref%] prize wallet too low'); break; }
      const it = { id, amount, week, status: 'sending', sentAt: new Date().toISOString() }; P.pay.push(it); P.credit[id] = 0; save();
      try { it.tx = await sendDockie(id, amount); it.status = 'sent'; save(); }
      catch (err) { it.status = err.unknown ? 'sending' : 'failed'; it.error = err.message; save(); console.log('[ref%] send failed', err.message); continue; }
      let r = null; for (let k = 0; k < 24 && !r; k++) { await wait(5000); r = await receipt(it.tx); }
      if (r) { it.status = r.status === 'ok' ? 'ok' : 'failed'; it.block = r.block; save(); }
      left -= amount;
      if (it.status === 'ok') { console.log(`[ref%] ${amount} dOckie to ${id.slice(0, 8)}`); const L = tgL(id); tgNotify(id, 'payouts', tt(L, 'ref_pct_paid', { a: amount.toLocaleString('en') }), [[{ text: tt(L, 'see_tx'), url: 'https://blockindex.net/tx/' + it.tx }]]); }
    }
  } finally { pctBusy = false; }
}
function pctMine(id) {
  const P = pctDb(); const R = refDb();
  const t1 = Object.entries(R.by).filter(([, e]) => e.ref === id).map(([f]) => f);
  const t2 = t1.flatMap((f) => Object.entries(R.by).filter(([, e]) => e.ref === f).map(([g]) => g));
  const t3 = t2.flatMap((f) => Object.entries(R.by).filter(([, e]) => e.ref === f).map(([g]) => g));
  return { rates: REF_RATES, tiers: [t1.length, t2.length, t3.length], pending: P.credit[id] || 0, paid: P.pay.filter((x) => x.id === id && x.status === 'ok').reduce((a, x) => a + x.amount, 0), min: PCT.min() };
}
setTimeout(() => pctRound().catch((e) => console.log('[ref%]', e.message)), 120_000).unref();
setInterval(() => pctRound().catch((e) => console.log('[ref%]', e.message)), 15 * 60_000).unref();
setTimeout(() => refRound().catch((e) => console.log('[ref]', e.message)), 90_000).unref();
setInterval(() => refRound().catch((e) => console.log('[ref]', e.message)), 10 * 60_000).unref();

// ---------- Telegram (telegram.js): linking, results, payouts, closing reminders, public channel ----------
const APP = 'https://callout.coredrop.fun/';
const qLink = (m) => APP + '#q/' + encodeURIComponent(m.id);
const PREFS = { results: 1, payouts: 1, remind: 1, daily: 1 };
// Bot texts per language: the site's language at linking time, else the Telegram app's, else English. The public channel stays English.
const TG = {
  en: {
    pref_results: 'Results when a question settles', pref_payouts: 'Prize payouts', pref_remind: 'Reminder 3 h before a question closes that you have not called', lang_btn: '🌐 Language: English',
    yes: 'YES', no: 'NO', points: 'points', won: '💰 <b>You won {a} $DOCKIE</b> in the CalloutCore {m} season (place #{p}). It is already in your Core wallet.', see_tx: 'See the transfer',
    settled: '🎯 <b>Settled</b>', this_month: 'This month: <b>{n}</b> points', open_app: 'Open CalloutCore', closing: '⏳ <b>Closing soon</b>, you have not called these yet:',
    not_linked: 'Not linked yet. Open CalloutCore, log in and tap 🔔 Telegram.', settings: '⚙️ <b>What should I send you?</b> Tap to switch.',
    hello: '👋 This is the CalloutCore bot. To get your results here, open CalloutCore, log in with CorePass and tap <b>🔔 Telegram</b>.',
    linked: '✅ <b>Linked to {n}.</b>\nYou will get your results, prize payouts and a reminder before questions close. /settings to change, /stop to unlink.',
    unlinked: '👋 Unlinked. No more messages. You can link again on CalloutCore any time.',
    me: '📊 <b>{n}</b>\nThis month: <b>{m}</b> points{pl}\nAll time: {p} points · {s} settled · 🔥 {d} day streak\n{e}', place: ' · place #{p}', qualify: '🎁 You qualify for this month\'s prize.', need: '🎁 {n} more settled calls to qualify for the prize.',
    ref_pct_paid: '🎁 <b>{a} $DOCKIE from your invite tiers!</b> Your share of what your invited players won this week. It is already in your Core wallet.', ref_paid: '🎁 <b>{a} $DOCKIE for your invite!</b> {n} has made 100 calls. It is already in your Core wallet.',
    pref_daily: 'Evening reminder if you have not played today', streak_end: '🔥 <b>Your {n}-day streak ends at midnight.</b> One call today keeps it alive.', daily_wait: '🗓 <b>Your daily missions are waiting.</b>',
    missions: 'All done: <b>+{b} bonus points</b> for this month.',
    open_for_you: '🗳 <b>Open for you</b>', open_all: '🗳 <b>Open</b>', all_called: '✨ You have called everything that is open. Nice.', help: 'Commands: /open, /me, /settings, /stop',
  },
  de: {
    pref_results: 'Ergebnisse, wenn eine Frage aufgelöst wird', pref_payouts: 'Preisauszahlungen', pref_remind: 'Erinnerung 3 Std. bevor eine Frage schließt, die du noch nicht getippt hast', lang_btn: '🌐 Sprache: Deutsch',
    yes: 'JA', no: 'NEIN', points: 'Punkte', won: '💰 <b>Du hast {a} $DOCKIE gewonnen</b> in der CalloutCore-Saison {m} (Platz {p}). Sie sind schon in deiner Core-Wallet.', see_tx: 'Überweisung ansehen',
    settled: '🎯 <b>Aufgelöst</b>', this_month: 'Diesen Monat: <b>{n}</b> Punkte', open_app: 'CalloutCore öffnen', closing: '⏳ <b>Endet bald</b>, das hast du noch nicht getippt:',
    not_linked: 'Noch nicht verbunden. Öffne CalloutCore, melde dich an und tippe auf 🔔 Telegram.', settings: '⚙️ <b>Was soll ich dir schicken?</b> Antippen zum Umschalten.',
    hello: '👋 Das ist der CalloutCore-Bot. Um deine Ergebnisse hier zu bekommen, öffne CalloutCore, melde dich mit CorePass an und tippe auf <b>🔔 Telegram</b>.',
    linked: '✅ <b>Verbunden mit {n}.</b>\nDu bekommst deine Ergebnisse, Preisauszahlungen und eine Erinnerung, bevor Fragen schließen. /settings zum Ändern, /stop zum Trennen.',
    unlinked: '👋 Getrennt. Keine Nachrichten mehr. Du kannst dich auf CalloutCore jederzeit wieder verbinden.',
    me: '📊 <b>{n}</b>\nDiesen Monat: <b>{m}</b> Punkte{pl}\nGesamt: {p} Punkte · {s} aufgelöst · 🔥 {d} Tage in Folge\n{e}', place: ' · Platz {p}', qualify: '🎁 Du bist für den Monatspreis qualifiziert.', need: '🎁 Noch {n} aufgelöste Tipps bis zur Qualifikation für den Preis.',
    ref_pct_paid: '🎁 <b>{a} $DOCKIE aus deinen Einladungsstufen!</b> Dein Anteil an dem, was deine eingeladenen Spieler diese Woche gewonnen haben. Schon in deiner Core-Wallet.', ref_paid: '🎁 <b>{a} $DOCKIE für deine Einladung!</b> {n} hat 100 Tipps abgegeben. Sie sind schon in deiner Core-Wallet.',
    pref_daily: 'Abend-Erinnerung, wenn du heute noch nicht getippt hast', streak_end: '🔥 <b>Deine Serie von {n} Tagen endet um Mitternacht.</b> Ein Tipp heute hält sie am Leben.', daily_wait: '🗓 <b>Deine Tagesmissionen warten.</b>',
    missions: 'Alle geschafft: <b>+{b} Bonuspunkte</b> für diesen Monat.',
    open_for_you: '🗳 <b>Offen für dich</b>', open_all: '🗳 <b>Offen</b>', all_called: '✨ Du hast alles Offene getippt. Stark.', help: 'Befehle: /open, /me, /settings, /stop',
  },
  ja: {
    pref_results: '質問が確定したときの結果', pref_payouts: '賞金の支払い', pref_remind: '未予想の質問の締切3時間前にリマインド', lang_btn: '🌐 言語:日本語',
    yes: 'YES', no: 'NO', points: 'ポイント', won: '💰 <b>CalloutCore {m}シーズンで{a} $DOCKIEを獲得</b>しました({p}位)。すでにあなたのCoreウォレットに届いています。', see_tx: '送金を確認',
    settled: '🎯 <b>確定</b>', this_month: '今月:<b>{n}</b> ポイント', open_app: 'CalloutCoreを開く', closing: '⏳ <b>まもなく締切</b>、まだ予想していない質問:',
    not_linked: 'まだ連携していません。CalloutCoreを開いてログインし、🔔 Telegramをタップしてください。', settings: '⚙️ <b>何を通知しますか?</b> タップで切り替え。',
    hello: '👋 CalloutCore Botです。結果をここで受け取るには、CalloutCoreを開いてCorePassでログインし、<b>🔔 Telegram</b>をタップしてください。',
    linked: '✅ <b>{n}と連携しました。</b>\n結果、賞金の支払い、締切前のリマインダーが届きます。変更は/settings、解除は/stop。',
    unlinked: '👋 連携を解除しました。今後メッセージは届きません。CalloutCoreからいつでも再連携できます。',
    me: '📊 <b>{n}</b>\n今月:<b>{m}</b> ポイント{pl}\n通算:{p} ポイント · 確定{s}件 · 🔥 {d}日連続\n{e}', place: ' · {p}位', qualify: '🎁 今月の賞金の対象です。', need: '🎁 賞金対象まであと確定予想{n}件。',
    ref_paid: '🎁 <b>招待報酬 {a} $DOCKIE!</b> {n}さんが100回予想しました。すでにあなたのCoreウォレットに届いています。',
    pref_daily: 'その日まだ予想していない場合の夜のリマインド', streak_end: '🔥 <b>{n}日連続記録は深夜0時に途切れます。</b>今日1回予想すれば続きます。', daily_wait: '🗓 <b>デイリーミッションが待っています。</b>',
    missions: 'すべて達成で今月の<b>ボーナス+{b}ポイント</b>。',
    open_for_you: '🗳 <b>あなた向けの受付中の質問</b>', open_all: '🗳 <b>受付中</b>', all_called: '✨ 受付中の質問はすべて予想済みです。すごい!', help: 'コマンド:/open、/me、/settings、/stop',
  },
  zh: {
    pref_results: '问题结算时的结果', pref_payouts: '奖金发放', pref_remind: '你未预测的问题截止前 3 小时提醒', lang_btn: '🌐 语言：中文',
    yes: 'YES', no: 'NO', points: '分', won: '💰 <b>你赢得了 {a} $DOCKIE</b>，CalloutCore {m} 赛季第 {p} 名。奖金已在你的 Core 钱包中。', see_tx: '查看转账',
    settled: '🎯 <b>已结算</b>', this_month: '本月：<b>{n}</b> 分', open_app: '打开 CalloutCore', closing: '⏳ <b>即将截止</b>，这些你还没有预测：',
    not_linked: '尚未连接。请打开 CalloutCore，登录后点击 🔔 Telegram。', settings: '⚙️ <b>要给你发送什么？</b>点击切换。',
    hello: '👋 这是 CalloutCore Bot。要在这里接收结果，请打开 CalloutCore，用 CorePass 登录，然后点击 <b>🔔 Telegram</b>。',
    linked: '✅ <b>已连接到 {n}。</b>\n你将收到预测结果、奖金发放和问题截止前的提醒。更改用 /settings，解除用 /stop。',
    unlinked: '👋 已解除连接，不会再发送消息。你可以随时在 CalloutCore 上重新连接。',
    me: '📊 <b>{n}</b>\n本月：<b>{m}</b> 分{pl}\n总计：{p} 分 · {s} 个已结算 · 🔥 连续 {d} 天\n{e}', place: ' · 第 {p} 名', qualify: '🎁 你已符合本月奖金条件。', need: '🎁 再有 {n} 个已结算的预测即可参与奖金分配。',
    ref_paid: '🎁 <b>邀请奖励 {a} $DOCKIE！</b>{n} 已完成 100 次预测。奖励已在你的 Core 钱包中。',
    pref_daily: '当天还没预测时的晚间提醒', streak_end: '🔥 <b>你连续 {n} 天的记录将在午夜结束。</b>今天预测一次即可保持。', daily_wait: '🗓 <b>你的每日任务在等你。</b>',
    missions: '全部完成：本月<b>奖励积分 +{b}</b>。',
    open_for_you: '🗳 <b>等你预测</b>', open_all: '🗳 <b>进行中</b>', all_called: '✨ 你已预测完所有进行中的问题。真棒！', help: '命令：/open、/me、/settings、/stop',
  },
  nl: {
    pref_results: 'Uitslagen zodra een vraag is afgerond', pref_payouts: 'Prijsuitbetalingen', pref_remind: 'Herinnering 3 uur voordat een vraag sluit die je nog niet hebt voorspeld', lang_btn: '🌐 Taal: Nederlands',
    yes: 'JA', no: 'NEE', points: 'punten', won: '💰 <b>Je hebt {a} $DOCKIE gewonnen</b> in het CalloutCore-seizoen {m} (plek {p}). Het staat al in je Core-wallet.', see_tx: 'Overboeking bekijken',
    settled: '🎯 <b>Afgerond</b>', this_month: 'Deze maand: <b>{n}</b> punten', open_app: 'CalloutCore openen', closing: '⏳ <b>Sluit binnenkort</b>, deze heb je nog niet voorspeld:',
    not_linked: 'Nog niet gekoppeld. Open CalloutCore, log in en tik op 🔔 Telegram.', settings: '⚙️ <b>Wat moet ik je sturen?</b> Tik om te wisselen.',
    hello: '👋 Dit is de CalloutCore-bot. Wil je je uitslagen hier ontvangen? Open CalloutCore, log in met CorePass en tik op <b>🔔 Telegram</b>.',
    linked: '✅ <b>Gekoppeld aan {n}.</b>\nJe krijgt je uitslagen, prijsuitbetalingen en een herinnering voordat vragen sluiten. /settings om te wijzigen, /stop om te ontkoppelen.',
    unlinked: '👋 Ontkoppeld. Geen berichten meer. Je kunt je op CalloutCore altijd opnieuw koppelen.',
    me: '📊 <b>{n}</b>\nDeze maand: <b>{m}</b> punten{pl}\nTotaal: {p} punten · {s} afgerond · 🔥 {d} dagen op rij\n{e}', place: ' · plek {p}', qualify: '🎁 Je bent gekwalificeerd voor de prijs van deze maand.', need: '🎁 Nog {n} afgeronde voorspellingen om je voor de prijs te kwalificeren.',
    ref_paid: '🎁 <b>{a} $DOCKIE voor je uitnodiging!</b> {n} heeft 100 voorspellingen gedaan. Het staat al in je Core-wallet.',
    pref_daily: 'Herinnering in de avond als je vandaag nog niet hebt gespeeld', streak_end: '🔥 <b>Je reeks van {n} dagen eindigt om middernacht.</b> Eén voorspelling vandaag houdt hem in leven.', daily_wait: '🗓 <b>Je dagelijkse missies wachten.</b>',
    missions: 'Alles gehaald: <b>+{b} bonuspunten</b> voor deze maand.',
    open_for_you: '🗳 <b>Open voor jou</b>', open_all: '🗳 <b>Open</b>', all_called: '✨ Je hebt alles voorspeld wat open staat. Mooi.', help: "Commando's: /open, /me, /settings, /stop",
  },
};
const TG_LANGS = ['en', 'de', 'ja', 'zh', 'nl'];
const pickLang = (l) => { const x = String(l || '').slice(0, 2).toLowerCase(); return TG_LANGS.includes(x) ? x : 'en'; };
const tgL = (uid, fallback) => pickLang(tgDb().users[uid]?.lang || fallback);
const tt = (lang, k, v) => { let r = TG[lang]?.[k] ?? TG.en[k]; if (v) r = r.replace(/\{(\w+)\}/g, (_, x) => v[x] ?? ''); return r; };
const tq = (m, lang) => i18n(m.question, lang, 'q');
const tgCodes = new Map(); // one-time link code -> { uid, exp }
const tgDb = () => (db.tg ||= { users: {}, reminded: {} });
const tgUserByChat = (chat) => Object.entries(tgDb().users).find(([, v]) => v.chat === chat)?.[0];
function tgNotify(uid, pref, html, buttons) { const t = tgDb().users[uid]; if (t && t.prefs?.[pref] !== false) tgSend(t.chat, html, buttons); }
const tgResults = new Map(); // uid -> [lines], sent bundled
const tgNewQ = [];
function tgSettled(m) {
  if (!tgEnabled()) return;
  const outL = (L) => m.type === 'yesno' ? tt(L, m.outcome ? 'yes' : 'no') : (m.unit === 'USD' ? '$' : '') + Number(m.outcome).toLocaleString('en') + (m.unit && m.unit !== 'USD' ? ' ' + m.unit : '');
  const out = outL('en');
  for (const uid of Object.keys(db.tips[m.id] || {})) {
    if (!tgDb().users[uid]) continue;
    const p = m.scores?.[uid] ?? 0;
    (tgResults.get(uid) || tgResults.set(uid, []).get(uid)).push((L) => `${p > 0 ? '✅' : p < 0 ? '❌' : '➖'} ${tgEsc(tq(m, L))}\n   → <b>${tgEsc(outL(L))}</b> · ${p > 0 ? '+' : ''}${p} ${tt(L, 'points')}`);
  }
  (tgChannelSettled ||= []).push(`🏁 ${tgEsc(m.question)} → <b>${tgEsc(out)}</b> (${crowd(m).tips} callers)`);
}
let tgChannelSettled = null;
function tgFlush() {
  for (const [uid, lines] of tgResults) {
    const st = statsOf(uid);
    const L = tgL(uid);
    tgNotify(uid, 'results', `${tt(L, 'settled')}\n\n${lines.slice(0, 15).map((f) => f(L)).join('\n\n')}\n\n${tt(L, 'this_month', { n: (st.monthPoints > 0 ? '+' : '') + st.monthPoints })}`, [[{ text: tt(L, 'open_app'), url: APP }]]);
  }
  tgResults.clear();
  if (tgChannelSettled?.length) { tgChannel(tgChannelSettled.slice(0, 20).join('\n'), [[{ text: 'Make your next call', url: APP }]]); tgChannelSettled = null; }
  if (tgNewQ.length) {
    const ms = tgNewQ.splice(0).map((id) => db.markets.find((m) => m.id === id)).filter((m) => m && isOpen(m));
    if (ms.length) tgChannel(`🆕 <b>New on CalloutCore</b>\n\n${ms.slice(0, 12).map((m) => `• <a href="${qLink(m)}">${tgEsc(m.question)}</a>`).join('\n')}`);
  }
}
/** Evening nudge (19–22 h Berlin), once a day, to linked players who have not played today. */
function tgDaily() {
  const hr = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }));
  if (hr < 19 || hr >= 22) return;
  const T = tgDb(); const k = dayKeyB(Date.now()); T.daily ||= {}; let changed = false;
  for (const [uid, t] of Object.entries(T.users)) {
    if (t.prefs?.daily === false || T.daily[uid] === k) continue;
    const st = statsOf(uid, monthKey(new Date().toISOString()));
    if (st.today.actions > 0 || !st.calls) continue;
    T.daily[uid] = k; changed = true;
    const L = pickLang(t.lang); const dq = db.markets.find((m) => isOpen(m) && String(m.series || '').startsWith('d-') && !db.tips[m.id]?.[uid]);
    tgSend(t.chat, `${st.dayStreak >= 1 ? tt(L, 'streak_end', { n: st.dayStreak }) : tt(L, 'daily_wait')}

${st.today.missions.map((x) => `${x.icon} ${missionText(x.id, L)}`).join('\n')}

${tt(L, 'missions', { b: st.today.bonusSize })}`, [[{ text: tt(L, 'open_app'), url: dq ? qLink(dq) : APP }]]);
  }
  if (changed) save();
}
function tgRemind() {
  const T = tgDb(); const now = Date.now();
  for (const [uid, t] of Object.entries(T.users)) {
    if (t.prefs?.remind === false) continue;
    const soon = db.markets.filter((m) => isOpen(m) && Date.parse(m.closesAt) - now < 3 * 3600_000 && !db.tips[m.id]?.[uid] && !T.reminded[uid + '|' + m.id]);
    if (!soon.length) continue;
    for (const m of soon) T.reminded[uid + '|' + m.id] = now;
    const L = pickLang(t.lang);
    tgSend(t.chat, `${tt(L, 'closing')}\n\n${soon.slice(0, 8).map((m) => `• <a href="${qLink(m)}">${tgEsc(tq(m, L))}</a>`).join('\n')}`);
  }
  for (const [k, at] of Object.entries(T.reminded)) if (now - at > 14 * 86400_000) delete T.reminded[k];
  save();
}
function tgSettingsMsg(chat, lc) {
  const uid = tgUserByChat(chat); if (!uid) { const L = pickLang(lc); return tgSend(chat, tt(L, 'not_linked'), [[{ text: tt(L, 'open_app'), url: APP }]]); }
  const p = tgDb().users[uid].prefs || {}, L = tgL(uid, lc);
  tgSend(chat, tt(L, 'settings'), [...Object.keys(PREFS).map((k) => [{ text: (p[k] === false ? '⬜ ' : '✅ ') + tt(L, 'pref_' + k), callback_data: 'p:' + k }]), [{ text: tt(L, 'lang_btn'), callback_data: 'l:next' }]]);
}
async function tgBoot() {
  const ok = await startBot({
    start: async (chat, code, lc) => {
      const c = tgCodes.get(code);
      if (!c || c.exp < Date.now()) { const L = pickLang(lc); return tgSend(chat, tt(L, 'hello'), [[{ text: tt(L, 'open_app'), url: APP }]]); }
      tgCodes.delete(code);
      const T = tgDb();
      for (const [u, v] of Object.entries(T.users)) if (v.chat === chat && u !== c.uid) delete T.users[u]; // one chat, one account
      const lang = pickLang(c.lang || T.users[c.uid]?.lang || lc);
      T.users[c.uid] = { chat, at: new Date().toISOString(), prefs: T.users[c.uid]?.prefs || {}, lang }; save();
      tgSend(chat, tt(lang, 'linked', { n: tgEsc(profileOf(c.uid).name) }));
    },
    stop: async (chat, lc) => { const uid = tgUserByChat(chat); const L = tgL(uid, lc); if (uid) { delete tgDb().users[uid]; save(); } tgSend(chat, tt(L, 'unlinked')); },
    me: async (chat, lc) => {
      const uid = tgUserByChat(chat); if (!uid) return tgSettingsMsg(chat, lc);
      const st = statsOf(uid); const row = leaderboard('month').find((r) => r.id === uid); const L = tgL(uid, lc);
      tgSend(chat, tt(L, 'me', { n: tgEsc(profileOf(uid).name), m: (st.monthPoints > 0 ? '+' : '') + st.monthPoints, pl: row ? tt(L, 'place', { p: row.place }) : '', p: st.points, s: st.settled, d: st.dayStreak, e: st.eligible ? tt(L, 'qualify') : tt(L, 'need', { n: Math.max(0, MIN_SETTLED - st.monthSettled) }) }), [[{ text: tt(L, 'open_app'), url: APP }]]);
    },
    open: async (chat, lc) => {
      const uid = tgUserByChat(chat); const L = tgL(uid, lc);
      const ms = db.markets.filter((m) => isOpen(m) && !(uid && db.tips[m.id]?.[uid])).sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt)).slice(0, 10);
      tgSend(chat, ms.length ? `${tt(L, uid ? 'open_for_you' : 'open_all')}\n\n${ms.map((m) => `• <a href="${qLink(m)}">${tgEsc(tq(m, L))}</a>`).join('\n')}` : tt(L, 'all_called'));
    },
    settings: async (chat, lc) => tgSettingsMsg(chat, lc),
    button: async (chat, data, lc) => {
      const uid = tgUserByChat(chat); const k = String(data || '').slice(2);
      if (uid && String(data).startsWith('l:')) { const t = tgDb().users[uid]; t.lang = TG_LANGS[(TG_LANGS.indexOf(tgL(uid, lc)) + 1) % TG_LANGS.length]; save(); return tgSettingsMsg(chat, lc); }
      if (!uid || !PREFS[k]) return;
      const t = tgDb().users[uid]; t.prefs ||= {}; t.prefs[k] = t.prefs[k] === false; save(); tgSettingsMsg(chat, lc);
    },
    help: async (chat, lc) => tgSend(chat, tt(tgL(tgUserByChat(chat), lc), 'help')),
    blocked: (chat) => { const uid = tgUserByChat(chat); if (uid) { delete tgDb().users[uid]; save(); } },
  });
  if (ok) {
    setInterval(() => { try { tgFlush(); } catch (e) { console.log('[tg] flush', e.message); } }, 10 * 60_000).unref();
    setInterval(() => { try { tgRemind(); } catch (e) { console.log('[tg] remind', e.message); } try { tgDaily(); } catch (e) { console.log('[tg] daily', e.message); } }, 15 * 60_000).unref();
  }
}
setTimeout(() => tgBoot().catch((e) => console.log('[tg]', e.message)), 3000).unref();

/** Share of this month's prize pot: proportional to points squared among qualified callers with positive points (like Metaculus). */
function monthShare(id) {
  const pool = leaderboard('month').filter((r) => r.eligible && r.points > 0 && !noPrize(r.id)); const sum = pool.reduce((a, r) => a + r.points ** 2, 0);
  const me = pool.find((r) => r.id === id); return sum && me ? Math.round((1000 * me.points ** 2) / sum) / 10 : 0;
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

// ---------- data sources: see feeds.js (Ping prices, chain numbers, sampled history) ----------
const xcbPrice = () => live('xcb');
async function tokenListed(address) {
  const r = await fetch(`https://coreblockchain.net/.well-known/tokens/${address}.json`, { signal: AbortSignal.timeout(10000) });
  if (r.status === 200) return 1;
  if (r.status === 404) return 0;
  return null;
}
const dockieHolders = () => live('holders');
const scaleOf = (kind) => (isMcap(kind) ? supply()[feedFor(kind)] : 1);
const roundV = (v) => (v >= 1000 ? Math.round(v) : Math.round(v * 1e6) / 1e6);

/** Live value for a resolver (used for context, the bot and as a fallback). */
async function measure(r) {
  try {
    if (r.kind === 'callers_total') return callersTotal();
    if (r.kind === 'raiders_total') return raidersTotal();
    if (r.kind === 'duel_xcb_ctn') { const x = await live('xcb'), c = await live('ctn'); return x === null || c === null ? null : duelLead(x, c, r) > 0 ? 1 : 0; }
    if (r.kind === 'token_listed') return await tokenListed(r.address);
    if (r.kind === 'cmc_exchange') return await cmcExchange(r.match);
    if (r.kind === 'burn_delta') { const v = await live('burn'); return v === null ? null : v - (r.base || 0); }
    if (r.kind === 'qpon_delta') { const v = await live('qpon'); return v === null ? null : v - (r.base || 0); }
    if (r.kind?.startsWith('yt_')) return null;
    const f = feedFor(r.kind || ''); if (!f) return null;
    const v = await live(f); return v === null ? null : roundV(v * scaleOf(r.kind));
  } catch { return null; }
}
/** Settle value: the median of the hour before the settle time for prices, the live value for counts. */
/** Number of the first block with a timestamp at or after ts (ms); null if the chain is not there yet. */
async function firstBlockAt(ts) {
  const t = Math.floor(ts / 1000); const blk = async (n) => parseInt((await rpc('xcb_getBlockByNumber', ['0x' + n.toString(16), false])).timestamp, 16);
  let hi = parseInt(await rpc('xcb_blockNumber', []), 16); if ((await blk(hi)) < t) return null;
  let lo = Math.max(0, hi - Math.ceil(((await blk(hi)) - t) / 5) - 1000); // blocks take ≥ 5 s, so t lies above lo
  while (lo > 0 && (await blk(lo)) >= t) lo = Math.max(0, lo - 100000);
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((await blk(mid)) >= t) hi = mid; else lo = mid; }
  return hi;
}
const callersTotal = () => new Set(Object.values(db.tips).flatMap((t) => Object.keys(t))).size;
// Core Raiders who have enlisted (signed in with CorePass and linked an X handle), read from the raiders data file
const raidersTotal = () => { try { return Object.keys(JSON.parse(fs.readFileSync(process.env.RAIDERS_DATA || path.join(path.dirname(DATA), 'raiders.json'), 'utf8')).users || {}).length; } catch { return null; } };
const FUN = new Set(['crowd_count', 'callers_total', 'raiders_total', 'digit_xcb', 'block_by', 'block_parity']);
const BOOL_KINDS = new Set(['token_listed', 'cmc_exchange', 'digit_xcb', 'block_parity', 'duel_xcb_ctn']);
// 18.12. (Flo): XCB vs CTN duel. YES if XCB's % change from its start price beats CTN's (both: median of the hour before the settle time).
const duelLead = (x, c, r) => (x / r.bx - 1) - (c / r.bc - 1);
/** Players whose very first call fell between two times (ms). */
function newCallers(from, to) { const first = {}; for (const e of db.log) { const t = Date.parse(e.at); if (!(first[e.who] <= t)) first[e.who] = t; } return Object.values(first).filter((t) => t >= from && t < to).length; }
const funMedian = async (key, at) => { const v = settleValue(key, at); return v !== null ? v : Date.now() - at < 2 * 3600_000 ? live(key) : null; };
async function settleMeasure(m) {
  if (isFun(m.resolver?.kind)) return funMeasure(m, { median: funMedian, tips: Object.keys(db.tips[m.id] || {}).length, newCallers });
  const r = m.resolver || {}; const f = feedFor(r.kind || '');
  if (r.kind === 'crowd_count') return Object.keys(db.tips[m.id] || {}).length;
  if (r.kind === 'duel_xcb_ctn') { const at = Date.parse(m.resolvesAt), x = settleValue('xcb', at), c = settleValue('ctn', at); if (x === null || c === null) { if (Date.now() - at < 2 * 3600_000) { const lx = await live('xcb'), lc = await live('ctn'); return lx === null || lc === null ? null : duelLead(lx, lc, r) > 0 ? 1 : 0; } return null; } return duelLead(x, c, r) > 0 ? 1 : 0; }
  if (r.kind === 'block_by') { const b = await firstBlockAt(Date.parse(m.resolvesAt)).catch(() => null); return b === null ? null : b - 1; }
  if (r.kind === 'block_parity') { const b = await firstBlockAt(Date.parse(m.resolvesAt)).catch(() => null); return b === null ? null : (b % 2 === 0 ? 1 : 0); }
  if (r.kind === 'digit_xcb') {
    let med = settleValue('xcb', Date.parse(m.resolvesAt));
    if (med === null && Date.now() - Date.parse(m.resolvesAt) < 2 * 3600_000) med = await live('xcb');
    return med === null ? null : (Math.round(med * 10000) % 10 === r.digit ? 1 : 0);
  }
  if (r.kind?.startsWith('yt_')) {
    if (!m.video) return null;
    const v = (await ytFeed(r.channel).catch(() => [])).find((x) => x.id === m.video.id);
    return v ? v.views : null;
  }
  if (f === 'xcb' || f === 'ctn' || f === 'dockie') {
    const med = settleValue(f, Date.parse(m.resolvesAt));
    if (med !== null) return roundV(med * scaleOf(r.kind));
    return Date.now() - Date.parse(m.resolvesAt) < 2 * 3600_000 ? measure(r) : null;
  }
  return measure(r);
}

// Templates the community can use to add questions; all resolve automatically.
const fmtUsd = (x) => '$' + Number(x).toLocaleString('en', { maximumFractionDigits: 4 });
const fmtPx = (x) => '$' + Number(x).toLocaleString('en', { maximumFractionDigits: 6 }); // exact threshold in price questions
const fmtN = (x) => Number(x).toLocaleString('en');
const fmtCap = (x) => '$' + (x >= 1e6 ? (x / 1e6).toLocaleString('en', { maximumFractionDigits: 2 }) + 'M' : fmtN(Math.round(x)));
const PING = 'Ping (the exchange where XCB and CTN trade), median of the last hour before the settle time';
const MCAP = (c) => `Market cap = ${c} price on Ping (median of the last hour) × circulating supply (${fmtN(supply()[c.toLowerCase()])} ${c}).`;
export const TEMPLATES = {
  xcb_price_at_least: { type: 'yesno', needs: 'usd', q: (a, d) => `Will 1 XCB cost at least ${fmtUsd(a.n)} on ${d}?`, detail: `XCB price on ${PING}.` },
  xcb_price: { type: 'number', unit: 'USD', q: (a, d) => `What will 1 XCB cost in USD on ${d}?`, detail: `XCB price on ${PING}. Closest guess wins.` },
  xcb_mcap_at_least: { type: 'yesno', needs: 'usd', q: (a, d) => `Will XCB's market cap be at least ${fmtCap(a.n)} on ${d}?`, get detail() { return MCAP('XCB'); } },
  xcb_mcap: { type: 'number', unit: 'USD', q: (a, d) => `What will XCB's market cap be on ${d}?`, get detail() { return MCAP('XCB') + ' Closest guess wins.'; } },
  ctn_price_at_least: { type: 'yesno', needs: 'usd', q: (a, d) => `Will 1 CTN cost at least ${fmtUsd(a.n)} on ${d}?`, detail: `CTN price on ${PING}.` },
  ctn_price: { type: 'number', unit: 'USD', q: (a, d) => `What will 1 CTN cost in USD on ${d}?`, detail: `CTN price on ${PING}. Closest guess wins.` },
  ctn_mcap_at_least: { type: 'yesno', needs: 'usd', q: (a, d) => `Will CTN's market cap be at least ${fmtCap(a.n)} on ${d}?`, get detail() { return MCAP('CTN'); } },
  ctn_mcap: { type: 'number', unit: 'USD', q: (a, d) => `What will CTN's market cap be on ${d}?`, get detail() { return MCAP('CTN') + ' Closest guess wins.'; } },
  burn_at_least: { hidden: !WALL_QUESTIONS, type: 'yesno', needs: 'amount', q: (a, d) => `Will at least ${fmtN(a.n)} dOckie be burned on the dOckie Wall by ${d}?`, detail: 'Total dOckie sent to the burn address, as shown on the wall.' },
  burn_total: { hidden: !WALL_QUESTIONS, type: 'number', unit: 'dOckie', q: (a, d) => `How much dOckie will be burned on the dOckie Wall by ${d}?`, detail: 'Total dOckie sent to the burn address. Closest guess wins.' },
  wall_posts_at_least: { hidden: !WALL_QUESTIONS, type: 'yesno', needs: 'count', q: (a, d) => `Will the dOckie Wall have at least ${fmtN(a.n)} posts by ${d}?`, detail: 'Visible posts on the dOckie Wall at the resolution time.' },
  dockie_holders_at_least: { type: 'yesno', needs: 'count', q: (a, d) => `Will dOckie have at least ${fmtN(a.n)} holders by ${d}?`, detail: 'Addresses holding any dOckie, counted from the token\'s on-chain transfers (burn address excluded).' },
  dockie_holders: { type: 'number', unit: 'holders', q: (a, d) => `How many dOckie holders will there be on ${d}?`, detail: 'Addresses holding any dOckie, counted on chain. Closest call wins.' },
  // dockie_price templates come back once dOckie has a real (non-test) pool
  _dockie_price_at_least: { hidden: true, type: 'yesno', needs: 'ctn', q: (a, d) => `Will 1,000 dOckie cost at least ${fmtN(a.n)} CTN on ${d}?`, detail: 'Price from the dOckie/CTN pool reserves on Core, median of the last hour before the settle time.' },
  _dockie_price: { hidden: true, type: 'number', unit: 'CTN', q: (a, d) => `What will 1,000 dOckie cost in CTN on ${d}?`, detail: 'Price from the dOckie/CTN pool reserves on Core, median of the last hour. Closest call wins.' },
  token_listed: { type: 'yesno', needs: 'address', q: (a, d) => `Will the token ${a.label || a.address.slice(0, 8) + '…'} be in the official Core token registry by ${d}?`, detail: 'Checked against coreblockchain.net/.well-known/tokens.' },
};

// ---------- auto resolve ----------
async function autoResolve() {
  for (const m of db.markets) {
    if (m.status !== 'open' || Date.now() < Date.parse(m.resolvesAt)) continue;
    const r = m.resolver || {};
    if (r.kind === 'manual') continue;
    if (r.kind?.startsWith('yt_') && !m.video) { m.status = 'void'; m.voidReason = 'No new video before the deadline.'; save(); continue; }
    const v = await settleMeasure(m);
    if (v === null) {
      // source down: keep retrying for a day, then cancel instead of settling on bad data
      if (Date.now() - Date.parse(m.resolvesAt) > 24 * 3600_000) { m.status = 'void'; m.voidReason = 'Data source unavailable for 24 h.'; save(); console.log('[callout] voided', m.id); }
      continue;
    }
    m.outcome = m.type === 'yesno' ? (BOOL_KINDS.has(r.kind) || isFun(r.kind) ? !!v : r.gt ? v > r.n : v >= r.n) : v;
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
function addSeries(m) { if (db.markets.some((x) => x.id === m.id)) return; db.markets.push({ status: 'open', createdAt: new Date().toISOString(), ...m }); save(); tgNewQ.push(m.id); }
function endOfYear(minDays) {
  const n = new Date(Date.now() + minDays * 86400_000);
  return new Date(Date.UTC(n.getUTCFullYear(), 11, 31, 19, 0, 0)); // 31 Dec, 20:00 CET
}
async function recurring() {
  const openSeries = (k) => db.markets.some((m) => m.series === k && (k.startsWith('yt-') ? m.status === 'open' && !m.video : isOpen(m)));
  const cap = { XCB: async () => { const v = await live('xcb'); return v === null ? null : v * supply().xcb; }, CTN: async () => { const v = await live('ctn'); return v === null ? null : v * supply().ctn; } };
  // weekly (Sunday 20:00, calls close Thursday)
  const wk = nextSunday(4), wkClose = new Date(wk.getTime() - 3 * 86400_000).toISOString(), wkDay = berlinDay(wk), wkId = wk.toISOString().slice(0, 10);
  for (const [c, key] of [['XCB', 'xcb'], ['CTN', 'ctn']]) {
    const sid = `wk-${key}-up`;
    if (!openSeries(sid)) { const now = await live(key); if (now) addSeries({ id: `${sid}-${wkId}`, series: sid, type: 'yesno', question: `Weekly: will 1 ${c} be above ${fmtPx(now)} (today's price) on ${wkDay}, 20:00?`, detail: `Up or down? ${c} price on ${PING}, vs. the price when this question opened.`, closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: `${key}_price_at_least`, n: now, gt: true } }); }
  }
  if (false) addSeries({ id: 'wk-dockie-' + wkId, series: 'wk-dockie', type: 'number', unit: 'CTN', question: `Weekly: what will 1,000 dOckie cost in CTN on ${wkDay}, 20:00?`, detail: 'Price from the dOckie/CTN pool reserves on Core, median of the last hour before the settle time. Closest call wins.', closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'dockie_price' } });
  // 20.12. (Flo): Derek as a weekly question, Core Minutes now appear up to twice a day. Calls until Tuesday 23:59 CET, videos count Wednesday to Sunday, resolved by hand.
  { const su = nextSunday(5), end = su.getTime() + 239 * 60_000; if (!openSeries('wk-derek')) addSeries({ id: 'wk-derek-' + su.toISOString().slice(0, 10), series: 'wk-derek', cat: 'Video', type: 'yesno', question: `Weekly: will a Core Minute or Core Chronicle mention Derek between Wednesday and ${berlinDay(su)}, 23:59?`, detail: 'Counts every video on the CoDeTech YouTube channel with Core Chronicle(s) or Core Minute in the title, published from Wednesday, 00:00 to Sunday, 23:59 CET. YES if the name Derek is spoken, shown on screen or written in the title or description of at least one of them. NO if none of them mentions Derek or no such video appears. Calls close on Tuesday, 23:59 CET. Resolved by hand by the CalloutCore team.', closesAt: new Date(end - 5 * 86400_000).toISOString(), resolvesAt: new Date(end).toISOString(), resolver: { kind: 'manual' } }); }
  // daily (tomorrow 20:00, calls close 8 h before)
  const dd = new Date(Date.now() + 20 * 3600_000); dd.setUTCHours(19, 0, 0, 0); if (dd.getTime() < Date.now() + 20 * 3600_000) dd.setUTCDate(dd.getUTCDate() + 1);
  if (!openSeries('d-xcb-up')) { const now = await live('xcb'); if (now) addSeries({ id: 'd-xcb-up-' + dd.toISOString().slice(0, 10), series: 'd-xcb-up', type: 'yesno', question: `Daily: will 1 XCB be above ${fmtPx(now)} on ${berlinDay(dd)}, 20:00?`, detail: `Quick daily call: XCB price on ${PING}, vs. the price when this question opened. A new one opens every day.`, closesAt: new Date(dd.getTime() - 8 * 3600_000).toISOString(), resolvesAt: dd.toISOString(), resolver: { kind: 'xcb_price_at_least', n: now, gt: true } }); }
  if (!openSeries('d-ctn-up')) { const now = await live('ctn'); if (now) addSeries({ id: 'd-ctn-up-' + dd.toISOString().slice(0, 10), series: 'd-ctn-up', type: 'yesno', question: `Daily: will 1 CTN be above ${fmtPx(now)} on ${berlinDay(dd)}, 20:00?`, detail: `Quick daily call: CTN price on ${PING}, vs. the price when this question opened. A new one opens every day.`, closesAt: new Date(dd.getTime() - 8 * 3600_000).toISOString(), resolvesAt: dd.toISOString(), resolver: { kind: 'ctn_price_at_least', n: now, gt: true } }); }
  // one fun question a day, plus the Christmas special (fun.js)
  for (const slot of FUN_SLOTS) {
    if (openSeries(slot)) continue;
    const recentQ = db.markets.filter((m) => m.status === 'resolved').slice(-8).map((m) => Object.keys(db.tips[m.id] || {}).length), avg = (a, d) => (a.length ? Math.max(1, Math.round(a.reduce((x, y) => x + y, 0) / a.length)) : d);
    const q = await funQuestion(slot, { settle: dd.getTime(), when: `${berlinDay(dd)}, 20:00`, closeWhen: `${berlinDay(new Date(dd.getTime() - 8 * 3600_000))}, 12:00`, price: (k) => funMedian(k, Date.now()), vol: dailyVol, herd: avg(recentQ, 10), rookies: Math.round(newCallers(Date.now() - 3 * 86400_000, Date.now()) / 3) });
    if (q) addSeries(q);
  }
  // market caps: end of week, end of month, end of year
  const mo = lastDayOfMonth(9), moClose = new Date(mo.getTime() - 7 * 86400_000).toISOString(), moName = berlinDay(mo, { month: 'long', year: 'numeric' }), moId = mo.toISOString().slice(0, 7);
  let yr = endOfYear(10); if (yr.getTime() === mo.getTime()) yr = endOfYear(40); // December: month end = year end, so ask about next year
  const yrClose = new Date(yr.getTime() - 7 * 86400_000).toISOString(), yrId = String(yr.getUTCFullYear());
  for (const [c, key] of [['XCB', 'xcb'], ['CTN', 'ctn']]) {
    const now = await cap[c](); if (!now) continue;
    const today = ` Today: ${fmtCap(now)}.`;
    if (!openSeries(`wk-${key}-mcap`)) addSeries({ id: `wk-${key}-mcap-${wkId}`, series: `wk-${key}-mcap`, type: 'number', unit: 'USD', question: `End of week: what will ${c}'s market cap be on ${wkDay}, 20:00?`, detail: MCAP(c) + today, closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: `${key}_mcap` } });
    if (!openSeries(`mo-${key}-mcap`)) addSeries({ id: `mo-${key}-mcap-${moId}`, series: `mo-${key}-mcap`, type: 'number', unit: 'USD', question: `End of month: what will ${c}'s market cap be at the end of ${moName}?`, detail: MCAP(c) + today, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: `${key}_mcap` } });
    if (!openSeries(`yr-${key}-mcap`)) addSeries({ id: `yr-${key}-mcap-${yrId}`, series: `yr-${key}-mcap`, type: 'number', unit: 'USD', question: `End of year: what will ${c}'s market cap be on 31 December ${yrId}?`, detail: MCAP(c) + today, closesAt: yrClose, resolvesAt: yr.toISOString(), resolver: { kind: `${key}_mcap` } });
  }
  // yes/no with round targets (quick to swipe)
  const ceilTo = (v, st) => Math.ceil((v * 1.0001) / st) * st;
  { const c = await cap.XCB(); if (c && !openSeries('wk-xcb-mcap-yes')) { const n = ceilTo(c, 250000); addSeries({ id: 'wk-xcb-mcap-yes-' + wkId, series: 'wk-xcb-mcap-yes', type: 'yesno', question: `Weekly: will XCB's market cap be at least ${fmtCap(n)} on ${wkDay}, 20:00?`, detail: MCAP('XCB') + ` Today: ${fmtCap(c)}.`, closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'xcb_mcap_at_least', n } }); } }
  { const p = await live('xcb'); if (p && !openSeries('mo-xcb-round')) { const n = Math.round(ceilTo(p, 0.005) * 1000) / 1000; addSeries({ id: 'mo-xcb-round-' + moId, series: 'mo-xcb-round', type: 'yesno', question: `Monthly: will 1 XCB be above ${fmtPx(n)} at the end of ${moName}?`, detail: `XCB price on ${PING}. Today: ${fmtUsd(p)}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'xcb_price_at_least', n, gt: true } }); } }
  { const p = await live('ctn'); if (p && !openSeries('mo-ctn-round')) { const n = Math.round(ceilTo(p, 0.001) * 10000) / 10000; addSeries({ id: 'mo-ctn-round-' + moId, series: 'mo-ctn-round', type: 'yesno', question: `Monthly: will 1 CTN be above ${fmtPx(n)} at the end of ${moName}?`, detail: `CTN price on ${PING}. Today: ${fmtUsd(p)}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'ctn_price_at_least', n, gt: true } }); } }
  { const h = await dockieHolders(); if (h !== null && !openSeries('mo-holders-yes')) { const n = ceilTo(h + 10, 50); addSeries({ id: 'mo-holders-yes-' + moId, series: 'mo-holders-yes', type: 'yesno', question: `Monthly: will dOckie have at least ${fmtN(n)} holders at the end of ${moName}?`, detail: `Addresses holding any dOckie, counted on chain. Today: ${fmtN(h)}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'dockie_holders_at_least', n } }); } }
  if (WALL_QUESTIONS) { const w = await live('wall'); if (w !== null && !openSeries('wk-wall-post')) addSeries({ id: 'wk-wall-post-' + wkId, series: 'wk-wall-post', type: 'yesno', question: `Weekly: will someone post on the dOckie Wall before ${wkDay}, 20:00?`, detail: `Resolves YES if the wall has at least ${w + 1} posts by then (now ${w}). A post burns 1,000 dOckie.`, closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'wall_posts_at_least', n: w + 1 } }); }
  if (WALL_QUESTIONS) { const b = await live('burn'); if (b !== null && !openSeries('mo-burn-yes')) { const n = ceilTo(b + 1000, 1000); addSeries({ id: 'mo-burn-yes-' + moId, series: 'mo-burn-yes', type: 'yesno', question: `Monthly: will the dOckie Wall reach ${fmtN(n)} dOckie burned by the end of ${moName}?`, detail: `Total dOckie sent to the burn address. Now ${fmtN(b)}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'burn_at_least', n } }); } }
  // monthly dOckie
  // QPON coupons issued (minted) on the Load Qpon contract: weekly and monthly
  if (!openSeries('wk-qpon')) { const base = await live('qpon'); if (base !== null) addSeries({ id: 'wk-qpon-' + wkId, series: 'wk-qpon', type: 'number', unit: 'QPON', question: `Weekly: how many QPON coupons will be issued from now until ${wkDay}, 20:00?`, detail: `New QPON minted on the Load Qpon contract (cb7177…0d51e830) until then (total then minus ${fmtN(base)} now). Closest guess wins.`, closesAt: wkClose, resolvesAt: wk.toISOString(), resolver: { kind: 'qpon_delta', base } }); }
  if (!openSeries('mo-qpon')) { const base = await live('qpon'); if (base !== null) addSeries({ id: 'mo-qpon-' + moId, series: 'mo-qpon', type: 'number', unit: 'QPON', question: `Monthly: how many QPON coupons will be issued from now until the end of ${moName}?`, detail: `New QPON minted on the Load Qpon contract (cb7177…0d51e830) until the last day of the month, 20:00 CET (total then minus ${fmtN(base)} now). Closest guess wins.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'qpon_delta', base } }); }
  if (WALL_QUESTIONS && !openSeries('mo-burn')) { const base = await live('burn'); if (base !== null) addSeries({ id: 'mo-burn-' + moId, series: 'mo-burn', type: 'number', unit: 'dOckie', question: `Monthly: how much dOckie will be burned on the dOckie Wall from now until the end of ${moName}?`, detail: `Burned dOckie between ${berlinDay(new Date(), { day: 'numeric', month: 'long' })} and the last day of the month, 20:00 CET (total then minus ${fmtN(base)} now).`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'burn_delta', base } }); }
  if (!openSeries('mo-holders')) { const h = await dockieHolders(); if (h !== null) addSeries({ id: 'mo-holders-' + moId, series: 'mo-holders', type: 'number', unit: 'holders', question: `Monthly: how many dOckie holders will there be at the end of ${moName}?`, detail: `Addresses holding any dOckie, counted on chain on the last day of the month, 20:00 CET. Today: ${fmtN(h)}.`, closesAt: moClose, resolvesAt: mo.toISOString(), resolver: { kind: 'dockie_holders' } }); }
  // YouTube: "views in the first 24 h of the next video", one question per channel and format
  for (const ch of db.ytChannels || []) {
    for (const format of ['short', 'long']) {
      const sid = `yt-${ch.id}-${format}`; if (openSeries(sid)) continue;
      let avg = null;
      try { const feed = (await ytFeed(ch.id)).slice(0, 8); const same = []; for (const v of feed) if ((await isShort(v.id)) === (format === 'short')) same.push(v.views); if (same.length) avg = same.reduce((a, b) => a + b, 0) / same.length; } catch { /* no hint */ }
      const deadline = new Date(Date.now() + 60 * 86400_000).toISOString();
      addSeries({ id: `${sid}-${Date.now().toString(36)}`, series: sid, type: 'number', unit: 'views', question: `How many views will the next ${format === 'short' ? 'Short' : 'video'} on ${ch.name} get in its first 24 hours?`, detail: `Counted 24 h after the next ${format === 'short' ? 'Short' : 'long-form video'} goes live (YouTube feed). Calls close the moment it is published. No new upload within 60 days = cancelled.`, closesAt: deadline, resolvesAt: deadline, resolver: { kind: 'yt_next_views', channel: ch.id, format, avg } });
    }
  }
}

setTimeout(() => recurring().catch((e) => console.log('[callout] recurring', e.message)), 5000).unref();
setInterval(() => recurring().catch((e) => console.log('[callout] recurring', e.message)), 30 * 60_000).unref();
// 18.12. (Flo): daily questions close at 12:00, the 30-min tick left a gap until the next ones opened. Check every minute.
let recurBusy = false;
setInterval(() => {
  if (recurBusy || ['d-xcb-up', 'd-ctn-up', ...FUN_SLOTS.filter((s) => s.startsWith('d-'))].every((k) => db.markets.some((m) => m.series === k && isOpen(m)))) return;
  recurBusy = true; recurring().catch((e) => console.log('[callout] recurring', e.message)).finally(() => { recurBusy = false; });
}, 60_000).unref();

/** Watch channels: when the next video appears, close calls and settle 24 h later. */
async function watchVideos() {
  for (const m of db.markets) {
    const r = m.resolver || {}; if (m.status !== 'open' || (r.kind !== 'yt_next_views' && !r.watch) || m.video) continue;
    const feed = await ytFeed(r.watch?.channel || r.channel).catch(() => []);
    for (const v of feed.filter((x) => x.published > Date.parse(m.createdAt)).sort((a, b) => a.published - b.published)) {
      if (r.watch ? !new RegExp(r.watch.title, 'i').test(v.title) : (await isShort(v.id).catch(() => null)) !== (r.format === 'short')) continue;
      m.video = { id: v.id, title: v.title, published: new Date(v.published).toISOString() };
      m.closesAt = new Date(Math.min(Date.parse(m.closesAt), v.published)).toISOString();
      m.resolvesAt = new Date(v.published + 24 * 3600_000).toISOString(); save();
      console.log('[callout] video found', m.id, v.id); break;
    }
  }
}
setInterval(() => watchVideos().catch((e) => console.log('[callout] yt', e.message)), 10 * 60_000).unref();

/** The dOckie Bot re-estimates every open question every 3 hours (shown after you call). */
async function botRound() {
  for (const m of db.markets) {
    if (!isOpen(m)) continue;
    const c = await botCall(m, measure).catch(() => null); if (!c || c.value === null || c.value === undefined) continue;
    m.bot = m.bot || []; const last = m.bot[m.bot.length - 1];
    if (!last || last[1] !== c.value) m.bot.push([Date.now(), c.value, c.why]); else last[2] = c.why;
  }
  save();
}
// --- Reasons on calls (reasons.js): public only after your own call or when the question is closed ---
const rid = (mid, uid) => crypto.createHash('sha256').update('r|' + mid + '|' + uid).digest('hex').slice(0, 12);
function reasonsOf(m, uid) {
  const all = db.reasons?.[m.id]; if (!all) return [];
  const out = [];
  for (const [who, r] of Object.entries(all)) {
    const mine = who === uid;
    if (r.status !== 'ok' && !mine) continue;
    const t = db.tips[m.id]?.[who]; if (!t) continue;
    const pr = profileOf(who);
    out.push({ rid: rid(m.id, who), name: pr.name, avatar: pr.avatar, img: pr.img, color: pr.color, value: t.value, text: r.text, at: r.at, mine, status: mine ? r.status : undefined, reported: uid ? (r.reports || []).includes(uid) : false });
  }
  return out.sort((a, b) => (b.mine - a.mine) || Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);
}
let modBusy = false;
async function moderatePending() {
  if (modBusy) return; modBusy = true;
  try {
    for (const [mid, map] of Object.entries(db.reasons || {})) for (const [who, r] of Object.entries(map)) {
      if (r.status !== 'pending') continue;
      const m = db.markets.find((x) => x.id === mid);
      const v = await moderate(r.text, m?.question || '');
      if (!v) continue; // API trouble: stays pending, retried next round
      if (db.reasons[mid]?.[who] !== r) continue; // edited meanwhile
      r.status = v.status; r.category = v.category; save();
    }
  } finally { modBusy = false; }
}
setInterval(() => moderatePending().catch((e) => console.log('[callout] reasons', e.message)), 5 * 60_000).unref();
setTimeout(() => moderatePending().catch(() => {}), 15_000).unref();
const reasonEdits = new Map(); // uid -> [timestamps]

setTimeout(() => botRound().catch((e) => console.log('[callout] bot', e.message)), 25_000).unref();
setInterval(() => botRound().catch((e) => console.log('[callout] bot', e.message)), 3 * 3600_000).unref();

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
  const f = feedFor(r.kind || '');
  if (f) { const h = history(f, 30, 400).map((x) => x[1] * scaleOf(r.kind)); if (h.length > 1) ctx.last30d = { min: roundV(Math.min(...h)), max: roundV(Math.max(...h)), first: roundV(h[0]), last: roundV(h[h.length - 1]), changePct: Math.round(((h[h.length - 1] - h[0]) / h[0]) * 1000) / 10 }; }
  if (r.kind?.startsWith('yt_')) { ctx.video = m.video || 'not published yet'; if (r.avg) ctx.recentAverageViews = Math.round(r.avg); }
  if (m.status === 'resolved') ctx.outcome = m.outcome;
  ctx.note = 'Facts only. Help the user reason; the user makes the call on https://callout.coredrop.fun/.';
  return ctx;
}

/** Open questions for the MCP (crowd numbers stay hidden so AI answers do not herd callers). */
export function openQuestions() {
  return db.markets.filter(isOpen).map((m) => ({ id: m.id, question: m.question, type: m.type === 'yesno' ? 'probability 1-99 % yes' : 'number' + (m.unit ? ' (' + m.unit + ')' : ''), detail: m.detail, closes: m.closesAt, settles: m.resolvesAt, callers: crowd(m).tips, link: 'https://callout.coredrop.fun/' }));
}

// ---------- http ----------
// ?lang=de|ja|zh|nl: generated texts (question, detail, bot reason) come back translated, anything else stays as is.
const I18N_KEYS = { question: 'q', detail: 'd', why: 'w', example: 'q', error: 'e' };
function translated(v, lang, depth = 0) {
  if (depth > 8 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => translated(x, lang, depth + 1));
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = typeof x === 'string' && I18N_KEYS[k] ? i18n(x, lang, I18N_KEYS[k]) : translated(x, lang, depth + 1);
  return o;
}
const json = (res, code, body) => { if (res.lang && res.lang !== 'en') body = translated(body, res.lang); res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
// Own profile pictures: 128x128 WebP/PNG/JPEG made in the browser, max 48 KB, checked by the AI, kept next to the data file.
const AV_DIR = path.join(path.dirname(DATA), 'avatars');
const AV_TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };
function imgType(b) {
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (b.length > 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let n = 0; const ch = [];
    req.on('data', (c) => { n += c.length; if (n <= max) ch.push(c); else if (n > 4 * 1024 * 1024) req.destroy(); });
    req.on('end', () => (n > max ? reject(new Error('Picture too large (max 48 KB).')) : resolve(Buffer.concat(ch)))); req.on('error', reject);
  });
}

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
  { const l = url.searchParams.get('lang'); if (LANGS.includes(l)) res.lang = l; }
  try {
    const u = authUser(req);
    if (p === '/callout/api/markets' && req.method === 'GET') {
      const list = db.markets.filter((m) => m.status !== 'void').map((m) => pub(m, u?.id)).sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || (!!b.pin - !!a.pin) || Date.parse(a.closesAt) - Date.parse(b.closesAt));
      json(res, 200, { markets: list, me: u ? u.id : null });
      return true;
    }
    if (p === '/callout/api/leaderboard' && req.method === 'GET') {
      const period = url.searchParams.get('period') === 'month' ? 'month' : 'all';
      const month = monthKey(new Date().toISOString());
      let rows = leaderboard(period, month).map((r) => ({ ...r, league: leagueOf(r.id, month).name }));
      const pot = period === 'month' ? potOf(month) : null;
      // share over the whole month (before any league filter), prize in dOckie only once enough callers qualified
      if (period === 'month') { const pool = rows.filter((r) => r.eligible && r.points > 0 && !noPrize(r.id)); const sum = pool.reduce((a, r) => a + r.points ** 2, 0); rows = rows.map((r) => { const share = sum && r.eligible && r.points > 0 && !noPrize(r.id) ? (r.points ** 2) / sum : 0; return { ...r, share: Math.round(share * 1000) / 10, prize: pot.paid ? Math.floor(pot.amount * share) : 0 }; }); }
      const lg = url.searchParams.get('league');
      if (lg && LEAGUES.includes(lg)) rows = rows.filter((r) => r.league === lg).map((r, i) => ({ ...r, place: i + 1 }));
      const lt = leagueTable(month);
      const botRes = db.markets.filter((m) => m.status === 'resolved' && typeof m.botScore === 'number' && (period !== 'month' || monthKey(m.resolvesAt) === month));
      const botRight = botRes.filter((m) => { const v = m.bot[m.bot.length - 1][1]; return m.type === 'yesno' ? (v > 50) === !!m.outcome : m.botScore >= 50; }).length;
      const bot = { name: 'dOckie Bot', points: botRes.reduce((a, m) => a + m.botScore, 0), settled: botRes.length, accuracy: botRes.length ? Math.round((100 * botRight) / botRes.length) : null };
      json(res, 200, { period, month, pot, bot, leagues: { active: lt.size >= LEAGUE_MIN, needed: Math.max(0, LEAGUE_MIN - lt.size), promote: 'Top 20 % move up, bottom 50 % of Gold and Silver move down next month' }, leaderboard: rows.slice(0, 100) }); return true;
    }
    if (p === '/callout/api/pulse' && req.method === 'GET') {
      const open = db.markets.filter(isOpen);
      const callers = new Set(db.log.map((e) => e.who)).size;
      const next = db.markets.filter((m) => m.status === 'open' && Date.parse(m.resolvesAt) > Date.now()).sort((a, b) => Date.parse(a.resolvesAt) - Date.parse(b.resolvesAt))[0];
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
    if (p === '/callout/api/series' && req.method === 'GET') {
      const key = url.searchParams.get('key'); const days = Math.min(400, Math.max(1, Number(url.searchParams.get('days')) || 30));
      if (!['xcb', 'ctn', 'dockie', 'holders', 'burn', 'wall', 'qpon'].includes(key)) throw new Error('Unknown series');
      const scale = url.searchParams.get('mcap') === '1' && (key === 'xcb' || key === 'ctn') ? supply()[key] : 1;
      json(res, 200, { key, mcap: scale !== 1, points: history(key, days, 160).map(([t, v]) => [t, roundV(v * scale)]), now: await live(key).then((v) => (v === null ? null : roundV(v * scale))) }); return true;
    }
    if (p === '/callout/api/block' && req.method === 'GET') { json(res, 200, { block: parseInt(await rpc('xcb_blockNumber', []), 16) }); return true; }
    if (p === '/callout/api/config' && req.method === 'GET') { json(res, 200, { kyc: kycMode(), avatars: AVATARS, colors: COLORS, ranks: RANKS }); return true; }
    // support / tip target for the right-click menu: SUPPORT_ADDRESS (team) if set, else the prize wallet (goes into the pot)
    if (p === '/callout/api/ref' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      const b = await readJson(req); json(res, 200, refClaim(u.id, b.code)); return true;
    }
    if (p === '/callout/api/ref/visit' && req.method === 'POST') { // link opened: once per connection and code per day
      const code = String(url.searchParams.get('code') || '').toLowerCase(); const R = refDb();
      if (R.codes[code]) { const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); const k = code + '|' + crypto.createHash('sha256').update('rv:' + ip).digest('hex').slice(0, 16);
        const now = Date.now(); if (!(refSeen.get(k) > now - 86400_000)) { refSeen.set(k, now); (R.visits ||= {})[code] = (R.visits[code] || 0) + 1; save(); } }
      res.writeHead(204, { 'access-control-allow-origin': '*' }); res.end(); return true;
    }
    if (p === '/callout/api/ref/qr' && req.method === 'GET') {
      const code = String(url.searchParams.get('code') || '').toLowerCase(); if (!refDb().codes[code]) { json(res, 404, { error: 'not found' }); return true; }
      const png = await QRCode.toBuffer(APP + '?ref=' + code, { margin: 1, width: 360, color: { dark: '#0a0a0f', light: '#ffffff' } });
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' }); res.end(png); return true;
    }
    if (p === '/callout/api/admin/ref' && req.method === 'POST') {
      const b = await readJson(req); if (!adminOk(b.token)) { json(res, 403, { error: 'Forbidden' }); return true; }
      const e = refDb().by[b.friend];
      if (e && b.v) { if (b.v === 'approve') { e.review = 'approved'; if (['review', 'waiting_verification'].includes(e.status)) e.status = 'counting'; } else if (b.v === 'block') e.status = 'blocked'; else if (b.v === 'resolved' && ['sending', 'failed'].includes(e.status)) { e.status = b.paid ? 'ok' : 'counting'; delete e.hold; } save(); }
      json(res, 200, { ref: Object.entries(refDb().by).map(([fid, x]) => ({ friend: fid, name: profileOf(fid).name, ref: x.ref, refName: profileOf(x.ref).name, ...x })) }); return true;
    }
    if (p === '/callout/api/support' && req.method === 'GET') { const team = process.env.SUPPORT_ADDRESS; json(res, 200, { to: team || process.env.PRIZE_ADDRESS || null, kind: team ? 'team' : 'pot' }); return true; }
    if (p === '/callout/api/me' && req.method === 'GET') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      let cert = null; try { cert = await certified(u.id); } catch { /* shown as unknown */ }
      const st = statsOf(u.id, monthKey(new Date().toISOString()));
      const playable = db.markets.filter(isOpen).sort((a, b) => (db.tips[a.id]?.[u.id] ? 1 : 0) - (db.tips[b.id]?.[u.id] ? 1 : 0)); // not called yet first
      for (const x of st.today.missions) { // text in the player's language + a question to jump to
        x.text = missionText(x.id, res.lang);
        const own = x.id === 'reason' || x.id === 'update2';
        if (x.v < x.n) x.go = playable.find((m) => own ? db.tips[m.id]?.[u.id] && !(x.id === 'reason' && db.reasons?.[m.id]?.[u.id]) : helps(x.id, m, categoryOf))?.id;
      }
      json(res, 200, { id: u.id, ...profileOf(u.id), raw: db.profiles[u.id] || {}, kyc: kycMode(), certified: cert, league: leagueOf(u.id), share: monthShare(u.id), telegram: { enabled: tgEnabled() && !!botName(), linked: !!db.tg?.users?.[u.id] }, ref: refMine(u.id), pot: potOf(monthKey(new Date().toISOString())), ...st }); return true;
    }
    if (p === '/callout/api/profile' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      await requireCertified(u);
      setProfile(u.id, await readJson(req));
      json(res, 200, { ok: true, profile: profileOf(u.id) }); return true;
    }
    if (p === '/callout/api/avatar' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      await requireCertified(u);
      const pr = db.profiles[u.id] ||= {};
      if (url.searchParams.get('remove') === '1') {
        for (const e of Object.keys(AV_TYPES)) fs.rmSync(path.join(AV_DIR, `${u.id}.${e}`), { force: true });
        delete pr.img; delete pr.imgType; save(); json(res, 200, { ok: true, profile: profileOf(u.id) }); return true;
      }
      if (pr.imgAt && Date.now() - pr.imgAt < 30_000) throw new Error('Please wait a moment before uploading again.');
      const buf = await readBody(req, 48 * 1024);
      const t = imgType(buf); if (!t) throw new Error('Please use a JPG, PNG or WebP picture.');
      pr.imgAt = Date.now();
      const v = await moderateImage(buf, AV_TYPES[t]);
      if (!v) throw new Error('The picture check is busy. Please try again in a minute.');
      if (v.status !== 'ok') { console.log('[callout] avatar rejected', u.id.slice(0, 8), v.category); throw new Error('This picture can\'t be used. Please choose another one.'); }
      fs.mkdirSync(AV_DIR, { recursive: true });
      for (const e of Object.keys(AV_TYPES)) fs.rmSync(path.join(AV_DIR, `${u.id}.${e}`), { force: true });
      fs.writeFileSync(path.join(AV_DIR, `${u.id}.${t}`), buf);
      pr.img = Date.now().toString(36); pr.imgType = t; save();
      json(res, 200, { ok: true, profile: profileOf(u.id) }); return true;
    }
    if (p.startsWith('/callout/av/') && req.method === 'GET') {
      const id = p.slice('/callout/av/'.length); const pr = db.profiles[id];
      if (!/^[a-z0-9]{10,80}$/i.test(id) || !pr?.img || !pr.imgType) { res.writeHead(404, { 'access-control-allow-origin': '*' }); res.end(); return true; }
      let b; try { b = fs.readFileSync(path.join(AV_DIR, `${id}.${pr.imgType}`)); } catch { res.writeHead(404); res.end(); return true; }
      res.writeHead(200, { 'content-type': AV_TYPES[pr.imgType], 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' });
      res.end(b); return true;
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
      const sweep = checkDaily(u.id);
      json(res, 200, { ok: true, market: pub(m, u.id), receipt: rec.hash, sweep });
      return true;
    }
    if (p === '/callout/api/telegram' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      const b = await readJson(req);
      if (!tgEnabled() || !botName()) { json(res, 200, { enabled: false }); return true; }
      if (b.action === 'unlink') { delete tgDb().users[u.id]; save(); json(res, 200, { enabled: true, linked: false }); return true; }
      for (const [k, v] of tgCodes) if (v.uid === u.id || v.exp < Date.now()) tgCodes.delete(k);
      const code = crypto.randomBytes(12).toString('base64url'); tgCodes.set(code, { uid: u.id, exp: Date.now() + 15 * 60_000, lang: res.lang || 'en' }); if (tgDb().users[u.id]) { tgDb().users[u.id].lang = res.lang || 'en'; save(); }
      json(res, 200, { enabled: true, linked: !!tgDb().users[u.id], url: `https://t.me/${botName()}?start=${code}` }); return true;
    }
    if (p === '/callout/api/payouts' && req.method === 'GET') { json(res, 200, { payouts: payoutsPub(), auto: payoutEnabled() }); return true; }
    if (p === '/callout/api/admin/payout' && req.method === 'POST') {
      const b = await readJson(req);
      if (!adminOk(b.token)) { json(res, 403, { error: 'Forbidden' }); return true; }
      const rec = b.month ? db.payouts?.[b.month] : null;
      if (b.action === 'resume' && rec?.status === 'blocked') {
        // only items that never left: failed ones go back to pending, sent-but-unconfirmed ones are checked again
        for (const it of rec.items) if (it.status === 'failed' || (it.status === 'sending' && b.notSent === true)) { it.status = 'pending'; delete it.tx; delete it.error; }
        rec.status = 'paying'; delete rec.note; save(); payoutRound().catch(() => {});
      }
      if (b.action === 'markOk' && rec) { const it = rec.items.find((x) => x.id === b.id && (x.status === 'sent' || x.status === 'sending')); if (it) { it.status = 'ok'; it.note = 'confirmed by admin'; save(); } }
      const st = payoutReady() ? await balances().catch(() => null) : null;
      json(res, 200, { ready: payoutReady(), enabled: payoutEnabled(), wallet: st ? { dockie: String(st.dockie / 10n ** 18n), xcb: Number(st.xcb) / 1e18 } : null, current: potOf(monthKey(new Date().toISOString())), payouts: db.payouts || {} }); return true;
    }
    if (p === '/callout/api/reason' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      const b = await readJson(req);
      const m = db.markets.find((x) => x.id === b.market);
      if (!m) throw new Error('Unknown question');
      if (!isOpen(m)) throw new Error('This question is closed.');
      if (!db.tips[m.id]?.[u.id]) throw new Error('Make your call first.');
      await requireCertified(u);
      const now = Date.now(); const ts = (reasonEdits.get(u.id) || []).filter((t) => now - t < 86400_000);
      if (ts.length >= 30) throw new Error('Enough reasons for today.');
      if (ts.length && now - ts[ts.length - 1] < 20_000) throw new Error('One moment, please.');
      const r = reasonRules(b.text);
      if (!r.ok) throw new Error(r.error);
      const map = (db.reasons ||= {})[m.id] ||= {};
      if (!r.text) delete map[u.id];
      else {
        if (map[u.id]?.text === r.text) { json(res, 200, { ok: true, market: pub(m, u.id) }); return true; }
        map[u.id] = { text: r.text, at: new Date().toISOString(), status: aiEnabled() ? 'pending' : 'ok', reports: [] };
      }
      ts.push(now); reasonEdits.set(u.id, ts);
      save();
      if (r.text && aiEnabled()) { await Promise.race([moderatePending(), new Promise((ok) => setTimeout(ok, 6000))]).catch(() => {}); }
      const sweep = r.text ? checkDaily(u.id) : false;
      json(res, 200, { ok: true, market: pub(m, u.id), sweep });
      return true;
    }
    if (p === '/callout/api/reason/report' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      const b = await readJson(req);
      const m = db.markets.find((x) => x.id === b.market);
      if (!m || !db.tips[m.id]?.[u.id]) throw new Error('Make your call first.');
      const hit = Object.entries(db.reasons?.[m.id] || {}).find(([who]) => rid(m.id, who) === b.rid);
      if (!hit || hit[0] === u.id) throw new Error('Unknown reason');
      const r = hit[1]; r.reports ||= [];
      if (!r.reports.includes(u.id)) r.reports.push(u.id);
      if (r.reports.length >= REPORTS_TO_HIDE && r.status === 'ok') { r.status = 'hidden'; r.category = 'reported'; }
      save();
      json(res, 200, { ok: true }); return true;
    }
    if (p === '/callout/api/admin/reason' && req.method === 'POST') {
      const b = await readJson(req);
      if (!adminOk(b.token)) { json(res, 403, { error: 'Forbidden' }); return true; }
      if (b.list) { json(res, 200, { reasons: Object.entries(db.reasons || {}).flatMap(([mid, map]) => Object.entries(map).map(([who, r]) => ({ market: mid, rid: rid(mid, who), name: profileOf(who).name, ...r, reports: (r.reports || []).length }))) }); return true; }
      const hit = Object.entries(db.reasons?.[b.market] || {}).find(([who]) => rid(b.market, who) === b.rid);
      if (!hit || !['ok', 'hidden'].includes(b.status)) throw new Error('Unknown reason or status');
      hit[1].status = b.status; hit[1].category = 'admin'; if (b.status === 'ok') hit[1].reports = [];
      save(); json(res, 200, { ok: true }); return true;
    }
    if (p === '/callout/api/templates' && req.method === 'GET') {
      json(res, 200, { templates: Object.entries(TEMPLATES).filter(([, t]) => !t.hidden).map(([k, t]) => ({ kind: k, type: t.type, needs: t.needs || null, example: t.q({ n: 1, address: 'cb…', label: 'TOKEN' }, 'DATE') })) });
      return true;
    }
    if (p === '/callout/api/create' && req.method === 'POST') {
      if (!u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
      await requireCertified(u);
      const b = await readJson(req);
      const t = TEMPLATES[b.kind];
      if (!t || t.hidden) throw new Error('Unknown template');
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
        let resolver = { kind: 'manual' };
        if (b.watch?.channel && b.watch?.title) { new RegExp(b.watch.title, 'i'); resolver = { kind: 'manual', watch: { channel: String(b.watch.channel), title: String(b.watch.title) } }; } // closes when a matching video appears
        if (b.kind === 'raiders_total') resolver = { kind: 'raiders_total' };
        if (b.kind === 'duel_xcb_ctn') { const bx = await live('xcb'), bc = await live('ctn'); if (!bx || !bc) throw new Error('no live prices'); resolver = { kind: 'duel_xcb_ctn', bx, bc }; }
        const m = { id, type: b.type, unit: b.unit, question: String(b.question).slice(0, 200), detail: String(b.detail || '').replace(/\{bx\}/g, '$' + resolver.bx).replace(/\{bc\}/g, '$' + resolver.bc).slice(0, 500), closesAt: b.closesAt, resolvesAt: b.resolvesAt, resolver, ...(b.cat ? { cat: String(b.cat).slice(0, 20) } : {}), ...(b.cta?.url && /^https:\/\/([a-z0-9-]+\.)*coredrop\.fun(\/|$)/i.test(b.cta.url) ? { cta: { label: String(b.cta.label || 'Open').slice(0, 40), url: String(b.cta.url).slice(0, 200) } } : {}), status: 'open', createdAt: new Date().toISOString() };
        db.markets.push(m); save(); json(res, 200, { ok: true, market: pub(m) }); return true;
      }
      if (p === '/callout/api/admin/resolve') {
        const m = db.markets.find((x) => x.id === b.market);
        if (!m) throw new Error('Unknown question');
        m.outcome = m.type === 'yesno' ? !!b.outcome : Number(b.outcome);
        m.status = 'resolved'; m.resolvedAt = new Date().toISOString(); m.scores = null; settle(m); save();
        json(res, 200, { ok: true, market: pub(m) }); return true;
      }
      if (p === '/callout/api/admin/yt-channel') {
        const id = await ytChannelId(String(b.channel || '')); if (!id) throw new Error('Channel not found');
        db.ytChannels = (db.ytChannels || []).filter((c) => c.id !== id).concat(b.remove ? [] : [{ id, name: String(b.name || b.channel).slice(0, 40) }]); save();
        recurring().catch(() => {}); json(res, 200, { ok: true, channels: db.ytChannels }); return true;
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
  certified: (id) => certified(id), tgNotify: (uid, pref, html, buttons) => tgNotify(uid, pref, html, buttons), tgLang: (uid) => tgL(uid),
};
