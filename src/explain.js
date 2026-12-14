// Plain-language explanations: names instead of hex (tokens, pools, "you"), decoded calls and events,
// a one-paragraph summary per transaction, and a wallet activity feed built from token Transfer logs.
import {
  rpc, callContract, tokenMeta, registry, eventTopic, selector, formatUnits, hexToNum, hexToBig, XCB_DECIMALS, TOPIC_TRANSFER,
} from './core.js';
import { oricFor, handleOf } from './names.js';

const ZERO = '0'.repeat(44);
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '?');
const w = (hex, i) => hex.slice(i * 64, i * 64 + 64);
const big = (h) => BigInt('0x' + (h || '0'));
const topicAddr = (t) => String(t || '').slice(-44).toLowerCase();
const UNLIMITED = 2n ** 128n;

// Function names for display. Core hashes selectors with SHA3-256, so they are computed, not copied from Ethereum.
const FUNCS = [
  'transfer(address,uint256)', 'transferFrom(address,address,uint256)', 'approve(address,uint256)',
  'swap(uint256,uint256,address,bytes)', 'mint(address)', 'burn(address)', 'sync()', 'skim(address)',
  'deposit()', 'withdraw(uint256)',
  'addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)',
  'addLiquidityXCB(address,uint256,uint256,uint256,address,uint256)',
  'removeLiquidity(address,address,uint256,uint256,uint256,address,uint256)',
  'removeLiquidityXCB(address,uint256,uint256,uint256,address,uint256)',
  'swapExactTokensForTokens(uint256,uint256,address[],address,uint256)',
  'swapTokensForExactTokens(uint256,uint256,address[],address,uint256)',
  'swapExactXCBForTokens(uint256,address[],address,uint256)',
  'swapExactTokensForXCB(uint256,uint256,address[],address,uint256)',
  'createPair(address,address)',
  'swap(uint256,uint256,address)', 'burnFrom(address,address,uint256)',
  'swapExactTokensForTokensDirect(uint256,uint256,address,address,address,uint256)',
];
const FUNC_BY_SEL = Object.fromEntries(FUNCS.map((s) => [selector(s), s.split('(')[0]]));

const EV = {
  transfer: TOPIC_TRANSFER,
  approval: eventTopic('Approval(address,address,uint256)'),
  swap: eventTopic('Swap(address,uint256,uint256,uint256,uint256,address)'),
  // Simpler pair contracts (e.g. CoreChainMiniDex): Swap(sender, to, amountIn, amountOut)
  swapSimple: eventTopic('Swap(address,address,uint256,uint256)'),
  mint: eventTopic('Mint(address,uint256,uint256)'),
  burn: eventTopic('Burn(address,uint256,uint256,address)'),
  pairCreated: eventTopic('PairCreated(address,address,address,uint256)'),
};

const pairCache = new Map();
async function pairTokens(a) {
  if (pairCache.has(a)) return pairCache.get(a);
  let v = null;
  try {
    const [t0, t1] = await Promise.all([callContract(a, 'token0()', [], ['address']), callContract(a, 'token1()', [], ['address'])]);
    const [m0, m1] = await Promise.all([tokenMeta(t0.values[0]), tokenMeta(t1.values[0])]);
    v = [m0, m1];
  } catch { /* not a pair */ }
  pairCache.set(a, v);
  return v;
}

const tokenOrNull = async (a) => { try { return await tokenMeta(a); } catch { return null; } };

/** Human label for an address, relative to the viewer. */
export async function label(a, viewer) {
  if (!a) return '?';
  a = a.toLowerCase();
  if (viewer && a === viewer) return 'you';
  if (a === ZERO) return 'nobody (zero address)';
  const oric = await oricFor(a).catch(() => null);
  if (oric) return `${oric[0]} (ORIC, ${short(a)})`;
  const handle = await handleOf(a, 'mainnet');
  if (handle) return `${handle} (${short(a)})`;
  const pair = await pairTokens(a);
  if (pair) return `the ${pair[0].symbol}/${pair[1].symbol} pool`;
  const tok = await tokenOrNull(a);
  if (tok) return `the ${tok.symbol || short(a)} token contract`;
  return short(a);
}

const amt = (raw, meta) => {
  const s = formatUnits(raw, meta?.decimals ?? 18);
  const [i, f = ''] = s.split('.');
  const ii = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (f ? `${ii}.${f.slice(0, 6)}`.replace(/\.?0+$/, '') : ii) + ` ${meta?.symbol || 'tokens'}`;
};

