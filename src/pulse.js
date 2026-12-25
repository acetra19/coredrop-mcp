// Core Pulse: live 3D map of the Core Blockchain. Follows new blocks (miner, XCB transfers, token transfers,
// contract calls), keeps 7 days of history for time-lapse, and streams new events to browsers (SSE).
// Read-only, public RPC only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rpc, rpcUrls, tokenMeta, registry, formatUnits, callContract, TOPIC_TRANSFER } from './core.js';
import { label } from './explain.js';
import { latest } from './feeds.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '..', 'data', 'pulse.json');
const PAGE = path.join(HERE, 'pulse.html');
const KEEP_BLOCKS = 7 * 24 * 510;                        // ~7 days at ~7 s per block
const ZERO = '0'.repeat(44);
const hx = (n) => '0x' + n.toString(16);
const topicAddr = (t) => String(t || '').slice(-44).toLowerCase();

// st.blocks: [number, ts, minerIdx, txCount]; st.ev: [ts, block, kind, fromIdx, toIdx, amount, tokenIdx|-1, txHash]
// kind: x = XCB transfer, t = token transfer, c = contract call, n = new contract
let st = { head: 0, tail: 0, addrs: [], blocks: [], ev: [] };
const idx = new Map();
const info = {};                                         // addr -> { l: label, k: kind }
// public names for coredrop's own wallets (approved by the owner 24.12.2026)
const KNOWN = { cb0979a8eea507596a0057b88321aeba738b39aa0c61: 'coredrop treasury', cb325158c3349d097a179198d46b0cfad3f96ed298c2: 'coredrop prize pool', cb59b382fcdf57e806d381dcee8c91946589a77ff310: 'dOckie deployer' };
try {
  const j = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  st = { ...st, ...j }; Object.assign(info, j.info || {});
  st.addrs.forEach((a, i) => idx.set(a, i));
} catch { /* first start */ }
for (const [a, l] of Object.entries(KNOWN)) if (info[a]) info[a].l = l;

function A(a) {
  a = String(a || ZERO).toLowerCase();
  if (!idx.has(a)) { idx.set(a, st.addrs.length); st.addrs.push(a); xAdd(a); }
  return idx.get(a);
}

// ---------- labels and kinds ----------
const codeCache = new Map();
async function isContract(a) {
  if (codeCache.has(a)) return codeCache.get(a);
  let v = false;
  try { const c = await rpc('xcb_getCode', [a, 'latest']); v = !!c && c !== '0x'; } catch { /* keep false */ }
  codeCache.set(a, v); return v;
}
const labelQ = new Set();
async function labelWorker() {
  for (const a of [...labelQ].slice(0, 25)) {
    labelQ.delete(a);
    try {
      const raw = await label(a);
      let k = 'wallet', l = null;
      if (a === ZERO) { k = 'zero'; l = 'mint / zero address'; }
      else if (raw.includes(' pool')) { k = 'pool'; l = raw.replace(/^the /, ''); }
      else if (raw.includes('token contract')) { k = 'token'; l = raw.replace(/^the /, '').replace(' token contract', ''); }
      else if (raw.includes('(ORIC') || raw.includes('(')) { l = raw.split(' (')[0]; k = (await isContract(a)) ? 'contract' : 'wallet'; }
      else if (await isContract(a)) k = 'contract';
      if (a.endsWith('dead')) { k = 'burn'; l = 'burn address'; }
      if (KNOWN[a]) l = KNOWN[a];
      info[a] = { ...(info[a] || {}), k: info[a]?.m ? 'miner' : k, l, m: info[a]?.m || 0 };
      fresh.labels[a] = info[a];
    } catch { /* retry later */ labelQ.add(a); break; }
  }
}
const need = (a) => { if (!info[a] && !labelQ.has(a)) labelQ.add(a); };

// ---------- block processing ----------
const decCache = new Map();
async function dec(token) {
  if (decCache.has(token)) return decCache.get(token);
  let d = 18, sym = null;
  try { const m = await tokenMeta(token); d = m.decimals; sym = m.symbol; } catch { /* default */ }
  const v = { d, sym }; decCache.set(token, v);
  if (!info[token]?.l && sym) { info[token] = { ...(info[token] || {}), k: 'token', l: sym }; fresh.labels[token] = info[token]; }
  return v;
}
const num = (raw, d) => Number(formatUnits(BigInt(raw), d));

