// Core Raiders: post about Core on X, up to 10 "raids" a day, open chests for dOckie (Flo 21.12.).
// UI: dockie.coredrop.fun/raiders/ (entry tile in the CalloutCore daily missions). Login = the shared Core License token.
//   GET  /raiders/api/me          state of today (raids, specials, chests, credits) + odds
//   POST /raiders/api/join        {link?}  link the X account (License X link is reused, else a post with code + #CoreRaiders)
//   POST /raiders/api/raid        {link}   submit a post
//   POST /raiders/api/open        {tier}   open a chest: the server rolls, the amount is credited
//   POST /raiders/api/tiktok/link {link}   link a TikTok account (video with the code in its description)
//   POST /raiders/api/tiktok      {link}   daily TikTok mission (after 3 raids): a Core / coredrop video = 1,000 dOckie
//   GET  /raiders/api/board       today's raiders (names only) and the pot state
//   POST /raiders/api/admin       {token, action: list|approve|block|recheck|resolved|pay|special, id} (special: + special, post)
// Rewards are credited at once and paid once a week (Monday, for the weeks before) from the prize wallet,
// after the farm check and a spot check that the posts are still online. Every check of a post uses the public fxtwitter API.
import { hookBestOf } from './hook.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { authUser, xCode, xOwner, xOf, farmOf } from './quest.js';
import { sendDockie, receipt, balances, payoutEnabled } from './payout.js';
import { adminOk } from './wall.js';
import { sendAnim, tgEsc, tgCall, tgEnabled } from './telegram.js';

