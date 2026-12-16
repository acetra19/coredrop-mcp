// The dOckie Wall: post a short message by burning dOckie (sending it to an address nobody controls).
// UI lives on coredrop.fun/wall/; this is its API (CORS open):
//   GET  /wall/api/posts            → {posts, totalBurned, burnAddress, price}
//   POST /wall/api/draft {text,name,amount} → {requestId, qr, corepass}
//   GET  /wall/api/status?req=      → {status, post?}
//   GET  /wall/admin?token=         moderation page (hide / unhide)
//   POST /wall/api/moderate {token,id,hidden}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { rpc, hexToBig, hexToNum, parseUnits, formatUnits, SEL, TOPIC_TRANSFER } from './core.js';
import { newRequestId, callbackUrl, remember, lookup, isRequestId } from './callbacks.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.WALL_DATA || path.join(HERE, '..', 'data', 'wall.json');
export const BURN = 'cb79000000000000000000000000000000000000dead';
const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const PRICE = 1000n; // dOckie per post (minimum)
const MAX_TEXT = 200;
const MAX_NAME = 32;

let posts = [];
try { posts = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { posts = []; }
const save = () => {
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(posts, null, 1));
  fs.renameSync(DATA + '.tmp', DATA);
};
// Drafts live on disk, so a post still appears after a server restart or when the page was closed before the burn confirmed.
const DRAFTS = DATA.replace(/\.json$/, '') + '-drafts.json';
const drafts = new Map(); // requestId → {text, name, amount, at, startBlock, data, txHash?}
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(DRAFTS, 'utf8')))) drafts.set(k, v); } catch { /* none yet */ }
const saveDrafts = () => { try { fs.mkdirSync(path.dirname(DRAFTS), { recursive: true }); fs.writeFileSync(DRAFTS + '.tmp', JSON.stringify(Object.fromEntries(drafts))); fs.renameSync(DRAFTS + '.tmp', DRAFTS); } catch (e) { console.error('[wall] drafts save', e.message); } };
const usedTx = new Set(posts.map((p) => p.tx));

