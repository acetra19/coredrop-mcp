// Live data for CalloutCore: prices from Ping (the exchange where XCB and CTN actually trade; CoinGecko's XCB price
// has been frozen since Feb 2026), dOckie numbers straight from the chain, and a sampled history of all of them.
// Questions settle on the MEDIAN of the samples in the last hour, so one swap or one odd trade cannot decide them.
import { isFun, funBot } from './fun.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rpc, callContract, eventTopic, TOPIC_TRANSFER } from './core.js';
import { totalBurned, wallPostCount } from './wall.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.FEEDS_DATA || path.join(HERE, '..', 'data', 'feeds.json');
const UA = { 'user-agent': 'coredrop-oracle' };
export const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
export const CTN = 'cb19c7acc4c292d2943ba23c2eaa5d9c5a6652a8710c';
const DOCKIE_POOL = 'cb42ba3c5692ab15c683df5dbf5fb99638b94017ac84'; // dOckie/CTN
const BURN = 'cb79000000000000000000000000000000000000dead';
export const KEYS = ['xcb', 'ctn', 'dockie', 'holders', 'burn', 'wall', 'qpon'];

let st = { s: Object.fromEntries(KEYS.map((k) => [k, []])), supply: { xcb: 77321290, ctn: 221278000, at: 0 }, boot: {} };
try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); st = { ...st, ...j, s: { ...st.s, ...j.s } }; } catch { /* fresh */ }
if (!st.ctnCarry) st.ctnCarry = { mid: 0.00655, last: 0.007 };
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(st)); fs.renameSync(FILE + '.tmp', FILE); };