// ---------- Telegram channel: every counted raid is pushed for support (RAIDERS_CHANNEL = @name or -100… id) ----------
const GIF = (n) => `https://dockie.coredrop.fun/raiders/gif/${n}.mp4`;
const CHEERS = [['support', 'Support the raid!'], ['charge', 'Like. Repost. Charge.'], ['hold', 'Hold the line. Hit the like.'], ['seen', 'The Order has seen your post.']];
let cheer = 0;
function pushRaid(r, rec, n) {
  const ch = process.env.RAIDERS_CHANNEL; if (!ch) return;
  const full = n >= PER_DAY;
  const [g, line] = full ? ['deus', 'Deus vult. Deus like.'] : CHEERS[cheer++ % CHEERS.length];
  const html = `⚔ <b>@${tgEsc(r.handle)}</b> ${full ? 'completed all 10 raids today!' : `raided (${n}/${PER_DAY} today)`}${rec.target ? `\n🎯 Hit today's target @${tgEsc(targetOf(dayKey()))}!` : ''}\n<i>${line}</i>\n\n${tgEsc(rec.url)}`;
  sendAnim(ch, GIF(g), html, [[{ text: '⚔ Support on X', url: rec.url }], [{ text: 'Join the Core Raiders', url: 'https://raiders.coredrop.fun/' }]]);
}
function pushJoin(r) {
  const ch = process.env.RAIDERS_CHANNEL; if (!ch) return;
  sendAnim(ch, GIF('seen'), `🛡 <b>@${tgEsc(r.handle)}</b> joined the Core Raiders.\n<i>The Order grows.</i>`, [[{ text: 'Join the Core Raiders', url: 'https://raiders.coredrop.fun/' }]]);
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.RAIDERS_DATA || path.join(HERE, '..', 'data', 'raiders.json');
export const TAG = '#coreraiders';
export const PER_DAY = 10;
const GAP = 600; // seconds between two raids (post times), against bursts
const REPLY_MAX = 8; // replies under other people's posts that count per day (Flo 22.12.: 3, Flo 24.12.: 8, real replies beat dumping on the own wall)
const TARGET_BONUS = () => Number(process.env.RAIDERS_TARGET_BONUS || 100); // dOckie for hitting the daily target

// ---------- TikTok mission (Flo 22.12.): upload a Core / coredrop video on TikTok = 1,000 dOckie, once a day, unlocked after 3 raids ----------
const TT_AT = 3;
const TT_PRIZE = () => Number(process.env.RAIDERS_TIKTOK || 1000);
const TT_LINK = /tiktok\.com\/(?:@[\w.]+\/video\/\d+|t\/\w+|v\/\d+)|vm\.tiktok\.com\/\w+|vt\.tiktok\.com\/\w+/i;
const TT_TOPIC = /#coreblockchain|#coreraiders|#xcb|#ctn|#dockie|coredrop|corepass|core ?blockchain/i;
async function fetchTikTok(link) {
  link = String(link || '').trim();
  if (!TT_LINK.test(link)) throw new Error('Paste the link of your TikTok video (https://www.tiktok.com/@you/video/…).');
  if (!/^https?:\/\//i.test(link)) link = 'https://' + link;
  const r = await fetch(link, { signal: AbortSignal.timeout(12000), redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'accept-language': 'en' } });
  if (!r.ok) throw new Error('TikTok could not be reached right now. Try again in a minute.');
  const m = (await r.text()).match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  let v = null; try { v = JSON.parse(m[1]).__DEFAULT_SCOPE__['webapp.video-detail']; } catch (e) {}
  const it = v?.itemInfo?.itemStruct;
  if (!it || v.statusCode) throw new Error('Video not found. Is it public?');
  return { id: String(it.id), handle: String(it.author?.uniqueId || '').toLowerCase(), at: Number(it.createTime) * 1000, desc: String(it.desc || ''), url: `https://www.tiktok.com/@${it.author?.uniqueId}/video/${it.id}` };
}
async function ttLink(u, r, link) {
  if (r.tt) return;
  const v = await fetchTikTok(link);
  if (!v.desc.toLowerCase().includes(xCode(u.id).toLowerCase())) throw new Error(`The video description must contain your code ${xCode(u.id)}.`);
  if (Object.values(db.users).some((x) => x.tt === v.handle && x.id !== r.id)) throw new Error('This TikTok account belongs to another Core ID.');
  r.tt = v.handle; r.ttAt = new Date().toISOString(); db.posts['tt:' + v.id] = r.id; save();
}
async function ttMission(r, link) {
  const day = dayKey(), D = today(r, day);
  if (!r.tt) throw new Error('Link your TikTok account first.');
  if (D.raids.length < TT_AT) throw new Error(`The TikTok mission unlocks after ${TT_AT} raids today.`);
  if (D.chests.tiktok) throw new Error('TikTok mission already done today. Come back tomorrow.');
  const v = await fetchTikTok(link);
  if (v.handle !== r.tt) throw new Error(`This video is from @${v.handle}, your linked TikTok account is @${r.tt}.`);
  if (db.posts['tt:' + v.id]) throw new Error('This video was already counted.');
  if (!v.at || dayKey(v.at) !== day) throw new Error('Only videos posted today count (German time).');
  if (!/#coreraiders/i.test(v.desc)) throw new Error('The video description must contain #CoreRaiders.');
  if (!TT_TOPIC.test(v.desc.replace(/#coreraiders/ig, ''))) throw new Error('Add #CoreBlockchain or coredrop to the description: the video has to be about Core or coredrop.');
  const total = Object.values(db.spent).reduce((a, x) => a + x, 0), b = TT_PRIZE();
  if ((db.spent[day] || 0) + b > DAILY() || total + b > BUDGET()) throw new Error('The vault is empty for today. Try again tomorrow.');
  D.chests.tiktok = { tier: 'tiktok', amount: b, at: new Date().toISOString(), url: v.url };
  db.spent[day] = (db.spent[day] || 0) + b; db.posts['tt:' + v.id] = r.id; save();
  pushTikTok(r, v.url);
  return D.chests.tiktok;
}
function pushTikTok(r, url) {
  const ch = process.env.RAIDERS_CHANNEL; if (!ch) return;
  sendAnim(ch, GIF('charge'), `🎬 <b>@${tgEsc(r.handle)}</b> raided TikTok!\n<i>Like. Share. Charge.</i>\n\n${tgEsc(url)}`, [[{ text: '🎬 Support on TikTok', url }]]);
}

// ---------- daily target: one big account a day, a reply or quote on one of its posts = bonus (Flo 22.12.) ----------
const TARGETS_DEFAULT = ['elonmusk'];
const targetsList = () => (db.targets && db.targets.length ? db.targets : TARGETS_DEFAULT);
function targetOf(day) { if (db.targetDay?.day === day) return db.targetDay.handle; const L = targetsList(); const n = Math.floor(Date.parse(day + 'T12:00:00Z') / 86400_000); return L[((n % L.length) + L.length) % L.length]; }
const profiles = new Map(); // handle -> {at, p}
async function profileOf(handle) {
  const k = handle.toLowerCase(), c = profiles.get(k);
  if (c && Date.now() - c.at < (c.p.followers == null ? 5 * 60_000 : 6 * 3600_000)) return c.p; // a failed lookup is tried again soon
  let p = { handle, name: handle, avatar: null, followers: null };
  try {
    const r = await fetch(`https://api.fxtwitter.com/${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'coredrop-raiders' } });
    const u = r.ok ? (await r.json()).user : null;
    if (u) p = { handle: u.screen_name || handle, name: u.name || handle, avatar: (u.avatar_url || '').replace('_normal', '_400x400') || null, followers: u.followers ?? null };
  } catch (e) {}
  profiles.set(k, { at: Date.now(), p }); return p;
}
// Followers of the account a post replies to. The replied-to post itself carries them; the profile lookup often answers 404 even for big accounts (27.12.).
async function replyFollowersOf(t) {
  if (t.replying_to_status) for (let i = 0; i < 2; i++) try {
    const r = await fetch(`https://api.fxtwitter.com/i/status/${encodeURIComponent(t.replying_to_status)}`, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'coredrop-raiders' } });
    const a = r.ok ? (await r.json()).tweet?.author : null;
    if (a && String(a.screen_name).toLowerCase() === String(t.replying_to).toLowerCase() && a.followers != null) return a.followers;
  } catch (e) {}
  return (await profileOf(String(t.replying_to))).followers;
}
const VIDEO_LINK = /(?:youtube\.com\/(?:watch|shorts\/|live\/)|youtu\.be\/|vimeo\.com\/\d|tiktok\.com\/(?:@[\w.]+\/video\/|t\/)|v[mt]\.tiktok\.com\/)/i; // a linked video counts as a video
const BUDGET = () => Number(process.env.RAIDERS_BUDGET || 5_000_000);
const DAILY = () => Number(process.env.RAIDERS_DAILY || 250_000);

// ---------- chests: open odds, shown on the page ----------
export const CHESTS = {
  bronze: { at: 3, table: [[50, 45], [100, 35], [250, 15], [500, 5]] },
  silver: { at: 6, table: [[100, 40], [250, 35], [500, 18], [1000, 7]] },
  gold: { at: 10, table: [[200, 40], [500, 32], [1000, 18], [3000, 7], [10000, 3]] },
  legendary: { at: 10, table: [[500, 35], [1000, 32], [2500, 20], [5000, 9], [10000, 4]] }, // gold chest when all 3 specials of the day are done
};
const ev = (t) => t.reduce((a, [v, p]) => a + v * p / 100, 0);
function roll(table) { let r = crypto.randomInt(100); for (const [v, p] of table) { if (r < p) return v; r -= p; } return table[0][0]; }

// ---------- daily specials (3 of the pool, same for everyone, seeded by the day) ----------
const SPECIALS = [
  { id: 'media', icon: '🖼', test: (t) => !!(t.media && (t.media.all || t.media.photos || t.media.videos)) || VIDEO_LINK.test(fullText(t)), en: 'A raid with an image or video', de: 'Ein Raid mit Bild oder Video', ja: '画像または動画付きのレイド', zh: '带图片或视频的突袭', nl: 'Een raid met een afbeelding of video' },
  { id: 'quote', icon: '🔁', test: (t) => !!t.quote, en: 'A quote post (quote a Core or coredrop post)', de: 'Ein Zitat-Post (zitiere einen Core- oder coredrop-Post)', ja: '引用投稿(CoreまたはcoredropのPostを引用)', zh: '引用帖（引用 Core 或 coredrop 的帖子）', nl: 'Een citaatpost (citeer een Core- of coredrop-post)' },
  { id: 'link', icon: '🔗', test: (t) => /coredrop\.fun/i.test(fullText(t)), en: 'A raid with a link to coredrop.fun', de: 'Ein Raid mit Link zu coredrop.fun', ja: 'coredrop.funへのリンク付きレイド', zh: '带 coredrop.fun 链接的突袭', nl: 'Een raid met een link naar coredrop.fun' },
  { id: 'thread', icon: '🧵', test: (t, h) => !!t.replying_to && String(t.replying_to).toLowerCase() === h, en: 'Reply to one of your own raids (thread)', de: 'Antworte auf einen deiner eigenen Raids (Thread)', ja: '自分のレイドに返信(スレッド)', zh: '回复你自己的一条突袭（帖子串）', nl: 'Reageer op een van je eigen raids (thread)' },
  { id: 'long', icon: '📜', test: (t) => words(t).length >= 30 || (CJK.test(bare(t)) && bare(t).length >= 80), en: 'A long raid: at least 30 words', de: 'Ein langer Raid: mindestens 30 Wörter', ja: '長いレイド:30語以上', zh: '长突袭：至少 30 个词', nl: 'Een lange raid: minstens 30 woorden' },
  { id: 'callout', icon: '🎯', test: (t) => /callout/i.test(fullText(t)), en: 'A raid about CalloutCore', de: 'Ein Raid über CalloutCore', ja: 'CalloutCoreについてのレイド', zh: '关于 CalloutCore 的突袭', nl: 'Een raid over CalloutCore' },
  { id: 'hooktime', icon: '⏱', test: (t) => {               // Flo 24.12.: post your dOckie Hook time of the day; a time faster than your real best does not count
      const best = t._hookBest; if (best == null || !/hook/i.test(fullText(t))) return false;
      const txt = String(t.text || ''), ok = (v) => v >= best - 0.005;
      // "14.94 s" / "14,94" or whole seconds with a unit ("under 20 seconds", "15 Sekunden", "15秒"); a number below the real best never counts
      return [...txt.matchAll(/(?<!\d)(\d{1,3})[.,](\d{1,2})(?!\d)/g)].some((m) => ok(+(m[1] + '.' + m[2])))
        || [...txt.matchAll(/(?<![\d.,])(\d{1,3})\s*(?:s\b|secs?\b|seconds?\b|sek\b|sekunden\b|seconden\b|秒)/gi)].some((m) => ok(+m[1]));
    }, en: 'Post your dOckie Hook time of today (play first, then share it)', de: 'Poste deine dOckie-Hook-Zeit von heute (erst spielen, dann teilen)', ja: '今日のdOckie Hookのタイムを投稿(まずプレイしてからシェア)', zh: '发布你今天的 dOckie Hook 成绩（先玩，再分享）', nl: 'Post je dOckie Hook-tijd van vandaag (eerst spelen, dan delen)' },
  { id: 'hook', icon: '🪝', test: (t) => /hook/i.test(fullText(t)), en: 'A raid about dOckie Hook', de: 'Ein Raid über dOckie Hook', ja: 'dOckie Hookについてのレイド', zh: '关于 dOckie Hook 的突袭', nl: 'Een raid over dOckie Hook' },
];
const dayKey = (t = Date.now()) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
// every day one special is a real reply under a bigger account (Flo 24.12.: replies reach people, dumping on the own wall does not)
const REPLY_FOLLOWERS = 1000;
const REPLY_SPECIAL = { id: 'reply', icon: '💬', test: (t, h) => !!t.replying_to && String(t.replying_to).toLowerCase() !== h && (t._replyFollowers ?? 0) >= REPLY_FOLLOWERS,
  en: 'A real reply under a post of an account with 1,000+ followers', de: 'Eine echte Antwort unter einem Post eines Accounts mit 1.000+ Followern', ja: 'フォロワー1,000人以上のアカウントの投稿に本気の返信', zh: '在粉丝 1,000+ 的账号帖子下发一条真诚的回复', nl: 'Een echt antwoord onder een post van een account met 1.000+ volgers' };
function specialsOf(day) {
  const r = (i) => crypto.createHash('sha256').update('raid|' + day + '|' + i).digest().readUInt32BE(0);
  return [REPLY_SPECIAL, ...SPECIALS.map((s, i) => [r(i), s]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((e) => e[1])];
}

// ---------- store ----------
let db = { users: {}, posts: {}, spent: {}, paidWeeks: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) }; } catch { /* fresh */ }
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(DATA), { recursive: true });
    fs.writeFileSync(DATA + '.tmp', JSON.stringify(db));
    fs.renameSync(DATA + '.tmp', DATA);
  }, 200);
};
const today = (r, day = dayKey()) => ((r.days ||= {})[day] ||= { raids: [], specials: {}, chests: {} });

// ---------- X ----------
const LINK = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/;
async function fetchPost(link) {
  const m = String(link || '').trim().match(LINK);
  if (!m) throw new Error('Paste the link of your post (https://x.com/…/status/…).');
  const r = await fetch(`https://api.fxtwitter.com/${m[1]}/status/${m[2]}`, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'coredrop-raiders' } });
  if (r.status === 404) throw new Error('Post not found. Is it public?');
  if (!r.ok) throw new Error('X could not be reached right now. Try again in a minute.');
  const t = (await r.json()).tweet;
  if (!t) throw new Error('Post not found.');
  return { ...t, id: String(t.id || m[2]), handle: String(t.author?.screen_name || '').toLowerCase() };
}
const fullText = (t) => [t.text, ...(t.raw_text?.facets || []).map((f) => f.original || f.replacement || '')].join(' ');
const words = (t) => String(t.text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@][\w]+/g, ' ').replace(/CORE-[0-9A-F]{6}/gi, ' ').split(/[^\p{L}\p{N}']+/u).filter((w) => w.length > 1);
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const bare = (t) => String(t.text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@$][\w]+/g, ' ').replace(/CORE-[0-9A-F]{6}/gi, ' ').replace(/\s+/g, ' ').trim();
const shingles = (t) => { if (CJK.test(bare(t))) { const c = bare(t).replace(/[\s\p{P}]/gu, ''); const s = new Set(); for (let i = 0; i + 3 <= c.length; i++) s.add(c.slice(i, i + 3)); if (!s.size && c) s.add(c); return s; } const w = words(t).map((x) => x.toLowerCase()); const s = new Set(); for (let i = 0; i + 2 < w.length; i++) s.add(w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]); if (w.length < 3) s.add(w.join(' ')); return s; };
const similar = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.min(a.size, b.size); };