const clean = (s, max) => String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function readJson(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const ch = [];
    req.on('data', (c) => { n += c.length; if (n > 8192) { reject(new Error('too large')); req.destroy(); } else ch.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
export function adminOk(token) {
  const want = process.env.WALL_ADMIN_TOKEN || '';
  if (want.length < 20 || typeof token !== 'string') return false;
  const a = Buffer.from(token); const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

let burnCache = { at: 0, total: '0' };
export async function totalBurned() {
  if (Date.now() - burnCache.at < 60_000) return burnCache.total;
  try {
    const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: DOCKIE, topics: [TOPIC_TRANSFER, null, '0x' + BURN.padStart(64, '0')] }]);
    const sum = logs.reduce((s, l) => s + BigInt(String(l.data || '0x0').slice(0, 66)), 0n);
    burnCache = { at: Date.now(), total: formatUnits(sum, 18) };
  } catch { /* keep last */ }
  return burnCache.total;
}

const publicPost = (p) => ({ id: p.id, text: p.text, name: p.name, amount: p.amount, from: p.from, tx: p.tx, time: p.time });

async function draft(body) {
  const text = clean(body.text, MAX_TEXT);
  const name = clean(body.name, MAX_NAME);
  if (text.length < 2) throw new Error('Write a message first.');
  const amount = BigInt(Math.max(Number(PRICE), Math.floor(Number(body.amount) || Number(PRICE))));
  if (amount > 1_000_000_000n) throw new Error('Amount too large.');
  const raw = parseUnits(amount.toString(), 18);
  const price = hexToBig(await rpc('xcb_energyPrice')).toString();
  const requestId = newRequestId();
  const deadline = Math.floor(Date.now() / 1000) + 30 * 60;
  const data = SEL.transfer + BURN.padStart(64, '0') + raw.toString(16).padStart(64, '0');
  const uri = `corepass:tx/?val=0&to=${DOCKIE}&data=${data}&ep=${price}&el=100000`
    + `&conn=${encodeURIComponent(callbackUrl(requestId))}&dl=${deadline}&type=callback`;
  const startBlock = hexToNum(await rpc('xcb_blockNumber'));
  remember(requestId, { expect: { to: DOCKIE, input: data, value: '0' }, recipient: BURN, amount: amount.toString(), asset: 'dOckie', startBlock, deadline });
  drafts.set(requestId, { text, name, amount: amount.toString(), at: Date.now(), startBlock, data }); saveDrafts();
  const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#020617', light: '#ffffff' } });
  return { requestId, corepass: uri, qr, amount: amount.toString() };
}

async function status(id) {
  if (!isRequestId(id)) return { status: 'unknown' };
  const done = posts.find((p) => p.requestId === id);
  if (done) return { status: 'published', post: publicPost(done) };
  return publish(id);
}

const busy = new Set();
// dOckie transfers to the burn address since the draft was made whose call data is exactly this draft's (same amount); first unclaimed wins
async function findBurn(d) {
  if (!d.data) return null;
  const logs = await rpc('xcb_getLogs', [{ fromBlock: '0x' + Math.max(0, d.startBlock - 2).toString(16), toBlock: 'latest', address: DOCKIE, topics: [TOPIC_TRANSFER, null, '0x' + BURN.padStart(64, '0')] }]);
  const taken = new Set([...usedTx, ...[...drafts.values()].map((x) => x.txHash).filter(Boolean)]);
  for (const l of logs) {
    if (taken.has(l.transactionHash)) continue;
    const tx = await rpc('xcb_getTransactionByHash', [l.transactionHash]);
    if (String(tx?.input || '').replace(/^0x/, '').toLowerCase() === d.data.toLowerCase()) return l.transactionHash;
  }
  return null;
}
async function publish(id) {
  const d = drafts.get(id);
  if (!d) return { status: 'expired' };
  if (busy.has(id)) return { status: 'pending' };
  busy.add(id);
  try {
    // the request may be gone from memory after a restart: rebuild it from the stored draft
    let e = lookup(id);
    if (!e && d.data) { remember(id, { expect: { to: DOCKIE, input: d.data, value: '0' }, recipient: BURN, amount: d.amount, asset: 'dOckie', startBlock: d.startBlock }); e = lookup(id); }
    if (!e) return { status: 'expired' };
    if (!e.txHash && d.txHash) e.txHash = d.txHash;
    if (!e.txHash) { try { const h = await findBurn(d); if (h) e.txHash = h; } catch { /* next poll */ } }
    if (!e.txHash) return { status: 'waiting' };
    if (d.txHash !== e.txHash) { d.txHash = e.txHash; saveDrafts(); }
    if (usedTx.has(e.txHash)) { drafts.delete(id); saveDrafts(); return { status: 'expired' }; }
    const [tx, rc] = await Promise.all([rpc('xcb_getTransactionByHash', [e.txHash]), rpc('xcb_getTransactionReceipt', [e.txHash])]);
    if (!rc) return { status: 'pending' };
    if (rc.status !== '0x1') { drafts.delete(id); saveDrafts(); return { status: 'failed' }; }
    // Verify on chain: a dOckie Transfer of the drafted amount to the burn address in this tx.
    const need = parseUnits(d.amount, 18);
    const ok = (rc.logs || []).some((l) => String(l.address).toLowerCase() === DOCKIE && l.topics?.[0] === TOPIC_TRANSFER
      && String(l.topics[2]).slice(-44).toLowerCase() === BURN && BigInt(String(l.data).slice(0, 66)) >= need);
    if (!ok) { drafts.delete(id); saveDrafts(); return { status: 'failed' }; }
    const blk = await rpc('xcb_getBlockByNumber', [tx.blockNumber, false]).catch(() => null);
    const post = {
      id: randomBytes(6).toString('hex'), requestId: id, text: d.text, name: d.name, amount: d.amount,
      from: String(tx.from).toLowerCase(), tx: e.txHash, block: hexToNum(tx.blockNumber),
      time: blk ? new Date(hexToNum(blk.timestamp) * 1000).toISOString() : new Date().toISOString(), hidden: false,
    };
    posts.unshift(post); usedTx.add(post.tx); drafts.delete(id); save(); saveDrafts(); burnCache.at = 0;
    console.log('[wall] published', post.id, 'block', post.block);
    return { status: 'published', post: publicPost(post) };
  } finally { busy.delete(id); }
}

// Server-side sweep: publish confirmed burns even if nobody keeps the page open; drop drafts after 6 h.
setInterval(async () => {
  const t = Date.now(); let gone = false;
  for (const [k, v] of drafts) {
    if (t - v.at > 6 * 3600_000) { drafts.delete(k); gone = true; continue; }
    await publish(k).catch((e) => console.error('[wall] sweep', e.message));
  }
  if (gone) saveDrafts();
}, 30_000).unref();

function adminPage(token) {
  const rows = posts.map((p) => `<tr style="opacity:${p.hidden ? .45 : 1}"><td>${esc(p.time.slice(0, 16).replace('T', ' '))}</td><td>${esc(p.name || '–')}</td><td>${esc(p.text)}</td><td>${esc(p.amount)}</td>
<td><button onclick="mod('${p.id}',${!p.hidden})">${p.hidden ? 'Show' : 'Hide'}</button></td></tr>`).join('');
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Wall moderation</title>
<style>body{font:15px system-ui;background:#0b0f19;color:#e5e7eb;padding:16px}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #333;padding:8px;vertical-align:top}button{padding:6px 12px}</style>
<h2>dOckie Wall · moderation (${posts.length} posts)</h2><table>${rows || '<tr><td>No posts yet.</td></tr>'}</table>
<script>async function mod(id,h){await fetch('/wall/api/moderate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:${JSON.stringify(token)},id,hidden:h})});location.reload()}</script>`;
}

/** Returns true if handled. */
export async function handleWall(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/wall')) return false;
  if (req.method === 'OPTIONS') { json(res, 204, {}); return true; }
  try {
    if (p === '/wall/api/posts' && req.method === 'GET') {
      json(res, 200, { posts: posts.filter((x) => !x.hidden).slice(0, 300).map(publicPost), totalBurned: await totalBurned(), burnAddress: BURN, price: PRICE.toString(), token: DOCKIE });
      return true;
    }
    if (p === '/wall/api/draft' && req.method === 'POST') { json(res, 200, await draft(await readJson(req))); return true; }
    if (p === '/wall/api/status' && req.method === 'GET') { json(res, 200, await status(url.searchParams.get('req'))); return true; }
    if (p === '/wall/admin' && req.method === 'GET') {
      const t = url.searchParams.get('token');
      if (!adminOk(t)) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Forbidden'); return true; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(adminPage(t)); return true;
    }
    if (p === '/wall/api/moderate' && req.method === 'POST') {
      const b = await readJson(req);
      if (!adminOk(b.token)) { json(res, 403, { error: 'forbidden' }); return true; }
      const post = posts.find((x) => x.id === b.id);
      if (!post) { json(res, 404, { error: 'not found' }); return true; }
      post.hidden = !!b.hidden; save(); json(res, 200, { ok: true }); return true;
    }
  } catch (e) { json(res, 400, { error: String(e?.message || e) }); return true; }
  return false;
}

/** Number of visible posts on the wall (used by the Core Oracle). */
export const wallPostCount = () => posts.filter((x) => !x.hidden).length;
