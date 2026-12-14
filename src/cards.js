// Share images (1200x630 PNG) and share pages for CalloutCore, so links on X/Telegram show a rich preview.
//   /callout/img/u/<caller>.png            profile card
//   /callout/img/season/<caller>/<YYYY-MM>.png  season card
//   /callout/img/q/<id>.png[?by=<caller>]  question card (duel when ?by is set)
//   /callout/s/u/<caller>, /callout/s/season/<caller>/<YYYY-MM>, /callout/s/q/<id>[?by=<caller>]
//     small HTML pages with og:image that forward people to the app.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { calloutRead as R } from './oracle.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONTS = ['unbounded-800.ttf', 'unbounded-600.ttf', 'inter-500.ttf', 'inter-700.ttf'].map((f) => path.join(HERE, '..', 'public', 'fonts', f));
const LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(HERE, '..', 'public', 'logos', 'dockie-128.png')).toString('base64');
const APP = 'https://dockie.coredrop.fun/callout/';
const SELF = (process.env.PUBLIC_BASE_URL || 'https://mcp.coredrop.fun').replace(/\/$/, '');
const CAT = { XCB: '#38bdf8', CTN: '#60a5fa', dOckie: '#facc15', Market: '#a78bfa', Listings: '#34d399', Video: '#f472b6' };

const x = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pts = (n) => (n > 0 ? '+' : '') + n;
/** Greedy word wrap by character budget (good enough for these fonts). */
function wrap(text, max, lines) {
  const out = []; let cur = '';
  for (const w of String(text).split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max) { out.push(cur.trim()); cur = w; } else cur += ' ' + w;
    if (out.length === lines) break;
  }
  if (out.length < lines && cur.trim()) out.push(cur.trim());
  if (out.length === lines && out.join(' ').length < String(text).length) out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, '') + ' …';
  return out;
}
const fmtVal = (unit, v) => unit === 'USD' ? '$' + Number(v).toLocaleString('en', { maximumFractionDigits: 4 }) : Number(v).toLocaleString('en', { maximumFractionDigits: 4 }) + (unit ? ' ' + unit : '');

function frame(inner, accent = '#facc15') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="g1" cx="0.9" cy="0" r="0.8"><stop offset="0" stop-color="${accent}" stop-opacity="0.28"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="0" cy="0.2" r="0.7"><stop offset="0" stop-color="#8b5cf6" stop-opacity="0.22"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></radialGradient>
    <linearGradient id="hl" x1="0" x2="1"><stop offset="0" stop-color="#facc15"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
    <pattern id="grid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M44 0H0V44" fill="none" stroke="#ffffff" stroke-opacity="0.04"/></pattern>
  </defs>
  <rect width="1200" height="630" fill="#07070a"/><rect width="1200" height="630" fill="url(#grid)"/>
  <rect width="1200" height="630" fill="url(#g1)"/><rect width="1200" height="630" fill="url(#g2)"/>
  <image href="${LOGO}" x="60" y="48" width="52" height="52"/>
  <text x="128" y="85" font-family="Unbounded" font-weight="800" font-size="30" fill="#ffffff">Callout<tspan fill="#facc15">Core</tspan></text>
  <text x="1140" y="84" text-anchor="end" font-family="Inter" font-weight="500" font-size="22" fill="#a1a1aa">free predictions about Core · settled by the chain</text>
  ${inner}
  <text x="60" y="590" font-family="Inter" font-weight="700" font-size="24" fill="#facc15">dockie.coredrop.fun/callout</text>
  </svg>`;
}
const avatarSvg = (p, cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.color}" fill-opacity="0.18" stroke="${p.color}" stroke-width="6"/>
  <text x="${cx}" y="${cy + r * 0.36}" text-anchor="middle" font-family="Unbounded" font-weight="800" font-size="${r}" fill="${p.color}">${x((p.name || '?').replace(/^cb[0-9a-f]{4}…/, '')[0]?.toUpperCase() || '?')}</text>`;
const stat = (xx, y, val, label, color = '#ffffff') => `<text x="${xx}" y="${y}" font-family="Unbounded" font-weight="800" font-size="54" fill="${color}">${x(val)}</text>
  <text x="${xx}" y="${y + 34}" font-family="Inter" font-weight="500" font-size="20" fill="#71717a" letter-spacing="2">${x(label.toUpperCase())}</text>`;

