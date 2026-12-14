// Core Blockchain basics: JSON-RPC with fallback, ICAN addresses, SHA3 ABI helpers, token registry.
// Core uses NIST SHA3-256 (not Keccak) and 22-byte ICAN addresses (prefix + 2 check digits + 20 bytes).
import { createHash } from 'node:crypto';

export const NETWORKS = { cb: 'mainnet', ab: 'devin', ce: 'private' };
export const XCB_DECIMALS = 18;

const DEFAULT_RPCS = [
  'https://xcbapi-arch-mainnet.coreblockchain.net/',
  'https://xcbapi.coreblockchain.net/',
];
const REGISTRY_URL = 'https://coreblockchain.net/.well-known/tokens.json?full=true&limit=200';

export function rpcUrls() {
  const own = (process.env.CORE_RPC_URL || '').split(',').map((s) => s.trim()).filter(Boolean);
  return [...own, ...DEFAULT_RPCS.filter((u) => !own.includes(u))];
}

const DEVIN_RPCS = ['https://xcbapi-arch-devin.coreblockchain.net/', 'https://xcbapi-devin.coreblockchain.net/'];

let rpcId = 1;
/** Same as rpc(), on a given network: 'mainnet' (default endpoints) or 'devin' (testnet). */
export const rpcOn = (network, method, params = []) => rpc(method, params, network === 'devin' ? DEVIN_RPCS : undefined);
export async function rpc(method, params = [], urls = undefined) {
  let lastErr;
  for (const url of urls || rpcUrls()) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      const j = await res.json();
      if (j.error) {
        // A node-side error (revert, bad argument) is an answer, not an outage: do not try the next node.
        const e = new Error(j.error.message || 'RPC error');
        e.rpc = true;
        throw e;
      }
      return j.result;
    } catch (e) {
      if (e.rpc) throw e;
      lastErr = e;
    }
  }
  throw new Error(`All Core RPC endpoints failed: ${lastErr?.message || 'unknown'}`);
}

// ---------- hashing / ICAN ----------
export const sha3 = (data) => createHash('sha3-256').update(data).digest('hex');
export const selector = (sig) => sha3(Buffer.from(sig)).slice(0, 8);
export const eventTopic = (sig) => '0x' + sha3(Buffer.from(sig));

function icanChecksum(bban, prefix) {
  const s = (bban + prefix + '00').toUpperCase().split('').map((ch) => {
    const c = ch.charCodeAt(0);
    return c >= 65 ? String(c - 55) : ch;
  }).join('');
  let mod = 0;
  for (const d of s) mod = (mod * 10 + Number(d)) % 97;
  return String(98 - mod).padStart(2, '0');
}