// ---------- state for the page ----------
const raider = (id) => db.users[id] || null;
function state(r) {
  const day = dayKey(), D = r ? today(r, day) : { raids: [], specials: {}, chests: {} }, specials = specialsOf(day);
  const n = D.raids.length, legendary = specials.every((s) => D.specials[s.id]);
  const chests = ['bronze', 'silver', 'gold'].map((k) => {
    const tier = k === 'gold' && legendary ? 'legendary' : k;
    return { id: k, tier, at: CHESTS[k].at, ready: n >= CHESTS[k].at, opened: D.chests[k] || null };
  });
  const credits = r ? Object.values(r.days || {}).flatMap((d) => Object.values(d.chests || {})) : [];
  const pay = r?.pay || [];
  return {
    joined: !!r, handle: r?.handle || null, code: null, day, perDay: PER_DAY, gapSeconds: GAP,
    raids: D.raids.map((x) => ({ url: x.url, at: x.at, special: x.special || null })),
    specials: specials.map((s) => ({ id: s.id, icon: s.icon, en: s.en, de: s.de, ja: s.ja, zh: s.zh, nl: s.nl, done: !!D.specials[s.id] })),
    legendary, chests,
    credited: credits.reduce((a, c) => a + c.amount, 0),
    paid: pay.filter((p) => p.status === 'ok').reduce((a, p) => a + p.amount, 0),
    hold: r?.hold || null, streak: r ? streak(r) : 0, week: weekOf(r),
    odds: Object.fromEntries(Object.entries(CHESTS).map(([k, c]) => [k, { at: c.at, table: c.table, ev: Math.round(ev(c.table)) }])),
    rules: { tag: '#CoreRaiders', extra: '$CTN $XCB #CoreBlockchain $dOckie', perDay: PER_DAY },
    potToday: Math.max(0, DAILY() - (db.spent[day] || 0)) > 0,
    replies: D.raids.filter((x) => x.reply && !x.target).length, replyMax: REPLY_MAX,
    target: { handle: targetOf(day), hit: !!D.chests?.target, bonus: TARGET_BONUS() },
    tiktok: { linked: r?.tt || null, at: TT_AT, unlocked: n >= TT_AT, done: !!D.chests?.tiktok, url: D.chests?.tiktok?.url || null, prize: TT_PRIZE() },
  };
}
// this week against last week; `pace` = raids last week up to the same weekday and time, so a Monday is not compared with a whole week
export function weekOf(r, now = Date.now()) {
  const a = weekStart(now), b = weekStart(now - 7 * 86400_000), D = Object.entries(r?.days || {}), cur = D.filter(([d]) => d >= a), old = D.filter(([d]) => d >= b && d < a);
  const raids = (l) => l.reduce((n, [, x]) => n + (x.raids || []).length, 0), won = (l) => l.flatMap(([, x]) => Object.values(x.chests || {})).reduce((n, c) => n + c.amount, 0);
  return { raids: raids(cur), won: won(cur), lastRaids: raids(old), lastWon: won(old), pace: old.flatMap(([, x]) => x.raids || []).filter((x) => Date.parse(x.at) <= now - 7 * 86400_000).length };
}
function streak(r) {
  let n = 0, t = Date.now(); if (!(r.days?.[dayKey(t)]?.raids?.length)) t -= 86400_000;
  for (; r.days?.[dayKey(t)]?.raids?.length; t -= 86400_000) n++;
  return n;
}

