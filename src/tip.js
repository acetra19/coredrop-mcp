// Tip jar: anyone can make a "Tip me in dOckie" link/button for their Core address or name.
// Tipping = a CorePass payment request (corepass:tx) from the visitor to the recipient; nothing passes through us.
//   GET /tip                 builder: enter address/name → link, embed code, preview
//   GET /tip/<to>            tip page for a recipient (address, @handle or ORIC code)
//   GET /tip/badge.svg       embeddable button
//   GET /tip/api/request     → {qr, corepass, requestId}
//   GET /tip/api/status      → {status, txHash}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { rpc, tokenMeta, resolveToken, parseUnits, hexToBig, hexToNum, SEL, NETWORKS } from './core.js';
import { resolveRecipient } from './names.js';
import { newRequestId, callbackUrl, remember, lookup, isRequestId } from './callbacks.js';
import { scanForMatch } from './tools.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCKIE = 'cb08cc3cbdd95983bfd8ad653cd99eabe681052e1af6';
const LOGO32 = fs.readFileSync(path.join(HERE, '..', 'public', 'logos', 'dockie-64.png')).toString('base64');
const UNIT = { dockie: 'dOckie', ctn: 'CTN', xcb: 'XCB' };
const tok = (url) => (UNIT[url.searchParams.get('token')] ? url.searchParams.get('token') : 'dockie');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const html = (res, body) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(body); };

async function tokenFor(t) {
  const s = String(t || 'dockie').toLowerCase();
  if (s === 'xcb') return { address: null, symbol: 'XCB', decimals: 18 };
  const addr = s === 'dockie' ? DOCKIE : await resolveToken(s);
  const m = await tokenMeta(addr);
  return { address: m.address, symbol: m.symbol, decimals: m.decimals };
}

async function makeRequest(to, amount, token) {
  const named = await resolveRecipient(to);
  if (!named.found) throw new Error('Unknown recipient');
  if (named.network !== 'mainnet' || NETWORKS[named.address.slice(0, 2)] !== 'mainnet') throw new Error('Recipient is not on Core mainnet');
  const tk = await tokenFor(token);
  const raw = parseUnits(String(amount), tk.decimals);
  if (raw <= 0n) throw new Error('Amount must be greater than 0');
  const price = hexToBig(await rpc('xcb_energyPrice')).toString();
  const requestId = newRequestId();
  const deadline = Math.floor(Date.now() / 1000) + 30 * 60;
  const tail = `&conn=${encodeURIComponent(callbackUrl(requestId))}&dl=${deadline}&type=callback`;
  let uri; let expect;
  if (tk.address) {
    const data = SEL.transfer + named.address.padStart(64, '0') + raw.toString(16).padStart(64, '0');
    uri = `corepass:tx/?val=0&to=${tk.address}&data=${data}&ep=${price}&el=100000${tail}`;
    expect = { to: tk.address, input: data, value: '0' };
  } else {
    uri = `corepass:tx/?val=${raw}&to=${named.address}&ep=${price}&el=30000${tail}`;
    expect = { to: named.address, input: '', value: raw.toString() };
  }
  const startBlock = hexToNum(await rpc('xcb_blockNumber'));
  remember(requestId, { expect, recipient: named.address, amount: String(amount), asset: tk.symbol, startBlock, deadline });
  const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#06080f', light: '#ffffff' } });
  return { requestId, corepass: uri, qr, recipient: named.address, asset: tk.symbol };
}

async function status(id) {
  if (!isRequestId(id)) return { status: 'unknown' };
  const e = lookup(id);
  if (!e) return { status: 'unknown' };
  if (!e.txHash && e.expect) {
    try { const h = await scanForMatch(e); if (h) e.txHash = h; } catch { /* retry next poll */ }
  }
  if (!e.txHash) return { status: 'waiting' };
  const rc = await rpc('xcb_getTransactionReceipt', [e.txHash]).catch(() => null);
  return { status: !rc ? 'pending' : rc.status === '0x1' ? 'confirmed' : 'failed', txHash: e.txHash };
}

