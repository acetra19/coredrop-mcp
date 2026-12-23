// Hosted use: stateless Streamable HTTP at POST /mcp (e.g. https://mcp.coredrop.fun/mcp).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
// Secrets (e.g. WALL_ADMIN_TOKEN) from .env next to package.json, if present. Imports run first, so only values read at request time belong here.
try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env */ }
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { registerTools, SERVER_INFO, INSTRUCTIONS } from './tools.js';
import { registerPrompts } from './prompts.js';
import { registerSafetyTools } from './safety.js';
import { recordCallback, lookup, isRequestId } from './callbacks.js';
import { handleTip } from './tip.js';
import { handleWall } from './wall.js';
import { handleQuest } from './quest.js';
import { handleRaiders } from './raiders.js';
import { handleOracle } from './oracle.js';
import { handleHook } from './hook.js';
import { handleCards } from './cards.js';
import { handlePulse, startPulse } from './pulse.js';

const PORT = Number(process.env.PORT || 3480);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 256 * 1024;
const RATE = { windowMs: 60_000, max: Number(process.env.RATE_PER_MIN || 120) };
const hits = new Map();

function limited(ip) {
  const now = Date.now();
  const h = hits.get(ip) || { start: now, n: 0 };
  if (now - h.start > RATE.windowMs) { h.start = now; h.n = 0; }
  h.n++;
  hits.set(ip, h);
  return h.n > RATE.max;
}
setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (t - v.start > RATE.windowMs) hits.delete(k); }, 60_000).unref();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'public');
const qrSvg = await QRCode.toString('https://mcp.coredrop.fun/', { type: 'svg', margin: 1, color: { dark: '#00f0ff', light: '#0000' } });
const LANDING = fs.readFileSync(path.join(HERE, 'landing.html'), 'utf8')
  .replaceAll('{{VERSION}}', SERVER_INFO.version).replace('{{QR}}', qrSvg);
const STATIC = { '/og.jpg': 'image/jpeg', '/fonts/orbitron.ttf': 'font/ttf', '/fonts/sharetechmono.ttf': 'font/ttf' };
for (const sz of [16, 32, 48, 64, 128, 256, 512]) STATIC[`/logos/dockie-${sz}.png`] = 'image/png';
// Large media: streamed from public/media (not in git), with Range support (Safari/iOS needs it).
const MEDIA = { '/speakcore.mp4': { file: path.join(PUBLIC, 'media', 'speakcore.mp4'), type: 'video/mp4' }, '/poster.jpg': { file: path.join(PUBLIC, 'media', 'poster.jpg'), type: 'image/jpeg' } };
function sendMedia(req, res, m) {
  let size;
  try { size = fs.statSync(m.file).size; } catch { return send(res, 404, { error: 'not found' }); }
  const head = { 'content-type': m.type, 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' };
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    let start = r[1] ? Number(r[1]) : size - Number(r[2]);
    let end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (start < 0) start = 0;
    if (start >= size || start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(m.file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(m.file).pipe(res);
}
const staticCache = Object.fromEntries(Object.entries(STATIC).map(([u, t]) => [u, { t, b: fs.readFileSync(path.join(PUBLIC, u)) }]));

const srv = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, mcp-session-id, mcp-protocol-version, *', 'access-control-allow-methods': 'POST, GET, OPTIONS' });
    return res.end();
  }
  if ((url.pathname.startsWith('/pulse') || String(req.headers.host || '').startsWith('pulse.')) && await handlePulse(req, res, url)) return;
  if (url.pathname === '/health') return send(res, 200, { ok: true, version: SERVER_INFO.version });
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, LANDING, 'text/html; charset=utf-8');
  if ((req.method === 'GET' || req.method === 'HEAD') && MEDIA[url.pathname]) return sendMedia(req, res, MEDIA[url.pathname]);
  if (req.method === 'GET' && staticCache[url.pathname]) {
    const f = staticCache[url.pathname];
    res.writeHead(200, { 'content-type': f.t, 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' });
    return res.end(f.b);
  }
  if (url.pathname === '/corepass/tx-callback' && req.method === 'POST') {
    if (limited(ip)) return send(res, 429, { ok: false });
    const id = url.searchParams.get('req');
    let payload = {};
    try { const raw = await readBody(req); payload = raw ? JSON.parse(raw) : {}; } catch { /* CorePass may send an empty or form body */ }
    for (const [k, v] of url.searchParams) if (k !== 'req' && payload[k] === undefined) payload[k] = v;
    recordCallback(id, payload);
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/corepass/tx-result' && req.method === 'GET') {
    const id = url.searchParams.get('req');
    const e = isRequestId(id) ? lookup(id) : null;
    return send(res, 200, e ? { ok: true, txHash: e.txHash, coreID: e.coreID, calledBack: !!e.calledBackAt } : { ok: false });
  }
  if (url.pathname.startsWith('/callout/img/') || url.pathname.startsWith('/callout/s/')) {
    if (limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (handleCards(req, res, url)) return;
  }
  if (url.pathname.startsWith('/callout')) {
    if (url.pathname.startsWith('/callout/api/') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleOracle(req, res, url)) return;
  }
  if (url.pathname.startsWith('/hook/')) {
    if (url.pathname.startsWith('/hook/api/') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleHook(req, res, url)) return;
  }
  if (url.pathname.startsWith('/quest')) {
    if ((url.pathname.startsWith('/quest/api/') || url.pathname === '/quest/login-callback') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleQuest(req, res, url)) return;
  }
  if (url.pathname.startsWith('/raiders')) {
    if (url.pathname.startsWith('/raiders/api/') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleRaiders(req, res, url)) return;
  }
  if (url.pathname.startsWith('/wall')) {
    if (url.pathname.startsWith('/wall/api/') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleWall(req, res, url)) return;
  }
  if (url.pathname.startsWith('/tip')) {
    if (url.pathname.startsWith('/tip/api/') && limited(ip)) return send(res, 429, { error: 'Too many requests, try again in a minute' });
    if (await handleTip(req, res, url)) return;
  }
  if (url.pathname !== '/mcp') return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server: POST only)' }, id: null });
  if (limited(ip)) return send(res, 429, { jsonrpc: '2.0', error: { code: -32000, message: 'Rate limit, try again in a minute' }, id: null });
  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }); }
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  registerTools(server);
  registerSafetyTools(server);
  registerPrompts(server);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    if (!res.headersSent) send(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});
srv.listen(PORT, HOST, () => { console.log(`coredrop-mcp listening on http://${HOST}:${PORT}/mcp`); startPulse(); });
