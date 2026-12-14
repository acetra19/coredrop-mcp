// MCP tools for Core Blockchain. Everything here only reads the chain or builds links:
// no private keys, no signing, no sending. Payments are prepared as PayTo links the user signs in their own wallet.
import { z } from 'zod';
import QRCode from 'qrcode';
import {
  rpc, checkAddress, requireAddress, callContract, tokenMeta, registry, resolveToken,
  formatUnits, parseUnits, hexToNum, hexToBig, XCB_DECIMALS, SEL, TOPIC_TRANSFER, NETWORKS,
} from './core.js';
import { explainTx, recentActivity } from './explain.js';
import { resolveRecipient } from './names.js';
import { aiCode } from './quest.js';
import { openQuestions, questionContext } from './oracle.js';
import { newRequestId, callbackUrl, remember, lookup, isRequestId, PUBLIC_BASE } from './callbacks.js';

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
const wrap = (fn) => async (args) => { try { return await fn(args); } catch (e) { return fail(e); } };

const addressArg = z.string().describe('Core address (ICAN, 44 hex chars, e.g. cb… for mainnet)');
const tokenArg = z.string().describe('Token contract address, or a ticker from the official Core token registry (e.g. CTN, EURX, USDX)');
const blockArg = z.union([z.number().int().nonnegative(), z.literal('latest')]).optional()
  .describe('Block number, or "latest" (default)');
const blockTag = (b) => (b === undefined || b === 'latest' ? 'latest' : '0x' + b.toString(16));

async function tokenBalance(token, owner) {
  const meta = await tokenMeta(token);
  const { values } = await callContract(token, 'balanceOf(address)', [owner], ['uint256']);
  return { token: meta.address, symbol: meta.symbol, decimals: meta.decimals, raw: values[0], balance: formatUnits(values[0], meta.decimals) };
}

async function describeAddress(a) {
  const code = await rpc('xcb_getCode', [a, 'latest']);
  return code && code !== '0x' ? 'contract' : 'account';
}

const claimedTx = new Set();
export async function scanForMatch(entry) {
  const top = hexToNum(await rpc('xcb_blockNumber'));
  let from = Math.max(entry.scannedTo ?? entry.startBlock, top - 400);
  const exp = entry.expect;
  for (let b = from; b <= top; b++) {
    const blk = await rpc('xcb_getBlockByNumber', ['0x' + b.toString(16), true]);
    for (const t of blk?.transactions || []) {
      const input = String(t.input || '0x').replace(/^0x/, '').toLowerCase();
      if (!claimedTx.has(t.hash) && t.to?.toLowerCase() === exp.to && input === exp.input.toLowerCase() && hexToBig(t.value || '0x0').toString() === exp.value) {
        entry.scannedTo = b;
        claimedTx.add(t.hash);
        return t.hash;
      }
    }
    entry.scannedTo = b;
  }
  return null;
}