// ---------- sources ----------
let pingCache = { at: 0, map: null };
async function ping() {
  if (Date.now() - pingCache.at < 60_000 && pingCache.map) return pingCache.map;
  const r = await fetch('https://api.ping.exchange/marketdata/api/v1/summary', { signal: AbortSignal.timeout(10000), headers: UA });
  const map = {};
  for (const m of await r.json()) {
    const bid = +m.highestBid, ask = +m.lowestAsk, last = +m.lastPrice;
    map[m.symbol] = { mid: bid > 0 && ask > 0 ? (bid + ask) / 2 : last, last, bid, ask, change: +m.changePercent };
  }
  pingCache = { at: Date.now(), map };
  return map;
}
const round = (v, d = 6) => Math.round(v * 10 ** d) / 10 ** d;
async function xcbUsd() { const p = (await ping()).xcb_usdc; return p && p.mid > 0 ? round(p.mid) : null; }
// Ping drops a pair from /summary when it had no trade for 24 h (CTN on 25.12.2026). Then the last trade price comes
// from /trends. No new trade = no price move: we keep the last measured mid as long as the last trade price is unchanged.
let trendCache = { at: 0, j: null };
async function trendsCtn() {
  if (Date.now() - trendCache.at < 5 * 60_000 && trendCache.j) return trendCache.j;
  const j = await (await fetch('https://api.ping.exchange/marketdata/trends/all/ctn', { signal: AbortSignal.timeout(10000), headers: UA })).json();
  trendCache = { at: Date.now(), j }; return j;
}
const ctnFromTrade = (last) => { const c = st.ctnCarry; return c && Math.abs(c.last - last) < 1e-12 ? c.mid : round(last); };
async function ctnUsd() {
  const p = (await ping()).ctn_usdc;
  if (p && p.mid > 0) { st.ctnCarry = { mid: round(p.mid), last: p.last }; return round(p.mid); }
  const t = (await trendsCtn()).ctn_usdc?.trends || {}; const ks = Object.keys(t).sort(); const last = ks.length ? +t[ks.at(-1)] : 0;
  return last > 0 ? ctnFromTrade(last) : null;
}
/** Fill a gap in the CTN samples from the 15-minute trend points (same rule as ctnUsd). */
async function fillCtnGap() {
  const a = st.s.ctn; const lastT = a.length ? a[a.length - 1][0] : 0; if (Date.now() - lastT < 25 * 60_000) return;
  try {
    const t = (await trendsCtn()).ctn_usdc?.trends || {};
    const pts = Object.entries(t).map(([k, v]) => [Date.parse(k), +v]).filter(([ts, v]) => ts > lastT && v > 0).sort((x, y) => x[0] - y[0]);
    for (const [ts, v] of pts) push('ctn', ts, ctnFromTrade(v));
    if (pts.length) console.log(`[feeds] ctn gap filled with ${pts.length} trend points`);
  } catch (e) { console.log('[feeds] ctn gap', e.message); }
}
/** Price of 1,000 dOckie in CTN from the pool reserves. */
async function dockieCtn() {
  const [{ values: r }, { values: t0 }] = await Promise.all([callContract(DOCKIE_POOL, 'getReserves()', [], ['uint112', 'uint112', 'uint32']), callContract(DOCKIE_POOL, 'token0()', [], ['address'])]);
  const [rd, rc] = t0[0] === DOCKIE ? [r[0], r[1]] : [r[1], r[0]];
  return round((Number(BigInt(rc) * 10n ** 10n / BigInt(rd)) / 1e10) * 1000, 4);
}
let transferCache = { at: 0, logs: null };
async function dockieTransfers() {
  if (Date.now() - transferCache.at < 5 * 60_000 && transferCache.logs) return transferCache.logs;
  const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: DOCKIE, topics: [TOPIC_TRANSFER] }]);
  transferCache = { at: Date.now(), logs };
  return logs;
}
function holdersAfter(logs, maxBlock = Infinity) {
  const bal = new Map();
  for (const l of logs) {
    if (parseInt(l.blockNumber, 16) > maxBlock) break;
    const v = BigInt(String(l.data).slice(0, 66)); const f = l.topics[1].slice(-44), t = l.topics[2].slice(-44);
    bal.set(f, (bal.get(f) || 0n) - v); bal.set(t, (bal.get(t) || 0n) + v);
  }
  bal.delete('0'.repeat(44)); bal.delete(BURN);
  return [...bal.values()].filter((v) => v > 0n).length;
}
// QPON (Load Qpon, CBC721 coupon NFT on Core): "issued" = mints (Transfer from the zero address). Redeemed coupons are burned, so totalSupply would fall; mints only grow.
export const QPON = 'cb717738e37de5d4cd9ff405d9b77a5f18cf0d51e830';
let qponCache = { at: 0, logs: null }; const blockTs = new Map();
async function qponMints() {
  if (Date.now() - qponCache.at < 5 * 60_000 && qponCache.logs) return qponCache.logs;
  const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: QPON, topics: [TOPIC_TRANSFER] }]);
  const mints = logs.filter((l) => /^0x0+$/.test(l.topics[1]));
  qponCache = { at: Date.now(), logs: mints }; return mints;
}
/** Mints per day over the last 14 days (or since the contract started, if younger). */
export async function qponRate() {
  const ms = await qponMints(); if (!ms.length) return 0;
  for (const l of ms) if (!blockTs.has(l.blockNumber)) { const b = await rpc('xcb_getBlockByNumber', [l.blockNumber, false]); blockTs.set(l.blockNumber, parseInt(b.timestamp, 16) * 1000); }
  const now = Date.now(), from = now - 14 * 86400_000; const first = Math.min(...ms.map((l) => blockTs.get(l.blockNumber)));
  const n = ms.filter((l) => blockTs.get(l.blockNumber) >= from).length;
  return n / Math.max(1, (now - Math.max(from, first)) / 86400_000);
}
async function dockieHolders() { return holdersAfter(await dockieTransfers()); }
/** Circulating supply (CoinGecko, refreshed daily; it barely moves). Market cap = Ping price x this. */
async function refreshSupply() {
  if (Date.now() - st.supply.at < 86400_000) return;
  try {
    const j = await (await fetch('https://api.coingecko.com/api/v3/simple/price?ids=core-blockchain,core-token-2&vs_currencies=usd&include_market_cap=true', { signal: AbortSignal.timeout(10000), headers: UA })).json();
    const sup = (id) => { const x = j[id]; return x && x.usd > 0 && x.usd_market_cap > 0 ? Math.round(x.usd_market_cap / x.usd) : null; };
    const a = sup('core-blockchain'), b = sup('core-token-2');
    if (a) st.supply.xcb = a; if (b) st.supply.ctn = b; st.supply.at = Date.now(); save();
  } catch { /* keep last */ }
}
export const supply = () => ({ xcb: st.supply.xcb, ctn: st.supply.ctn });

const LIVE = {
  xcb: xcbUsd, ctn: ctnUsd, dockie: dockieCtn, holders: dockieHolders,
  burn: async () => Math.round(Number(await totalBurned())), wall: async () => wallPostCount(),
  qpon: async () => (await qponMints()).length,
};
/** Current value of a feed (null if the source is down). */
export async function live(key) { try { const v = await LIVE[key](); return Number.isFinite(v) ? v : null; } catch { return null; } }

