// dOckie Hook: daily course from real Core blocks, verified runs (server replays the inputs), ghosts, boards, small dOckie prizes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { buildCourse, replay, CORE_V, X_END, starsOf } from './hook-core.js';
import { authUser, farmOf } from './quest.js';
import { adminOk } from './wall.js';
import { rpc } from './core.js';
import { calloutRead } from './oracle.js';
import { setHookStats } from './fun.js';
import { sendDockie, receipt, balances, payoutEnabled } from './payout.js';
import { tgEsc } from './telegram.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.HOOK_DATA || path.join(DIR, '..', 'data', 'hook.json');
let db = { course: {}, days: {}, pay: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* first start */ }
let saveT = null;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); }, 300); };
const saveNow = () => { clearTimeout(saveT); fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); };

const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && v >= 0 ? v : d; };
export const PRIZE = {
  day: () => [num('HOOK_DAY_1', 10_000), num('HOOK_DAY_2', 5_000), num('HOOK_DAY_3', 2_500)], month: () => [num('HOOK_MONTH_1', 100_000), num('HOOK_MONTH_2', 50_000), num('HOOK_MONTH_3', 25_000)],
  star: () => [num('HOOK_STAR_1', 5_000), num('HOOK_STAR_2', 2_000), num('HOOK_STAR_3', 1_000)], starStart: '2026-12-19', // Star Run day prizes (18.12., Flo)
  dayMin: () => num('HOOK_DAY_MIN_PLAYERS', 3), monthMin: () => num('HOOK_MONTH_MIN_PLAYERS', 5), budget: () => num('HOOK_BUDGET', 2_000_000), start: '2026-12-16',
};
const PTS = (place) => (place === 1 ? 10 : place === 2 ? 7 : place === 3 ? 5 : place <= 10 ? 3 : 1); // month points per day placement

// HOOK_EARLY=<day>@<ISO time>: start <day>'s course early at that time (the day before ends then); it still ends at the normal 00:00 UTC after <day>
const early = () => { const m = /^(\d{4}-\d{2}-\d{2})@(.+)$/.exec(process.env.HOOK_EARLY || ''); return m && Date.parse(m[2]) ? { day: m[1], at: Date.parse(m[2]) } : null; }; // read on use: .env is loaded after this module
const dayKey = (d = new Date()) => { const t = new Date(d), k = t.toISOString().slice(0, 10), E = early(); return E && k < E.day && t.getTime() >= E.at ? E.day : k; }; // a new course every day at 00:00 UTC
const roundStart = (day) => { const E = early(); return E && E.day === day ? E.at : Date.parse(day + 'T00:00:00Z'); };
const monthOf = (day) => day.slice(0, 7);
const prevDay = (day) => new Date(Date.parse(day + 'T00:00:00Z') - 86400_000).toISOString().slice(0, 10); // calendar day before (an early round still follows its calendar day)
const P = (id) => calloutRead.profileOf(id);
const pubName = (id) => { const p = P(id); return { name: p.name, avatar: p.avatar, color: p.color, img: p.img }; };

// ---------- course: yesterday's Core blocks ----------
const building = new Map();
async function realBlocks(day) {
  // blocks of the previous UTC day, 72 of them spread over the day
  const head = Number(BigInt(await rpc('xcb_blockNumber', [])));
  const at = async (n) => { const b = await rpc('xcb_getBlockByNumber', ['0x' + n.toString(16), false]); return b ? { n, ts: Number(BigInt(b.timestamp)), tx: (b.transactions || []).length } : null; };
  const target = Math.min(Date.parse(prevDay(day) + 'T00:00:00Z') / 1000, Math.floor(Date.now() / 1000) - 86400); // an early round: the last 24 h
  let lo = Math.max(1, head - 2_000_000), hi = head;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); const b = await at(mid); if (!b) { hi = mid; continue; } if (b.ts < target) lo = mid; else hi = mid; }
  const end = await (async () => { let l = hi, h = head; const t2 = target + 86400; while (h - l > 1) { const m = Math.floor((l + h) / 2); const b = await at(m); if (b && b.ts < t2) l = m; else h = m; } return l; })();
  const span = Math.max(72, end - hi), out = [];
  for (let k = 0; k < 72; k++) { const b = await at(hi + Math.floor((k * span) / 72)); if (b) out.push({ blk: b.n, tx: b.tx }); }
  return out.length >= 40 ? out : null;
}
async function courseFor(day) {
  if (db.course[day]) return db.course[day];
  if (!building.has(day)) building.set(day, (async () => {
    let blocks = null; try { blocks = await realBlocks(day); } catch (e) { console.log('[hook] blocks', e.message); }
    const c = buildCourse(day, blocks); db.course[day] = c;
    for (const k of Object.keys(db.course).sort().slice(0, -4)) delete db.course[k]; // keep a few days
    saveNow(); return c;
  })().finally(() => building.delete(day)));
  return building.get(day);
}

