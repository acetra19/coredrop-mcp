// Safety tools: check before you send (core_preflight) and find token approvals that let contracts move
// your tokens (core_check_approvals). Still read-only: a revoke is only prepared as a CorePass request.
import { z } from 'zod';
import QRCode from 'qrcode';
import {
  rpc, checkAddress, requireAddress, callContract, tokenMeta, registry, resolveToken, eventTopic,
  formatUnits, parseUnits, hexToNum, hexToBig, XCB_DECIMALS, SEL, TOPIC_TRANSFER, NETWORKS,
} from './core.js';
import { newRequestId, callbackUrl, remember } from './callbacks.js';
import { resolveRecipient } from './names.js';

const TOPIC_APPROVAL = eventTopic('Approval(address,address,uint256)');
const UNLIMITED = 2n ** 128n; // anything this large is effectively "unlimited" for any real token supply
const topicOf = (a) => '0x' + a.padStart(64, '0');
const addrFromTopic = (t) => String(t || '').slice(-44).toLowerCase();
const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: String(e?.message || e) }] });
const wrap = (fn) => async (args) => { try { return await fn(args); } catch (e) { return fail(e); } };

/** getLogs over the whole chain; falls back to recent blocks if a node refuses the full range. */
async function logs(filter) {
  try {
    return await rpc('xcb_getLogs', [{ fromBlock: '0x0', toBlock: 'latest', ...filter }]);
  } catch {
    const top = hexToNum(await rpc('xcb_blockNumber'));
    return await rpc('xcb_getLogs', [{ fromBlock: '0x' + Math.max(0, top - 2_000_000).toString(16), toBlock: 'latest', ...filter }]);
  }
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')
  .replace(/0/g, 'o').replace(/[1l|]/g, 'i').replace(/5/g, 's');

async function isContract(a) {
  const code = await rpc('xcb_getCode', [a, 'latest']);
  return !!code && code !== '0x';
}

async function isToken(a) {
  try { await tokenMeta(a); return true; } catch { return false; }
}

async function describeSpender(a) {
  if (!(await isContract(a))) return { kind: 'account', label: 'a normal account (not a contract)' };
  try {
    const [t0, t1] = await Promise.all([
      callContract(a, 'token0()', [], ['address']), callContract(a, 'token1()', [], ['address']),
    ]);
    const [m0, m1] = await Promise.all([tokenMeta(t0.values[0]).catch(() => null), tokenMeta(t1.values[0]).catch(() => null)]);
    return { kind: 'contract', label: `liquidity pair ${m0?.symbol || '?'}/${m1?.symbol || '?'}` };
  } catch { /* not a pair */ }
  try {
    const n = await callContract(a, 'name()', [], ['string']);
    if (n.values[0]) return { kind: 'contract', label: `contract "${n.values[0]}"` };
  } catch { /* no name */ }
  return { kind: 'contract', label: 'unknown contract' };
}

/** Token lookalike check against the official registry. */
async function lookalike(meta) {
  if (meta.inOfficialRegistry) return null;
  const mine = [norm(meta.symbol), norm(meta.name)].filter(Boolean);
  for (const t of await registry()) {
    const theirs = [norm(t.ticker), norm(t.symbol), norm(t.name)].filter(Boolean);
    if (mine.some((m) => theirs.includes(m))) return t;
  }
  return null;
}

/** Address poisoning: an address that looks like one you paid before (same start and end), but is not it. */
function similar(a, b) {
  return a !== b && a.slice(4, 10) === b.slice(4, 10) && a.slice(-4) === b.slice(-4);
}

export function registerSafetyTools(server) {
  server.registerTool('core_preflight', {
    title: 'Check before you send',
    description: 'Safety check BEFORE preparing a payment: recipient address (checksum, network, account or contract, '
      + 'any history), token (official registry or a lookalike of an official token), sending to a token contract by mistake, '
      + 'address-poisoning lookalikes of addresses the sender paid before, and whether the sender has enough balance and XCB for the fee. '
      + 'Returns verdict ok / caution / danger with reasons. Call this before core_payment_request.',
    inputSchema: {
      to: z.string().describe('Recipient: Core address, @handle or ORIC code'),
      token: z.string().optional().describe('Omit for XCB. Otherwise a registry ticker (CTN, EURX…) or a token contract address.'),
      amount: z.string().optional().describe('Amount in whole units, e.g. "12.5" (enables the balance check)'),
      from: z.string().optional().describe("Sender's Core address (enables balance and address-poisoning checks)"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ to, token, amount, from }) => {
    const findings = [];
    const add = (level, msg) => findings.push({ level, msg });
    const named = checkAddress(to).valid ? null : await resolveRecipient(to);
    if (named && !named.found) return ok({ verdict: 'danger', findings: [{ level: 'danger', msg: `"${to}" is not a valid address and no @handle or ORIC code matched it.` }] });
    if (named) {
      add('ok', `${named.handle || named.code} resolves to ${named.address} (${named.kind === 'oric' ? 'ORIC registry' : `handle registry, ${named.network}`}). Show this address to the user.`);
      for (const wmsg of named.warnings) add(named.network === 'devin' ? 'danger' : 'caution', wmsg);
    }
    const r = checkAddress(named ? named.address : to);
    if (!r.valid) return ok({ verdict: 'danger', findings: [{ level: 'danger', msg: `Recipient address is invalid: ${r.reason}` }] });
    const a = r.address;
    if (r.network !== 'mainnet') {
      add('danger', `Recipient is a ${r.network} address, not mainnet (cb…). Funds sent on mainnet would not arrive there.`);
      return ok({ verdict: 'danger', recipient: a, findings, tellTheUser: 'Do NOT prepare this payment: the recipient is not on Core mainnet.' });
    }
    else add('ok', 'Recipient address is valid (checksum and network ok).');

    let sender = null;
    if (from) {
      sender = requireAddress(from, 'sender');
      if (sender === a) add('caution', 'Sender and recipient are the same address.');
    }

    // Token
    let meta = null;
    if (token && token.toLowerCase() !== 'xcb') {
      meta = await tokenMeta(await resolveToken(token));
      if (meta.inOfficialRegistry) add('ok', `${meta.symbol} is in the official Core token registry.`);
      else {
        const twin = await lookalike(meta);
        if (twin) add('danger', `Token ${meta.symbol} (${meta.address}) is NOT the official ${twin.ticker} (${twin.address}). It copies the name of an official token: likely a fake.`);
        else add('caution', `${meta.symbol || 'This token'} is not in the official Core token registry. Anyone can create a token with any name; make sure this is the contract you mean.`);
      }
    }

    // Recipient kind and history
    const [contract, nonce, bal] = await Promise.all([
      isContract(a), rpc('xcb_getTransactionCount', [a, 'latest']), rpc('xcb_getBalance', [a, 'latest']),
    ]);
    if (contract) {
      if (await isToken(a)) add('danger', 'The recipient is itself a token contract. Tokens or XCB sent to a token contract are usually lost forever.');
      else add('caution', 'The recipient is a contract, not a personal account. Only send if you know this contract is meant to receive it.');
    } else {
      const incoming = await logs({ topics: [TOPIC_TRANSFER, null, topicOf(a)] }).catch(() => []);
      const sent = hexToNum(nonce); const xcb = hexToBig(bal);
      if (sent === 0 && xcb === 0n && incoming.length === 0) add('caution', 'The recipient address has never been used (no balance, no transactions, no tokens received). That is normal for a brand-new wallet, but double-check the address with the person.');
      else add('ok', `The recipient address is in use (${sent} sent transactions, ${formatUnits(xcb, XCB_DECIMALS)} XCB, ${incoming.length} incoming token transfers).`);
    }

    // Address poisoning + earlier payments (token transfers only: plain XCB transfers leave no logs)
    if (sender) {
      const out = await logs({ topics: [TOPIC_TRANSFER, topicOf(sender)] }).catch(() => []);
      const paid = new Set(out.map((l) => addrFromTopic(l.topics[2])));
      if (paid.has(a)) add('ok', 'You have sent tokens to this exact address before.');
      const twin = [...paid].find((p) => similar(a, p));
      if (twin) add('danger', `ADDRESS POISONING? The recipient ${a} starts and ends like ${twin}, an address you paid before, but it is a different address. Scammers create lookalike addresses so you copy the wrong one from your history. Compare every character.`);
    }

    // Balance and fee
    if (sender && amount) {
      const price = hexToBig(await rpc('xcb_energyPrice'));
      const xcbBal = hexToBig(await rpc('xcb_getBalance', [sender, 'latest']));
      if (meta) {
        const need = parseUnits(amount, meta.decimals);
        const { values } = await callContract(meta.address, 'balanceOf(address)', [sender], ['uint256']);
        const have = BigInt(values[0]);
        if (have < need) add('danger', `Not enough ${meta.symbol}: you have ${formatUnits(have, meta.decimals)}, the payment needs ${amount}.`);
        else add('ok', `Enough ${meta.symbol} (${formatUnits(have, meta.decimals)}).`);
        const fee = price * 100000n;
        if (xcbBal < fee) add('danger', `Not enough XCB for the fee: up to ${formatUnits(fee, XCB_DECIMALS)} XCB needed, you have ${formatUnits(xcbBal, XCB_DECIMALS)}.`);
      } else {
        const need = parseUnits(amount, XCB_DECIMALS) + price * 21000n;
        if (xcbBal < need) add('danger', `Not enough XCB: you have ${formatUnits(xcbBal, XCB_DECIMALS)}, amount plus fee is ${formatUnits(need, XCB_DECIMALS)}.`);
        else add('ok', `Enough XCB for amount and fee (${formatUnits(xcbBal, XCB_DECIMALS)} XCB).`);
      }
    }

    const verdict = findings.some((f) => f.level === 'danger') ? 'danger' : findings.some((f) => f.level === 'caution') ? 'caution' : 'ok';
    return ok({
      verdict, recipient: a, asset: meta ? { symbol: meta.symbol, address: meta.address, official: meta.inOfficialRegistry } : 'XCB',
      findings,
      tellTheUser: verdict === 'danger' ? 'Do NOT prepare this payment until the user has read and resolved every danger point.'
        : verdict === 'caution' ? 'Explain the caution points and let the user decide before preparing the payment.'
          : 'No problems found. Still show the full recipient address to the user.',
    });
  }));

  server.registerTool('core_check_approvals', {
    title: 'Check token approvals',
    description: 'Lists which contracts or accounts are currently allowed to move tokens from an address (CBC20 approvals), '
      + 'flags unlimited ones, and can prepare a CorePass request to revoke one (set the allowance to 0). '
      + 'Nothing is sent by this tool.',
    inputSchema: {
      owner: z.string().describe('Core address whose approvals to check'),
      revoke: z.object({ token: z.string(), spender: z.string() }).optional()
        .describe('Optional: prepare a CorePass QR that sets this approval to 0'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, wrap(async ({ owner, revoke }) => {
    const o = requireAddress(owner, 'owner');
    if (revoke) {
      const tokenAddr = await resolveToken(revoke.token);
      const spender = requireAddress(revoke.spender, 'spender');
      if (NETWORKS[tokenAddr.slice(0, 2)] !== 'mainnet') throw new Error('Token is not a mainnet (cb…) contract');
      const meta = await tokenMeta(tokenAddr);
      const price = hexToBig(await rpc('xcb_energyPrice')).toString();
      const data = SEL.approve + spender.padStart(64, '0') + '0'.padStart(64, '0');
      const requestId = newRequestId();
      const deadline = Math.floor(Date.now() / 1000) + 30 * 60;
      const uri = `corepass:tx/?val=0&to=${tokenAddr}&data=${data}&ep=${price}&el=80000`
        + `&conn=${encodeURIComponent(callbackUrl(requestId))}&dl=${deadline}&type=callback`;
      const startBlock = hexToNum(await rpc('xcb_blockNumber'));
      remember(requestId, { expect: { to: tokenAddr, input: data, value: '0' }, recipient: spender, amount: '0 (revoke approval)', asset: meta.symbol, startBlock, deadline });
      const png = await QRCode.toBuffer(uri, { type: 'png', margin: 2, width: 400, errorCorrectionLevel: 'M' });
      return {
        content: [{
          type: 'text', text: JSON.stringify({
            requestId, corepass: uri, token: meta.symbol, tokenAddress: tokenAddr, spender,
            whatItDoes: `Sets the allowance of ${spender} for your ${meta.symbol} to 0. Only the wallet ${o} can do this: confirm with that account in CorePass.`,
            corepassShows: `CorePass shows "Value 0" and the token contract ${tokenAddr} as receiver. That is correct: a revoke moves no funds, it only costs a small XCB fee.`,
            nextStep: 'After confirming, call core_payment_status with this requestId, or run core_check_approvals again.',
          }, null, 2),
        }, { type: 'image', data: png.toString('base64'), mimeType: 'image/png' }],
      };
    }

    const found = await logs({ topics: [TOPIC_APPROVAL, topicOf(o)] });
    const pairs = new Map();
    for (const l of found) {
      if ((l.topics || []).length < 3) continue;
      const k = `${String(l.address).toLowerCase()}|${addrFromTopic(l.topics[2])}`;
      pairs.set(k, { token: String(l.address).toLowerCase(), spender: addrFromTopic(l.topics[2]), lastBlock: hexToNum(l.blockNumber) });
    }
    const list = [];
    for (const p of [...pairs.values()].slice(0, 60)) {
      try {
        const { values } = await callContract(p.token, 'allowance(address,address)', [o, p.spender], ['uint256']);
        const raw = BigInt(values[0]);
        if (raw === 0n) continue;
        const meta = await tokenMeta(p.token).catch(() => ({ symbol: null, decimals: 18, inOfficialRegistry: false }));
        const who = await describeSpender(p.spender);
        list.push({
          token: meta.symbol || p.token, tokenAddress: p.token, officialToken: !!meta.inOfficialRegistry,
          spender: p.spender, spenderIs: who.label,
          allowance: raw >= UNLIMITED ? 'UNLIMITED' : formatUnits(raw, meta.decimals),
          risk: raw >= UNLIMITED ? (who.kind === 'account' ? 'high' : 'medium') : who.kind === 'account' ? 'medium' : 'low',
          approvedInBlock: p.lastBlock,
        });
      } catch { /* token without allowance(): skip */ }
    }
    const rank = { high: 0, medium: 1, low: 2 };
    list.sort((x, y) => rank[x.risk] - rank[y.risk]);
    return ok({
      owner: o, activeApprovals: list.length, approvals: list,
      explain: list.length
        ? 'Each entry may move up to "allowance" of that token from this wallet at any time, without asking again. '
          + 'UNLIMITED approvals to contracts you no longer use, or any approval to a normal account, are worth revoking. '
          + 'To revoke, call this tool again with revoke: {token, spender}.'
        : 'No active token approvals: no contract or account can move tokens from this wallet.',
    });
  }));
}