// ---------- sampling + history ----------
function push(key, t, v) {
  const a = st.s[key]; if (v === null || !Number.isFinite(v)) return;
  if (a.length && t <= a[a.length - 1][0]) return;
  a.push([t, v]);
  // keep 10-minute samples for 3 days, hourly after that, for up to 400 days
  const cut = Date.now() - 3 * 86400_000; let lastHour = -1; const out = [];
  for (const x of a) {
    if (x[0] < Date.now() - 400 * 86400_000) continue;
    if (x[0] >= cut) { out.push(x); continue; }
    const h = Math.floor(x[0] / 3600_000); if (h !== lastHour) { out.push(x); lastHour = h; }
  }
  st.s[key] = out;
}
let tick = 0;
async function sample() {
  const t = Date.now();
  const hourly = tick++ % 6 === 0;
  await fillCtnGap();
  for (const k of ['xcb', 'ctn', 'dockie', ...(hourly ? ['holders', 'burn', 'wall', 'qpon'] : [])]) push(k, t, await live(k));
  await refreshSupply();
  save();
}

/** One-time backfill so charts and the bot have history from day one. */
async function bootstrap() {
  for (const [k, sym] of [['xcb', 'xcb_usdc'], ['ctn', 'ctn_usdc']]) {
    if (st.boot[k]) continue;
    try {
      const j = await (await fetch(`https://api.ping.exchange/marketdata/api/v1/history/${sym}?limit=500`, { signal: AbortSignal.timeout(15000), headers: UA })).json();
      const pts = (j.items || []).map((x) => [Date.parse(x.timestamp), +x.price]).filter((x) => Number.isFinite(x[0]) && x[1] > 0).sort((a, b) => a[0] - b[0]);
      const keep = new Map(); for (const p of pts) keep.set(Math.floor(p[0] / 3600_000), p); // one per hour
      st.s[k] = [...keep.values()].concat(st.s[k]).sort((a, b) => a[0] - b[0]);
      st.boot[k] = true;
    } catch (e) { console.log('[feeds] boot', k, e.message); }
  }
  // dOckie: pool history from Sync events, holders from transfers; block times interpolated from two blocks
  try {
    const head = parseInt(await rpc('xcb_blockNumber', []), 16);
    const bh = await rpc('xcb_getBlockByNumber', ['0x' + head.toString(16), false]);
    const old = head - 500000; const bo = await rpc('xcb_getBlockByNumber', ['0x' + old.toString(16), false]);
    const t1 = parseInt(bh.timestamp, 16) * 1000, t0 = parseInt(bo.timestamp, 16) * 1000;
    const timeOf = (b) => t1 - ((head - b) * (t1 - t0)) / (head - old);
    if (!st.boot.dockie) {
      const syncs = await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: DOCKIE_POOL, topics: [eventTopic('Sync(uint112,uint112)')] }]);
      const { values: t0a } = await callContract(DOCKIE_POOL, 'token0()', [], ['address']);
      const pts = syncs.map((l) => { const d = String(l.data).slice(2); const r0 = BigInt('0x' + d.slice(0, 64)), r1 = BigInt('0x' + d.slice(64, 128)); const [rd, rc] = t0a[0] === DOCKIE ? [r0, r1] : [r1, r0];
        return [Math.round(timeOf(parseInt(l.blockNumber, 16))), rd > 0n ? round((Number(rc * 10n ** 10n / rd) / 1e10) * 1000, 4) : null]; }).filter((x) => x[1]);
      st.s.dockie = pts.concat(st.s.dockie).sort((a, b) => a[0] - b[0]); st.boot.dockie = true;
    }
    if (!st.boot.holders) {
      const logs = await dockieTransfers();
      const first = parseInt(logs[0].blockNumber, 16);
      const pts = []; for (let i = 0; i <= 60; i++) { const b = Math.round(first + ((head - first) * i) / 60); pts.push([Math.round(timeOf(b)), holdersAfter(logs, b)]); }
      st.s.holders = pts.concat(st.s.holders).sort((a, b) => a[0] - b[0]); st.boot.holders = true;
    }
    save();
  } catch (e) { console.log('[feeds] boot chain', e.message); }
}

/** Settle value: median of the samples in the hour before `at` (at least 2), else null. */
export function settleValue(key, at) {
  const a = st.s[key] || []; const v = a.filter((x) => x[0] >= at - 3600_000 && x[0] <= at + 60_000).map((x) => x[1]).sort((p, q) => p - q);
  if (v.length < 2) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : round((v[v.length / 2 - 1] + v[v.length / 2]) / 2, 6);
}
/** Latest sampled value (sync, for cards). */
export function latest(key) { const a = st.s[key] || []; return a.length ? a[a.length - 1][1] : null; }
/** History for charts, thinned to at most `max` points. */
export function history(key, days = 30, max = 120) {
  const a = (st.s[key] || []).filter((x) => x[0] >= Date.now() - days * 86400_000);
  if (a.length <= max) return a;
  const step = a.length / max; return Array.from({ length: max }, (_, i) => a[Math.floor(i * step)]).concat([a[a.length - 1]]);
}