// ---------- actions ----------
async function join(u, link) {
  if (db.users[u.id]) return;
  let handle = null;
  const lic = xOf(u.id);
  if (lic?.handle) handle = lic.handle; // the Core License X post already proved the account
  else {
    if (!link) throw new Error(`Post on X with ${'#CoreRaiders'} and your code ${xCode(u.id)}, then paste the link.`);
    const t = await fetchPost(link);
    const text = String(t.text || '').toLowerCase();
    if (!text.includes(xCode(u.id).toLowerCase())) throw new Error(`Your post must contain your code ${xCode(u.id)}.`);
    if (!text.includes(TAG)) throw new Error('Your post must contain #CoreRaiders.');
    handle = t.handle;
  }
  const owner = xOwner(handle);
  if (owner && owner !== u.id) throw new Error('This X account belongs to another Core ID.');
  if (Object.values(db.users).some((x) => x.handle === handle && x.id !== u.id)) throw new Error('This X account belongs to another Core ID.');
  db.users[u.id] = { id: u.id, handle, joinedAt: new Date().toISOString(), days: {} };
  save();
  pushJoin(db.users[u.id]);
}

async function raid(r, link) {
  const day = dayKey(), D = today(r, day);
  if (D.raids.length >= PER_DAY) throw new Error(`All ${PER_DAY} raids done today. New raids at midnight.`);
  const t = await fetchPost(link);
  if (t.handle !== r.handle) throw new Error(`This post is from @${t.handle}, your raider account is @${r.handle}.`);
  if (db.posts[t.id]) throw new Error('This post was already counted.');
  const at = Number(t.created_timestamp) * 1000;
  if (!at || dayKey(at) !== day) throw new Error('Only posts from today count (German time).');
  if (at < Date.parse(r.joinedAt) - 60_000) throw new Error('Only posts made after you joined count.');
  const text = String(t.text || '').toLowerCase();
  if (!text.includes(TAG)) throw new Error('Your post must contain #CoreRaiders.');
  const fremd = !!t.replying_to && String(t.replying_to).toLowerCase() !== r.handle; // reply under someone else's post
  const tgt = targetOf(day).toLowerCase();
  const onTarget = (fremd && String(t.replying_to).toLowerCase() === tgt) || String(t.quote?.author?.screen_name || '').toLowerCase() === tgt;
  if (fremd && !onTarget && D.raids.filter((x) => x.reply && !x.target).length >= REPLY_MAX) throw new Error(`Only ${REPLY_MAX} replies under other people's posts count per day (the daily target does not count toward them). Post on your own timeline, quote, or reply in your own thread.`);
  if (t.reposted_by) throw new Error('Reposts do not count, write your own post.');
  const sh = shingles(t);
  const mine = Object.values(r.days).flatMap((d) => d.raids).slice(-60);
  if (mine.some((x) => similar(sh, new Set(x.sh || [])) >= 0.6)) throw new Error('Too close to one of your earlier raids. Say something new.');
  const others = Object.values(db.users).filter((x) => x.id !== r.id).flatMap((x) => x.days?.[day]?.raids || []);
  if (others.some((x) => similar(sh, new Set(x.sh || [])) >= 0.6)) throw new Error('Too close to someone else\'s raid. Use your own words.');
  const last = D.raids.reduce((a, x) => Math.max(a, x.postedAt || 0), 0);
  if (last && Math.abs(at - last) < GAP * 1000) throw new Error(`Leave at least ${GAP / 60} minutes between two raids.`);
  if (specialsOf(day).some((s) => s.id === 'hooktime' && !D.specials.hooktime)) t._hookBest = hookBestOf(r.id, day);
  if (fremd && specialsOf(day).some((s) => s.id === 'reply' && !D.specials.reply)) t._replyFollowers = await replyFollowersOf(t);
  // the first open special of the day this post fulfils
  const sp = specialsOf(day).find((s) => !D.specials[s.id] && s.test(t, r.handle));
  const rec = { id: t.id, url: `https://x.com/${t.handle}/status/${t.id}`, at: new Date().toISOString(), postedAt: at, sh: [...sh], special: sp?.id, reply: fremd || undefined, target: onTarget || undefined };
  D.raids.push(rec); if (sp) D.specials[sp.id] = t.id;
  let bonus = 0;
  if (onTarget && !D.chests.target) {
    const total = Object.values(db.spent).reduce((a, v) => a + v, 0), b = TARGET_BONUS();
    if ((db.spent[day] || 0) + b <= DAILY() && total + b <= BUDGET()) { D.chests.target = { tier: 'target', amount: b, at: new Date().toISOString() }; db.spent[day] = (db.spent[day] || 0) + b; bonus = b; }
  }
  db.posts[t.id] = r.id; save();
  pushRaid(r, rec, D.raids.length);
  return { special: sp ? { id: sp.id, en: sp.en, de: sp.de } : null, target: onTarget, bonus };
}

