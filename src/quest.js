// Core License ("Core-Führerschein"): learn Core step by step, every step verified, points and levels.
// UI: dockie.coredrop.fun/license/. API here (CORS open, Bearer token auth after CorePass login).
// Rewards: credited per level and paid automatically from the prize wallet once the Core ID is CorePass-verified
// and the farm check is clean (flagged IDs wait for the admin). Budget caps: LICENSE_BUDGET total, LICENSE_DAILY per day.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { sendDockie, receipt, balances, payoutEnabled } from './payout.js';
import { rpc, hexToBig, hexToNum, eventTopic, SEL, TOPIC_TRANSFER } from './core.js';
import { BURN, adminOk } from './wall.js';
import { callbackUrl, loginCallbackUrl } from './callbacks.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.QUEST_DATA || path.join(HERE, '..', 'data', 'quest.json');
const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const TOPIC_APPROVAL = eventTopic('Approval(address,address,uint256)');
const X_TAG = (process.env.QUEST_X_TAG || '#dOckie').toLowerCase();

// ---------- quests ----------
export const QUESTS = [
  { id: 'login', level: 1, points: 10, title: 'Log in with CorePass', how: 'Scan the login QR with CorePass. This proves you own your Core ID.', kind: 'auto' },
  { id: 'quiz_basics', level: 1, points: 20, title: 'Core basics quiz', how: 'XCB, ore, energy, addresses: 5 questions.', kind: 'quiz' },
  { id: 'first_tx', level: 1, points: 20, title: 'Send your first transaction', how: 'Any transaction from your Core ID (even a tiny transfer to yourself). Needs a little XCB for the fee.', kind: 'chain' },
  { id: 'quiz_security', level: 2, points: 30, title: 'Security quiz', how: 'Seed phrase, approvals, fake tokens, address poisoning: 5 questions.', kind: 'quiz' },
  { id: 'token_send', level: 2, points: 20, title: 'Send a token', how: 'Send any CBC20 token (CTN, dOckie …) to someone, or to yourself.', kind: 'chain' },
  { id: 'approve_revoke', level: 2, points: 40, title: 'Approve, then revoke', how: 'Give a test approval and take it back. The practice QRs below move no funds: they only set and remove a permission.', kind: 'chain' },
  { id: 'ai', level: 2, points: 40, title: 'Connect your AI to Core', how: 'Add https://mcp.coredrop.fun/mcp to Claude or ChatGPT and ask: "Give me my coredrop quest code for <your Core ID>". Enter the code here.', kind: 'code' },
  { id: 'x_post', level: 3, points: 30, title: 'Tell X about Core', how: `Post on X in your own words about Core or dOckie, include ${process.env.QUEST_X_TAG || '#dOckie'} and your personal code, then paste the link.`, kind: 'x' },
  { id: 'callout', level: 3, points: 30, title: 'Make your first call on CalloutCore', how: 'Call what happens next on Core: free predictions, settled by the chain. Go to callout.coredrop.fun.', kind: 'chain' },
  { id: 'wall', level: 3, points: 30, title: 'Leave your mark on the dOckie Wall', how: 'Post a message on dockie.coredrop.fun/wall (burns 1,000 dOckie).', kind: 'chain' },
];
export const LEVELS = [
  { level: 1, name: 'Learner', reward: 2000 },
  { level: 2, name: 'Licensed', reward: 8000 },
  { level: 3, name: 'Ambassador', reward: 12000 },
];