/** Validates a Core ICAN address. Returns {valid, address, network, reason}. */
export function checkAddress(input) {
  const a = String(input || '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{44}$/.test(a)) return { valid: false, reason: 'A Core address has 44 hex characters (22 bytes), e.g. cb12… ' };
  const prefix = a.slice(0, 2);
  if (!NETWORKS[prefix]) return { valid: false, reason: `Unknown network prefix "${prefix}" (cb = mainnet, ab = devin testnet, ce = private)` };
  const expected = icanChecksum(a.slice(4), prefix);
  if (a.slice(2, 4) !== expected) return { valid: false, reason: 'Checksum does not match: probably a typo in the address' };
  return { valid: true, address: a, network: NETWORKS[prefix] };
}

export function requireAddress(input, label = 'address') {
  const r = checkAddress(input);
  if (!r.valid) throw new Error(`Invalid ${label} "${input}": ${r.reason}`);
  return r.address;
}

// ---------- ABI (the static subset that covers token/pair reads) ----------
const word = (hex, i) => hex.slice(i * 64, i * 64 + 64);

export function encodeArg(type, value) {
  if (type === 'address') return requireAddress(value).padStart(64, '0');
  if (type === 'bool') return (value === true || value === 'true' ? '1' : '0').padStart(64, '0');
  if (/^uint\d*$/.test(type)) {
    const n = BigInt(value);
    if (n < 0n) throw new Error('uint cannot be negative');
    return n.toString(16).padStart(64, '0');
  }
  if (/^int\d*$/.test(type)) return BigInt.asUintN(256, BigInt(value)).toString(16).padStart(64, '0');
  if (/^bytes(\d+)$/.test(type)) return String(value).replace(/^0x/, '').padEnd(64, '0');
  throw new Error(`Argument type "${type}" not supported (supported: address, bool, uint*, int*, bytes1..32)`);
}

export function decodeWord(type, w, full, idx) {
  if (w === undefined || w === '') return null;
  if (type === 'address') return w.slice(-44);
  if (type === 'bool') return BigInt('0x' + w) !== 0n;
  if (/^uint\d*$/.test(type)) return BigInt('0x' + w).toString();
  if (/^int\d*$/.test(type)) return BigInt.asIntN(256, BigInt('0x' + w)).toString();
  if (/^bytes\d+$/.test(type)) return '0x' + w;
  if (type === 'string') return decodeString(full, idx);
  throw new Error(`Return type "${type}" not supported`);
}

function decodeString(hex, idx) {
  try {
    const off = Number(BigInt('0x' + word(hex, idx))) / 32;
    const len = Number(BigInt('0x' + word(hex, off)));
    if (len > 4096) throw new Error('too long');
    return Buffer.from(hex.slice((off + 1) * 64, (off + 1) * 64 + len * 2), 'hex').toString('utf8');
  } catch {
    // Some old tokens return bytes32 instead of string.
    return Buffer.from(word(hex, idx), 'hex').toString('utf8').replace(/\0+$/, '');
  }
}

/** Parses "balanceOf(address)" → {name, inputs:[...]}. */
export function parseSignature(sig) {
  const m = String(sig).replace(/\s+/g, '').match(/^([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)$/);
  if (!m) throw new Error(`Bad function signature "${sig}", expected e.g. balanceOf(address)`);
  return { name: m[1], inputs: m[2] ? m[2].split(',') : [], canonical: `${m[1]}(${m[2]})` };
}

export async function callContract(to, signature, args = [], outputs = [], block = 'latest') {
  const { inputs, canonical } = parseSignature(signature);
  if (inputs.length !== args.length) throw new Error(`${canonical} needs ${inputs.length} argument(s), got ${args.length}`);
  const data = '0x' + selector(canonical) + inputs.map((t, i) => encodeArg(t, args[i])).join('');
  const raw = await rpc('xcb_call', [{ to: requireAddress(to, 'contract'), data }, block]);
  const hex = String(raw || '0x').replace(/^0x/, '');
  if (!outputs.length) return { raw: '0x' + hex };
  if (!hex) throw new Error('Empty result: not a contract, or the function does not exist there');
  return { values: outputs.map((t, i) => decodeWord(t, word(hex, i), hex, i)), raw: '0x' + hex };
}

// ---------- units ----------
export function formatUnits(value, decimals) {
  const v = BigInt(value);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const frac = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + (abs / base).toString() + (frac ? '.' + frac : '');
}

export function parseUnits(amount, decimals) {
  const s = String(amount).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Bad amount "${amount}"`);
  const [i, f = ''] = s.split('.');
  if (f.length > decimals) throw new Error(`Too many decimals (max ${decimals})`);
  return BigInt(i) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, '0') || '0');
}

export const hexToNum = (h) => (h == null ? null : Number(BigInt(h)));
export const hexToBig = (h) => (h == null ? null : BigInt(h));

// ---------- token registry + metadata ----------
let registryCache = { at: 0, tokens: [] };
export async function registry() {
  if (Date.now() - registryCache.at < 3600_000 && registryCache.tokens.length) return registryCache.tokens;
  try {
    const res = await fetch(REGISTRY_URL, { signal: AbortSignal.timeout(10000) });
    const j = await res.json();
    const tokens = (j.tokens || []).filter((t) => t.blockchain === 'core' && t.network === 'xcb').map((t) => ({
      address: t.address.toLowerCase(), ticker: t.ticker, name: t.name, symbol: t.symbol,
      decimals: t.decimals, type: t.type, categories: t.categories || [], url: t.url || null,
    }));
    registryCache = { at: Date.now(), tokens };
  } catch {
    // Keep serving the last good copy if the registry is down.
  }
  return registryCache.tokens;
}

const metaCache = new Map();
export async function tokenMeta(address) {
  const a = requireAddress(address, 'token');
  if (metaCache.has(a)) return metaCache.get(a);
  const reg = (await registry()).find((t) => t.address === a);
  const safe = async (sig, type) => {
    try { return (await callContract(a, sig, [], [type])).values[0]; } catch { return null; }
  };
  const [name, symbol, decimals, totalSupply] = await Promise.all([
    safe('name()', 'string'), safe('symbol()', 'string'), safe('decimals()', 'uint8'), safe('totalSupply()', 'uint256'),
  ]);
  if (name == null && symbol == null && decimals == null && totalSupply == null) {
    throw new Error(`${a} does not answer like a CBC20 token (no name/symbol/decimals/totalSupply)`);
  }
  const dec = decimals != null ? Number(decimals) : reg?.decimals ?? 18;
  const meta = {
    address: a, name: name ?? reg?.name ?? null, symbol: symbol ?? reg?.ticker ?? null, decimals: dec,
    totalSupply: totalSupply != null ? formatUnits(totalSupply, dec) : null,
    inOfficialRegistry: !!reg, registryTicker: reg?.ticker ?? null,
  };
  metaCache.set(a, meta);
  return meta;
}

/** Resolves a ticker from the official registry (e.g. CTN, EURX) or a token address. */
export async function resolveToken(tokenOrTicker) {
  const s = String(tokenOrTicker || '').trim();
  if (checkAddress(s).valid) return s.toLowerCase();
  const hit = (await registry()).find((t) => t.ticker?.toLowerCase() === s.toLowerCase());
  if (!hit) throw new Error(`Unknown token "${s}": use the contract address, or a ticker from the official registry (core_list_tokens)`);
  return hit.address;
}

export const SEL = {
  transfer: selector('transfer(address,uint256)'),
  transferFrom: selector('transferFrom(address,address,uint256)'),
  approve: selector('approve(address,uint256)'),
};
export const TOPIC_TRANSFER = eventTopic('Transfer(address,address,uint256)');