const CSS = `:root{--bg:#06080f;--panel:#0d1326;--cyan:#00f0ff;--txt:#e6f2ff;--dim:#7d90b0;--ok:#3cffaa;--gold:#f2b33d}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 50% -10%,rgba(242,179,61,.12),transparent 60%),var(--bg);color:var(--txt);font:17px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;min-height:100vh}
main{max-width:560px;margin:0 auto;padding:28px 20px 60px}a{color:var(--cyan)}
.top{display:flex;align-items:center;gap:14px}.top img{width:64px;height:64px;border-radius:50%;box-shadow:0 0 0 2px var(--gold)}
h1{font:700 28px/1.2 system-ui,sans-serif;margin:0}.sub{color:var(--dim);font-size:15px;margin:2px 0 0}
.card{background:var(--panel);border:1px solid rgba(242,179,61,.3);border-radius:12px;padding:18px;margin-top:22px}
.amts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.amts button,.go{font:700 17px system-ui,sans-serif;padding:14px 8px;border-radius:10px;border:1px solid var(--gold);background:transparent;color:var(--gold);cursor:pointer}
.amts button:hover,.go{background:var(--gold);color:var(--bg)}input,select{width:100%;font:16px system-ui,sans-serif;padding:12px;border-radius:10px;border:1px solid rgba(0,240,255,.35);background:#050913;color:var(--txt);margin-top:10px}
.row{display:flex;gap:10px}.row input{flex:1}.go{margin-top:10px;width:100%}
#qr{display:none;text-align:center}#qr .q{background:#fff;border-radius:12px;padding:10px;width:260px;margin:12px auto}#qr .q svg{width:100%;height:auto;display:block}
.mono{font:13px ui-monospace,Menlo,monospace;color:var(--dim);overflow-wrap:anywhere}.ok{color:var(--ok);font-weight:700}
pre{background:#050913;border:1px solid rgba(0,240,255,.25);border-radius:8px;padding:12px;overflow:auto;font:12.5px/1.5 ui-monospace,Menlo,monospace;color:#bfefff;white-space:pre-wrap;word-break:break-all}
footer{margin-top:34px;font:13px ui-monospace,monospace;color:var(--dim)}`;