async function fetchRange(from, to) {                   // inclusive, returns {blocks, ev}
  const blocks = [], ev = [], tsOf = {};
  for (let b = from; b <= to; b += 25) {
    const ps = [];
    for (let n = b; n <= Math.min(to, b + 24); n++) ps.push(rpc('xcb_getBlockByNumber', [hx(n), true]));
    for (const blk of await Promise.all(ps)) {
      if (!blk) continue;
      const n = Number(blk.number), ts = Number(blk.timestamp), miner = blk.miner.toLowerCase();
      tsOf[n] = ts;
      const mi = A(miner); info[miner] = { ...(info[miner] || {}), k: 'miner', m: 1 }; need(miner);
      blocks.push([n, ts, mi, blk.transactions.length]);
      for (const t of blk.transactions) {
        const v = BigInt(t.value || '0x0'), from_ = t.from.toLowerCase(), to_ = t.to ? t.to.toLowerCase() : null;
        need(from_); if (to_) need(to_);
        if (!to_) ev.push([ts, n, 'n', A(from_), A(from_), 0, -1, t.hash]);
        else if (v > 0n) ev.push([ts, n, 'x', A(from_), A(to_), num(v, 18), -1, t.hash]);
        else if (t.input && t.input !== '0x') ev.push([ts, n, 'c', A(from_), A(to_), 0, -1, t.hash]);
      }
    }
  }
  for (let b = from; b <= to; b += 5000) {              // token transfers via logs (cheap on the public RPC)
    const logs = await rpc('xcb_getLogs', [{ fromBlock: hx(b), toBlock: hx(Math.min(to, b + 4999)), topics: [TOPIC_TRANSFER] }]);
    for (const L of logs || []) {
      if ((L.topics || []).length < 3) continue;
      const tok = L.address.toLowerCase(), { d } = await dec(tok), n = Number(L.blockNumber);
      const f = topicAddr(L.topics[1]), t = topicAddr(L.topics[2]);
      need(f); need(t); need(tok);
      ev.push([tsOf[n] || 0, n, 't', A(f), A(t), num(L.data === '0x' ? '0x0' : L.data, d), A(tok), L.transactionHash]);
    }
  }
  // a contract call whose only effect is a token transfer is shown as the transfer
  const tokTx = new Set(ev.filter((e) => e[2] === 't').map((e) => e[7]));
  return { blocks, ev: ev.filter((e) => !(e[2] === 'c' && tokTx.has(e[7]))).sort((a, b) => a[1] - b[1]) };
}

// ---------- live loop, backfill, persistence ----------
const clients = new Set();
let vTimer = null;                                       // tell everyone how many are watching, at most every 3 s
function viewersChanged() { if (vTimer) return; vTimer = setTimeout(() => { vTimer = null; const m = `data: ${JSON.stringify({ viewers: clients.size })}\n\n`; for (const c of clients) c.write(m); }, 3000); }
let fresh = { labels: {} };
function push(blocks, ev) {
  const labels = fresh.labels; fresh = { labels: {} };
  if (!clients.size) return;
  const msg = `data: ${JSON.stringify({ blocks, ev: ev.map(pub), labels: pubLabels(labels), addrs: addrSlice(blocks, ev), px: latest('xcb'), viewers: clients.size })}\n\n`;
  for (const c of clients) c.write(msg);
}
const pub = (e) => [e[0], e[1], e[2], e[3], e[4], +(+e[5]).toPrecision(6), e[6], e[7].slice(0, 18)];
const pubLabels = (o) => Object.fromEntries(Object.entries(o).map(([a, v]) => [idx.get(a), v]).filter(([i]) => i != null));
function addrSlice(blocks, ev) {
  const s = new Set(); blocks.forEach((b) => s.add(b[2])); ev.forEach((e) => { s.add(e[3]); s.add(e[4]); if (e[6] >= 0) s.add(e[6]); });
  return Object.fromEntries([...s].map((i) => [i, st.addrs[i]]));
}

