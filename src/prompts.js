// Ready-made prompts (show up as slash commands / menu entries in MCP clients) and a Core glossary resource,
// so the assistant uses the right units and terms instead of guessing from Ethereum.
import { z } from 'zod';

export const GLOSSARY = `# Core Blockchain glossary (for AI assistants)

- **XCB**: native coin of Core Blockchain. 1 XCB = 10^18 ore.
- **ore**: smallest XCB unit (like wei on Ethereum). Raw values from the chain and from CorePass screens are in ore.
- **CTN** (Core Token): a CBC20 token on Core, not the native coin. Token amounts use the token's own decimals.
- **CBC20**: Core's token standard, the counterpart of ERC-20.
- **ICAN address**: 22 bytes / 44 hex chars = 2-letter network prefix + 2 check digits (mod-97) + 20-byte account.
  Prefix **cb** = mainnet, **ab** = Devin testnet, **ce** = private networks. Always validate before sending.
- **Energy**: Core's word for gas. Fee = energy used x energy price (in ore). A plain XCB transfer uses 21,000 energy.
- **SHA3-256**: Core hashes function selectors and event topics with NIST SHA3-256, not Keccak-256.
  Ethereum selectors (e.g. a9059cbb for transfer) do NOT work on Core.
- **CorePass**: the Core wallet / identity app. It holds the user's keys. This server only builds
  corepass:tx requests; the user signs and sends them in CorePass.
- **Core ID**: a CorePass identity, which is also an ICAN address.

## Rules for the assistant
- Never claim a payment arrived until core_payment_status or core_get_transaction confirms it on chain.
- Show amounts in human units (XCB / token symbol), mention raw ore only when it helps the user understand a wallet screen.
- When a token is not in the official registry (core_list_tokens), say so: anyone can deploy a token with any name.
`;

export function registerPrompts(server) {
  server.registerResource('core-glossary', 'coredrop://glossary', {
    title: 'Core Blockchain glossary',
    description: 'Units, address format, energy, SHA3 and CorePass: what an assistant must know before talking about Core.',
    mimeType: 'text/markdown',
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: GLOSSARY }] }));

  server.registerPrompt('check_wallet', {
    title: 'Check my Core wallet',
    description: 'Balance, tokens and a plain-language summary of a Core address.',
    argsSchema: { address: z.string().describe('Core address (cb…)') },
  }, ({ address }) => ({
    messages: [{ role: 'user', content: { type: 'text', text:
      `Check the Core wallet ${address}. First validate the address with core_validate_address, then use core_get_account `
      + 'and core_recent_activity (last 10 entries). '
      + 'Give me a short overview in plain words: XCB balance, every token with its amount, what happened recently, and whether each token is in the official '
      + 'registry. Point out anything unusual (unknown tokens, a contract instead of a normal account). Keep it short.' } }],
  }));

  server.registerPrompt('explain_transaction', {
    title: 'Explain a Core transaction',
    description: 'What happened in a transaction, in plain words.',
    argsSchema: { hash: z.string().describe('Transaction hash (0x…)') },
  }, ({ hash }) => ({
    messages: [{ role: 'user', content: { type: 'text', text:
      `Explain Core transaction ${hash} using core_get_transaction (pass my address as viewer if you know it) and start from its "summary". Tell me in plain words: did it succeed, who sent what to whom, `
      + 'which tokens moved and how much, and what it cost in fees (XCB). If it called a contract, say what the call did. '
      + 'Use token symbols and human amounts, not raw numbers.' } }],
  }));

  server.registerPrompt('prepare_payment', {
    title: 'Prepare a Core payment',
    description: 'Check the recipient, then build a CorePass QR to confirm on your phone.',
    argsSchema: {
      to: z.string().describe('Recipient Core address'),
      amount: z.string().describe('Amount, e.g. 10'),
      asset: z.string().optional().describe('XCB (default) or a token ticker/address, e.g. CTN'),
    },
  }, ({ to, amount, asset }) => ({
    messages: [{ role: 'user', content: { type: 'text', text:
      `I want to send ${amount} ${asset || 'XCB'} to ${to}. First run core_preflight (with my address as "from" if you know it) `
      + 'and explain every caution or danger point. Only if I agree, create the payment with core_payment_request and show me the QR code. Do not say it is paid: '
      + 'after I confirm in CorePass, check it with core_payment_status.' } }],
  }));

  server.registerPrompt('check_approvals', {
    title: 'Who can move my tokens?',
    description: 'List token approvals of a wallet and offer to revoke risky ones.',
    argsSchema: { address: z.string().describe('Core address (cb…)') },
  }, ({ address }) => ({
    messages: [{ role: 'user', content: { type: 'text', text:
      `Check which contracts or accounts can move tokens from ${address} using core_check_approvals. Explain each approval in plain words, `
      + 'highest risk first, and offer to prepare a revoke for the risky ones.' } }],
  }));

  server.registerPrompt('core_network', {
    title: 'Core network status',
    description: 'Is the network healthy, and what does a transfer cost right now?',
  }, () => ({
    messages: [{ role: 'user', content: { type: 'text', text:
      'Use core_network_status and tell me in two sentences whether Core Blockchain is producing blocks normally and what a plain XCB transfer costs right now.' } }],
  }));
}
