// Mailbox for CorePass "tx" callbacks. CorePass signs and broadcasts the transaction itself,
// then POSTs the result (tx hash, Core ID) to the conn URL. We only store that notice briefly.
import { randomBytes } from 'node:crypto';

export const PUBLIC_BASE = (process.env.PUBLIC_BASE_URL || 'https://mcp.coredrop.fun').replace(/\/$/, '');
const TTL_MS = 60 * 60 * 1000;
const MAX = 5000;
const store = new Map();

export const newRequestId = () => randomBytes(12).toString('hex');
// The CorePass app cannot reach some hosts (it failed against our Hetzner VPS), so callbacks can go through a relay
// (dockie.coredrop.fun/cp/* on Railway proxies to this server). Self-hosters leave CALLBACK_BASE_URL unset.
// Read lazily: http.js loads .env after the imports have been evaluated.
const relay = () => (process.env.CALLBACK_BASE_URL || '').replace(/\/$/, '');
export const callbackUrl = (id) => relay() ? `${relay()}/tx?req=${id}` : `${PUBLIC_BASE}/corepass/tx-callback?req=${id}`;
export const loginCallbackUrl = () => relay() ? `${relay()}/login` : `${PUBLIC_BASE}/quest/login-callback`;
export const isRequestId = (id) => /^[0-9a-f]{24}$/.test(String(id || ''));

export function remember(id, info) {
  if (store.size >= MAX) store.delete(store.keys().next().value);
  store.set(id, { ...info, createdAt: Date.now(), txHash: null, coreID: null });
}

export function recordCallback(id, payload) {
  if (!isRequestId(id)) return false;
  // Requests made by a local (stdio) copy are unknown here: accept them, the hosted mailbox serves both.
  if (!store.has(id)) remember(id, { foreign: true });
  const e = store.get(id);
  const txHash = String(payload.txHash || payload.txhash || payload.hash || payload.transactionHash || payload.tx_hash || '').trim();
  const coreID = String(payload.coreID || payload.coreId || payload.core_id || '').trim().toLowerCase();
  if (txHash && /^(0x)?[0-9a-fA-F]{64}$/.test(txHash)) e.txHash = txHash.startsWith('0x') ? txHash : '0x' + txHash;
  if (coreID && /^[0-9a-f]{44}$/.test(coreID)) e.coreID = coreID;
  e.calledBackAt = Date.now();
  return true;
}

export function lookup(id) { return store.get(id) || null; }

setInterval(() => {
  const t = Date.now();
  for (const [k, v] of store) if (t - v.createdAt > TTL_MS) store.delete(k);
}, 60_000).unref();
