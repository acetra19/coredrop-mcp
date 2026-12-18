// dOckie Hook: course + deterministic physics, shared by the browser game and the server.
// The server replays every submitted run from its inputs, so only + - * / and Math.sqrt are used in the
// physics (bit-identical in every JS engine) and nothing random happens inside step().
export const CORE_V = 18;
export const DT = 1 / 120, G = 1900, FLOOR = 860, X_END = 24000, MAX_FRAMES = 120 * 90, TIME_CAP = 100, HARD_FRAMES = 120 * 180;

// Rules 4 (from 17 Dec 2026): mashing no longer pays. The lift on release grows with the swing (none for a tap), and
// taps in a row overheat the hook: three are free, every further one jams it a bit longer (0.25 s up to 0.9 s). A real swing cools it down.
export const RULES_FROM = '2026-12-17';
// Rules 5 (from 18 Dec 2026): letting go of a ghost quickly is never a tap, so it does not use up a hook.
export const RULES5_FROM = '2026-12-18';
// Rules 6 (also from 18 Dec 2026): the start differs every day (your start height, the first anchor and the first push).
export const RULES6_FROM = '2026-12-18';
// Rules 7 (also from 18 Dec 2026): the taps refill a little sooner, after 0.16 s on the rope instead of 0.2 s (the boost is unchanged).
export const RULES7_FROM = '2026-12-18', REFILL7 = 0.16;
export const TAP = 0.2, LIFT_FULL = 0.45, FREE_TAPS = 3, jamFor = (over) => Math.min(0.9, 0.25 * over);
export const refillAt = (rules) => (rules >= 7 ? REFILL7 : TAP);
// Rules 8 (also from 18 Dec 2026): four free taps instead of three.
export const RULES8_FROM = '2026-12-18';
// Rules 9 (also from 18 Dec 2026): five free taps.
export const RULES9_FROM = '2026-12-18';
// Rules 10 (also from 18 Dec 2026): a ghost tows you up to just behind and above it, and letting go of it always gives a small hop upwards.
export const RULES10_FROM = '2026-12-18';
// Rules 11 (from 18 Dec 2026): going high pays. Big gems above the anchors take 0.6 s off, tailwind rings higher up push you forward.
export const RULES11_FROM = '2026-12-18', HI_ORE = 0.6;
// Rules 12 (also from 18 Dec 2026): the green gas lifts you gently up (2300 instead of 300, a bit more than gravity), the slowdown stays.
export const RULES12_FROM = '2026-12-18';
// Rules 13 (also from 18 Dec 2026): pressing with nothing in reach is remembered: keep holding and the hook catches the first anchor that comes into reach.
export const RULES13_FROM = '2026-12-18';
// Rules 14 (from 18 Dec 2026, replaces 12): the gas lift was too strong; only a slight lift (600 instead of 300), the slowdown stays.
export const RULES14_FROM = '2026-12-18';
// Rules 15 (from 18 Dec 2026): near the floor the hook reaches further (up to +200 px) and may take an anchor you just passed;
// the rope reels in while you fly towards the anchor, so a hook is never slack.
export const RULES15_FROM = '2026-12-18';
// Rules 16 (from 19 Dec 2026, idea: Bo): one boost orb floats up and down in the middle third. Touch it for a double boost
// (a push forward now and a second one 0.35 s later). It moves with the run clock, so catching it high is a matter of timing.
export const RULES16_FROM = '2026-12-19', ORB_PER = 300, ORB_2ND = 42; // 2.5 s for one up-and-down; second push after 42 frames
/** Orb position at a frame: a smoothed triangle wave (only + - * /, like the rest of the physics). */
export function orbAt(orb, frame) {
  const ph = ((frame + orb.off) % ORB_PER) / ORB_PER, t = ph < 0.5 ? ph * 2 : 2 - ph * 2, sm = t * t * (3 - 2 * t);
  return { x: orb.x, y: orb.y0 - orb.amp * sm };
}
// Rules 16 also brings the floor to life, different every day: trampolines bounce you back up, and over water you skip
// like a flat stone if you are fast enough (and lose a bit of speed), too slow and you sink.
export const SKIP_MIN = 650;
// Rules 17 (also from 19 Dec 2026): each day draws a light mix of extras, never all at once:
// wind (a gentle push from behind or ahead), a full or empty day (more strong or more breaking blocks),
// low ceilings over some stretches (bump your head and you are pushed back down, no crash), and the shape of the course
// (waves, a climb in the middle, or low and flat).
export const RULES17_FROM = '2026-12-19';
// Rules 18 (from 20 Dec 2026): a ceiling is a solid block (400 px high, as drawn). Before, touching it from the side or from
// above pulled you down through it. Now: from below you are pushed down (as before), from the side you bounce back off it,
// and on top you can land and slide along it.
export const RULES18_FROM = '2026-12-20', CEIL_H = 400;
// Also rules 18: a run ends at 100 s on the clock (not after 90 s of flight), so gems and stars that take time off also buy time.
// HARD_FRAMES is only a safety net for the replay.
export const freeTaps = (rules) => (rules >= 9 ? 5 : rules >= 8 ? 4 : FREE_TAPS);

