# coredrop MCP: Core Blockchain for AI assistants

An [MCP](https://modelcontextprotocol.io) server that lets Claude, ChatGPT, Cursor and other AI assistants read **Core Blockchain (XCB)** and prepare payments.

**Read-only by design.** It holds no keys and sends nothing. To move funds it builds a CorePass payment QR code / link, and you confirm in your own wallet.

## Tools

| Tool | What it does |
| --- | --- |
| `core_network_status` | Block height, block time, energy price, cost of a plain transfer |
| `core_validate_address` | ICAN check (prefix, mod-97 checksum); tells whether the address is an account or a contract |
| `core_get_account` | XCB balance, tx count, balances of all tokens in the official registry |
| `core_token_info` / `core_token_balance` | CBC20 metadata and balances (address or registry ticker such as CTN, EURX) |
| `core_list_tokens` | Official Core token registry |
| `core_get_transaction` | Explains a transaction in plain words ("You swapped 51 CTN for 5,057 dOckie in the dOckie/CTN pool"): transfers, swaps, liquidity, approvals, mints/burns, fee, time; names instead of hex |
| `core_recent_activity` | What happened in a wallet lately: token transfers in and out, newest first, with time and counterparty names |
| `core_get_block` | Block details |
| `core_read_contract` | Any view function, with Core SHA3-256 selectors |
| `core_pool_info` | Reserves and spot price of a Uniswap-V2-style pair |
| `core_preflight` | Safety check before sending: invalid/wrong-network address, token contract as recipient, unused address, fake lookalike tokens, address-poisoning lookalikes of addresses you paid before, balance and fee. Verdict ok / caution / danger |
| `core_check_approvals` | Which contracts or accounts can move your tokens (unlimited ones flagged), plus a CorePass QR to revoke one |
| `core_resolve_name` | Pay by name: `@handles` (Core identity handles; Devin testnet today, mainnet via `HANDLE_REGISTRY_MAINNET` once deployed) and ORIC codes of organisations (e.g. `PINGCHB2XCB`). Payment and preflight tools accept names directly |
| `core_payment_request` | CorePass payment QR (`corepass:tx`) for XCB or any token, to confirm in your wallet |

Also included: ready-made prompts (`check_wallet`, `explain_transaction`, `prepare_payment`, `check_approvals`, `core_network`) and a Core glossary resource (`coredrop://glossary`) so assistants get units like ore and energy right.

Landing page: https://mcp.coredrop.fun

## Use

Hosted: add `https://mcp.coredrop.fun/mcp` as a remote MCP server or connector.

Local (Node 20+):

```sh
npm install
claude mcp add coredrop -- node /path/to/coredrop-mcp/src/stdio.js
```

Or run the HTTP server: `PORT=3480 npm start`. It serves `POST /mcp` (stateless Streamable HTTP) and `GET /health`.

`CORE_RPC_URL` (comma-separated) puts your own nodes in front of the public Core RPC endpoints.

## Notes

- Core is not Ethereum: it uses 22-byte ICAN addresses and SHA3-256 (not Keccak) for selectors and events.

## Tip button

`/tip` builds a "Tip me in dOckie / CTN / XCB" link and an embeddable button for any Core address or ORIC code. Tips are CorePass payments straight from the sender to the recipient; the server only tracks whether the transaction arrived.

## Tests

`npm test` runs the live tests; they skip unless you pass real chain data:

```sh
TEST_POOL=cb… TEST_TX=0x… node test/smoke.mjs
TEST_RECIPIENT=cb… TEST_TOKEN=cb… node test/fallback.mjs
```

## Disclaimer

Independent community project, not affiliated with or endorsed by CoDeTech or the Core Foundation. Read-only software, no custody. Not financial advice.

MIT License.