const QUIZ = {
  quiz_basics: [
    { q: 'What is the native coin of Core Blockchain?', a: ['XCB', 'CTN', 'ETH', 'dOckie'], ok: 0 },
    { q: 'How many ore are 1 XCB?', a: ['100', '10^9', '10^18', '1,000,000'], ok: 2 },
    { q: 'What does "energy" mean on Core?', a: ['Mining power', 'The fee unit for transactions (like gas)', 'A staking reward', 'A token'], ok: 1 },
    { q: 'A Core mainnet address starts with …', a: ['0x', 'cb', 'ab', 'xcb:'], ok: 1 },
    { q: 'Where are your keys when you use CorePass?', a: ['On the coredrop server', 'In CorePass on your phone', 'In your AI assistant', 'On the blockchain'], ok: 1 },
  ],
  quiz_security: [
    { q: 'Someone from "support" asks for your seed phrase to fix a problem. You …', a: ['Send it, they are support', 'Send half of it', 'Never share it with anyone', 'Send it encrypted'], ok: 2 },
    { q: 'What does an UNLIMITED token approval allow?', a: ['Nothing until you confirm again', 'The approved contract can take any amount of that token from you at any time', 'Only one transfer', 'It doubles your tokens'], ok: 1 },
    { q: 'A token is called "CTN" but is not in the official Core token list. It is …', a: ['Surely the real CTN', 'Possibly a fake: anyone can name a token anything', 'A newer version', 'Safer than the original'], ok: 1 },
    { q: 'An address in your history starts and ends like one you paid before, but the middle differs. This is …', a: ['Normal', 'Address poisoning: a lookalike to trick you', 'A checksum', 'A new wallet of the same person'], ok: 1 },
    { q: 'You no longer use an app you once approved. Best move?', a: ['Ignore it', 'Revoke the approval', 'Send it more tokens', 'Create a new seed phrase every day'], ok: 1 },
  ],
};

// ---------- store ----------
let db = { users: {}, tokens: {}, xUsed: {} };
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
const user = (id) => (db.users[id] ||= { id, done: {}, createdAt: new Date().toISOString(), quizFails: {} });
const markDone = (u, q) => { if (!u.done[q]) { u.done[q] = new Date().toISOString(); save(); } };

// ---------- secrets / codes ----------
function secret() {
  if (!process.env.QUEST_SECRET || process.env.QUEST_SECRET.length < 20) throw new Error('Quest service is not configured');
  return process.env.QUEST_SECRET;
}
const hmac = (kind, id) => crypto.createHmac('sha256', secret()).update(kind + ':' + id.toLowerCase()).digest('hex');
/** Code the MCP hands out for an address (proves the user's AI called the MCP for that address). */
export const aiCode = (address) => 'AI-' + hmac('ai', address).slice(0, 8).toUpperCase();
export const xCode = (address) => 'CORE-' + hmac('x', address).slice(0, 6).toUpperCase();

// ---------- CorePass login (Ed448 over SHA3-256(session bytes); pubkey must hash to the Core ID) ----------
function icanChecksum(bban, prefix) {
  const s = (bban + prefix + '00').toUpperCase().split('').map((ch) => { const c = ch.charCodeAt(0); return c >= 65 ? String(c - 55) : ch; }).join('');
  let mod = 0; for (const d of s) mod = (mod * 10 + Number(d)) % 97;
  return String(98 - mod).padStart(2, '0');
}
export function verifyLogin(signatureHex, session, coreId) {
  try {
    const all = Buffer.from(String(signatureHex || '').replace(/^0x/, ''), 'hex');
    if (all.length !== 171 || !/^[0-9a-f]{32}$/.test(session)) return false;
    const sig = all.subarray(0, 114); const pub = all.subarray(114);
    const id = String(coreId || '').toLowerCase();
    const bban = crypto.createHash('sha3-256').update(pub).digest('hex').slice(-40);
    if (id.slice(0, 2) + icanChecksum(bban, id.slice(0, 2)) + bban !== id || id.slice(0, 2) !== 'cb') return false;
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed448', x: pub.toString('base64url') }, format: 'jwk' });
    return crypto.verify(null, crypto.createHash('sha3-256').update(Buffer.from(session, 'hex')).digest(), key, sig);
  } catch { return false; }
}
const loginSessions = new Map(); // session → {status, coreId, at}
setInterval(() => { const t = Date.now(); for (const [k, v] of loginSessions) if (t - v.at > 15 * 60_000) loginSessions.delete(k); }, 60_000).unref();

export function authUser(req) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const rec = t && db.tokens[crypto.createHash('sha256').update(t).digest('hex')];
  if (!rec || Date.now() > rec.exp) return null;
  return user(rec.id);
}

