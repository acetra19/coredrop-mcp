// The callback never arrived: status must find the matching tx on chain by itself.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerTools, SERVER_INFO } from '../src/tools.js';
import { remember } from '../src/callbacks.js';
import { SEL } from '../src/core.js';

process.env.MCP_HOSTED = '1';
// Usage: TEST_RECIPIENT=<address that received 1 token> TEST_TOKEN=<token contract> node test/fallback.mjs
const me = process.env.TEST_RECIPIENT;
const dockie = process.env.TEST_TOKEN;
if (!me || !dockie) { console.log('Set TEST_RECIPIENT and TEST_TOKEN to run the live fallback test.'); process.exit(0); }
const input = SEL.transfer + me.padStart(64, '0') + (10n ** 18n).toString(16).padStart(64, '0');
remember('aaaaaaaaaaaaaaaaaaaaaaaa', { expect: { to: dockie, input, value: '0' }, recipient: me, amount: '1', asset: 'dOckie', startBlock: 20088300 });
remember('bbbbbbbbbbbbbbbbbbbbbbbb', { expect: { to: dockie, input, value: '0' }, recipient: me, amount: '1', asset: 'dOckie', startBlock: 20088300 });
const server = new McpServer(SERVER_INFO); registerTools(server);
const [a, b] = InMemoryTransport.createLinkedPair();
await server.connect(a);
const c = new Client({ name: 't', version: '0' }); await c.connect(b);
for (const id of ['aaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbb']) {
  const r = await c.callTool({ name: 'core_payment_status', arguments: { requestId: id } });
  console.log(r.content[0].text);
}
await c.close();