// ---------- runs ----------
// a finish always beats a crash; finishes by time, crashes by how far they got
const key = (r) => (r.time != null ? [0, r.time] : [1, -(r.x || 0)]);
const better = (a, b) => { if (!b) return true; const A = key(a), B = key(b); return A[0] < B[0] || (A[0] === B[0] && A[1] < B[1]); };
const pct = (x) => Math.max(0, Math.min(99, Math.floor((100 * (x || 0)) / X_END)));
const dayDb = (day) => (db.days[day] ||= { players: {}, ghosts: {}, best: null, recent: [] });
const ghostPub = (D, id) => { const g = id && D.ghosts[id]; return g ? { id, ...pubName(g.uid), time: g.time, pct: g.time == null ? pct(g.x) : 100, stars: g.stars, p: g.rec } : null; };
function board(D, limit = 20) {
  const sc = (p) => ({ time: p.best, x: p.bestX });
  return Object.entries(D.players).filter(([, p]) => p.best != null || p.bestX > 0)
    .sort((a, b) => (better(sc(a[1]), sc(b[1])) ? -1 : better(sc(b[1]), sc(a[1])) ? 1 : String(a[1].bestAt).localeCompare(String(b[1].bestAt)))).slice(0, limit)
    .map(([uid, p], i) => ({ place: i + 1, uid, ...pubName(uid), time: p.best, pct: p.best != null ? 100 : pct(p.bestX), runs: p.runs }));
}
// 18.12. (Flo): Star Run, a second day board. Most ⭐ on a finished run wins, the time breaks ties; then whoever was first.
const starBetter = (a, b) => !b || a.n > b.n || (a.n === b.n && a.time < b.time);
function starBoard(D, limit = 20) {
  return Object.entries(D.players).filter(([, p]) => p.star)
    .sort((a, b) => b[1].star.n - a[1].star.n || a[1].star.time - b[1].star.time || String(a[1].star.at).localeCompare(String(b[1].star.at))).slice(0, limit)
    .map(([uid, p], i) => ({ place: i + 1, uid, ...pubName(uid), stars: p.star.n, time: p.star.time, pct: 100 }));
}
function monthBoard(month, limit = 20) {
  const pts = {};
  for (const [day, D] of Object.entries(db.days)) {
    if (monthOf(day) !== month) continue;
    board(D, 1e9).forEach((r) => { const e = (pts[r.uid] ||= { points: 0, days: 0, wins: 0 }); e.points += PTS(r.place); e.days++; if (r.place === 1) e.wins++; });
    // 18.12. (Flo): the month counts Time Race and Star Run together, with the same points per place
    if (day >= PRIZE.starStart) starBoard(D, 1e9).forEach((r) => { const e = (pts[r.uid] ||= { points: 0, days: 0, wins: 0 }); e.points += PTS(r.place); if (r.place === 1) e.wins++; });
  }
  return Object.entries(pts).sort((a, b) => b[1].points - a[1].points || b[1].wins - a[1].wins).slice(0, limit).map(([uid, e], i) => ({ place: i + 1, uid, ...pubName(uid), ...e }));
}
/** A player's best finished time of a day (Core Raiders special 'hooktime'), null if no finish. */
// Raiders counts German days, the Hook course changes at 00:00 UTC: between 00:00 and 01:00 German time
// a fresh run still lands on the previous course day, so also look there if the run was today German time.
const berlinDay = (t) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
export const hookBestOf = (uid, day) => {
  let best = null;
  for (const k of [day, prevDay(day)]) {
    const p = db.days[k]?.players?.[uid];
    if (p?.best == null || (k !== day && !(p.at && berlinDay(p.at) === day))) continue;
    best = best == null ? p.best : Math.min(best, p.best);
  }
  return best;
};
/** Best time of a day, for the CalloutCore Christmas question. */
setHookStats((day) => { const D = db.days[day]; return D ? { best: board(D, 1)[0]?.time ?? null } : null; });
const lastSubmit = new Map();
async function submit(u, b) {
  const day = String(b.day || ''); const now = dayKey();
  if (day !== now && !(day === prevDay(now) && Date.now() - roundStart(now) < 10 * 60_000)) return { error: 'This course has ended. Reload for today\'s course.', reload: true };
  if (Date.now() - (lastSubmit.get(u.id) || 0) < 1500) return { error: 'Too fast.' };
  lastSubmit.set(u.id, Date.now());
  const D = dayDb(day); const me = (D.players[u.id] ||= { best: null, bestAt: null, runs: 0, fin: 0, rels: [] });
  if (me.runs >= 1500) return { error: 'Daily run limit reached.' };
  const course = await courseFor(day);
  if (!(Number(b.coreV) >= (course.rules || 2) && Number(b.coreV) <= CORE_V)) return { error: 'The game was updated. Reload the page.', reload: true }; // older pages may finish the day on the rules they know
  const ghost = b.ghost ? D.ghosts[b.ghost] : null;
  if (b.ghost && !ghost) return { error: 'Ghost not found. Reload the page.', reload: true };
  const echoes = Array.isArray(b.echoes) ? b.echoes : [];
  const ek = JSON.stringify(echoes);
  if (echoes.length && !me.rels.some((r) => JSON.stringify(r) === ek)) return { error: 'Echo hooks do not match your last run. Reload the page.', reload: true };
  const inputs = Array.isArray(b.inputs) ? b.inputs.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && (x[1] === 0 || x[1] === 1)) : [];
  const r = replay(course, { ghost: ghost ? { p: ghost.rec } : null, echoes }, inputs);
  if (!r.ok) return { error: 'Run could not be checked: ' + r.error };
  me.runs++; me.at = new Date().toISOString();
  me.rels.unshift(r.releases); me.rels = me.rels.slice(0, 3);
  const claimed = b.time == null ? null : Number(b.time);
  const mismatch = (claimed ?? null) !== (r.time ?? null);
  if (mismatch) console.log(`[hook] replay mismatch ${u.id.slice(0, 8)} claimed ${claimed} got ${r.time ?? 'dead@' + r.x} ua=${String(b.ua || '').slice(0, 60)}`);
  let newBest = false, dayBest = false;
  if (r.done) me.fin++;
  const run = { time: r.time, x: r.done ? X_END : r.x };
  const id = crypto.randomBytes(5).toString('hex');
  D.ghosts[id] = { uid: u.id, time: r.time, x: run.x, rec: r.rec, at: me.at, stars: r.stars };
  let newStar = false, dayStar = false;
  if (r.done) {
    const s = { n: r.stars, time: r.time, at: me.at, id };
    if (starBetter(s, me.star)) { me.star = s; newStar = true; }
    const cs = D.starBest && D.ghosts[D.starBest];
    if (starBetter(s, cs ? { n: cs.stars, time: cs.time } : null)) { D.starBest = id; dayStar = true; }
  }
  D.recent.unshift(id);
  if (better(run, { time: me.best, x: me.bestX || 0 }) && (r.done || r.x > (me.bestX || 0))) { me.best = r.time; me.bestX = run.x; me.bestAt = me.at; me.bestId = id; newBest = true; }
  const cur = D.best && D.ghosts[D.best];
  if (better(run, cur ? { time: cur.time, x: cur.x } : null) && run.x > 0) { D.best = id; dayBest = true; }
  // keep: current best, everyone's best, the last 20 runs and any ghost a page may still be playing against (last 30 min)
  const keep = new Set([D.best, D.starBest, ...D.recent.slice(0, 20), ...Object.values(D.players).flatMap((p) => [p.bestId, p.star?.id])]);
  D.recent = D.recent.slice(0, 20);
  for (const [gid, g] of Object.entries(D.ghosts)) if (!keep.has(gid) && Date.now() - Date.parse(g.at) > 30 * 60_000) delete D.ghosts[gid];
  save();
  const place = me.best == null && !(me.bestX > 0) ? null : board(D, 1e9).findIndex((x) => x.uid === u.id) + 1;
  return { ok: true, time: r.time, dead: r.dead, pct: r.done ? 100 : pct(r.x), mismatch, newBest, dayBest, best: me.best, bestPct: me.best != null ? 100 : pct(me.bestX), place, echoes: r.releases, players: board(D, 1e9).length, ghost: ghostPub(D, D.best), relay: ghostPub(D, relayFor(D, u.id)), board: board(D), stars: r.stars, newStar, dayStar, star: starOf(D, u.id), starGhost: ghostPub(D, D.starBest), starBoard: starBoard(D) };
}