export function registerTools(server) {
  server.registerTool('core_network_status', {
    title: 'Core network status',
    description: 'Current Core Blockchain (XCB mainnet) block height, block time and energy (gas) price.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async () => {
    const [num, price] = await Promise.all([rpc('xcb_blockNumber'), rpc('xcb_energyPrice')]);
    const blk = await rpc('xcb_getBlockByNumber', [num, false]);
    const ts = hexToNum(blk?.timestamp);
    return ok({
      network: 'Core Blockchain mainnet (XCB)',
      latestBlock: hexToNum(num),
      latestBlockTime: ts ? new Date(ts * 1000).toISOString() : null,
      secondsSinceLatestBlock: ts ? Math.round(Date.now() / 1000 - ts) : null,
      energyPriceOre: hexToBig(price).toString(),
      // TxEnergy = 21000 for a plain XCB transfer (go-core params/protocol_params.go); token transfers need more.
      plainXcbTransferCostXCB: formatUnits(hexToBig(price) * 21000n, XCB_DECIMALS),
    });
  }));

  server.registerTool('core_validate_address', {
    title: 'Validate Core address',
    description: 'Checks a Core ICAN address (length, network prefix, mod-97 checksum) and tells whether it is an account or a contract. Use before sending anything to an address.',
    inputSchema: { address: z.string() },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ address }) => {
    const r = checkAddress(address);
    if (!r.valid || r.network !== 'mainnet') return ok(r);
    return ok({ ...r, kind: await describeAddress(r.address) });
  }));

  server.registerTool('core_get_account', {
    title: 'Core account overview',
    description: 'XCB balance, transaction count and non-zero balances of all tokens in the official Core token registry for an address.',
    inputSchema: { address: addressArg, block: blockArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ address, block }) => {
    const a = requireAddress(address);
    const tag = blockTag(block);
    const [bal, nonce, kind, tokens] = await Promise.all([
      rpc('xcb_getBalance', [a, tag]), rpc('xcb_getTransactionCount', [a, tag]), describeAddress(a), registry(),
    ]);
    const holdings = [];
    await Promise.all(tokens.map(async (t) => {
      try {
        const { values } = await callContract(t.address, 'balanceOf(address)', [a], ['uint256'], tag);
        if (values[0] !== '0') holdings.push({ ticker: t.ticker, name: t.name, token: t.address, balance: formatUnits(values[0], t.decimals) });
      } catch { /* token unreachable: skip */ }
    }));
    return ok({
      address: a, kind, block: tag,
      xcb: formatUnits(hexToBig(bal), XCB_DECIMALS),
      sentTransactions: hexToNum(nonce),
      registryTokens: holdings,
      note: 'Only tokens from the official registry are listed. For any other token use core_token_balance.',
    });
  }));

  server.registerTool('core_token_info', {
    title: 'Token info',
    description: 'Name, symbol, decimals and total supply of a CBC20 token on Core, and whether it is in the official registry.',
    inputSchema: { token: tokenArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ token }) => ok(await tokenMeta(await resolveToken(token)))));

  server.registerTool('core_token_balance', {
    title: 'Token balance',
    description: 'Balance of one CBC20 token for an address.',
    inputSchema: { address: addressArg, token: tokenArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ address, token }) => {
    const a = requireAddress(address);
    return ok({ address: a, ...(await tokenBalance(await resolveToken(token), a)) });
  }));

  server.registerTool('core_list_tokens', {
    title: 'Official Core token registry',
    description: 'Tokens listed in the official Core token registry (coreblockchain.net/.well-known/tokens.json), e.g. CTN and the MoneyX stablecoins.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async () => ok(await registry())));

  server.registerTool('core_get_transaction', {
    title: 'Transaction details',
    description: 'Looks up a Core transaction and explains it in plain language: who sent what to whom, swaps, liquidity, approvals, '
      + 'mints/burns, fee and time. Use "summary" to answer the user; pass viewer (their address) so it says "you".',
    inputSchema: {
      hash: z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/, 'A transaction hash has 64 hex characters'),
      viewer: z.string().optional().describe("The user's own address, so the summary says \"you\""),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ hash, viewer }) => {
    const h = hash.startsWith('0x') ? hash : '0x' + hash;
    const me = viewer ? requireAddress(viewer, 'viewer') : null;
    const [tx, rc] = await Promise.all([rpc('xcb_getTransactionByHash', [h]), rpc('xcb_getTransactionReceipt', [h])]);
    if (!tx) return ok({ hash: h, found: false, note: 'Not found: wrong hash, or not yet broadcast/known to the node.' });
    const out = {
      hash: h, found: true,
      status: !rc ? 'pending' : rc.status === '0x1' ? 'success' : 'failed',
      block: hexToNum(tx.blockNumber), from: tx.from, to: tx.to,
      xcbValue: formatUnits(hexToBig(tx.value || '0x0'), XCB_DECIMALS),
      nonce: hexToNum(tx.nonce),
    };
    if (rc) {
      out.energyUsed = hexToNum(rc.energyUsed);
      out.feeXCB = formatUnits(hexToBig(rc.energyUsed) * hexToBig(tx.energyPrice), XCB_DECIMALS);
      if (rc.contractAddress) out.createdContract = rc.contractAddress;
    }
    const input = String(tx.input || '0x').replace(/^0x/, '');
    if (input.length >= 8) {
      const sel = input.slice(0, 8);
      const w = (i) => input.slice(8 + i * 64, 8 + i * 64 + 64);
      const name = Object.entries(SEL).find(([, s]) => s === sel)?.[0];
      out.call = name ? { function: name, selector: sel } : { selector: sel };
      if (name === 'transfer') out.call.args = { to: w(0).slice(-44), amountRaw: BigInt('0x' + w(1)).toString() };
    }
    const transfers = [];
    for (const log of rc?.logs || []) {
      if (log.topics?.[0] !== TOPIC_TRANSFER || log.topics.length < 3) continue;
      const raw = BigInt(log.data || '0x0');
      let meta = null;
      try { meta = await tokenMeta(log.address); } catch { /* not a token */ }
      transfers.push({
        token: log.address, symbol: meta?.symbol ?? null,
        from: log.topics[1].slice(-44), to: log.topics[2].slice(-44),
        amount: meta ? formatUnits(raw, meta.decimals) : raw.toString(),
      });
    }
    if (transfers.length) out.tokenTransfers = transfers;
    const ex = await explainTx(tx, rc, me);
    if (ex.call) out.call = { ...out.call, ...ex.call };
    const blk = tx.blockNumber ? await rpc('xcb_getBlockByNumber', [tx.blockNumber, false]).catch(() => null) : null;
    if (blk) out.time = new Date(hexToNum(blk.timestamp) * 1000).toISOString();
    return ok({ summary: ex.summary, ...out, events: ex.events.length ? ex.events : undefined });
  }));

  server.registerTool('callout_questions', {
    title: 'CalloutCore open questions',
    description: 'Lists the open questions on CalloutCore (dockie.coredrop.fun/callout), the free prediction game about Core Blockchain. '
      + 'Calls are made by the user on that page after CorePass login; you can help them think a question through, but do not place calls for them.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(async () => ok({ questions: openQuestions(), howToPlay: 'Log in with CorePass on https://dockie.coredrop.fun/callout/ and make your call. Points are averaged over the time a question is open, so early, right and updated calls score best.' })));

  server.registerTool('callout_context', {
    title: 'CalloutCore question facts',
    description: 'Live facts for one CalloutCore question (current on-chain or market value, threshold, time left, 30-day XCB range where relevant), '
      + 'so you can help the user think it through. The crowd stays hidden on purpose. Do not make the call for the user.',
    inputSchema: { id: z.string().describe('Question id from callout_questions') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ id }) => ok(await questionContext(id))));

  server.registerTool('core_quest_code', {
    title: 'Core License quest code',
    description: 'Returns the personal code for the "Connect your AI to Core" step of the Core License (dockie.coredrop.fun/license) for a Core ID. '
      + 'Give the code to the user; they enter it on the license page.',
    inputSchema: { address: addressArg.describe("The user's Core ID (cb…)") },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(async ({ address }) => {
    const a = requireAddress(address);
    return ok({ coreId: a, code: aiCode(a), howToUse: 'Enter this code on https://dockie.coredrop.fun/license/ in the step "Connect your AI to Core". It only works for this Core ID.' });
  }));

  server.registerTool('core_resolve_name', {
    title: 'Resolve a name to an address',
    description: 'Turns a name into a Core address: @handles (Core identity handles; mainnet once deployed, Devin testnet today) '
      + 'and ORIC codes (official routing codes of organisations such as exchanges, e.g. PINGCHB2XCB). '
      + 'Always show the resolved address and any warnings to the user before paying.',
    inputSchema: { name: z.string().describe('@handle, handle or ORIC code') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ name }) => ok(await resolveRecipient(name))));

  server.registerTool('core_recent_activity', {
    title: 'Recent wallet activity',
    description: 'What happened in a wallet lately, in plain words: tokens sent and received (newest first) with time and counterparty names. '
      + 'Covers CBC20 token transfers; plain XCB transfers leave no logs and are not listed (use core_get_account for the XCB balance).',
    inputSchema: {
      address: addressArg,
      limit: z.number().int().min(1).max(50).optional().describe('How many entries (default 15)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ address, limit = 15 }) => {
    const a = requireAddress(address);
    const rows = await recentActivity(a, limit);
    return ok({
      address: a, entries: rows.length, activity: rows,
      note: 'Token transfers only. Plain XCB transfers are not included. For details on one entry, call core_get_transaction with its tx and viewer = this address.',
    });
  }));

  server.registerTool('core_get_block', {
    title: 'Block details',
    description: 'A Core block: number, hash, time, miner, transaction count, energy used.',
    inputSchema: { block: blockArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ block }) => {
    const b = await rpc('xcb_getBlockByNumber', [blockTag(block), false]);
    if (!b) return ok({ found: false });
    const ts = hexToNum(b.timestamp);
    return ok({
      number: hexToNum(b.number), hash: b.hash, time: new Date(ts * 1000).toISOString(),
      miner: b.miner, transactions: b.transactions?.length ?? 0,
      energyUsed: hexToNum(b.energyUsed), energyLimit: hexToNum(b.energyLimit), difficulty: hexToBig(b.difficulty)?.toString(),
    });
  }));

  server.registerTool('core_read_contract', {
    title: 'Read a contract',
    description: 'Calls a read-only (view) function of any Core contract. Selectors use Core SHA3-256 hashing. '
      + 'Example: signature "balanceOf(address)", args ["cb…"], outputs ["uint256"]. Supported types: address, bool, uint*, int*, bytes1..32, string (outputs).',
    inputSchema: {
      contract: addressArg,
      signature: z.string().describe('Canonical function signature, e.g. getReserves()'),
      args: z.array(z.union([z.string(), z.number(), z.boolean()])).optional().describe('Arguments in order'),
      outputs: z.array(z.string()).optional().describe('Return types in order, e.g. ["uint112","uint112","uint32"]'),
      block: blockArg,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ contract, signature, args = [], outputs = [], block }) =>
    ok(await callContract(contract, signature, args.map(String), outputs, blockTag(block)))));

  server.registerTool('core_pool_info', {
    title: 'Liquidity pool info',
    description: 'Reads a Uniswap-V2-style pair on Core (token0/token1, reserves, spot prices both ways).',
    inputSchema: { pair: addressArg.describe('Pair (pool) contract address') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ pair }) => {
    const p = requireAddress(pair, 'pair');
    const [t0, t1, res] = await Promise.all([
      callContract(p, 'token0()', [], ['address']), callContract(p, 'token1()', [], ['address']),
      callContract(p, 'getReserves()', [], ['uint112', 'uint112', 'uint32']),
    ]);
    const [m0, m1] = await Promise.all([tokenMeta(t0.values[0]), tokenMeta(t1.values[0])]);
    const r0 = Number(formatUnits(res.values[0], m0.decimals));
    const r1 = Number(formatUnits(res.values[1], m1.decimals));
    return ok({
      pair: p,
      token0: { address: m0.address, symbol: m0.symbol, reserve: formatUnits(res.values[0], m0.decimals) },
      token1: { address: m1.address, symbol: m1.symbol, reserve: formatUnits(res.values[1], m1.decimals) },
      price: r0 && r1 ? { [`${m1.symbol} per ${m0.symbol}`]: r1 / r0, [`${m0.symbol} per ${m1.symbol}`]: r0 / r1 } : 'empty pool',
      lastUpdate: res.values[2] ? new Date(Number(res.values[2]) * 1000).toISOString() : undefined,
      note: 'Spot price from reserves; large trades move it.',
    });
  }));

  server.registerTool('core_payment_request', {
    title: 'Prepare a payment (CorePass QR / link)',
    description: 'Builds a payment request for XCB or any CBC20 token that the user scans or opens in CorePass and confirms there. '
      + 'Nothing is sent by this tool. Always show the recipient address to the user to double-check.',
    inputSchema: {
      to: z.string().describe('Recipient: Core address, @handle or ORIC code (e.g. PINGCHB2XCB)'),
      amount: z.string().describe('Amount in whole units, e.g. "12.5"'),
      token: z.string().optional().describe('Omit for XCB. Otherwise a registry ticker (CTN, EURX…) or a token contract address.'),
      qr: z.boolean().optional().describe('Also return a QR code image (default true)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, wrap(async ({ to, amount, token, qr = true }) => {
    const named = await resolveRecipient(to);
    if (!named.found) throw new Error(`"${to}" is not a valid address and no name matched (${named.tried.join('; ')}).`);
    const a = requireAddress(named.address, 'recipient');
    if (NETWORKS[a.slice(0, 2)] !== 'mainnet') throw new Error('Recipient is not a mainnet (cb…) address');
    const price = hexToBig(await rpc('xcb_energyPrice')).toString();
    const requestId = newRequestId();
    const deadline = Math.floor(Date.now() / 1000) + 30 * 60;
    const tail = `&conn=${encodeURIComponent(callbackUrl(requestId))}&dl=${deadline}&type=callback`;
    let uri; let symbol = 'XCB'; let payto = null; let expect; let corepassShows;
    if (token && token.toLowerCase() !== 'xcb') {
      const addr = await resolveToken(token);
      const meta = await tokenMeta(addr);
      symbol = meta.symbol || addr;
      const raw = parseUnits(amount, meta.decimals);
      if (raw <= 0n) throw new Error('Amount must be greater than 0');
      const data = SEL.transfer + a.padStart(64, '0') + raw.toString(16).padStart(64, '0');
      // CorePass "tx" action: call transfer(recipient, amount) on the token contract.
      uri = `corepass:tx/?val=0&to=${addr}&data=${data}&ep=${price}&el=100000${tail}`;
      expect = { to: addr, input: data, value: '0' };
      corepassShows = `CorePass's confirmation screen shows "Value 0" and the token contract ${addr} as receiver: the ${amount} ${symbol} are inside the transaction data, which CorePass does not display. This is expected.`;
      if (meta.registryTicker) payto = `payto://xcb/${a}?amount=${meta.registryTicker.toUpperCase()}:${amount}`;
    } else {
      const raw = parseUnits(amount, XCB_DECIMALS);
      if (raw <= 0n) throw new Error('Amount must be greater than 0');
      uri = `corepass:tx/?val=${raw}&to=${a}&ep=${price}&el=30000${tail}`;
      expect = { to: a, input: '', value: raw.toString() };
      corepassShows = `CorePass shows the value in ore (the smallest unit): ${raw} ore = ${amount} XCB, receiver ${a}.`;
      payto = `payto://xcb/${a}?amount=XCB:${amount}`;
    }
    const kind = await describeAddress(a);
    const startBlock = hexToNum(await rpc('xcb_blockNumber'));
    remember(requestId, { expect, recipient: a, amount, asset: symbol, startBlock, deadline });
    const content = [{
      type: 'text',
      text: JSON.stringify({
        requestId,
        validUntil: new Date(deadline * 1000).toISOString(),
        nextStep: 'After the user confirmed in CorePass, call core_payment_status with this requestId.',
        corepass: uri, recipient: a, recipientKind: kind, amount, asset: symbol,
        howToPay: 'Scan the QR code with CorePass (or open the corepass: link on the phone), then confirm in the app.',
        corepassShows,
        tellTheUser: 'Explain corepassShows to the user before they scan, so the raw numbers in CorePass do not surprise them.',
        paytoForOtherWallets: payto ?? undefined,
        warning: kind === 'contract' ? 'The recipient is a contract, not a personal account. Make sure this is intended.' : undefined,
        resolvedFrom: named.kind !== 'address' ? { input: to, kind: named.kind, warnings: named.warnings } : undefined,
      }, null, 2),
    }];
    if (qr) {
      const png = await QRCode.toBuffer(uri, { type: 'png', margin: 2, width: 400, errorCorrectionLevel: 'M' });
      content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
    }
    return { content };
  }));

  server.registerTool('core_payment_status', {
    title: 'Payment status',
    description: 'Checks a payment prepared with core_payment_request: whether CorePass reported a transaction, and whether it is confirmed on chain and matches the request.',
    inputSchema: { requestId: z.string().describe('requestId returned by core_payment_request') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ requestId }) => {
    if (!isRequestId(requestId)) throw new Error('Unknown requestId format');
    const local = lookup(requestId);
    let txHash = local?.txHash || null;
    let coreID = local?.coreID || null;
    if (!txHash && process.env.MCP_HOSTED !== '1') {
      try {
        const r = await (await fetch(`${PUBLIC_BASE}/corepass/tx-result?req=${requestId}`, { signal: AbortSignal.timeout(8000) })).json();
        if (r.ok) { txHash = r.txHash; coreID = r.coreID; }
      } catch { /* mailbox unreachable */ }
    }
    if (!txHash && local?.expect) {
      // Callback may not arrive (phone DNS, network): look for the matching transaction on chain ourselves.
      const found = await scanForMatch(local);
      if (found) { txHash = found; local.txHash = found; }
    }
    if (!txHash) return ok({ requestId, status: 'waiting', note: 'No transaction reported by CorePass yet. The user may not have confirmed, or the request expired (30 min).' });
    const [tx, rc] = await Promise.all([rpc('xcb_getTransactionByHash', [txHash]), rpc('xcb_getTransactionReceipt', [txHash])]);
    const out = { requestId, txHash, payer: tx?.from ?? coreID ?? null };
    if (!tx) return ok({ ...out, status: 'reported, not yet visible on chain' });
    out.status = !rc ? 'pending' : rc.status === '0x1' ? 'confirmed' : 'failed';
    out.block = hexToNum(tx.blockNumber);
    const exp = local?.expect;
    if (exp) {
      const input = String(tx.input || '0x').replace(/^0x/, '').toLowerCase();
      out.matchesRequest = tx.to?.toLowerCase() === exp.to && input === exp.input.toLowerCase() && hexToBig(tx.value || '0x0').toString() === exp.value;
      out.request = { recipient: local.recipient, amount: local.amount, asset: local.asset };
    }
    return ok(out);
  }));
}

export const SERVER_INFO = {
  name: 'coredrop-mcp',
  version: '0.7.0',
};

export const INSTRUCTIONS = 'Read-only access to Core Blockchain (XCB) mainnet. Core uses 22-byte ICAN addresses '
  + '(cb + 2 check digits + 40 hex) and SHA3-256 (not Keccak). This server never holds keys and never sends transactions: '
  + 'to move funds, run core_preflight first, then core_payment_request, and let the user confirm in their own wallet (CorePass). '
  + 'Units and terms (ore, energy, ICAN, CTN): read the resource coredrop://glossary.';