// ---------- on-chain checks (cached per user) ----------
const chainCache = new Map();
async function chainChecks(u) {
  const c = chainCache.get(u.id);
  if (c && Date.now() - c.at < 30_000) return;
  chainCache.set(u.id, { at: Date.now() });
  const pad = '0x' + u.id.padStart(64, '0');
  const [nonce, sent, approvals] = await Promise.all([
    rpc('xcb_getTransactionCount', [u.id, 'latest']).catch(() => '0x0'),
    rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', topics: [TOPIC_TRANSFER, pad] }]).catch(() => []),
    rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', topics: [TOPIC_APPROVAL, pad] }]).catch(() => []),
  ]);
  if (hexToNum(nonce) > 0) markDone(u, 'first_tx');
  if (sent.length) markDone(u, 'token_send');
  // approve → later revoke (value 0) for the same token + spender
  const seen = new Map();
  for (const l of approvals) {
    const k = String(l.address).toLowerCase() + String(l.topics[2]).slice(-44);
    const v = BigInt(String(l.data || '0x0').slice(0, 66));
    if (v > 0n) seen.set(k, true);
    else if (seen.get(k)) { markDone(u, 'approve_revoke'); break; }
  }
  try {
    const oracle = JSON.parse(fs.readFileSync(process.env.ORACLE_DATA || path.join(path.dirname(DATA), 'oracle.json'), 'utf8'));
    if (Object.values(oracle.tips || {}).some((t) => t[u.id])) markDone(u, 'callout');
  } catch { /* no calls yet */ }
  try {
    const wall = JSON.parse(fs.readFileSync(path.join(path.dirname(DATA), 'wall.json'), 'utf8'));
    if (wall.some((p) => p.from === u.id && !p.hidden)) markDone(u, 'wall');
  } catch { /* no wall yet */ }
}

function progress(u) {
  const points = QUESTS.reduce((s, q) => s + (u.done[q.id] ? q.points : 0), 0);
  const levels = LEVELS.map((L) => ({ ...L, complete: QUESTS.filter((q) => q.level === L.level).every((q) => u.done[q.id]) }));
  let reached = 0; for (const L of levels) { if (L.complete) reached = L.level; else break; }
  return {
    coreId: u.id, points, level: reached, levelName: reached ? LEVELS[reached - 1].name : 'Not started',
    credited: levels.filter((L) => L.level <= reached).reduce((s, L) => s + L.reward, 0),
    paid: paidOf(u), payout: payStatus(u), xCode: xCode(u.id),
    quests: QUESTS.map((q) => ({ ...q, done: !!u.done[q.id], doneAt: u.done[q.id] || null, ...(q.kind === 'quiz' ? { questions: QUIZ[q.id].map(({ q: qq, a }) => ({ q: qq, a })) } : {}) })),
    levels,
  };
}

// ---------- X post check (public fxtwitter API) ----------
async function checkX(u, link) {
  const m = String(link || '').match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/);
  if (!m) throw new Error('Paste the link of your post (https://x.com/…/status/…).');
  const r = await fetch(`https://api.fxtwitter.com/${m[1]}/status/${m[2]}`, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'coredrop-quest' } });
  if (!r.ok) throw new Error('Could not load that post. Is it public?');
  const t = (await r.json()).tweet;
  if (!t) throw new Error('Post not found.');
  const text = String(t.text || '').toLowerCase();
  const handle = String(t.author?.screen_name || '').toLowerCase();
  if (!text.includes(xCode(u.id).toLowerCase())) throw new Error(`Your post must contain your code ${xCode(u.id)}.`);
  if (!text.includes(X_TAG)) throw new Error(`Your post must contain ${X_TAG}.`);
  if (db.xUsed[handle] && db.xUsed[handle] !== u.id) throw new Error('This X account was already used by another Core ID.');
  db.xUsed[handle] = u.id; u.x = { handle, url: link };
  markDone(u, 'x_post');
}

