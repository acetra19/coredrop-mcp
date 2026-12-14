// Live smoke test against Core mainnet through a real MCP client over stdio.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const c = new Client({ name: 'smoke', version: '0' });
await c.connect(new StdioClientTransport({ command: 'node', args: ['src/stdio.js'] }));
const tools = await c.listTools();
console.log('TOOLS', tools.tools.map((t) => t.name).join(', '));
const run = async (name, args) => {
  const r = await c.callTool({ name, arguments: args });
  const txt = r.content.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
  const img = r.content.filter((x) => x.type === 'image').map((x) => `${x.mimeType} ${x.data.length}b64`);
  console.log(`\n=== ${name} ${JSON.stringify(args)}${r.isError ? ' [ERROR]' : ''}\n${txt.slice(0, 900)}${img.length ? '\nIMG ' + img : ''}`);
  return r;
};
// Usage: TEST_POOL=<pair address> TEST_TX=<token transfer tx hash> node test/smoke.mjs
const POOL = process.env.TEST_POOL;
const TX = process.env.TEST_TX;
if (!POOL || !TX) { console.log('Set TEST_POOL and TEST_TX to run the live smoke test.'); process.exit(0); }
await run('core_network_status', {});
const pool = await run('core_pool_info', { pair: POOL });
const tx = await run('core_get_transaction', { hash: TX });
const rec = JSON.parse(tx.content[0].text).tokenTransfers?.[0]?.to;
const tok = JSON.parse(tx.content[0].text).tokenTransfers?.[0]?.token;
await run('core_validate_address', { address: rec });
await run('core_validate_address', { address: rec.slice(0, -1) + (rec.endsWith('1') ? '2' : '1') });
await run('core_get_account', { address: rec });
await run('core_token_info', { token: 'CTN' });
await run('core_token_balance', { address: rec, token: tok });
await run('core_read_contract', { contract: POOL, signature: 'getReserves()', outputs: ['uint112', 'uint112', 'uint32'] });
await run('core_get_block', {});
await run('core_payment_request', { to: rec, amount: '12.5', token: 'CTN' });
await run('core_payment_request', { to: rec, amount: '1000', token: tok, qr: false });
await run('core_payment_request', { to: rec, amount: '1.25' , qr: false});
await run('core_payment_request', { to: 'cb00', amount: '1' });
await c.close();