function open(r, k) {
  if (!['bronze', 'silver', 'gold'].includes(k)) throw new Error('unknown chest');
  const day = dayKey(), D = today(r, day);
  if (D.chests[k]) return D.chests[k];
  if (D.raids.length < CHESTS[k].at) throw new Error(`This chest opens after ${CHESTS[k].at} raids.`);
  const tier = k === 'gold' && specialsOf(day).every((s) => D.specials[s.id]) ? 'legendary' : k;
  const total = Object.values(db.spent).reduce((a, v) => a + v, 0);
  const max = Math.max(...CHESTS[tier].table.map((x) => x[0]));
  if ((db.spent[day] || 0) + max > DAILY() || total + max > BUDGET()) throw new Error('The vault is empty for today. New raids and chests at midnight.');
  const amount = roll(CHESTS[tier].table);
  D.chests[k] = { tier, amount, at: new Date().toISOString() };
  db.spent[day] = (db.spent[day] || 0) + amount; save();
  return D.chests[k];
}

// ---------- weekly payout: Monday from 10:00 Berlin, everything credited before this Monday ----------
const weekStart = (t = Date.now()) => { const d = new Date(new Date(t).toLocaleString('en-US', { timeZone: 'Europe/Berlin' })); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.toLocaleDateString('sv'); };
let busy = false;
export async function raidersRound(force = false) {
  if (busy || !payoutEnabled()) return; busy = true;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Berlin' }));
    if (!force && !(now.getDay() === 1 && now.getHours() >= 10)) return;
    const upto = weekStart(); // days before this Monday
    for (const r of Object.values(db.users)) {
      r.pay ||= [];
      for (const it of r.pay.filter((x) => x.status === 'sent')) { const rc = await receipt(it.tx); if (rc) { it.status = rc.status === 'ok' ? 'ok' : 'failed'; it.block = rc.block; save(); } }
      if (r.pay.some((x) => x.status === 'sending' || x.status === 'failed')) { r.hold = 'admin'; save(); continue; }
      const due = Object.entries(r.days || {}).filter(([d]) => d < upto).flatMap(([d, D]) => Object.entries(D.chests || {}).filter(([, c]) => !c.paid).map(([k, c]) => ({ d, k, c })));
      if (!due.length) continue;
      if (r.review === 'blocked') { r.hold = 'blocked'; save(); continue; }
      const f = await farmOf(r.id).catch(() => ({ flags: [] }));
      if ((f.flags || []).length && r.review !== 'approved') { r.hold = 'review'; save(); continue; }
      // spot check: up to 3 random raids of those days must still be online
      if (r.review !== 'approved') {
        const posts = Object.entries(r.days).filter(([d]) => d < upto).flatMap(([, D]) => D.raids).filter((x) => !x.checked);
        const pick = posts.sort(() => Math.random() - 0.5).slice(0, 3); let gone = 0;
        for (const x of pick) { try { await fetchPost(x.url); x.checked = true; } catch (e) { if (/not found/i.test(e.message)) gone++; } await wait(800); }
        for (const [, D] of Object.entries(r.days).filter(([d]) => d < upto)) {
          const c = D.chests?.tiktok; if (!c || c.paid || c.checked) continue;
          try { await fetchTikTok(c.url); c.checked = true; } catch (e) { if (/not found/i.test(e.message)) gone++; } await wait(800);
        }
        if (gone) { r.hold = 'deleted_posts'; save(); continue; }
      }
      const amount = due.reduce((a, x) => a + x.c.amount, 0);
      const b = await balances();
      if (b.dockie < BigInt(amount) * 10n ** 18n || b.xcb < 10n ** 16n) { r.hold = 'wallet_low'; save(); console.log('[raiders] prize wallet too low'); break; }
      const it = { amount, week: upto, days: [...new Set(due.map((x) => x.d))], status: 'sending', sentAt: new Date().toISOString() };
      r.pay.push(it); for (const x of due) x.c.paid = upto; save(); // marked before sending: a crash leaves 'sending' → admin, never a double payment
      try { it.tx = await sendDockie(r.id, amount); it.status = 'sent'; save(); }
      catch (e) { it.status = e.unknown ? 'sending' : 'failed'; it.error = e.message; r.hold = 'admin'; save(); console.log('[raiders] send failed', r.id.slice(0, 8), e.message); continue; }
      let rc = null; for (let k = 0; k < 24 && !rc; k++) { await wait(5000); rc = await receipt(it.tx); }
      if (rc) { it.status = rc.status === 'ok' ? 'ok' : 'failed'; it.block = rc.block; }
      if (it.status === 'ok') { delete r.hold; console.log(`[raiders] ${amount} dOckie to ${r.id.slice(0, 8)} ok`); }
      save();
    }
  } finally { busy = false; }
}
setInterval(() => raidersRound().catch((e) => console.log('[raiders]', e.message)), 30 * 60_000).unref();