/** Stars (big ⭐ gems) on a course: what a Star Run can reach at most. */
export const starsOf = (course) => course.ores.filter((o) => o.kind === 'hi').length;

export function rng(seed) {
  let a = 0; for (const ch of seed) a = (a * 31 + ch.charCodeAt(0)) | 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Daily course. blocks: real Core blocks [{blk, tx}] (strength from tx count), or null for simulated ones. */
export function buildCourse(day, blocks) {
  const R = rng('hook-' + day);
  const anchors = [], ores = [], gas = [];
  // own generator for the start, so the rest of the course draws the same numbers as before
  const Q = rng('hook-start-' + day), varied = day >= RULES6_FROM;
  const start = varied ? { x: 120, y: Math.round(300 + Q() * 140), vx: Math.round(460 + Q() * 120), vy: -Math.round(40 + Q() * 160) } : { x: 120, y: 380, vx: 520, vy: -120 };
  const firstY = varied ? Math.round(190 + Q() * 110) : 250;
  let x = varied ? 330 + Math.round(Q() * 110) : 360, i = 0, blk = 20100000;
  // with real blocks: the busiest ~12 % pull hard, and about every fifth block is one of the emptiest and breaks
  // (Core has many empty blocks, so not every empty block can break)
  let lo = 2, hi = 60, pWeak = 1;
  if (blocks && blocks.length) {
    const s = blocks.map((b) => b.tx).sort((a, b) => a - b); lo = s[0]; hi = Math.max(lo + 1, s[Math.floor(s.length * 0.88)]);
    pWeak = Math.min(1, (0.2 * s.length) / s.filter((v) => v === lo).length);
  }
  // rules 17: the mix of the day, from its own generator so the base course draws the same numbers
  const mods = { wind: 0, blocks: 'normal', shape: 'normal' };
  if (day >= RULES17_FROM) {
    const M = rng('hook-mix-' + day), pick = [];
    if (M() < 0.45) pick.push('wind'); if (M() < 0.4) pick.push('blocks'); if (M() < 0.35) pick.push('ceil'); if (M() < 0.45) pick.push('shape');
    if (!pick.length) pick.push(['wind', 'blocks', 'ceil', 'shape'][Math.floor(M() * 4)]);
    while (pick.length > 2) pick.splice(Math.floor(M() * pick.length), 1); // at most two extras a day
    const w = M(), b = M(), sh = M();
    if (pick.includes('wind')) mods.wind = w < 0.6 ? Math.round(40 + w * 80) : -Math.round(30 + (w - 0.6) * 100); // tailwind more often than headwind
    if (pick.includes('blocks')) mods.blocks = b < 0.5 ? 'full' : 'empty';
    if (pick.includes('shape')) mods.shape = sh < 0.4 ? 'waves' : sh < 0.7 ? 'climb' : 'low';
    mods.ceil = pick.includes('ceil');
  }
  const shapeY = (xx) => {
    if (mods.shape === 'waves') { const ph = (xx % 4800) / 4800, t = ph < 0.5 ? ph * 2 : 2 - ph * 2; return Math.round((t * t * (3 - 2 * t) - 0.5) * 220); }
    if (mods.shape === 'climb') { const u = xx / X_END, t = u < 0.5 ? u * 2 : 2 - u * 2; return -Math.round(t * t * (3 - 2 * t) * 150); }
    if (mods.shape === 'low') return 110;
    return 0;
  };
  while (x < X_END - 200) {
    let tx, b;
    if (blocks && blocks.length) { const B = blocks[i % blocks.length]; tx = B.tx; b = B.blk; }
    else { tx = Math.floor(R() < 0.18 ? R() * 3 : R() < 0.2 ? 60 + R() * 80 : 6 + R() * 40); b = blk += 7 + Math.floor(R() * 9); }
    const coin = R();
    let type = anchors.length < 2 ? 'normal' : tx <= lo && coin < pWeak ? 'weak' : tx >= hi ? 'strong' : 'normal';
    if (anchors.length >= 2 && type === 'normal' && mods.blocks !== 'normal' && ((coin * 7919) % 1) < 0.22) type = mods.blocks === 'full' ? 'strong' : 'weak'; // full/empty day
    const y0 = anchors.length === 0 ? firstY : Math.round(180 + R() * 280 - (R() < 0.25 ? 110 : 0)), y = anchors.length < 2 ? y0 : Math.max(70, Math.min(600, y0 + shapeY(x)));
    anchors.push({ x: Math.round(x), y, type, tx, blk: b });
    if (R() < 0.5) ores.push({ x: Math.round(x + 90 + R() * 80), y: Math.round(y + 120 + R() * 160) });
    x += 230 + R() * 140; i++;
  }
  // rules 11: bonuses above the anchors, from their own generator so the rest of the course stays the same
  const rings = [];
  if (day >= RULES11_FROM) {
    const U = rng('hook-high-' + day);
    for (let k = 2; k < anchors.length - 1; k++) {
      const a = anchors[k], b = anchors[k + 1], top = Math.min(a.y, b.y);
      if (U() < 0.45) ores.push({ x: Math.round((a.x + b.x) / 2 + (U() - 0.5) * 60), y: Math.round(top - 150 - U() * 170), kind: 'hi' });
      if (U() < 0.14) rings.push({ x: Math.round(a.x + 40 + U() * 120), y: Math.round(top - 280 - U() * 150) });
    }
  }
  // rules 16: the boost orb, in the middle third, from its own generator
  let orb = null;
  if (day >= RULES16_FROM) {
    const O = rng('hook-orb-' + day), x0 = X_END / 3 + 1200 + O() * (X_END / 3 - 2400);
    let k = 0; while (k < anchors.length - 2 && anchors[k + 1].x < x0) k++;
    const a = anchors[k], b = anchors[k + 1], top = Math.min(a.y, b.y);
    orb = { x: Math.round((a.x + b.x) / 2), y0: Math.round(Math.min(640, Math.max(a.y, b.y) + 170)), amp: 0, off: Math.floor(O() * ORB_PER) };
    orb.amp = Math.round(orb.y0 - (top - 230)); // from below the anchors up to well above them
  }
  // rules 16: the floor of the day (own generator): some days trampolines, some days water, some days both
  const floor = [];
  if (day >= RULES16_FROM) {
    const F = rng('hook-floor-' + day), m = F(), nT = m < 0.35 ? 3 + Math.floor(F() * 3) : m < 0.7 ? 0 : 2 + Math.floor(F() * 2), nW = m < 0.35 ? 0 : m < 0.7 ? 3 + Math.floor(F() * 3) : 2 + Math.floor(F() * 2);
    const want = []; for (let k = 0; k < nT; k++) want.push('tramp'); for (let k = 0; k < nW; k++) want.push('water');
    for (let k = want.length - 1; k > 0; k--) { const j = Math.floor(F() * (k + 1)); [want[k], want[j]] = [want[j], want[k]]; }
    const seg = (X_END - 3400) / Math.max(1, want.length);
    want.forEach((kind, k) => { const w = kind === 'tramp' ? 200 : Math.round(320 + F() * 260); floor.push({ kind, x: Math.round(2200 + k * seg + F() * (seg - w - 100)), w }); });
  }
  // rules 17: low ceilings over two or three stretches, well above the anchors there
  const ceil = [];
  if (mods.ceil) {
    const C = rng('hook-ceil-' + day), n = 2 + Math.floor(C() * 2), seg = (X_END - 4000) / n;
    for (let k = 0; k < n; k++) {
      const cx = Math.round(2600 + k * seg + C() * (seg - 2200)), cw = Math.round(1100 + C() * 700);
      let top = 9999; for (const a of anchors) if (a.x > cx - 200 && a.x < cx + cw + 200) top = Math.min(top, a.y);
      if (top < 9999) ceil.push({ x: cx, w: cw, y: Math.max(-60, top - 190) });
    }
    // nothing waits above a ceiling: drop gems and rings there, keep the orb below it
    const under = (o) => ceil.find((c) => o.x > c.x - 40 && o.x < c.x + c.w + 40);
    for (let k = ores.length - 1; k >= 0; k--) { const c = under(ores[k]); if (c && ores[k].y < c.y + 50) ores.splice(k, 1); }
    for (let k = rings.length - 1; k >= 0; k--) { const c = under(rings[k]); if (c && rings[k].y < c.y + 60) rings.splice(k, 1); }
    const oc = orb && under(orb); if (oc && orb.y0 - orb.amp < oc.y + 60) orb.amp = Math.max(80, orb.y0 - (oc.y + 60));
  }
  for (let k = 0; k < 9; k++) gas.push({ x: Math.round(1800 + k * 2400 + R() * 700), w: Math.round(260 + R() * 160) });
  return { day, rules: day >= RULES18_FROM ? 18 : day >= RULES17_FROM ? 17 : day >= RULES16_FROM ? 16 : day >= RULES15_FROM ? 15 : day >= RULES14_FROM ? 14 : day >= RULES13_FROM ? 13 : day >= RULES12_FROM ? 12 : day >= RULES11_FROM ? 11 : day >= RULES10_FROM ? 10 : day >= RULES9_FROM ? 9 : day >= RULES8_FROM ? 8 : day >= RULES7_FROM ? 7 : day >= RULES6_FROM ? 6 : day >= RULES5_FROM ? 5 : day >= RULES_FROM ? 4 : 2, real: !!(blocks && blocks.length), start, anchors, ores, gas, rings, orb, floor, ...(day >= RULES17_FROM ? { wind: mods.wind, blocks: mods.blocks, shape: mods.shape, ceil } : {}) };
}

const len = (x, y) => Math.sqrt(x * x + y * y);

/** One run. ghost: {p:[[x,y],...]} sampled every 2 frames (hookable as a short tow); echoes: [[x,y],...] from your last run. */
export function createSim(course, { ghost = null, echoes = [] } = {}) {
  const strict = course.rules >= 3;
  const anchors = course.anchors.map((a) => ({ ...a, broken: false }));
  const ores = course.ores.map((o) => ({ ...o, got: false }));
  const rings = (course.rings || []).map((r) => ({ ...r, got: false }));
  const ech = echoes.map(([x, y]) => ({ x, y, used: false, type: 'echo' }));
  const st = course.start || { x: 120, y: 380, vx: 520, vy: -120 };
  const S = { P: { x: st.x, y: st.y, vx: 0, vy: 0 }, hook: null, ropeL: 0, hookT: 0, t: 0, frame: 0, gCool: 0, heat: 0, jamT: 0, jamLen: 0, want: false, running: false, done: false, dead: false,
    rec: [], releases: [], inputs: [], anchors, ores, rings, echoes: ech, gas: course.gas, ghost, orb: course.orb ? { ...course.orb, got: false, second: 0 } : null };
  const queue = [];
  let ev = [];

  const gPos = (f) => { const g = S.ghost; if (!g) return null; const i = Math.floor(f / 2); const a = g.p[i], b = g.p[i + 1]; if (!a) return null; if (!b) return { x: a[0], y: a[1], end: true }; const k = (f % 2) / 2; return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k }; };
  const ghostSpeed = (f) => { const a = gPos(f), b = gPos(f + 2); return a && b ? len(b.x - a.x, b.y - a.y) / (2 * DT) : 0; };
  function target() {
    const P = S.P; let best = null, bs = -1e9;
    const consider = (o, kind, bonus) => {
      const dx = o.x - P.x, dy = o.y - P.y, d = len(dx, dy);
      const low = course.rules >= 15 ? Math.min(200, Math.max(0, P.y - 600)) : 0; // rules 15: more reach near the floor
      if (d > 520 + low || d < 40 || dx < -70 - low || dy > 60) return;
      const s = dx - Math.abs(d - 260) * 0.45 + bonus; if (s > bs) { bs = s; best = { o, kind }; }
    };
    for (const a of S.anchors) if (!a.broken && a.x > P.x - 300 && a.x < P.x + 500) consider(a, 'a', a.type === 'strong' ? 25 : 0);
    for (const e of S.echoes) if (!e.used) consider(e, 'e', 15);
    if (S.running && S.ghost && S.t >= S.gCool) { const gp = gPos(S.frame); if (gp && !gp.end) consider(gp, 'g', 40); }
    return best;
  }
  const pivot = () => (!S.hook ? null : S.hook.kind === 'g' ? gPos(S.frame) || S.hook.o : S.hook.o);
  function attach() {
    if (S.dead || S.done || S.hook) return;
    if (S.t < S.jamT) { S.want = true; ev.push({ e: 'jammed' }); return; } // keep holding: it hooks on once the jam is over
    const c = target(); if (!c) { if (course.rules >= 13 && S.running) S.want = true; return; } // rules 13: keep holding, it hooks on once something is in reach
    S.hook = c; const p = pivot(); S.ropeL = Math.max(110, len(S.P.x - p.x, S.P.y - p.y)); S.hookT = 0;
    ev.push({ e: 'attach', kind: c.kind, type: c.o.type });
    if (!S.running) { S.running = true; S.P.vx = st.vx; S.P.vy = st.vy; ev.push({ e: 'start' }); }
  }
  function release(why) {
    if (!S.hook) return;
    if (S.hook.kind === 'g') S.gCool = S.t + 4;
    if (S.hook.kind === 'e') S.hook.o.used = true;
    let boost = false;
    if (S.running && !S.dead && !S.done) {
      // a well-timed release (on the upswing) gets a lift
      const lift = !strict ? 1 : S.hookT < TAP ? 0 : Math.min(1, (S.hookT - TAP) / (LIFT_FULL - TAP));
      if (S.P.vy < 0 && lift > 0) { S.P.vy -= 260 * lift; S.P.vx += 60 * lift; boost = lift > 0.4; }
      if (course.rules >= 10 && S.hook.kind === 'g') S.P.vy = Math.min(S.P.vy, -320); // hop up off the ghost
      if (strict && !why) {
        if (S.hookT >= refillAt(course.rules)) S.heat = 0;
        else if (course.rules >= 5 && S.hook.kind === 'g') { /* quick release from a ghost: not a tap */ }
        else if (++S.heat > freeTaps(course.rules)) { S.jamLen = jamFor(S.heat - freeTaps(course.rules)); S.jamT = S.t + S.jamLen; ev.push({ e: 'jam', heat: S.heat, len: S.jamLen }); }
      }
      if (S.P.y < 520) S.releases.push([Math.round(S.P.x), Math.round(S.P.y)]); // only high releases leave echo hooks
    }
    S.hook = null; ev.push({ e: 'release', boost, why: why || 'input' });
  }
  function post() {
    const P = S.P;
    if (S.frame % 2 === 0) S.rec.push([Math.round(P.x * 10) / 10, Math.round(P.y * 10) / 10]);
    for (const o of S.ores) if (!o.got && Math.abs(o.x - P.x) < (o.kind ? 36 : 30) && Math.abs(o.y - P.y) < (o.kind ? 36 : 30)) { o.got = true; S.t = Math.max(0, S.t - (o.kind === 'hi' ? HI_ORE : 0.25)); ev.push({ e: 'ore', x: o.x, y: o.y, kind: o.kind || null }); }
    for (const r of S.rings) if (!r.got && Math.abs(r.x - P.x) < 48 && Math.abs(r.y - P.y) < 48) { r.got = true; P.vx = Math.min(1600, P.vx + 380); P.vy = Math.min(P.vy, 0) - 120; ev.push({ e: 'ring', x: r.x, y: r.y }); }
    if (S.orb) {
      const o = S.orb;
      if (!o.got) { const q = orbAt(o, S.frame); if (Math.abs(q.x - P.x) < 54 && Math.abs(q.y - P.y) < 54) { o.got = true; o.second = S.frame + ORB_2ND; P.vx = Math.min(1600, P.vx + 420); P.vy = Math.min(P.vy, 0) - 160; ev.push({ e: 'orb', x: q.x, y: q.y, n: 1 }); } }
      else if (o.second && S.frame >= o.second) { o.second = 0; P.vx = Math.min(1600, P.vx + 420); P.vy = Math.min(P.vy, 0) - 160; ev.push({ e: 'orb', x: P.x, y: P.y, n: 2 }); }
    }
    if (course.ceil && course.rules >= 18) for (const c of course.ceil) {
      const R = 18, top = c.y - CEIL_H - R; // the block plus the dog's radius
      if (P.x <= c.x - R || P.x >= c.x + c.w + R || P.y <= top || P.y >= c.y + R) continue;
      const px = P.x - P.vx * DT, py = P.y - P.vy * DT; // where it was a step ago
      if (py >= c.y + R) { P.y = c.y + R; if (P.vy < 0) { P.vy = -P.vy * 0.3; ev.push({ e: 'ceil', x: P.x, y: c.y }); } }
      else if (py <= top) { P.y = top; if (P.vy > 0) { if (P.vy > 150) ev.push({ e: 'roof', x: P.x, y: c.y - CEIL_H }); P.vy = -P.vy * 0.25; } }
      else if (px <= c.x - R) { P.x = c.x - R; if (P.vx > 0) { P.vx = -P.vx * 0.3; ev.push({ e: 'wall', x: c.x, y: P.y }); } }
      else if (px >= c.x + c.w + R) { P.x = c.x + c.w + R; if (P.vx < 0) P.vx = -P.vx * 0.3; }
      else { P.y = c.y + R; if (P.vy < 0) P.vy = 0; } // already inside (should not happen): out below
      break;
    }
    else if (course.ceil) for (const c of course.ceil) if (P.x > c.x && P.x < c.x + c.w && P.y < c.y + 18) { P.y = c.y + 18; if (P.vy < 0) { P.vy = -P.vy * 0.3; ev.push({ e: 'ceil', x: P.x, y: c.y }); } break; }
    if (P.y > FLOOR && P.vy > 0 && course.floor) for (const f of course.floor) {
      if (P.x < f.x || P.x > f.x + f.w) continue;
      if (f.kind === 'tramp') { P.y = FLOOR; P.vy = -Math.max(1000, P.vy * 0.9); if (S.hook) release('bounce'); ev.push({ e: 'bounce', x: P.x }); }
      else if (P.vx >= SKIP_MIN) { P.y = FLOOR; P.vy = -Math.max(420, P.vy * 0.5); P.vx *= 0.82; ev.push({ e: 'skip', x: P.x }); }
      else ev.push({ e: 'splash', x: P.x });
      break;
    }
    if (P.y > FLOOR) { S.dead = true; release('crash'); ev.push({ e: 'crash' }); }
    else if (P.x >= X_END) { S.done = true; release('finish'); ev.push({ e: 'finish', time: Math.round(S.t * 100) / 100 }); }
    else if (course.rules >= 18 ? S.t >= TIME_CAP || S.frame >= HARD_FRAMES : S.frame >= MAX_FRAMES) { S.dead = true; release('timeout'); ev.push({ e: 'crash', timeout: true }); }
  }
  function physics() {
    const P = S.P;
    if (!S.running || S.done || S.dead) return;
    S.t += DT; S.frame++;
    P.vy += G * DT;
    if (course.wind) P.vx += course.wind * DT;
    const gasUp = course.rules >= 14 ? 600 : course.rules >= 12 ? 2300 : 300;
    for (const z of S.gas) if (P.x > z.x && P.x < z.x + z.w) { P.vx -= 900 * DT; P.vy -= gasUp * DT; }
    if (S.hook) {
      S.hookT += DT;
      const p = pivot();
      if (!p || (S.hook.kind === 'g' && (p.end || S.hookT > 1.2))) release('ghost');
      else {
        const strong = S.hook.kind === 'a' && S.hook.o.type === 'strong', weak = S.hook.kind === 'a' && S.hook.o.type === 'weak';
        if (S.hook.kind === 'g' && course.rules >= 10) {
          // tow: no sag, steer to a spot just behind and above the ghost while moving with it
          const q = gPos(S.frame + 2), gvx = q ? (q.x - p.x) / (2 * DT) : 0, gvy = q ? (q.y - p.y) / (2 * DT) : 0;
          P.vy -= G * DT;
          const wx = gvx + (p.x - 50 - P.x) * 3, wy = gvy + (p.y - 60 - P.y) * 3, k = 7 * DT;
          P.vx += (wx - P.vx) * k; P.vy += (wy - P.vy) * k;
          P.x += P.vx * DT; P.y += P.vy * DT;
          return post();
        }
        if (weak && S.hookT > 0.5) { S.hook.o.broken = true; ev.push({ e: 'break', x: S.hook.o.x, y: S.hook.o.y }); release('break'); }
        else {
          const dx = P.x - p.x, dy = P.y - p.y, d = len(dx, dy) || 1, nx = dx / d, ny = dy / d;
          let tx = -ny, ty = nx; if (tx < 0) { tx = -tx; ty = -ty; }
          const vt = P.vx * tx + P.vy * ty; if (vt > 0) { const pump = strong ? 620 : 380; P.vx += tx * pump * DT; P.vy += ty * pump * DT; }
          S.ropeL = Math.max(150, S.ropeL - (strong ? 420 : 300) * DT);
          if (course.rules >= 15) { const e0 = len(P.x - p.x, P.y - p.y); if (e0 < S.ropeL) S.ropeL = Math.max(110, e0); } // rules 15: reel in, never slack
          const safe = FLOOR - 70 - p.y; if (S.ropeL > safe) S.ropeL = Math.max(safe, S.ropeL - 1100 * DT); // winch: a long rope never drags you into the floor
          P.x += P.vx * DT; P.y += P.vy * DT;
          const ex = P.x - p.x, ey = P.y - p.y, e = len(ex, ey) || 1;
          if (e > S.ropeL) { const mx = ex / e, my = ey / e; P.x = p.x + mx * S.ropeL; P.y = p.y + my * S.ropeL; const vr = P.vx * mx + P.vy * my; if (vr > 0) { P.vx -= mx * vr; P.vy -= my * vr; } }
          if (S.hook.kind === 'g') { const gs = ghostSpeed(S.frame) * 0.96, sp = len(P.vx, P.vy); if (gs > 50 && sp > gs) { P.vx *= gs / sp; P.vy *= gs / sp; } }
          return post();
        }
      }
    }
    P.vx *= 1 - 0.04 * DT; if (P.vx > 1600) P.vx = 1600; P.x += P.vx * DT; P.y += P.vy * DT;
    post();
  }
  return {
    S, gPos, pivot, target,
    press() { queue.push(1); }, unpress() { queue.push(0); },
    /** One fixed step: applies queued inputs (recorded with this frame), then physics. Returns the events. */
    step() {
      ev = [];
      while (queue.length) { const d = queue.shift(); if (S.done || S.dead) continue; S.inputs.push([S.frame, d]); if (d) attach(); else { S.want = false; release(); } }
      if (S.want && S.t >= S.jamT) { S.want = false; attach(); }
      physics();
      return ev;
    },
  };
}

/** Server-side check: replays inputs [[frame, 1|0], ...] and returns the outcome. */
export function replay(course, opts, inputs) {
  const sim = createSim(course, opts); const S = sim.S; let k = 0, guard = 0;
  if (!Array.isArray(inputs) || inputs.length > 4000) return { ok: false, error: 'bad inputs' };
  for (let i = 1; i < inputs.length; i++) if (!(inputs[i][0] >= inputs[i - 1][0])) return { ok: false, error: 'bad order' };
  while (!S.done && !S.dead && guard++ < HARD_FRAMES + 10) {
    while (k < inputs.length && inputs[k][0] === S.frame) { inputs[k][1] ? sim.press() : sim.unpress(); k++; }
    sim.step();
    if (!S.running && (k >= inputs.length || inputs[k][0] !== S.frame)) break; // never started: nothing more can happen
  }
  return { ok: true, done: S.done, dead: S.dead, time: S.done ? Math.round(S.t * 100) / 100 : null, frames: S.frame, rec: S.rec, releases: S.releases, x: Math.round(S.P.x), stars: S.ores.filter((o) => o.got && o.kind === 'hi').length };
}