/** Explains a transaction + receipt. Returns {summary: string[], parties, call, events}. */
export async function explainTx(tx, rc, viewer) {
  const v = viewer?.toLowerCase() || null;
  const from = tx.from?.toLowerCase();
  const to = tx.to?.toLowerCase() || null;
  const L = (a) => label(a, v);
  const lines = [];
  const status = !rc ? 'pending' : rc.status === '0x1' ? 'success' : 'failed';
  const value = hexToBig(tx.value || '0x0');
  const input = String(tx.input || '0x').replace(/^0x/, '');
  const fn = input.length >= 8 ? (FUNC_BY_SEL[input.slice(0, 8)] || null) : null;
  const call = input.length >= 8 ? { function: fn || 'unknown', selector: input.slice(0, 8) } : null;

  if (status === 'failed') lines.push(`This transaction FAILED. Nothing moved; ${await L(from)} only paid the fee.`);
  if (status === 'pending') lines.push('This transaction is still pending (not in a block yet).');

  if (!to && rc?.contractAddress) lines.push(`${cap(await L(from))} deployed a new contract at ${rc.contractAddress}.`);
  if (value > 0n) lines.push(`${cap(await L(from))} sent ${amt(value, { decimals: XCB_DECIMALS, symbol: 'XCB' })} to ${await L(to)}.`);

  const events = [];
  for (const log of status === 'success' ? rc.logs || [] : []) {
    const t = log.topics || []; const addr = String(log.address).toLowerCase(); const d = String(log.data || '0x').replace(/^0x/, '');
    if (t[0] === EV.transfer && t.length >= 3) {
      const meta = await tokenOrNull(addr); const f = topicAddr(t[1]); const r = topicAddr(t[2]); const n = big(d.slice(0, 64));
      events.push({ event: 'Transfer', token: meta?.symbol || addr, from: f, to: r, amount: formatUnits(n, meta?.decimals ?? 18) });
      if (f === ZERO) lines.push(`${amt(n, meta)} were newly minted to ${await L(r)}.`);
      else if (r === ZERO) lines.push(`${cap(await L(f))} burned ${amt(n, meta)}.`);
      else lines.push(`${cap(await L(f))} sent ${amt(n, meta)} to ${await L(r)}.`);
    } else if (t[0] === EV.approval && t.length >= 3) {
      const meta = await tokenOrNull(addr); const o = topicAddr(t[1]); const s = topicAddr(t[2]); const n = big(d.slice(0, 64));
      events.push({ event: 'Approval', token: meta?.symbol || addr, owner: o, spender: s, amount: n >= UNLIMITED ? 'unlimited' : formatUnits(n, meta?.decimals ?? 18) });
      if (n === 0n) lines.push(`${cap(await L(o))} revoked the permission of ${await L(s)} to move ${meta?.symbol || 'this token'}.`);
      else {
        const whose = o === v ? 'your' : `${await L(o)}'s`;
        lines.push(`${cap(await L(o))} allowed ${await L(s)} to take ${n >= UNLIMITED ? `an UNLIMITED amount of ${meta?.symbol || 'tokens'}` : `up to ${amt(n, meta)}`} from ${whose} wallet.`);
      }
    } else if (t[0] === EV.swap) {
      const pair = await pairTokens(addr);
      const [a0in, a1in, a0out, a1out] = [0, 1, 2, 3].map((i) => big(w(d, i)));
      const recv = topicAddr(t[2]);
      if (pair) {
        const [m0, m1] = pair;
        const pay = a0in > 0n ? amt(a0in, m0) : amt(a1in, m1);
        const get = a0out > 0n ? amt(a0out, m0) : amt(a1out, m1);
        lines.push(`Swap in the ${m0.symbol}/${m1.symbol} pool: ${pay} in, ${get} out to ${await L(recv)}.`);
        events.push({ event: 'Swap', pool: `${m0.symbol}/${m1.symbol}`, in: pay, out: get, to: recv });
      } else events.push({ event: 'Swap', pool: addr });
    } else if (t[0] === EV.swapSimple && t.length >= 3) {
      const pair = await pairTokens(addr);
      const nIn = big(w(d, 0)); const nOut = big(w(d, 1)); const recv = topicAddr(t[2]);
      if (pair) {
        // The token that left the pool in this tx is the output; the other one is the input.
        const outLog = (rc.logs || []).find((x) => x.topics?.[0] === EV.transfer && topicAddr(x.topics[1]) === addr);
        const outIs1 = outLog && String(outLog.address).toLowerCase() === pair[1].address;
        const [mIn, mOut] = outIs1 ? [pair[0], pair[1]] : [pair[1], pair[0]];
        lines.push(`Swap in the ${pair[0].symbol}/${pair[1].symbol} pool: ${amt(nIn, mIn)} in, ${amt(nOut, mOut)} out to ${await L(recv)}.`);
        events.push({ event: 'Swap', pool: `${pair[0].symbol}/${pair[1].symbol}`, in: amt(nIn, mIn), out: amt(nOut, mOut), to: recv });
      } else events.push({ event: 'Swap', pool: addr });
    } else if (t[0] === EV.mint) {
      const pair = await pairTokens(addr);
      if (pair) lines.push(`Liquidity added to the ${pair[0].symbol}/${pair[1].symbol} pool: ${amt(big(w(d, 0)), pair[0])} + ${amt(big(w(d, 1)), pair[1])}.`);
      events.push({ event: 'Mint (liquidity added)', pool: addr });
    } else if (t[0] === EV.burn) {
      const pair = await pairTokens(addr);
      if (pair) lines.push(`Liquidity removed from the ${pair[0].symbol}/${pair[1].symbol} pool: ${amt(big(w(d, 0)), pair[0])} + ${amt(big(w(d, 1)), pair[1])}.`);
      events.push({ event: 'Burn (liquidity removed)', pool: addr });
    } else if (t[0] === EV.pairCreated) {
      lines.push(`A new liquidity pool was created at ${String(d).slice(24, 68)}.`);
    }
  }

  if (status === 'success' && value === 0n && !events.length && to && !rc?.contractAddress) {
    lines.push(`${cap(await L(from))} called ${fn ? `${fn}()` : 'a function'} on ${await L(to)}; it moved no tokens and no XCB.`);
  }
  if (rc && tx.energyPrice) {
    const fee = hexToBig(rc.energyUsed) * hexToBig(tx.energyPrice);
    lines.push(`Fee: ${amt(fee, { decimals: XCB_DECIMALS, symbol: 'XCB' })}, paid by ${await L(from)}.`);
  }
  // The token-transfer line already covers a plain transfer() call; drop duplicate-looking lines.
  return { summary: [...new Set(lines)], call, events, parties: { from: await L(from), to: to ? await L(to) : null } };
}