const starOf = (D, uid) => { const p = D.players[uid]; return p?.star ? { n: p.star.n, time: p.star.time, place: starBoard(D, 1e9).findIndex((x) => x.uid === uid) + 1 } : null; };
function relayFor(D, uid) { // the player before you: the latest finished run by someone else
  for (const id of D.recent) { const g = D.ghosts[id]; if (g && g.uid !== uid) return id; }
  return null;
}
async function overview(u) {
  const day = dayKey(); const D = dayDb(day); const course = await courseFor(day);
  const me = u ? D.players[u.id] : null;
  const y = db.days[prevDay(day)]; const yb = y ? board(y, 1)[0] : null;
  const pays = Object.values(db.pay).filter((e) => e.status === 'ok').slice(-8).reverse().map((e) => ({ kind: e.kind, period: e.period, place: e.place, amount: e.amount, ...pubName(e.uid) }));
  return {
    day, coreV: CORE_V, course, best: ghostPub(D, D.best), relay: ghostPub(D, relayFor(D, u?.id)),
    me: u ? { id: u.id, ...pubName(u.id), star: starOf(D, u.id), best: me?.best ?? null, bestPct: me?.best != null ? 100 : me?.bestX ? pct(me.bestX) : null, runs: me?.runs || 0, echoes: me?.rels?.[0] || [], place: me && (me.best != null || me.bestX > 0) ? board(D, 1e9).findIndex((x) => x.uid === u.id) + 1 : null, month: monthBoard(monthOf(day), 1e9).find((x) => x.uid === u.id) || null } : null,
    board: board(D), month: monthBoard(monthOf(day)), players: board(D, 1e9).length, starBoard: starBoard(D), starGhost: ghostPub(D, D.starBest), starsMax: starsOf(course),
    prizes: { day: PRIZE.day(), star: PRIZE.star(), month: PRIZE.month(), dayMin: PRIZE.dayMin(), monthMin: PRIZE.monthMin(), on: payoutEnabled() },
    yesterday: yb ? { ...yb, uid: undefined } : null, paid: pays, nextCourse: Date.parse(day + 'T00:00:00Z') + 86400_000,
  };
}