function tipPage(named, label, token) {
  const amts = { xcb: ['0.1', '1', '5'], ctn: ['1', '5', '20'], dockie: ['100', '1000', '10000'] }[token];
  const unit = UNIT[token];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tip ${esc(label)} in ${unit}</title><meta property="og:title" content="Tip ${esc(label)} in ${unit}"><meta property="og:image" content="https://mcp.coredrop.fun/logos/dockie-512.png">
<style>${CSS}</style></head><body><main>
<div class="top"><img src="/logos/dockie-128.png" alt=""><div><h1>Tip ${esc(label)}</h1><p class="sub">in ${unit} on Core Blockchain</p></div></div>
<p class="mono">${esc(named.address)}</p>
<div class="card" id="pick"><div class="amts">${amts.map((a) => `<button data-a="${a}">${Number(a).toLocaleString('en')}</button>`).join('')}</div>
<div class="row"><input id="custom" inputmode="decimal" placeholder="Other amount (${unit})"></div><button class="go" id="gocustom">Tip</button></div>
<div class="card" id="qr"><div id="msg">Scan with CorePass and confirm</div><div class="q" id="qrbox"></div>
<a id="open" href="#">Open in CorePass (on this phone)</a><p class="mono" id="st">Waiting for confirmation …</p></div>
<footer>Your tip goes straight from your CorePass to ${esc(label)}. Nothing passes through coredrop. · <a href="/tip">Make your own tip button</a> · <a href="/">coredrop MCP</a></footer>
</main><script>
const TO=${JSON.stringify(named.input)},TOKEN=${JSON.stringify(token)};let poll;
async function tip(a){if(!a||!(Number(a)>0))return;document.getElementById('pick').style.display='none';const q=document.getElementById('qr');q.style.display='block';
const r=await (await fetch('/tip/api/request?to='+encodeURIComponent(TO)+'&amount='+encodeURIComponent(a)+'&token='+TOKEN)).json();
if(r.error){document.getElementById('msg').textContent=r.error;return}
document.getElementById('msg').textContent='Tip '+Number(a).toLocaleString('en')+' '+r.asset+': scan with CorePass and confirm';
document.getElementById('qrbox').innerHTML=r.qr;document.getElementById('open').href=r.corepass;
poll=setInterval(async()=>{const s=await (await fetch('/tip/api/status?req='+r.requestId)).json();const st=document.getElementById('st');
if(s.status==='confirmed'){clearInterval(poll);document.getElementById('qrbox').style.display='none';document.getElementById('open').style.display='none';
document.getElementById('msg').innerHTML='<span class="ok">Thank you! Tip received.</span>';st.innerHTML='Tx: '+s.txHash}
else if(s.status==='failed'){clearInterval(poll);st.textContent='The transaction failed.'}else if(s.status==='pending'){st.textContent='Sent, waiting for the block …'}},4000)}
document.querySelectorAll('.amts button').forEach(b=>b.onclick=()=>tip(b.dataset.a));document.getElementById('gocustom').onclick=()=>tip(document.getElementById('custom').value.replace(',','.'));
</script></body></html>`;
}

const BUILDER = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>dOckie tip button</title><meta property="og:image" content="https://mcp.coredrop.fun/logos/dockie-512.png"><style>${CSS}</style></head><body><main>
<div class="top"><img src="/logos/dockie-128.png" alt=""><div><h1>Your dOckie tip button</h1><p class="sub">Let people thank you in dOckie, straight to your CorePass</p></div></div>
<div class="card"><label>Your Core address (cb…) or name</label><input id="to" placeholder="cb… or ORIC code" autocomplete="off">
<select id="tk"><option value="dockie">Tips in dOckie</option><option value="ctn">Tips in CTN</option><option value="xcb">Tips in XCB</option></select>
<p class="mono" id="res"></p></div>
<div class="card" id="out" style="display:none"><b>Your tip link</b><pre id="link"></pre><b>Button for your website</b><p id="prev"></p><pre id="code"></pre></div>
<footer>Tips go directly from the sender's CorePass to your address: coredrop never holds funds. · <a href="/">coredrop MCP</a></footer>
</main><script>
let t;const to=document.getElementById('to'),tk=document.getElementById('tk');
async function upd(){const v=to.value.trim();const res=document.getElementById('res');if(!v){document.getElementById('out').style.display='none';res.textContent='';return}
const r=await (await fetch('/tip/api/resolve?to='+encodeURIComponent(v))).json();
if(!r.ok){res.textContent=r.error;document.getElementById('out').style.display='none';return}
res.textContent='→ '+r.address+(r.kind!=='address'?' ('+r.kind+')':'');
const q=tk.value==='dockie'?'':'?token='+tk.value;const link=location.origin+'/tip/'+encodeURIComponent(v)+q;const badge=location.origin+'/tip/badge.svg'+q;
document.getElementById('link').textContent=link;const code='<a href="'+link+'" target="_blank" rel="noopener"><img src="'+badge+'" alt="Tip me in '+tk.options[tk.selectedIndex].text.replace('Tips in ','')+'" height="44"></a>';
document.getElementById('code').textContent=code;document.getElementById('prev').innerHTML=code;document.getElementById('out').style.display='block'}
to.oninput=()=>{clearTimeout(t);t=setTimeout(upd,350)};tk.onchange=upd;
</script></body></html>`;

function badge(token) {
  const label = `Tip me in ${UNIT[token]}`;
  const w = 64 + label.length * 9.2;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="44" viewBox="0 0 ${w} 44">
<rect width="${w}" height="44" rx="22" fill="#11161f" stroke="#f2b33d" stroke-width="2"/>
<clipPath id="c"><circle cx="22" cy="22" r="16"/></clipPath><image href="data:image/png;base64,${LOGO32}" xlink:href="data:image/png;base64,${LOGO32}" x="6" y="6" width="32" height="32" clip-path="url(#c)"/>
<text x="46" y="28" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" font-size="16" font-weight="700" fill="#f2b33d">${label}</text></svg>`;
}

/** Returns true if the request was handled. */
export async function handleTip(req, res, url) {
  const p = url.pathname;
  if (!p.startsWith('/tip') || req.method !== 'GET') return false;
  if (p === '/tip' || p === '/tip/') { html(res, BUILDER); return true; }
  if (p === '/tip/badge.svg') {
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' });
    res.end(badge(tok(url))); return true;
  }
  try {
    if (p === '/tip/api/resolve') {
      const r = await resolveRecipient(url.searchParams.get('to') || '');
      if (!r.found) json(res, 200, { ok: false, error: 'Not a valid Core address, and no name matched.' });
      else if (r.network !== 'mainnet') json(res, 200, { ok: false, error: 'This is not a Core mainnet (cb…) address.' });
      else json(res, 200, { ok: true, address: r.address, kind: r.kind });
      return true;
    }
    if (p === '/tip/api/request') {
      const r = await makeRequest(url.searchParams.get('to') || '', url.searchParams.get('amount') || '', url.searchParams.get('token') || 'dockie');
      json(res, 200, r); return true;
    }
    if (p === '/tip/api/status') { json(res, 200, await status(url.searchParams.get('req'))); return true; }
    const to = decodeURIComponent(p.slice(5));
    if (to && !to.includes('/')) {
      const named = await resolveRecipient(to);
      if (!named.found || named.network !== 'mainnet') { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Unknown Core address or name.'); return true; }
      const label = named.handle || named.code || `${named.address.slice(0, 6)}…${named.address.slice(-4)}`;
      html(res, tipPage({ ...named, input: to }, label, tok(url)));
      return true;
    }
  } catch (e) {
    json(res, 400, { error: String(e?.message || e) }); return true;
  }
  return false;
}