let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try {
    const head = Number(await rpc('xcb_blockNumber'));
    if (!st.head) { st.head = head - 30; st.tail = st.head + 1; }
    if (head > st.head) {
      const to = Math.min(head, st.head + 40), r = await fetchRange(st.head + 1, to);
      st.blocks.push(...r.blocks); st.ev.push(...r.ev); st.head = to;
      await labelWorker(); push(r.blocks, r.ev);
    } else await labelWorker();
  } catch (e) { console.error('[pulse] tick', e.message); }
  busy = false;
}
async function backfill() {
  const goal = () => st.head - KEEP_BLOCKS;
  while (st.tail > goal() + 1) {
    try {
      const to = st.tail - 1, from = Math.max(goal(), to - 499), r = await fetchRange(from, to);
      st.blocks.unshift(...r.blocks); st.ev.unshift(...r.ev); st.tail = from;
      await labelWorker();
    } catch (e) { console.error('[pulse] backfill', e.message); await new Promise((r) => setTimeout(r, 15000)); }
    await new Promise((r) => setTimeout(r, 400));
  }
}
function trim() {
  const min = st.head - KEEP_BLOCKS;
  if (st.blocks.length && st.blocks[0][0] < min) { st.blocks = st.blocks.filter((b) => b[0] >= min); st.ev = st.ev.filter((e) => e[1] >= min); st.tail = Math.max(st.tail, min); }
}
function save() {
  trim();
  try { fs.mkdirSync(path.dirname(DATA), { recursive: true }); fs.writeFileSync(DATA + '.tmp', JSON.stringify({ ...st, info })); fs.renameSync(DATA + '.tmp', DATA); } catch (e) { console.error('[pulse] save', e.message); }
}
let started = false;
const LANDMARKS = ['cb19c7acc4c292d2943ba23c2eaa5d9c5a6652a8710c', 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6', 'cb08d80dfa7ef55232d766392c61aef39c15cd7405cf', 'cb717738e37de5d4cd9ff405d9b77a5f18cf0d51e830', 'cb728dc4c2b09888ed60d88096558503144a183c3f6a', 'cb313b5e681ecd5e6086cc5609bfba595c2b8885488f', 'cb28038a9193bae19a0e4567990774679e27574c2d2d', 'cb22383f562c9f7208844ca4de84e23210d269a7a755', 'cb25a9c8c7dd02429e0e3a49c3910b3d47e0e3e7259a'];
export function startPulse() {
  if (started || process.env.PULSE_OFF === '1') return; started = true;
  setInterval(tick, 3000).unref(); tick().then(() => backfill());
  setTimeout(() => warmTokens(LANDMARKS), 20_000);
  setInterval(() => warmTokens(LANDMARKS), 1800_000).unref();
  setTimeout(xcbScan, 90_000); setInterval(xcbScan, 1800_000).unref();
  setInterval(save, 60_000).unref();
}

// ---------- HTTP ----------
function history(hours) {
  const h = Math.min(168, Math.max(1, hours || 24)), since = Date.now() / 1000 - h * 3600;
  const ev = st.ev.filter((e) => e[0] >= since);
  const blocks = h <= 24 ? st.blocks.filter((b) => b[1] >= since) : [];
  const perMiner = {};
  for (const b of st.blocks) if (b[1] >= since) perMiner[b[2]] = (perMiner[b[2]] || 0) + 1;
  const used = new Set(); ev.forEach((e) => { used.add(e[3]); used.add(e[4]); if (e[6] >= 0) used.add(e[6]); });
  blocks.forEach((b) => used.add(b[2])); Object.keys(perMiner).forEach((i) => used.add(+i));
  const addrs = {}, labels = {};
  for (const i of used) { const a = st.addrs[i]; addrs[i] = a; if (info[a]) labels[i] = info[a]; }
  const covered = st.blocks.length ? st.blocks[0][1] : null;
  return { hours: h, now: Math.floor(Date.now() / 1000), head: st.head, from: covered, blocks, perMiner, ev: ev.map(pub), addrs, labels, px: latest('xcb') };
}

// ---------- holder ranking: "which place am I?" for XCB and every landmark token ----------
// XCB has no Transfer logs, so its list is built from every address Pulse has ever seen (live blocks, all holders
// of the landmark tokens, every address someone looked up) and their live balances. Silent wallets that never
// showed up are missing, so an XCB place is "at least" that place.
const XR = path.join(HERE, '..', 'data', 'xcbrank.json');
const xUni = new Set(); let xDirty = false, xRank = null, xBusy = false;
try { for (const a of JSON.parse(fs.readFileSync(XR, 'utf8')).addrs || []) xUni.add(a); } catch { /* first start */ }
for (const a of st.addrs) xUni.add(a);
function xAdd(a) { if (a && a !== ZERO && !xUni.has(a)) { xUni.add(a); xDirty = true; } }
async function balancesBatch(list) {                     // one JSON-RPC batch, raw balances as BigInt (null = failed)
  for (const url of rpcUrls()) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify(list.map((a, id) => ({ jsonrpc: '2.0', id, method: 'xcb_getBalance', params: [a, 'latest'] }))) });
      const j = await r.json(); if (!Array.isArray(j)) throw new Error('no batch answer');
      const out = new Array(list.length).fill(null);
      for (const x of j) if (x && x.result != null) out[x.id] = BigInt(x.result);
      return out;
    } catch { /* next node */ }
  }
  return new Array(list.length).fill(null);
}
async function xcbScan() {
  if (xBusy) return; xBusy = true;
  try {
    const all = [...xUni], bal = [];
    for (let k = 0; k < all.length; k += 100) {
      const part = all.slice(k, k + 100), got = await balancesBatch(part);
      part.forEach((a, j) => { if (got[j] != null && got[j] > 0n) bal.push([a, got[j]]); });
    }
    bal.sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0));
    xRank = { at: Date.now(), amts: bal.map(([, v]) => v), known: all.length };
    if (xDirty) { fs.writeFileSync(XR + '.tmp', JSON.stringify({ addrs: all })); fs.renameSync(XR + '.tmp', XR); xDirty = false; }
    console.log(`[pulse] xcb ranking: ${bal.length} holders out of ${all.length} known addresses`);
  } catch (e) { console.error('[pulse] xcb ranking', e.message); }
  xBusy = false;
}
// place = 1 + number of holders with strictly more (sorted descending list, binary search); gap = what is missing to the place ahead
function placeOf(amts, mine, d) {
  if (!amts || !amts.length || mine <= 0n) return null;
  let lo = 0, hi = amts.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (amts[m] > mine) lo = m + 1; else hi = m; }
  const inList = lo < amts.length && amts.indexOf(mine, lo) !== -1;
  return { place: lo + 1, of: amts.length + (inList ? 0 : 1), gap: lo > 0 ? num(amts[lo - 1] - mine + 1n, d) : 0 };
}