// ---------- practice approvals (move no funds: approve/revoke the burn address for 1 dOckie) ----------
async function practice(kind) {
  const price = hexToBig(await rpc('xcb_energyPrice')).toString();
  const amount = kind === 'approve' ? (10n ** 18n) : 0n;
  const data = SEL.approve + BURN.padStart(64, '0') + amount.toString(16).padStart(64, '0');
  const uri = `corepass:tx/?val=0&to=${DOCKIE}&data=${data}&ep=${price}&el=60000&conn=${encodeURIComponent(callbackUrl(crypto.randomBytes(12).toString('hex')))}&type=callback`;
  return { corepass: uri, qr: await QRCode.toString(uri, { type: 'svg', margin: 1, color: { dark: '#020617', light: '#ffffff' } }) };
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

export async function handleQuest(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/quest')) return false;
  try {
    if (p === '/quest/api/login' && req.method === 'POST') {
      const session = crypto.randomBytes(16).toString('hex');
      loginSessions.set(session, { status: 'pending', at: Date.now() });
      // QR (scanned from another device): CorePass POSTs to the callback. The "/" after login matters: without it CorePass reports "Invalid Core ID".
      const uri = `corepass:login/?sess=${session}&conn=${encodeURIComponent(loginCallbackUrl())}&type=callback`;
      // Same phone: app-link, CorePass sends the browser back to the page with ?signature&session&coreID, the page posts them to the callback.
      const back = new URL(String(url.searchParams.get('return') || 'https://dockie.coredrop.fun/license/'));
      if (back.protocol !== 'https:' || !/(^|\.)coredrop\.fun$/.test(back.hostname)) throw new Error('bad return url');
      back.search = ''; back.hash = '';
      const app = `corepass:login/?sess=${session}&conn=${encodeURIComponent(back.toString())}&type=app-link`;
      json(res, 200, { session, corepass: uri, app, qr: await QRCode.toString(uri, { type: 'svg', margin: 1, color: { dark: '#020617', light: '#ffffff' } }) });
      return true;
    }
    if (p === '/quest/login-callback' && req.method === 'POST') {
      const b = await readJson(req);
      const session = String(b.session || ''); const coreId = String(b.coreID || b.coreId || '').toLowerCase();
      const s = loginSessions.get(session);
      if (s && verifyLogin(b.signature, session, coreId)) {
        s.status = 'ok'; s.coreId = coreId;
        json(res, 200, { ok: true });
      } else {
        console.log('[quest-login] rejected', JSON.stringify({ session: session.slice(0, 8), known: !!s, coreId, sigLen: String(b.signature || '').length }));
        json(res, 401, { ok: false });
      }
      return true;
    }
    if (p.startsWith('/quest/api/login/') && req.method === 'GET') {
      const s = loginSessions.get(p.split('/').pop());
      if (!s) { json(res, 200, { status: 'expired' }); return true; }
      if (s.status !== 'ok') { json(res, 200, { status: 'pending' }); return true; }
      loginSessions.delete(p.split('/').pop());
      const token = crypto.randomBytes(32).toString('hex');
      db.tokens[crypto.createHash('sha256').update(token).digest('hex')] = { id: s.coreId, exp: Date.now() + 30 * 86400_000 };
      const u = user(s.coreId); markDone(u, 'login');
      { const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket.remoteAddress || '').split(',')[0].trim(); if (ip) { const h = crypto.createHash('sha256').update('cl-ip:' + ip).digest('hex').slice(0, 16); u.ips = [...new Set([...(u.ips || []), h])].slice(-5); } }
      save();
      json(res, 200, { status: 'ok', token, coreId: s.coreId });
      return true;
    }
    if (p === '/quest/api/quests' && req.method === 'GET') { json(res, 200, { quests: QUESTS, levels: LEVELS }); return true; }
    if (p === '/quest/api/leaderboard' && req.method === 'GET') {
      const rows = Object.values(db.users).map((u) => ({ id: u.id, ...(() => { const pr = progress(u); return { points: pr.points, level: pr.level }; })() }))
        .sort((a, b) => b.points - a.points).slice(0, 50).map((r) => ({ who: r.id.slice(0, 6) + '…' + r.id.slice(-4), points: r.points, level: r.level }));
      json(res, 200, { leaderboard: rows, players: Object.keys(db.users).length });
      return true;
    }
    if (p === '/quest/api/practice' && req.method === 'GET') {
      const kind = url.searchParams.get('kind') === 'revoke' ? 'revoke' : 'approve';
      json(res, 200, await practice(kind)); return true;
    }
    if (p === '/quest/admin/review' && req.method === 'POST') {
      const t = url.searchParams.get('token');
      if (!adminOk(t)) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Forbidden'); return true; }
      licenseReview(url.searchParams.get('id'), url.searchParams.get('v'));
      res.writeHead(303, { location: '/quest/admin?token=' + encodeURIComponent(t) }); res.end(); return true;
    }
    if (p === '/quest/admin' && req.method === 'GET') {
      const t = url.searchParams.get('token');
      if (!adminOk(t)) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Forbidden'); return true; }
      const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const btn = (id, v, label) => `<form method=post action="/quest/admin/review?token=${encodeURIComponent(t)}&id=${id}&v=${v}" style="display:inline"><button>${label}</button></form>`;
      const FLAG = { new_id: 'Wallet < 7 Tage', shared_funder: 'gleicher XCB-Absender wie 2+ andere', shared_connection: 'gleiche Verbindung wie 2+ andere', too_fast: 'alles in < 10 Min.' };
      const rows = questOverview().map((r) => `<tr><td style="font-family:monospace">${esc(r.id)}</td><td>${r.points}</td><td>${r.level}</td><td>${r.credited.toLocaleString('en')}</td><td>${r.paid.toLocaleString('en')}</td><td><b>${esc(r.status)}</b>${r.review ? ' (' + esc(r.review) + ')' : ''}</td><td style="color:#f87171">${r.flags.map((f) => esc(FLAG[f] || f)).join('<br>')}</td><td>${r.ageDays ?? '?'}</td><td style="font-family:monospace">${esc(r.funder ? r.funder.slice(0, 8) + '…' + r.funder.slice(-4) : '')}</td><td>${esc(r.x || '')}</td><td>${btn(esc(r.id), 'approve', 'Freigeben')} ${btn(esc(r.id), 'block', 'Sperren')} ${btn(esc(r.id), 'recheck', 'Neu prüfen')} ${r.status === 'admin' ? btn(esc(r.id), 'resolved', 'Chain geprüft, nichts raus') : ''}</td></tr>`).join('');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
      res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Core License admin</title><style>body{font:14px system-ui;background:#0b0f19;color:#e5e7eb;padding:16px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #333;padding:6px;text-align:left}</style><h2>Core License · ${questOverview().length} players</h2><p style='color:#9ca3af;font-size:12px'>Auszahlung: paid = alles raus · queued = kommt in der nächsten Runde (alle 10 Min.) · waiting_verification = CorePass-Key fehlt noch · not_verified = kein verifizierter Ausweis · review = Farm-Hinweis, wartet auf dich · admin = Überweisung unklar, erst auf blockindex prüfen · budget / daily_limit / wallet_low = Grenze erreicht · blocked = gesperrt</p><table><tr><th>Core ID</th><th>Points</th><th>Level</th><th>Credited dOckie</th><th>Paid</th><th>Auszahlung</th><th>Farm-Hinweise</th><th>Alter (Tage)</th><th>Erster XCB von</th><th>X</th><th></th></tr>${rows}</table>`);
      return true;
    }
    // ---- authenticated ----
    const u = authUser(req);
    if (p.startsWith('/quest/api/') && !u) { json(res, 401, { error: 'Please log in with CorePass.' }); return true; }
    if (p === '/quest/api/me' && req.method === 'GET') { await chainChecks(u); json(res, 200, progress(u)); return true; }
    if (p === '/quest/api/quiz' && req.method === 'POST') {
      const b = await readJson(req); const qz = QUIZ[b.quiz];
      if (!qz) throw new Error('Unknown quiz');
      const wrong = qz.map((x, i) => (Number(b.answers?.[i]) === x.ok ? null : i)).filter((x) => x !== null);
      if (!wrong.length) markDone(u, b.quiz);
      else { u.quizFails[b.quiz] = (u.quizFails[b.quiz] || 0) + 1; save(); }
      json(res, 200, { passed: !wrong.length, wrong: wrong.length });
      return true;
    }
    if (p === '/quest/api/ai' && req.method === 'POST') {
      const b = await readJson(req);
      if (String(b.code || '').trim().toUpperCase() !== aiCode(u.id)) throw new Error('That code does not match your Core ID. Ask your AI again with your exact Core ID.');
      markDone(u, 'ai'); json(res, 200, { ok: true }); return true;
    }
    if (p === '/quest/api/x' && req.method === 'POST') { const b = await readJson(req); await checkX(u, b.url); json(res, 200, { ok: true }); return true; }
    if (p === '/quest/api/logout' && req.method === 'POST') {
      const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      delete db.tokens[crypto.createHash('sha256').update(t).digest('hex')]; save(); json(res, 200, { ok: true }); return true;
    }
  } catch (e) { json(res, 400, { error: String(e?.message || e) }); return true; }
  return false;
}

/** For the admin: everyone with points, credited and paid rewards. */
export function questOverview() {
  return Object.values(db.users).map((u) => { const pr = progress(u); return { id: u.id, points: pr.points, level: pr.level, credited: pr.credited, paid: pr.paid, x: u.x?.handle || null, status: pr.payout, flags: u.farm?.flags || [], funder: u.farm?.funder || null, ageDays: u.farm?.ageDays ?? null, review: u.review || null }; })
    .sort((a, b) => b.points - a.points);
}


// ---------- automatic level payouts + farm check ----------
var verifier; // no initializer: it must not wipe a value set earlier; // (var: oracle.js may call setVerifier before this module finished loading) set by oracle.js: (coreId) => true | false | null (null = CorePass key not set yet)
export function setVerifier(fn) { verifier = fn; }
export const verifyCoreId = async (id) => { try { return verifier ? await verifier(id) : null; } catch { return null; } };
/** Core Raiders: which Core ID owns an X handle (from the License post), and the License X link of an id. */
export const xOwner = (handle) => db.xUsed[String(handle || '').toLowerCase()] || null;
export const xOf = (id) => db.users[id]?.x || null;
/** For the CalloutCore referral payouts: farm signals of an id and whether two ids shared a connection. */
export async function farmOf(id) { const u = db.users[id]; return u ? farmCheck(u) : { flags: [] }; }
export function sharedConnection(a, b) { const A = db.users[a]?.ips || [], B = db.users[b]?.ips || []; return A.some((h) => B.includes(h)); }
const BUDGET = () => Number(process.env.LICENSE_BUDGET || 1_000_000);
const DAILY = () => Number(process.env.LICENSE_DAILY || 150_000);
const payItems = () => Object.values(db.users).flatMap((u) => (u.pay || []).map((it) => ({ u, it })));
function paidOf(u) { return (u.pay || []).filter((it) => it.status === 'ok' && !it.manual).reduce((a, it) => a + it.amount, 0) + (u.paid || 0); } // manual items = the old hand-paid u.paid, counted once
function payStatus(u) {
  const reached = progress0(u); if (!reached) return 'none';
  if (u.review === 'blocked') return 'blocked';
  const open = (u.pay || []).filter((it) => it.status !== 'ok');
  if (!open.length && (u.pay || []).length >= reached) return 'paid';
  return u.hold || 'queued';
}
function progress0(u) { let r = 0; for (const L of LEVELS) { if (QUESTS.filter((q) => q.level === L.level).every((q) => u.done[q.id])) r = L.level; else break; } return r; }

const BB = 'https://blockindex.net/api/v2/address/';
async function farmCheck(u) {
  if (u.farm && Date.now() - u.farm.at < 6 * 3600_000) return u.farm;
  const f = { at: Date.now(), flags: [], funder: null, ageDays: null };
  try {
    const head = await (await fetch(BB + u.id + '?details=txs&pageSize=1&page=1', { signal: AbortSignal.timeout(15000) })).json();
    const n = Number(head.totalPages || 0);
    if (n) {
      const last = await (await fetch(BB + u.id + '?details=txs&pageSize=1&page=' + n, { signal: AbortSignal.timeout(15000) })).json();
      const tx = last.transactions?.[0];
      if (tx) {
        f.ageDays = Math.floor((Date.now() / 1000 - tx.blockTime) / 86400);
        const from = tx.vin?.[0]?.addresses?.[0];
        if (from && from.toLowerCase() !== u.id.toLowerCase()) f.funder = from.toLowerCase();
      }
    }
  } catch { f.error = 'explorer unreachable'; }
  if (f.ageDays !== null && f.ageDays < 7) f.flags.push('new_id');
  const others = Object.values(db.users).filter((o) => o.id !== u.id && progress0(o) > 0);
  if (f.funder) { const same = others.filter((o) => o.farm?.funder === f.funder).length; if (same >= 2) f.flags.push('shared_funder'); }
  if (u.ips?.length) { const same = others.filter((o) => (o.ips || []).some((h) => u.ips.includes(h))).length; if (same >= 2) f.flags.push('shared_connection'); }
  const ts = Object.values(u.done).map((d) => Date.parse(d)).filter(Number.isFinite);
  if (ts.length >= QUESTS.length && Math.max(...ts) - Math.min(...ts) < 10 * 60_000) f.flags.push('too_fast');
  u.farm = f; save(); return f;
}

/** Queue new level rewards, then pay what may be paid. One round at a time. */
let licBusy = false;
async function licenseRound() {
  if (licBusy || !payoutEnabled()) return; licBusy = true;
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    for (const u of Object.values(db.users)) {
      const reached = progress0(u); if (!reached) continue;
      u.pay ||= [];
      for (const L of LEVELS) if (L.level <= reached && !u.pay.some((it) => it.level === L.level)) {
        // rewards paid by hand before this existed count as already paid, level by level
        const prePaid = (u.paid || 0) >= LEVELS.filter((x) => x.level <= L.level).reduce((a, x) => a + x.reward, 0);
        u.pay.push({ level: L.level, amount: L.reward, status: prePaid ? 'ok' : 'pending', manual: prePaid || undefined, at: new Date().toISOString() });
      }
      save();
      const open = u.pay.filter((it) => it.status !== 'ok'); if (!open.length) { delete u.hold; continue; }
      if (u.review === 'blocked') { u.hold = 'blocked'; continue; }
      // resume anything that was already on its way
      for (const it of open.filter((x) => x.status === 'sent')) {
        const r = await receipt(it.tx); if (r) { it.status = r.status === 'ok' ? 'ok' : 'failed'; it.block = r.block; save(); }
      }
      if (open.some((x) => x.status === 'sending' || x.status === 'failed')) { u.hold = 'admin'; save(); continue; } // never resend blindly
      let ok = null; try { ok = verifier ? await verifier(u.id) : null; } catch { ok = null; }
      if (ok === null && u.handVerified) ok = true; // 18.12. (Flo): released by hand while the CorePass key is missing; the farm check below still runs
      if (ok === null) { u.hold = 'waiting_verification'; continue; }
      if (ok === false) { u.hold = 'not_verified'; continue; }
      const f = await farmCheck(u);
      if (f.flags.length && u.review !== 'approved') { u.hold = 'review'; save(); continue; }
      for (const it of u.pay.filter((x) => x.status === 'pending')) {
        const all = payItems(); const day = Date.now() - 86400_000;
        const spent = all.filter(({ it: x }) => !x.manual && ['ok', 'sent', 'sending'].includes(x.status)).reduce((a, { it: x }) => a + x.amount, 0);
        const today = all.filter(({ it: x }) => !x.manual && ['ok', 'sent', 'sending'].includes(x.status) && Date.parse(x.sentAt || 0) > day).reduce((a, { it: x }) => a + x.amount, 0);
        if (spent + it.amount > BUDGET()) { u.hold = 'budget'; break; }
        if (today + it.amount > DAILY()) { u.hold = 'daily_limit'; break; }
        const b = await balances();
        if (b.dockie < BigInt(it.amount) * 10n ** 18n || b.xcb < 10n ** 16n) { u.hold = 'wallet_low'; console.log('[license] prize wallet too low'); break; }
        it.status = 'sending'; it.sentAt = new Date().toISOString(); save(); // written before sending: a crash leaves 'sending' → admin, never a double payment
        try { it.tx = await sendDockie(u.id, it.amount); it.status = 'sent'; save(); }
        catch (e) { it.status = e.unknown ? 'sending' : 'failed'; it.error = e.message; u.hold = 'admin'; save(); console.log('[license] send failed', u.id.slice(0, 8), e.message); break; }
        let r = null; for (let k = 0; k < 24 && !r; k++) { await wait(5000); r = await receipt(it.tx); }
        if (r) { it.status = r.status === 'ok' ? 'ok' : 'failed'; it.block = r.block; save(); }
        if (it.status === 'ok') console.log(`[license] level ${it.level}: ${it.amount} dOckie to ${u.id.slice(0, 8)} ok`);
        else break;
      }
      if (!u.pay.some((x) => x.status !== 'ok')) delete u.hold;
      save();
    }
  } finally { licBusy = false; }
}
setTimeout(() => licenseRound().catch((e) => console.log('[license]', e.message)), 60_000).unref();
setInterval(() => licenseRound().catch((e) => console.log('[license]', e.message)), 10 * 60_000).unref();
export function licenseReview(id, verdict) {
  const u = db.users[id]; if (!u) throw new Error('unknown id');
  if (verdict === 'approve') u.review = 'approved'; else if (verdict === 'block') u.review = 'blocked'; else if (verdict === 'recheck') { delete u.farm; delete u.review; }
  else if (verdict === 'release') u.handVerified = new Date().toISOString();
  else if (verdict === 'resolved') { for (const it of u.pay || []) if (it.status === 'sending' || it.status === 'failed') it.status = 'pending'; } // admin checked the chain: nothing went out
  else throw new Error('unknown verdict');
  delete u.hold; save(); licenseRound().catch(() => {});
}
export { licenseRound };
