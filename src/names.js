// Pay by name instead of address.
// - ORIC codes (oric.payto.onl): official routing codes for organisations such as exchanges, e.g. PINGCHB2XCB.
// - @handles: core-laboratories/intraid-handle IdentityLinkRegistry. Live on the Devin testnet only so far;
//   set HANDLE_REGISTRY_MAINNET to the mainnet proxy once it is deployed and handles resolve on mainnet too.
import { rpcOn, sha3, selector, checkAddress } from './core.js';

const ORIC_API = 'https://oric.payto.onl';
const REGISTRIES = {
  mainnet: (process.env.HANDLE_REGISTRY_MAINNET || '').toLowerCase() || null,
  devin: 'ab60ee6f3df2cfec7bb481827fa715811ab20b644af1',
};
const ORIC_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/; // org(4) country(2) id(2) [asset(3)]
const TOPIC_NAME_REGISTERED = '0x' + sha3(Buffer.from('NameRegistered(bytes32,string,address,uint64,uint256)'));

async function oricGet(path) {
  const r = await fetch(`${ORIC_API}/${path}`, { signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`ORIC service answered HTTP ${r.status}`);
  return r.json();
}

let oricIndex = { at: 0, byAddress: new Map() };
/** Reverse lookup: address → ORIC codes (the public list is small, cached for an hour). */
export async function oricFor(address) {
  if (Date.now() - oricIndex.at > 3600_000) {
    try {
      const keys = await oricGet('');
      const byAddress = new Map();
      for (const code of Array.isArray(keys) ? keys.slice(0, 500) : []) {
        const e = await oricGet(encodeURIComponent(code)).catch(() => null);
        if (e?.address) {
          const a = e.address.toLowerCase();
          byAddress.set(a, [...(byAddress.get(a) || []), code]);
        }
      }
      oricIndex = { at: Date.now(), byAddress };
    } catch { oricIndex.at = Date.now() - 3000_000; /* retry in 10 min */ }
  }
  return oricIndex.byAddress.get(String(address).toLowerCase()) || null;
}

export function normalizeHandle(name) {
  const n = String(name || '').trim().replace(/^@/, '').toLowerCase();
  if (n.length < 3 || n.length > 32) return null;
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(n)) return null;
  return n;
}

async function handleOn(network, name) {
  const reg = REGISTRIES[network];
  if (!reg) return null;
  const hash = sha3(Buffer.from(name));
  const raw = String(await rpcOn(network, 'xcb_call', [{ to: reg, data: '0x' + selector('resolveName(bytes32)') + hash }, 'latest']) || '0x').replace(/^0x/, '');
  if (raw.length < 64 * 5) return null;
  const owner = raw.slice(64 - 44, 64);
  const status = Number(BigInt('0x' + raw.slice(4 * 64, 5 * 64)));
  if (status !== 1 || /^0+$/.test(owner.slice(4))) return null;
  return { address: owner, registry: reg, nameHash: '0x' + hash, createdAt: new Date(Number(BigInt('0x' + raw.slice(2 * 64, 3 * 64))) * 1000).toISOString() };
}

/** Reverse: the @handle of an address on a network, via getPrimaryName + the NameRegistered log. */
export async function handleOf(address, network = 'mainnet') {
  const reg = REGISTRIES[network];
  if (!reg) return null;
  try {
    const h = String(await rpcOn(network, 'xcb_call', [{ to: reg, data: '0x' + selector('getPrimaryName(address)') + address.toLowerCase().padStart(64, '0') }, 'latest']) || '').replace(/^0x/, '');
    if (!h || /^0+$/.test(h)) return null;
    const logs = await rpcOn(network, 'xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', address: reg, topics: [TOPIC_NAME_REGISTERED, '0x' + h] }]);
    const d = String(logs?.at(-1)?.data || '').replace(/^0x/, '');
    if (!d) return null;
    const off = Number(BigInt('0x' + d.slice(0, 64))) * 2;
    const len = Number(BigInt('0x' + d.slice(off, off + 64)));
    return '@' + Buffer.from(d.slice(off + 64, off + 64 + len * 2), 'hex').toString('utf8');
  } catch { return null; }
}

/**
 * Resolves "@name", "name" or an ORIC code. Returns {found, address, kind, network, warnings[]} or {found:false, tried[]}.
 * Addresses pass through unchanged.
 */
export async function resolveRecipient(input) {
  const raw = String(input || '').trim();
  if (checkAddress(raw).valid) return { found: true, kind: 'address', address: raw.toLowerCase(), network: checkAddress(raw).network, warnings: [] };
  const tried = [];
  const upper = raw.replace(/^@/, '').toUpperCase();
  if (!raw.startsWith('@') && ORIC_RE.test(upper)) {
    tried.push(`ORIC code ${upper}`);
    const e = await oricGet(encodeURIComponent(upper));
    if (e?.address) {
      const info = await oricGet(`analyze/${encodeURIComponent(upper)}`).catch(() => null);
      const warnings = [];
      if (info?.custodial) warnings.push(`${upper} is a custodial address of an organisation (e.g. an exchange). Check with them whether a deposit needs a reference or memo, otherwise it may not be credited to you.`);
      return { found: true, kind: 'oric', code: upper, address: e.address.toLowerCase(), network: 'mainnet', organisation: info || null, warnings };
    }
  }
  const handle = normalizeHandle(raw);
  if (handle) {
    for (const network of ['mainnet', 'devin']) {
      if (!REGISTRIES[network]) { tried.push(`@${handle} on ${network} (no handle registry deployed there yet)`); continue; }
      tried.push(`@${handle} on ${network}`);
      const r = await handleOn(network, handle);
      if (r) {
        const warnings = network === 'devin'
          ? [`@${handle} is registered on the Devin TESTNET only. Its owner ${r.address} is a testnet (ab…) address: do NOT send mainnet funds there.`]
          : [];
        return { found: true, kind: 'handle', handle: '@' + handle, address: r.address, network, registry: r.registry, registeredAt: r.createdAt, warnings };
      }
    }
  }
  return { found: false, input: raw, tried };
}