// ---------- address details (click on a node) ----------
const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6', CTN = 'cb19c7acc4c292d2943ba23c2eaa5d9c5a6652a8710c';
const addrCache = new Map(), hitsByIp = new Map();
setInterval(() => { hitsByIp.clear(); if (addrCache.size > 500) addrCache.clear(); }, 60_000).unref();
// token facts: metadata, registry entry, explorer info, holder count from all Transfer logs
const tokCache = new Map(), holderCache = new Map(), holderBusy = new Set();
async function countHolders(a, decimals) {               // slow for big tokens (CTN ~30 s): runs in the background, cached
  if (holderBusy.has(a)) return; holderBusy.add(a);
  try {
    const head = Number(await rpc('xcb_blockNumber')), bal = new Map(); let n = 0;
    for (let b = 0; b <= head; b += 2_000_000) {
      const logs = await rpc('xcb_getLogs', [{ fromBlock: hx(b), toBlock: hx(Math.min(head, b + 1_999_999)), address: a, topics: [TOPIC_TRANSFER] }]);
      for (const L of logs || []) {
        if ((L.topics || []).length < 3) continue; n++;
        const v = BigInt(L.data === '0x' ? '0x0' : L.data), f = topicAddr(L.topics[1]), t = topicAddr(L.topics[2]);
        bal.set(f, (bal.get(f) || 0n) - v); bal.set(t, (bal.get(t) || 0n) + v);
      }
    }
    const pos = [...bal.entries()].filter(([k, v]) => v > 0n && k !== ZERO).sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0));
    const total = pos.reduce((s, [, v]) => s + v, 0n) || 1n;
    const top = [];
    for (const [addr, v] of pos.slice(0, 10)) {
      let l = KNOWN[addr] || info[addr]?.l || null, k = info[addr]?.k || null;
      if (!info[addr]) { try { const raw = await label(addr); if (!/^cb[0-9a-f]{4}…/.test(raw)) l = raw.replace(/^the /, ''); } catch { /* none */ } if (addr.endsWith('dead')) { l = 'burn address'; k = 'burn'; } }
      top.push({ a: addr, i: idx.get(addr) ?? null, l, k, amount: num(v, decimals), share: Number((v * 10000n) / total) / 100 });
    }
    for (const [k] of pos) xAdd(k);
    holderCache.set(a, { at: Date.now(), holders: pos.length, transfersAll: n, top, amts: pos.map(([, v]) => v), decimals });
  } catch (e) { console.error('[pulse] holders', a.slice(0, 8), e.message); }
  holderBusy.delete(a);
}
async function tokenFacts(a) {
  let base = tokCache.get(a)?.v;
  if (!base || Date.now() - tokCache.get(a).at > 3600_000) {
    let meta; try { meta = await tokenMeta(a); } catch { tokCache.set(a, { at: Date.now(), v: null }); return null; }
    const reg = (await registry()).find((t) => t.address === a) || null;
    let bi = null;
    try { const r = await fetch(`https://blockindex.net/api/v2/address/${a}?details=basic`, { signal: AbortSignal.timeout(6000) }); bi = (await r.json()).contractInfo || null; } catch { /* explorer optional */ }
    const clean = (x) => (x == null ? null : Number(String(x).replace(/,/g, '')));
    base = { name: meta.name, symbol: meta.symbol, decimals: meta.decimals, totalSupply: clean(meta.totalSupply), circulating: clean(bi?.circulatingSupply),
      official: !!reg, categories: reg?.categories || [], web: bi?.web || reg?.url || null, icon: bi?.icon || null };
    tokCache.set(a, { at: Date.now(), v: base });
  }
  if (!base) return null;
  const h = holderCache.get(a);
  if (!h || Date.now() - h.at > 1800_000) countHolders(a, base.decimals);
  return { ...base, holders: h?.holders ?? null, transfersAll: h?.transfersAll ?? null, top: h?.top || [], pending: !h };
}
export function warmTokens(list) {                       // precompute the landmarks after start
  (async () => { for (const a of list) { try { await tokenFacts(a); while (holderBusy.size) await new Promise((r) => setTimeout(r, 1000)); } catch { /* next */ } } })();
}