// ---------- the dOckie Bot: a transparent model, not a crystal ball ----------
const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const Phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
/** Daily volatility (std of daily log returns) over the last 30 days, clamped to a sane range. */
export function dailyVol(key) {
  const a = st.s[key] || []; const byDay = new Map();
  for (const [t, v] of a) if (t >= Date.now() - 30 * 86400_000 && v > 0) byDay.set(Math.floor(t / 86400_000), v);
  const v = [...byDay.values()]; const r = []; for (let i = 1; i < v.length; i++) r.push(Math.log(v[i] / v[i - 1]));
  if (r.length < 3) return 0.06;
  const mu = r.reduce((s, x) => s + x, 0) / r.length; const sd = Math.sqrt(r.reduce((s, x) => s + (x - mu) ** 2, 0) / (r.length - 1));
  return Math.min(0.25, Math.max(0.015, sd));
}
/** Trend per day over the last 14 days (least squares), for counts like holders and burns. */
function trend(key, days = 14) {
  const a = (st.s[key] || []).filter((x) => x[0] >= Date.now() - days * 86400_000);
  if (a.length < 3) return 0;
  const xs = a.map((x) => x[0] / 86400_000), ys = a.map((x) => x[1]);
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, x) => s + x, 0) / ys.length;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0), den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return den ? num / den : 0;
}
const clampP = (p) => Math.max(3, Math.min(97, Math.round(p)));
const fmt = (v, unit) => unit === 'USD' ? '$' + Number(v).toLocaleString('en', { maximumFractionDigits: v >= 1000 ? 0 : 4 }) : Number(v).toLocaleString('en', { maximumFractionDigits: 4 }) + (unit ? ' ' + unit : '');
const feedOf = (kind) => kind.startsWith('xcb') ? 'xcb' : kind.startsWith('ctn') ? 'ctn' : kind.startsWith('dockie_price') ? 'dockie' : kind.startsWith('dockie_holders') ? 'holders' : kind.startsWith('burn') ? 'burn' : kind.startsWith('qpon') ? 'qpon' : kind.startsWith('wall') ? 'wall' : null;
export const feedFor = feedOf;
export const isMcap = (kind) => kind.includes('_mcap');

