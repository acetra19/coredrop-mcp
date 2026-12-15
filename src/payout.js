// Sending from the CalloutCore prize wallet (PRIZE_ADDRESS / PRIZE_PASSWORD in .env, keystore in GOCORE_DATADIR).
// Signing goes through the local gocore node (personal.signTransaction over IPC), sending through the public RPC.
// The password only ever sits in a 0600 temp file for the moment of signing and is never logged.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { rpc, selector, encodeArg } from './core.js';

export const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const FROM = () => process.env.PRIZE_ADDRESS;
export const payoutReady = () => !!(process.env.PRIZE_ADDRESS && process.env.PRIZE_PASSWORD && process.env.GOCORE_DATADIR);
export const payoutEnabled = () => payoutReady() && process.env.PAYOUT_ENABLED === '1';

function ipcPath(dd) {
  const sub = path.join(dd, 'gocore', 'gocore.ipc');
  return fs.existsSync(sub) ? sub : path.join(dd, 'gocore.ipc');
}

export const transferData = (to, wei) => '0x' + selector('transfer(address,uint256)') + encodeArg('address', to) + encodeArg('uint256', wei);

// Test mode (PAYOUT_MOCK=1): nothing is signed or sent; fake hashes confirm right away. PAYOUT_MOCK_FAIL=<n> fails the n-th send.
const MOCK = process.env.PAYOUT_MOCK === '1';
let mockN = 0; export const mockSent = [];

export async function balances() {
  if (MOCK) return { xcb: 10n ** 19n, dockie: BigInt(process.env.PAYOUT_MOCK_BAL || '6000000') * 10n ** 18n };
  const from = FROM();
  const [x, d] = await Promise.all([
    rpc('xcb_getBalance', [from, 'latest']),
    rpc('xcb_call', [{ to: DOCKIE, data: '0x' + selector('balanceOf(address)') + encodeArg('address', from) }, 'latest']),
  ]);
  return { xcb: BigInt(x), dockie: BigInt(d) };
}

function sign(tx) {
  const dd = process.env.GOCORE_DATADIR, pw = process.env.PRIZE_PASSWORD;
  const file = path.join(os.tmpdir(), 'prize-' + crypto.randomBytes(6).toString('hex') + '.js');
  fs.writeFileSync(file, `var r = personal.signTransaction(${JSON.stringify(tx)}, ${JSON.stringify(pw)}); console.log("RAW:" + (r && r.raw ? r.raw : ""));`, { mode: 0o600 });
  let out = '';
  try {
    const r = spawnSync('gocore', ['--datadir', dd, 'attach', ipcPath(dd), '--exec', `loadScript('${file}')`], { encoding: 'utf8', timeout: 30000 });
    out = (r.stdout || '') + (r.stderr || '');
  } finally { try { fs.unlinkSync(file); } catch {} }
  const raw = (out.match(/RAW:(0x[0-9a-fA-F]+)/) || [])[1];
  if (!raw) throw new Error('Signing failed: ' + out.split(pw).join('***').slice(0, 200));
  return raw;
}

/** Send dOckie (amount in whole tokens) from the prize wallet. Simulates first; returns the tx hash. */
// One prize wallet, two payers (CalloutCore months, Core License levels): sends run one after another, so nonces never collide.
let chain = Promise.resolve();
export function sendDockie(to, wholeTokens) {
  const run = chain.then(() => sendDockieNow(to, wholeTokens));
  chain = run.catch(() => {});
  return run;
}
async function sendDockieNow(to, wholeTokens) {
  if (MOCK) { mockN++; if (String(mockN) === process.env.PAYOUT_MOCK_FAIL) throw new Error('mock send failure'); mockSent.push([to, wholeTokens]); console.log('[mock] send', wholeTokens, 'to', to.slice(0, 8)); return '0x' + crypto.createHash('sha256').update(to + mockN).digest('hex'); }
  const from = FROM();
  const wei = BigInt(wholeTokens) * 10n ** 18n;
  if (wei <= 0n) throw new Error('Amount must be positive');
  const data = transferData(to, wei);
  const ok = await rpc('xcb_call', [{ from, to: DOCKIE, data }, 'latest']); // reverts throw here, nothing is sent
  if (!ok || BigInt(ok) !== 1n) throw new Error('Simulation did not return true');
  const [nonce, price] = await Promise.all([rpc('xcb_getTransactionCount', [from, 'pending']), rpc('xcb_energyPrice', [])]);
  const raw = sign({ from, to: DOCKIE, value: '0x0', data, nonce, energy: '0x249f0', energyPrice: price });
  try { return await rpc('xcb_sendRawTransaction', [raw]); }
  catch (e) { e.unknown = true; throw e; } // it may have reached the network anyway: the caller must not resend blindly
}

/** Receipt status: 'ok' | 'failed' | null (not mined yet). */
export async function receipt(hash) {
  if (MOCK) return { status: 'ok', block: 1 };
  const rc = await rpc('xcb_getTransactionReceipt', [hash]);
  if (!rc || !rc.blockNumber) return null;
  return { status: rc.status === '0x1' ? 'ok' : 'failed', block: Number(BigInt(rc.blockNumber)) };
}