function profileSvg(id) {
  const p = R.profileOf(id), st = R.statsOf(id), lg = R.leagueOf(id);
  return frame(`${avatarSvg(p, 150, 235, 78)}
    <text x="260" y="225" font-family="Unbounded" font-weight="800" font-size="64" fill="#ffffff">${x(p.name)}</text>
    <text x="262" y="272" font-family="Inter" font-weight="700" font-size="28" fill="#facc15">${x(st.rank)}${lg.active ? ' · ' + x(lg.name) + ' league' : ''}${p.verified ? '  ✔ verified' : ''}</text>
    ${stat(60, 420, String(st.points), 'points', '#facc15')}
    ${stat(320, 420, st.accuracy == null ? '–' : st.accuracy + '%', 'right')}
    ${stat(620, 420, pts(st.vsCrowd), 'vs. crowd', st.vsCrowd >= 0 ? '#22e584' : '#ff4d6d')}
    ${stat(920, 420, String(st.bestStreak), 'best streak')}
    <text x="60" y="510" font-family="Inter" font-weight="500" font-size="24" fill="#a1a1aa">${x(st.calls)} calls · ${x(st.settled)} settled · ${x(st.badges.length)} badges</text>`);
}

function seasonSvg(id, month) {
  const s = R.seasonOf(id, month);
  const mName = new Date(month + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const medal = s.place === 1 ? '#facc15' : s.place === 2 ? '#d4d4d8' : s.place === 3 ? '#fb923c' : '#ffffff';
  return frame(`<text x="60" y="170" font-family="Inter" font-weight="700" font-size="26" fill="#a1a1aa" letter-spacing="4">SEASON CARD · ${x(mName.toUpperCase())}</text>
    ${avatarSvg(s, 135, 290, 70)}
    <text x="235" y="285" font-family="Unbounded" font-weight="800" font-size="58" fill="#ffffff">${x(s.name)}</text>
    <text x="237" y="330" font-family="Inter" font-weight="700" font-size="26" fill="#facc15">${x(s.rank)}${s.league !== 'Open' ? ' · ' + x(s.league) + ' league' : ''}</text>
    <text x="1140" y="330" text-anchor="end" font-family="Unbounded" font-weight="800" font-size="150" fill="${medal}">${s.place ? '#' + s.place : '–'}</text>
    <text x="1140" y="375" text-anchor="end" font-family="Inter" font-weight="500" font-size="22" fill="#71717a">${s.of ? 'of ' + s.of + ' callers' : 'no settled calls yet'}</text>
    ${stat(60, 470, pts(s.points), 'points this month', '#facc15')}
    ${stat(470, 470, s.accuracy == null ? '–' : s.accuracy + '%', 'right')}
    ${stat(720, 470, String(s.settled), 'settled calls')}`);
}

function questionSvg(id, by) {
  const m = R.market(id);
  if (!m) return null;
  const accent = CAT[m.category] || '#facc15';
  const ch = by ? R.findUser(by) : null;
  const chp = ch ? R.profileOf(ch) : null;
  const lines = wrap(m.question, 30, 3);
  const qy = 250;
  let footer;
  if (m.status === 'resolved') footer = `<text x="60" y="510" font-family="Unbounded" font-weight="800" font-size="56" fill="${m.type === 'yesno' ? (m.outcome ? '#22e584' : '#ff4d6d') : '#facc15'}">Result: ${x(m.type === 'yesno' ? (m.outcome ? 'YES' : 'NO') : fmtVal(m.unit, m.outcome))}</text>`;
  else if (m.type === 'yesno') footer = `<rect x="60" y="440" width="300" height="96" rx="24" fill="#22e584" fill-opacity="0.12" stroke="#22e584" stroke-opacity="0.6" stroke-width="3"/><text x="210" y="503" text-anchor="middle" font-family="Unbounded" font-weight="800" font-size="40" fill="#22e584">YES</text>
      <rect x="380" y="440" width="300" height="96" rx="24" fill="#ff4d6d" fill-opacity="0.12" stroke="#ff4d6d" stroke-opacity="0.6" stroke-width="3"/><text x="530" y="503" text-anchor="middle" font-family="Unbounded" font-weight="800" font-size="40" fill="#ff4d6d">NO</text>
      <text x="1140" y="503" text-anchor="end" font-family="Inter" font-weight="700" font-size="26" fill="#a1a1aa">${x(m.crowd.tips)} caller${m.crowd.tips === 1 ? '' : 's'} · what's your call?</text>`;
  else footer = `<text x="60" y="505" font-family="Unbounded" font-weight="800" font-size="40" fill="#facc15">Call the number${m.unit ? ' (' + x(m.unit) + ')' : ''}</text>
      <text x="1140" y="503" text-anchor="end" font-family="Inter" font-weight="700" font-size="26" fill="#a1a1aa">${x(m.crowd.tips)} caller${m.crowd.tips === 1 ? '' : 's'}</text>`;
  return frame(`${chp ? `<text x="60" y="170" font-family="Unbounded" font-weight="800" font-size="34" fill="#facc15">DUEL · ${x(chp.name)} challenges you</text>` : `<rect x="60" y="140" rx="18" width="${40 + m.category.length * 17}" height="40" fill="${accent}" fill-opacity="0.15"/><text x="80" y="168" font-family="Inter" font-weight="700" font-size="22" fill="${accent}">${x(m.category)}</text>`}
    ${lines.map((l, i) => `<text x="60" y="${qy + i * 66}" font-family="Unbounded" font-weight="800" font-size="52" fill="#ffffff">${x(l)}</text>`).join('')}
    ${footer}`, accent);
}

const cache = new Map();
function png(key, makeSvg) {
  const c = cache.get(key);
  if (c && Date.now() - c.at < 10 * 60_000) return c.buf;
  const svg = makeSvg();
  if (!svg) return null;
  const buf = new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' }, fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), buf });
  return buf;
}

function sharePage(res, { title, desc, image, target }) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${x(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta property="og:type" content="website"><meta property="og:title" content="${x(title)}"><meta property="og:description" content="${x(desc)}">
<meta property="og:image" content="${x(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="${x(target)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${x(title)}">
<meta name="twitter:description" content="${x(desc)}"><meta name="twitter:image" content="${x(image)}">
<meta http-equiv="refresh" content="0; url=${x(target)}"></head>
<body style="background:#07070a;color:#fff;font-family:system-ui;padding:40px"><p>Opening <a style="color:#facc15" href="${x(target)}">CalloutCore</a> …</p>
<script>location.replace(${JSON.stringify(target)});</script></body></html>`);
}

export function handleCards(req, res, url) {
  const p = url.pathname;
  const seg = p.split('/').map(decodeURIComponent); // ['', 'callout', 'img'|'s', kind, ...]
  if (seg[1] !== 'callout' || (seg[2] !== 'img' && seg[2] !== 's') || req.method !== 'GET') return false;
  const kind = seg[3];
  const clean = (v) => String(v || '').replace(/\.png$/, '');
  try {
    if (seg[2] === 'img') {
      let buf = null;
      if (kind === 'u') { const id = R.findUser(clean(seg[4])); if (id) buf = png('u:' + id, () => profileSvg(id)); }
      else if (kind === 'season') { const id = R.findUser(seg[4]); const mo = /^\d{4}-\d{2}$/.test(clean(seg[5])) ? clean(seg[5]) : R.monthNow(); if (id) buf = png('s:' + id + mo, () => seasonSvg(id, mo)); }
      else if (kind === 'q') { const by = String(url.searchParams.get('by') || '').slice(0, 44); buf = png('q:' + clean(seg[4]) + ':' + by, () => questionSvg(clean(seg[4]), by)); }
      if (!buf) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return true; }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=600', 'access-control-allow-origin': '*' });
      res.end(buf); return true;
    }
    // share pages
    if (kind === 'u') {
      const id = R.findUser(seg[4]); if (!id) return false;
      const pr = R.profileOf(id), st = R.statsOf(id);
      sharePage(res, { title: `${pr.name} on CalloutCore: ${st.points} points, ${st.rank}`, desc: 'Free predictions about Core Blockchain. Can you beat this caller?', image: `${SELF}/callout/img/u/${encodeURIComponent(pr.named ? pr.name : id)}.png`, target: `${APP}#u/${encodeURIComponent(pr.named ? pr.name : id)}` });
      return true;
    }
    if (kind === 'season') {
      const id = R.findUser(seg[4]); if (!id) return false;
      const mo = /^\d{4}-\d{2}$/.test(seg[5] || '') ? seg[5] : R.monthNow();
      const s = R.seasonOf(id, mo), key = encodeURIComponent(s.named ? s.name : id);
      sharePage(res, { title: `${s.name}'s CalloutCore season: ${s.place ? '#' + s.place : 'unranked'} with ${pts(s.points)} points`, desc: 'Free predictions about Core Blockchain, settled by the chain.', image: `${SELF}/callout/img/season/${key}/${mo}.png`, target: `${APP}#u/${key}` });
      return true;
    }
    if (kind === 'q') {
      const m = R.market(seg[4]); if (!m) return false;
      const by = String(url.searchParams.get('by') || '').slice(0, 44);
      const ch = by ? R.findUser(by) : null; const chp = ch ? R.profileOf(ch) : null;
      sharePage(res, { title: chp ? `⚔️ ${chp.name} challenges you: ${m.question}` : m.question, desc: chp ? 'Make your call on CalloutCore, then see who was right.' : 'Make your call on CalloutCore: free, settled by the chain.', image: `${SELF}/callout/img/q/${encodeURIComponent(m.id)}.png${chp ? '?by=' + encodeURIComponent(by) : ''}`, target: `${APP}#q/${encodeURIComponent(m.id)}${chp ? '/' + encodeURIComponent(by) : ''}` });
      return true;
    }
  } catch (e) { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('error'); console.log('[cards]', e.message); return true; }
  return false;
}