// ---------- prizes (same safety rules as the referral payouts) ----------
let payBusy = false;
const noPrize = (uid) => (process.env.HOOK_NO_PRIZE || '').toLowerCase().split(/[\s,]+/).includes(String(uid).toLowerCase()); // team accounts: ranked, but the prize goes to the next player
const taken = (e) => e && !(e.uid && noPrize(e.uid) && !['ok', 'sent', 'sending', 'failed'].includes(e.status)); // an unpaid prize of a team account is passed on
function queuePrizes() {
  const today = dayKey();
  for (const [day, D] of Object.entries(db.days)) {
    if (day >= today || day < PRIZE.start) continue;
    const all = board(D, 1e9), b = all.filter((x) => !noPrize(x.uid));
    PRIZE.day().forEach((amount, k) => {
      const key = `d:${day}:${k + 1}`; if (taken(db.pay[key])) return; delete db.pay[key];
      if (all.length < PRIZE.dayMin()) { db.pay[key] = { kind: 'day', period: day, place: k + 1, status: 'too_few_players', players: all.length }; return; } // players who got anywhere (finish or crash) count
      if (!b[k] || !amount) return;
      db.pay[key] = { kind: 'day', period: day, place: k + 1, uid: b[k].uid, amount, status: 'queued', time: b[k].time, pct: b[k].pct, players: all.length };
    });
    if (day >= PRIZE.starStart) {
      const sall = starBoard(D, 1e9), sb = sall.filter((x) => !noPrize(x.uid));
      PRIZE.star().forEach((amount, k) => {
        const key = `s:${day}:${k + 1}`; if (taken(db.pay[key])) return; delete db.pay[key];
        if (all.length < PRIZE.dayMin()) { db.pay[key] = { kind: 'star', period: day, place: k + 1, status: 'too_few_players', players: all.length }; return; }
        if (!sb[k] || !amount) return;
        db.pay[key] = { kind: 'star', period: day, place: k + 1, uid: sb[k].uid, amount, status: 'queued', stars: sb[k].stars, time: sb[k].time, players: all.length };
      });
    }
  }
  const month = monthOf(today);
  const months = new Set(Object.keys(db.days).map(monthOf));
  for (const m of months) {
    if (m >= month || m < PRIZE.start.slice(0, 7)) continue;
    const mall = monthBoard(m, 1e9), mb = mall.filter((x) => !noPrize(x.uid));
    PRIZE.month().forEach((amount, i) => {
      const key = `m:${m}:${i + 1}`; if (taken(db.pay[key])) return; delete db.pay[key];
      if (mall.length < PRIZE.monthMin()) { db.pay[key] = { kind: 'month', period: m, place: i + 1, status: 'too_few_players', players: mall.length }; return; }
      if (!mb[i] || !amount) return;
      db.pay[key] = { kind: 'month', period: m, place: i + 1, uid: mb[i].uid, amount, status: 'queued', points: mb[i].points, players: mall.length };
    });
  }
}
const TXT = {
  en: { star: '⭐ <b>{a} $DOCKIE for place #{n} in the dOckie Hook Star Run on {p}!</b> It is already in your Core wallet.', day: '🪝 <b>{a} $DOCKIE for place #{n} in dOckie Hook on {p}!</b> It is already in your Core wallet.', month: '🪝 <b>{a} $DOCKIE for place #{n} in the dOckie Hook month {p}!</b> It is already in your Core wallet.' },
  de: { star: '⭐ <b>{a} $DOCKIE für Platz {n} im dOckie-Hook-Star-Run am {p}!</b> Sie sind schon in deiner Core-Wallet.', day: '🪝 <b>{a} $DOCKIE für Platz {n} bei dOckie Hook am {p}!</b> Sie sind schon in deiner Core-Wallet.', month: '🪝 <b>{a} $DOCKIE für Platz {n} im dOckie-Hook-Monat {p}!</b> Sie sind schon in deiner Core-Wallet.' },
  ja: { star: '⭐ <b>{p}のdOckie Hook Star Runで{n}位、{a} $DOCKIE!</b> すでにあなたのCoreウォレットに届いています。', day: '🪝 <b>{p}のdOckie Hookで{n}位、{a} $DOCKIE!</b> すでにあなたのCoreウォレットに届いています。', month: '🪝 <b>dOckie Hook {p}月間{n}位で{a} $DOCKIE!</b> すでにあなたのCoreウォレットに届いています。' },
  zh: { star: '⭐ <b>{p} dOckie Hook Star Run 第 {n} 名，获得 {a} $DOCKIE！</b>奖金已在你的 Core 钱包中。', day: '🪝 <b>{p} dOckie Hook 第 {n} 名，获得 {a} $DOCKIE！</b>奖金已在你的 Core 钱包中。', month: '🪝 <b>dOckie Hook {p} 月度第 {n} 名，获得 {a} $DOCKIE！</b>奖金已在你的 Core 钱包中。' },
  nl: { star: '⭐ <b>{a} $DOCKIE voor plek {n} in de dOckie Hook Star Run op {p}!</b> Het staat al in je Core-wallet.', day: '🪝 <b>{a} $DOCKIE voor plek {n} in dOckie Hook op {p}!</b> Het staat al in je Core-wallet.', month: '🪝 <b>{a} $DOCKIE voor plek {n} in de dOckie Hook-maand {p}!</b> Het staat al in je Core-wallet.' },
};
async function payRound() {
  if (payBusy) return; payBusy = true;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    queuePrizes();
    const live = () => Object.values(db.pay).filter((x) => ['ok', 'sent', 'sending'].includes(x.status));
    for (const e of Object.values(db.pay)) {
      if (!e.uid || ['ok', 'blocked', 'too_few_players'].includes(e.status)) continue;
      if (e.status === 'sent') { const r = await receipt(e.tx); if (r) { e.status = r.status === 'ok' ? 'ok' : 'failed'; e.block = r.block; } continue; }
      if (e.status === 'sending' || e.status === 'failed') { e.hold = 'admin'; continue; } // never resend blindly
      if (!payoutEnabled()) { e.status = 'ready'; continue; }
      let c = null; try { c = await calloutRead.certified(e.uid); } catch { /* source down */ }
      const open = e.handVerified || (e.kind === 'day' || e.kind === 'star') && !process.env.COREPASS_API_KEY; // small day prizes go out without the ID check until the CorePass key exists (farm check below stays)
      if (c === null && !open) { e.status = 'waiting_verification'; continue; }
      if (!c && !open) { e.status = 'not_verified'; continue; }
      if (e.review !== 'approved') { const flags = (await farmOf(e.uid)).flags || []; if (flags.length) { e.status = 'review'; e.flags = flags; continue; } }
      if (live().reduce((s, x) => s + (x.amount || 0), 0) + e.amount > PRIZE.budget()) { e.status = 'budget'; continue; }
      const bal = await balances(); if (bal.dockie < BigInt(e.amount) * 10n ** 18n || bal.xcb < 10n ** 16n) { e.status = 'wallet_low'; console.log('[hook] prize wallet too low'); break; }
      e.status = 'sending'; e.sentAt = new Date().toISOString(); saveNow(); // written before sending: a crash leaves 'sending' → admin
      try { e.tx = await sendDockie(e.uid, e.amount); e.status = 'sent'; saveNow(); }
      catch (err) { e.status = err.unknown ? 'sending' : 'failed'; e.error = err.message; saveNow(); console.log('[hook] send failed', err.message); break; }
      let r = null; for (let k = 0; k < 24 && !r; k++) { await wait(5000); r = await receipt(e.tx); }
      if (r) { e.status = r.status === 'ok' ? 'ok' : 'failed'; e.block = r.block; }
      if (e.status === 'ok') {
        console.log(`[hook] ${e.amount} dOckie to ${e.uid.slice(0, 8)} for ${e.kind} ${e.period}`);
        const L = calloutRead.tgLang(e.uid); const T = TXT[L] || TXT.en;
        calloutRead.tgNotify(e.uid, 'payouts', T[e.kind].replace('{a}', e.amount.toLocaleString('en')).replace('{p}', tgEsc(e.period)).replace('{n}', e.place));
      }
    }
    saveNow();
  } finally { payBusy = false; }
}
setTimeout(() => payRound().catch((e) => console.log('[hook]', e.message)), 120_000).unref();
setInterval(() => payRound().catch((e) => console.log('[hook]', e.message)), 10 * 60_000).unref();
// build tomorrow's course shortly after midnight so the first player does not wait
setInterval(() => courseFor(dayKey()).catch(() => {}), 5 * 60_000).unref();