function admin(b) {
  const r = db.users[b.id];
  if (b.action === 'list') return Object.values(db.users).map((x) => ({ id: x.id, handle: x.handle, hold: x.hold || null, review: x.review || null, days: Object.keys(x.days || {}).length, credited: Object.values(x.days || {}).flatMap((d) => Object.values(d.chests || {})).reduce((a, c) => a + c.amount, 0), pay: x.pay || [] }));
  if (b.action === 'pay') { raidersRound(true).catch(() => {}); return { started: true }; }
  if (b.action === 'target_today') { const h = String(b.handle || '').replace(/^@/, '').trim(); if (!/^\w{1,15}$/.test(h)) throw new Error('bad handle'); db.targetDay = { day: dayKey(), handle: h }; save(); return { today: targetOf(dayKey()) }; }
  if (b.action === 'targets') { if (Array.isArray(b.list)) { db.targets = b.list.map((x) => String(x).replace(/^@/, '').trim()).filter((x) => /^\w{1,15}$/.test(x)); save(); } return { targets: targetsList(), today: targetOf(dayKey()) }; }
  if (!r) throw new Error('unknown id');
  if (b.action === 'special') { // credit a special of today by hand for an already counted raid (e.g. a check that failed by mistake)
    const day = dayKey(), D = today(r, day), sp = specialsOf(day).find((s) => s.id === b.special), rec = D.raids.find((x) => x.id === String(b.post));
    if (!sp) throw new Error('not a special of today'); if (!rec) throw new Error('post not among today\'s raids'); if (D.specials[sp.id]) throw new Error('special already done');
    D.specials[sp.id] = rec.id; rec.special = sp.id; save(); return { ok: true, specials: D.specials };
  }
  if (b.action === 'approve') r.review = 'approved'; else if (b.action === 'block') r.review = 'blocked'; else if (b.action === 'recheck') delete r.review;
  else if (b.action === 'resolved') { // admin checked the chain: nothing went out → credits due again
    for (const it of r.pay || []) if (it.status === 'sending' || it.status === 'failed') { it.status = 'void'; for (const d of it.days || []) for (const c of Object.values(r.days[d]?.chests || {})) if (c.paid === it.week) delete c.paid; }
  } else throw new Error('unknown action');
  delete r.hold; save(); return { ok: true };
}