async function details(a) {
  const c = addrCache.get(a); if (c && Date.now() - c.at < 20_000) return c.v;
  const i = idx.get(a), mine = [], toks = new Set([DOCKIE, CTN]);
  let inX = 0, outX = 0, nIn = 0, nOut = 0, first = null, last = null, blocks = 0, flows = 0, flowVol = 0;
  const cp = new Map();
  if (i != null) {
    for (const e of st.ev) {
      if (e[3] !== i && e[4] !== i && e[6] !== i) continue;
      mine.push(e); first ??= e[0]; last = e[0];
      if (e[6] === i && e[3] !== i && e[4] !== i) { flows++; flowVol += +e[5]; cp.set(e[3], (cp.get(e[3]) || 0) + 1); cp.set(e[4], (cp.get(e[4]) || 0) + 1); continue; }
      const out = e[3] === i, other = out ? e[4] : e[3];
      if (out) nOut++; else nIn++;
      if (e[2] === 'x') { if (out) outX += +e[5]; else inX += +e[5]; }
      if (e[2] === 't' && e[6] >= 0) toks.add(st.addrs[e[6]]);
      if (other !== i) cp.set(other, (cp.get(other) || 0) + 1);
    }
    for (const b of st.blocks) if (b[2] === i) blocks++;
  }
  xAdd(a);
  for (const t of LANDMARKS) toks.add(t);
  const bal = async (t) => {
    try {
      const { d, sym } = await dec(t); const r = await callContract(t, 'balanceOf(address)', [a], ['uint256']); const raw = BigInt(r.values[0]);
      const h = holderCache.get(t); if (!h || Date.now() - h.at > 1800_000) tokenFacts(t).catch(() => {});
      return { token: t, symbol: t === DOCKIE ? 'dOckie' : sym || t.slice(0, 6), amount: num(raw, d), rank: h ? placeOf(h.amts, raw, d) : null };
    } catch { return null; }
  };
  let xcbRank = null;
  const [xcb, code, tokens, token] = await Promise.all([
    rpc('xcb_getBalance', [a, 'latest']).then((h) => { const raw = BigInt(h); if (xRank) xcbRank = { ...placeOf(xRank.amts, raw, 18), atLeast: true }; return num(raw, 18); }).catch(() => null),
    isContract(a),
    Promise.all([...toks].slice(0, 16).map(bal)),
    isContract(a).then((isC) => (isC ? tokenFacts(a) : null)),
  ]);
  const name = (j) => { const x = st.addrs[j]; return { i: j, a: x, l: info[x]?.l || null, k: info[x]?.k || 'wallet' }; };
  const v = {
    address: a, i, info: info[a] || null, contract: code, xcb, xcbRank: xcbRank?.place ? xcbRank : null, px: latest('xcb'), token,
    tokens: tokens.filter((t) => t && t.amount > 0),
    window: { from: st.blocks[0]?.[1] || null, inXcb: inX, outXcb: outX, txIn: nIn, txOut: nOut, first, last, blocksMined: blocks, transfers: flows, volume: flowVol },
    counterparties: [...cp.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([j, n]) => ({ ...name(j), n })),
    recent: mine.slice(-40).reverse().map((e) => ({ ts: e[0], block: e[1], kind: e[2], out: e[3] === i, flow: e[3] !== i && e[4] !== i, from: name(e[3]), to: name(e[4]), other: name(e[3] === i ? e[4] : e[3]), amount: +(+e[5]).toPrecision(6), token: e[6] >= 0 ? name(e[6]) : null, tx: e[7] })),
  };
  addrCache.set(a, { at: v.token?.pending ? Date.now() - 17_000 : Date.now(), v }); return v;
}