// ---------- http ----------
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
function readJson(req, max = 96 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0; const ch = [];
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('too large')); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
export async function handleHook(req, res, url) {
  const p = url.pathname;
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST' }); res.end(); return true; }
  try {
    if (p === '/hook/api/state' && req.method === 'GET') { json(res, 200, await overview(authUser(req))); return true; }
    if (p === '/hook/api/run' && req.method === 'POST') {
      const u = authUser(req); if (!u) { json(res, 401, { error: 'Log in with CorePass to save your runs.' }); return true; }
      const b = await readJson(req); const r = await submit(u, b); json(res, r.error ? 400 : 200, r); return true;
    }
    if (p === '/hook/api/ghost' && req.method === 'GET') { const D = dayDb(dayKey()); json(res, 200, ghostPub(D, url.searchParams.get('id')) || { error: 'not found' }); return true; }
    if (p === '/hook/api/admin' && req.method === 'POST') {
      const b = await readJson(req); if (!adminOk(b.token)) { json(res, 403, { error: 'Forbidden' }); return true; }
      if (b.list) { json(res, 200, { pay: db.pay }); return true; }
      const e = db.pay[b.key]; if (!e) { json(res, 404, { error: 'not found' }); return true; }
      if (b.v === 'approve') { e.review = 'approved'; if (e.status === 'review') e.status = 'queued'; }
      else if (b.v === 'release') { if (!['queued', 'waiting_verification', 'ready'].includes(e.status)) throw new Error('not waiting'); e.handVerified = new Date().toISOString(); } // released by hand while the CorePass key is missing; the farm check still runs
      else if (b.v === 'block') e.status = 'blocked';
      else if (b.v === 'resolved') { e.status = b.paid ? 'ok' : b.resend ? 'queued' : 'blocked'; delete e.hold; if (b.tx) e.tx = b.tx; } // only an explicit resend sends again
      saveNow(); json(res, 200, { ok: true, entry: e }); return true;
    }
  } catch (e) { json(res, 500, { error: e.message }); return true; }
  return false;
}