// ---------- http ----------
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
function readJson(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const ch = [];
    req.on('data', (c) => { n += c.length; if (n > 8192) { reject(new Error('too large')); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', reject);
  });
}
const inflight = new Set(); // one action per raider at a time
export async function handleRaiders(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/raiders/api/')) return false;
  if (req.method === 'OPTIONS') { json(res, 204, {}); return true; }
  try {
    if (p === '/raiders/api/board') {
      const day = dayKey();
      const list = Object.values(db.users).map((r) => ({ handle: r.handle, raids: r.days?.[day]?.raids?.length || 0 })).sort((a, b) => b.raids - a.raids).slice(0, 40);
      json(res, 200, { day, raiders: Object.keys(db.users).length, today: list, target: await profileOf(targetOf(day)), potToday: Math.max(0, DAILY() - (db.spent[day] || 0)) > 0 });
      return true;
    }
    if (p === '/raiders/api/admin' && req.method === 'POST') {
      const b = await readJson(req);
      if (!adminOk(b.token)) { json(res, 403, { error: 'forbidden' }); return true; }
      json(res, 200, admin(b)); return true;
    }
    const u = authUser(req);
    if (!u) { json(res, 401, { error: 'Log in with CorePass first.' }); return true; }
    if (p === '/raiders/api/me') { const s = state(raider(u.id)); s.target = { ...s.target, ...(await profileOf(s.target.handle)) }; s.code = xCode(u.id); s.licenseX = xOf(u.id)?.handle || null; json(res, 200, s); return true; }
    if (req.method !== 'POST') { json(res, 405, { error: 'POST only' }); return true; }
    // Telegram channel is private: only people logged in with CorePass get a one-time invite link (bot protection)
    if (p === '/raiders/api/telegram') {
      if (!tgEnabled() || !process.env.RAIDERS_CHANNEL) { json(res, 503, { error: 'Telegram is not available right now.' }); return true; }
      const day = dayKey(); const L = ((db.tg ||= {})[u.id] ||= {});
      if ((L[day] || 0) >= 3) { json(res, 429, { error: 'You already got 3 invite links today. Use the last one or try tomorrow.' }); return true; }
      const r = await tgCall('createChatInviteLink', { chat_id: process.env.RAIDERS_CHANNEL, name: 'core ' + u.id.slice(0, 6) + '…' + u.id.slice(-4), member_limit: 1, expire_date: Math.floor(Date.now() / 1000) + 15 * 60 });
      L[day] = (L[day] || 0) + 1; save();
      json(res, 200, { link: r.invite_link, expiresInMinutes: 15 }); return true;
    }
    if (inflight.has(u.id)) { json(res, 429, { error: 'One moment, the last action is still running.' }); return true; }
    inflight.add(u.id);
    try {
      const b = await readJson(req);
      if (p === '/raiders/api/join') { await join(u, b.link); json(res, 200, state(raider(u.id))); return true; }
      const r = raider(u.id);
      if (!r) { json(res, 400, { error: 'Join the Core Raiders first.' }); return true; }
      if (r.review === 'blocked') { json(res, 403, { error: 'This raider account is blocked.' }); return true; }
      if (p === '/raiders/api/raid') { const x = await raid(r, b.link); json(res, 200, { ...state(r), added: x }); return true; }
      if (p === '/raiders/api/tiktok/link') { await ttLink(u, r, b.link); json(res, 200, state(r)); return true; }
      if (p === '/raiders/api/tiktok') { const c = await ttMission(r, b.link); json(res, 200, { ...state(r), tiktokDone: c }); return true; }
      if (p === '/raiders/api/open') { const c = open(r, String(b.tier || '')); json(res, 200, { ...state(r), opened: c }); return true; }
    } finally { inflight.delete(u.id); }
    json(res, 404, { error: 'not found' }); return true;
  } catch (e) {
    json(res, 400, { error: e.message }); return true;
  }
}