let pageCache = null;
export async function handlePulse(req, res, url) {
  const host = String(req.headers.host || '');
  const p = host.startsWith('pulse.') && !url.pathname.startsWith('/pulse') ? '/pulse' + (url.pathname === '/' ? '' : url.pathname) : url.pathname;
  if (!p.startsWith('/pulse')) return false;
  if (p === '/pulse' || p === '/pulse/') {
    if (!pageCache || process.env.PULSE_DEV === '1') pageCache = fs.readFileSync(PAGE, 'utf8');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); res.end(pageCache); return true;
  }
  if (p === '/pulse/api/history') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'max-age=5' });
    res.end(JSON.stringify(history(Number(url.searchParams.get('h'))))); return true;
  }
  if (p === '/pulse/api/addr') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const n = (hitsByIp.get(ip) || 0) + 1; hitsByIp.set(ip, n);
    const a = String(url.searchParams.get('a') || '').toLowerCase();
    const head = { 'content-type': 'application/json', 'access-control-allow-origin': '*' };
    if (n > 90) { res.writeHead(429, head); res.end('{"error":"slow down"}'); return true; }
    if (!/^(cb|ab|ce)[0-9a-f]{42}$/.test(a)) { res.writeHead(400, head); res.end('{"error":"bad address"}'); return true; }
    try { res.writeHead(200, head); res.end(JSON.stringify(await details(a))); } catch (e) { res.writeHead(500, head); res.end(JSON.stringify({ error: e.message })); }
    return true;
  }
  if (p === '/pulse/api/stream') {
    if (clients.size > 500) { res.writeHead(503); res.end(); return true; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'access-control-allow-origin': '*', 'x-accel-buffering': 'no' });
    clients.add(res); res.write(`retry: 5000\ndata: ${JSON.stringify({ hello: st.head, viewers: clients.size })}\n\n`); viewersChanged(); const ka = setInterval(() => res.write(': ka\n\n'), 25000);
    req.on('close', () => { clients.delete(res); clearInterval(ka); viewersChanged(); });
    return true;
  }
  return false;
}