function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

/** Recent token activity of an address from Transfer logs (plain XCB transfers leave no logs). */
export async function recentActivity(address, limit = 15) {
  const a = address.toLowerCase();
  const pad = '0x' + a.padStart(64, '0');
  const get = async (topics) => {
    try { return await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', topics }]); } catch {
      const top = hexToNum(await rpc('xcb_blockNumber'));
      return rpc('xcb_getLogs', [{ fromBlock: '0x' + Math.max(0, top - 2_000_000).toString(16), toBlock: 'latest', topics }]);
    }
  };
  const [out, inc] = await Promise.all([get([TOPIC_TRANSFER, pad]), get([TOPIC_TRANSFER, null, pad])]);
  const all = [...out, ...inc].sort((x, y) => hexToNum(y.blockNumber) - hexToNum(x.blockNumber) || hexToNum(y.logIndex) - hexToNum(x.logIndex));
  const seen = new Set(); const items = [];
  for (const l of all) {
    const k = `${l.transactionHash}:${l.logIndex}`;
    if (seen.has(k)) continue; seen.add(k);
    items.push(l);
    if (items.length >= limit) break;
  }
  const times = new Map();
  await Promise.all([...new Set(items.map((l) => l.blockNumber))].map(async (b) => {
    const blk = await rpc('xcb_getBlockByNumber', [b, false]).catch(() => null);
    times.set(b, blk ? new Date(hexToNum(blk.timestamp) * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : null);
  }));
  const rows = [];
  for (const l of items) {
    const meta = await tokenOrNull(String(l.address).toLowerCase());
    const f = topicAddr(l.topics[1]); const r = topicAddr(l.topics[2]);
    const n = big(String(l.data || '0x').replace(/^0x/, '').slice(0, 64));
    const what = f === a && r === a ? `sent ${amt(n, meta)} to yourself`
      : f === a ? `sent ${amt(n, meta)} to ${await label(r, a)}`
        : f === ZERO ? `received ${amt(n, meta)} (newly minted)`
          : `received ${amt(n, meta)} from ${await label(f, a)}`;
    rows.push({ time: times.get(l.blockNumber), block: hexToNum(l.blockNumber), what, tx: l.transactionHash });
  }
  return rows;
}