/** The bot's call for a question: { value, why } (value = % yes, or a number). */
export async function botCall(m, measureNow) {
  const r = m.resolver || {}; const k = r.kind || '';
  if (isFun(k)) return funBot(m);
  const days = Math.max(0.05, (Date.parse(m.resolvesAt) - Date.now()) / 86400_000);
  const key = feedOf(k);
  if (k === 'token_listed') { const now = await measureNow(r); return now === 1 ? { value: 95, why: 'It is already in the registry.' } : { value: 15, why: 'Not listed yet; registry additions are rare, so the bot starts low.' }; }
  if (k === 'crowd_count') return { value: r.guess || 10, why: 'A guess for launch week: a handful of early callers.' };
  if (k === 'callers_total') { const now = await measureNow(r); return now === null ? null : { value: Math.round(now + 2 * days), why: `Now ${now} callers; the bot expects about 2 new ones a day.` }; }
  if (k === 'digit_xcb') return { value: 10, why: 'One digit out of ten: 10 %.' };
  if (k === 'duel_xcb_ctn') {
    const x = await live('xcb'), c = await live('ctn'); if (x === null || c === null) return null;
    const lead = (x / r.bx - 1) - (c / r.bc - 1), sd = Math.sqrt(dailyVol('xcb') ** 2 + dailyVol('ctn') ** 2) * Math.sqrt(days);
    const pct = (v) => (v >= 0 ? '+' : '') + (Math.round(v * 1000) / 10).toFixed(1) + ' %';
    return { value: clampP(100 * Phi(lead / sd)), why: `So far XCB ${pct(x / r.bx - 1)}, CTN ${pct(c / r.bc - 1)}.` };
  }
  if (k === 'block_parity') return { value: 50, why: 'Pure coin flip.' };
  if (k === 'block_by') {
    const head = parseInt(await rpc('xcb_blockNumber', []), 16); const b1 = await rpc('xcb_getBlockByNumber', ['0x' + head.toString(16), false]); const b0 = await rpc('xcb_getBlockByNumber', ['0x' + (head - 20000).toString(16), false]);
    const sec = (parseInt(b1.timestamp, 16) - parseInt(b0.timestamp, 16)) / 20000; const left = (Date.parse(m.resolvesAt) / 1000 - parseInt(b1.timestamp, 16)) / sec;
    const exp = head + left; const sd = Math.max(200, left * 0.01);
    return { value: clampP(100 * (1 - Phi((r.n - exp) / sd))), why: `Now block ${head.toLocaleString('en')}, ${sec.toFixed(2)} s per block → about ${Math.round(exp).toLocaleString('en')} at New Year.` };
  }
  if (k === 'cmc_exchange') { const now = await measureNow(r); return now === 1 ? { value: 95, why: 'It is already on CoinMarketCap.' } : now === 0 ? { value: 25, why: 'Not on CoinMarketCap yet, and the deadline is close.' } : null; }
  if (k.startsWith('yt_')) return { value: r.avg ? Math.round(r.avg) : null, why: r.avg ? `Average of the channel's recent ${r.format === 'short' ? 'shorts' : 'videos'}.` : 'No history for this channel yet.' };
  if (!key) return null;
  const cur = await live(key); if (cur === null) return null;
  const scale = isMcap(k) ? supply()[key] : 1; const curV = cur * scale;
  if (key === 'xcb' || key === 'ctn' || key === 'dockie') {
    const sd = dailyVol(key) * Math.sqrt(days);
    if (m.type === 'yesno') {
      const z = Math.log(r.n / curV) / sd; const p = clampP(100 * (1 - Phi(z)));
      const need = Math.round(((r.n - curV) / curV) * 1000) / 10;
      return { value: p, why: `Now ${fmt(curV, m.unit || (key === 'dockie' ? 'CTN' : 'USD'))}, ${Math.abs(need) < 0.5 ? 'has to hold that level' : 'needs ' + (need > 0 ? '+' : '') + need + ' %'} in ${days < 2 ? Math.round(days * 24) + ' h' : Math.round(days) + ' days'}; typical daily move ±${Math.round(dailyVol(key) * 1000) / 10} %.` };
    }
    const lo = curV * Math.exp(-sd), hi = curV * Math.exp(sd);
    return { value: round(curV, curV >= 1000 ? 0 : 6), why: `Random walk: best guess is today's ${fmt(curV, m.unit)}; 2 in 3 chance between ${fmt(round(lo, 6), m.unit)} and ${fmt(round(hi, 6), m.unit)}.` };
  }
  // counts: extrapolate the 14-day trend
  const slope = Math.max(0, key === 'qpon' ? await qponRate().catch(() => 0) : trend(key)); const base = k === 'burn_delta' || k === 'qpon_delta' ? cur - (r.base || 0) : cur;
  const proj = base + slope * days;
  if (m.type === 'yesno') { const spread = Math.max(1, Math.sqrt(Math.max(1, slope * days)) * 1.5 + slope * days * 0.5); return { value: clampP(100 * (1 - Phi((r.n - proj) / spread))), why: `Now ${fmt(base)}, trend +${Math.round(slope * 10) / 10}/day → about ${fmt(Math.round(proj))} by then, target ${fmt(r.n)}.` }; }
  return { value: Math.round(proj), why: `Now ${fmt(base)}, trend +${Math.round(slope * 10) / 10}/day over 14 days.` };
}

// ---------- YouTube: "views in the first 24 h of the next video" ----------
export async function ytFeed(channel) {
  const x = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel)}`, { signal: AbortSignal.timeout(10000), headers: UA })).text();
  return [...x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({ id: (e.match(/<yt:videoId>([^<]+)/) || [])[1], title: (e.match(/<title>([^<]*)/) || [])[1], published: Date.parse((e.match(/<published>([^<]+)/) || [])[1]), views: +((e.match(/views="(\d+)"/) || [])[1] || 0) }));
}
export async function isShort(id) {
  const r = await fetch(`https://www.youtube.com/shorts/${id}`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0' } });
  return r.status === 200;
}
/** Channel id (UC…) from a handle like @CoreBlockchain. */
export async function ytChannelId(handle) {
  if (/^UC[\w-]{22}$/.test(handle)) return handle;
  const h = String(handle).replace(/^@?/, '@');
  const t = await (await fetch(`https://www.youtube.com/${encodeURIComponent(h)}`, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'en', cookie: 'CONSENT=YES+1; SOCS=CAI' } })).text();
  return (t.match(/"externalId":"(UC[\w-]{22})"/) || [])[1] || null;
}

setTimeout(() => bootstrap().then(sample).catch((e) => console.log('[feeds]', e.message)), 2000).unref();
setInterval(() => sample().catch((e) => console.log('[feeds]', e.message)), 10 * 60_000).unref();
