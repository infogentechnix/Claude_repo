// Honey Bee — a Watercolor Brush comedy. Everything is a pure function of t (engine.js holds the brush).
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
window.DUR = 30;
const BPM = 96, BEAT = 60 / BPM, BAR = 4 * BEAT;          // 0.625 s · 2.5 s · 12 bars
const bar = (b, beat = 1) => (b - 1) * BAR + (beat - 1) * BEAT;

// ---------- timeline ----------
const T = {
  paint: { sky: [0, .8], hill: [.2, 1.0], grass: [.4, 1.3], stems: [.8, 1.8], buds: [1.2, 2.2] },
  zz: [1.6, 2.4],
  knock1: [bar(2, 3), bar(2, 4)],          // 3.75, 4.375
  eye: bar(7, 2),                          // 15.625: one eye opens
  bloom: [bar(8), bar(8) + .8],            // 17.5: the tulip opens
  dive: [18.6, 19.15], puff: 19.2, out: [20.3, 20.8], choo: 21.3,
  zip: [22.4, 23.4],
  knock2: [bar(10, 3), bar(10, 4)],        // 23.75, 24.375
};
const VO = [
  { id: 'b1', who: 'bee', t: 4.9, d: .831, text: 'Knock, knock.' },
  { id: 't1', who: 'tulip', t: 6.5, d: .936, text: "Who's there?" },
  { id: 'b2', who: 'bee', t: 8.3, d: .729, text: 'Honey bee.' },
  { id: 't2', who: 'tulip', t: 9.8, d: 1.06, text: 'Honey bee who?' },
  { id: 'b3', who: 'bee', t: 11.6, d: 1.52, text: 'Honey, be a dear and open the door!' },
  { id: 't3', who: 'tulip', t: 16.2, d: 1.052, text: 'Ugh. Fine.' },
  { id: 'b4', who: 'bee', t: 20.9, d: .674, text: 'Ah-choo!' },
  { id: 'b5', who: 'bee', t: 24.8, d: .804, text: 'Knock, knock!' },
  { id: 't4', who: 'tulip', t: 26.5, d: 1.653, text: 'Every. Single. Morning.' },
];
const SUBS = VO.map((v, i) => {
  const next = VO[i + 1] ? VO[i + 1].t - .05 : 1e9;
  return { who: v.who, t0: v.t, t1: Math.min(next, v.t + Math.max(1.8, v.d + .6)), text: v.text };
});

// ---------- palette ----------
const SKY_T = '#cfe0ea', SKY_B = '#f6dcc0', HILL = '#b7c9a8', GRASS = '#9cb86a', GRASS2 = '#6f9a4e', STEM = '#5f8a44';
const PETAL = '#e0566a', PETAL_D = '#b23a52', PETAL_L = '#ea7c8a', STAMEN = '#e8b13a';
const BEE = '#e9b43c', BEE_D = '#c98f22', HEAD = '#3b2f25', WING = '#bcd2e0', GOLD = '#e0a53a';

// ---------- layout ----------
const GROUND = 960;
const TULIPS = [{ x: 520, y: 600, s: .82 }, { x: 960, y: 520, s: 1 }, { x: 1400, y: 580, s: .86 }];
const HERO = TULIPS[1], NEXT = TULIPS[2];
const FACE = [HERO.x, HERO.y - 78];                      // the hero's face, world
const H1 = [818, 474], H2 = [NEXT.x - 140, NEXT.y - 50];   // where the bee hovers to knock

// camera keyframes: [t, cx, cy, zoom]
const CAM = [
  [0, 960, 560, 1], [3.0, 960, 560, 1], [4.6, 885, 488, 1.9], [15.0, 900, 488, 2.1], [15.6, 958, 470, 3.3], [17.4, 958, 470, 3.4],
  [18.5, 925, 478, 1.75], [22.3, 915, 470, 1.65], [23.5, 1235, 520, 1.55], [26.0, 1240, 520, 1.6], [26.6, 960, 468, 2.6], [30, 960, 466, 2.85],
];
const camX = monotone(CAM.map(k => [k[0], k[1]])), camY = monotone(CAM.map(k => [k[0], k[2]])), camZ = monotone(CAM.map(k => [k[0], k[3]]));
const cam = t => ({ x: camX(t), y: camY(t), z: camZ(t) });
const toScreen = (c, x, y) => [W / 2 + (x - c.x) * c.z, H / 2 + (y - c.y) * c.z];

// ---------- background ----------
function buildBG() {
  const G = { sky: [], hill: [], grass: [], stems: [] };
  withSeed(11, () => {
    for (let i = 0; i < 20; i++) {
      const y = 20 + i * 36 + rnd(-8, 8), c = mixc(SKY_T, SKY_B, clamp(y / 720));
      G.sky.push(mk(qcurve(-140, y, 2060, y + rnd(-16, 16), rnd(-24, 24), 24), rnd(60, 86), c, { prof: 'even', nb: 4, a: rnd(.3, .45), rough: .3 }));
    }
    G.sky.push(mk(qcurve(1500, 230, 1620, 230, 0, 6), 120, '#f3c48c', { prof: 'leaf', nb: 3, a: .35 }));    // low dawn sun
  });
  withSeed(12, () => {
    for (let i = 0; i < 5; i++) {
      const y = 700 + i * 22;
      G.hill.push(mk(qcurve(-140, y + 20, 2060, y, rnd(-60, 60), 30), 70, mixc(HILL, GRASS, i / 5), { prof: 'even', nb: 5, a: rnd(.28, .38), rough: .35 }));
    }
    G.hill.push(mk(qcurve(-120, 760, 2040, 756, 8, 30), 60, PAPER, { prof: 'even', nb: 5, a: .5, rough: .35 }));  // morning mist
  });
  withSeed(13, () => {
    for (let i = 0; i < 12; i++) {
      const y = 840 + i * 24 + rnd(-6, 6);
      G.grass.push(mk(qcurve(-140, y, 2060, y + rnd(-8, 8), rnd(-14, 14), 24), rnd(46, 66), i % 3 ? GRASS : GRASS2, { prof: 'even', nb: 5, a: rnd(.38, .52), rough: .28 }));
    }
    for (let k = 0; k < 140; k++) {
      const x = rnd(-40, 1960), y = rnd(850, 900), h = rnd(30, 70);
      G.grass.push(mk(qcurve(x, y, x + rnd(-14, 14), y - h, rnd(-8, 8), 6), rnd(5, 8), rnd() < .5 ? GRASS : GRASS2, { prof: 'tip', nb: 0, a: rnd(.5, .8) }));
    }
  });
  withSeed(14, () => {
    for (const tp of TULIPS) {
      const s = tp.s, st = mk(qcurve(tp.x + rnd(-6, 6), GROUND, tp.x, tp.y + 6, rnd(-14, 14), 16), 10 * s, STEM, { prof: 'even', nb: 3, a: .85 });
      G.stems.push(st, edgeOf(st, 1, 1.6, INK2, .45));
      G.stems.push(mk(qcurve(tp.x - 4, GROUND - 20, tp.x - 90 * s, GROUND - 230 * s, -30 * s, 12), 34 * s, GRASS2, { prof: 'leaf', nb: 4, a: .75 }));
      G.stems.push(mk(qcurve(tp.x + 4, GROUND - 40, tp.x + 80 * s, GROUND - 260 * s, 26 * s, 12), 30 * s, GRASS, { prof: 'leaf', nb: 4, a: .75 }));
    }
  });
  return G;
}

// ---------- tulips: petals in local coords (base at 0,0, pointing up), drawn rotated for the bloom ----------
function petal(seed, w, h, col, shade) {
  return withSeed(seed, () => {
    const L = [mk(qcurve(0, 0, 0, -h, rnd(-4, 4), 14), w, col, { prof: 'leaf', nb: 5, a: .86 })];
    L.push(mk(qcurve(w * .18, -h * .1, w * .1, -h * .9, -6, 10), w * .35, shade, { prof: 'leaf', nb: 2, a: .4 }));
    L.push(edgeOf(L[0], -1, 1.8, INK2, .5));
    return L;
  });
}
let PET = {}, STAMENS = [];
const PETALS = [   // [key, closed angle, open angle, x offset]
  ['back', 0, 0, 0], ['l', -.2, -1.05, -10], ['r', .2, 1.05, 10], ['fl', -.08, -.5, -4], ['fr', .08, .5, 4],
];
function buildTulips() {
  PET.back = spriteAt(petal(21, 92, 150, PETAL_D, PETAL_D), 3);
  PET.l = spriteAt(petal(22, 70, 146, PETAL, PETAL_D), 3); PET.r = spriteAt(petal(23, 70, 146, PETAL, PETAL_D), 3);
  PET.fl = spriteAt(petal(24, 62, 132, PETAL_L, PETAL), 3); PET.fr = spriteAt(petal(25, 62, 132, PETAL_L, PETAL), 3);
  STAMENS = withSeed(26, () => {
    const L = [];
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * .22; L.push(mk(polar(0, -18, a, rnd(46, 62), rnd(-4, 4), 6), 5, '#8a6a2a', { prof: 'tip', nb: 0, a: .8 })); }
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * .22, r = 62; L.push(mk(qcurve(Math.cos(a) * r - 4, -18 + Math.sin(a) * r, Math.cos(a) * r + 4, -18 + Math.sin(a) * r, 0, 3), 13, STAMEN, { prof: 'leaf', nb: 0, a: .9 })); }
    return L;
  });
}
function drawTulip(tp, open, wob) {   // open 0..1(+overshoot); wob: petal wobble from knocks
  ctx.save(); ctx.translate(tp.x, tp.y); ctx.scale(tp.s, tp.s);
  const order = open > .02 ? ['back', 'stamens', 'l', 'r', 'fl', 'fr'] : ['back', 'l', 'r', 'fl', 'fr'];
  for (const k of order) {
    if (k === 'stamens') { const p = seg(open, .15, .9); if (p > 0) drawList(ctx, STAMENS, p); continue; }
    const [, a0, a1, dx] = PETALS.find(p => p[0] === k);
    ctx.save(); ctx.translate(dx * (1 + open), 0); ctx.rotate(lerp(a0, a1, open) + wob * (k === 'back' ? .3 : 1)); drawSpr(PET[k]); ctx.restore();
  }
  ctx.restore();
}
// the hero's face: asleep, one eye open, deadpan
function drawFace(t, open) {
  const [fx, fy] = FACE, s = HERO.s, yo = open > .3 ? -6 : 0;
  ctx.save(); ctx.translate(fx, fy + yo); ctx.lineCap = 'round'; ctx.strokeStyle = rgba(INK, .85); ctx.lineWidth = 2.6;
  const eyeOpen = t >= T.eye, dead = t >= 26.2;
  for (const side of [-1, 1]) {
    const ex = side * 17 * s, ey = 0;
    ctx.beginPath();
    if (dead) {                                                // half-lidded, unimpressed
      ctx.arc(ex, ey + 1, 7, 0, Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex - 8, ey + 1); ctx.lineTo(ex + 8, ey + 1); ctx.stroke();
      ctx.fillStyle = rgba(INK, .85); ctx.beginPath(); ctx.arc(ex, ey + 4, 2.4, 0, Math.PI * 2); ctx.fill();
    } else if (eyeOpen && side === 1 && t < T.bloom[0]) {     // one eye opens
      const p = eo(seg(t, T.eye, T.eye + .15));
      ctx.fillStyle = rgba(PAPER, .95); ctx.beginPath(); ctx.ellipse(ex, ey, 7, 7 * p + .5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = rgba(INK, .9); ctx.beginPath(); ctx.arc(ex - 2, ey + 1, 2.6 * p, 0, Math.PI * 2); ctx.fill();
    } else if (open > .5) {                                    // awake after the bloom: small happy closed eyes
      ctx.arc(ex, ey + 3, 6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else { ctx.arc(ex, ey - 2, 6, Math.PI * .15, Math.PI * .85); ctx.stroke(); }   // asleep
  }
  ctx.beginPath();
  if (dead) { ctx.moveTo(-7, 15); ctx.lineTo(7, 15); }
  else if (open > .5) ctx.arc(0, 11, 6, Math.PI * .15, Math.PI * .85);
  else ctx.arc(0, 15, 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ---------- the bee ----------
let BEE_SPR, WING_UP, WING_DN, DUST_SPR, PUFF = [];
function buildBee() {
  const body = [];
  withSeed(31, () => {
    body.push(mk(qcurve(-42, 0, 34, -2, -4, 12), 54, BEE, { prof: 'leaf', nb: 6, a: .9 }));
    body.push(mk(qcurve(-36, 10, 28, 12, 4, 10), 22, BEE_D, { prof: 'leaf', nb: 2, a: .45 }));
    for (const x of [-20, -2, 15]) body.push(mk(qcurve(x - 3, -24, x + 3, 22, 5, 8), 10, INK, { prof: 'even', nb: 2, a: .82 }));
    body.push(mk(qcurve(-44, 2, -60, 4, 0, 5), 7, INK, { prof: 'tip', nb: 0, a: .9 }));          // stinger
    body.push(mk(qcurve(36, -6, 58, -6, 0, 6), 40, HEAD, { prof: 'leaf', nb: 3, a: .92 }));       // head
    body.push(mk(qctrl(52, -22, 56, -48, 70, -50, 8), 3, INK, { prof: 'even', nb: 0, a: .9 }));   // antennae
    body.push(mk(qctrl(46, -22, 44, -46, 54, -54, 8), 3, INK, { prof: 'even', nb: 0, a: .9 }));
    body.push(mk(qcurve(-6, 22, -10, 34, 2, 4), 3, INK, { prof: 'even', nb: 0, a: .8 }), mk(qcurve(10, 22, 8, 34, 2, 4), 3, INK, { prof: 'even', nb: 0, a: .8 }));
  });
  BEE_SPR = spriteAt(body, 4);
  const wing = (seed, a) => withSeed(seed, () => [mk(polar(-2, -18, a, 62, -6, 8), 32, WING, { prof: 'leaf', nb: 3, a: .5 }), mk(polar(6, -20, a + .25, 50, -6, 8), 26, WING, { prof: 'leaf', nb: 2, a: .42 })]);
  WING_UP = spriteAt(wing(32, -1.9), 4); WING_DN = spriteAt(wing(33, -2.6), 4);
  DUST_SPR = spriteAt(withSeed(34, () => { const L = []; clump(L, 0, -2, 36, 44, [GOLD, '#f0c860', '#e8b13a'], { sx: 1.6, sy: .9, l0: 5, l1: 11, w0: 6, w1: 11, a0: .7, a1: .95 }); return L; }), 4);
  PUFF = withSeed(35, () => Array.from({ length: 46 }, () => ({ a: rnd(0, Math.PI * 2), r: rnd(30, 120), s: rnd(5, 12), c: pick([GOLD, '#f0c860', STAMEN]) })));
}
const bob = t => 5 * Math.sin(t * 5.2) + 2 * Math.sin(t * 11.3);
const ENTER = [[1.0, -120, 430], [1.6, 280, 320], [2.1, 520, 410], [2.45, 440, 520], [2.85, 610, 380], [3.35, H1[0], H1[1]]];
const ex = monotone(ENTER.map(k => [k[0], k[1]])), ey = monotone(ENTER.map(k => [k[0], k[2]]));
const knockOff = (t, ts) => ts.reduce((m, k) => m + 30 * Math.exp(-Math.pow((t - k) / .07, 2)), 0);
function beeState(t) {          // {x, y, rot, sc, a, dusted}
  let x, y, rot = 0, sc = 1, a = 1;
  if (t < ENTER[0][0]) return null;
  if (t < 3.35) { x = ex(t); y = ey(t); rot = .15 * Math.sin(t * 6); }
  else if (t < T.dive[0]) { x = H1[0] + knockOff(t, T.knock1); y = H1[1] + bob(t); }
  else if (t < T.out[0]) {
    const p = ei(seg(t, ...T.dive)); x = lerp(H1[0], HERO.x - 6, p); y = lerp(H1[1], HERO.y - 64, p); rot = 1.1 * p; sc = 1 - .45 * p;
    a = t < T.dive[1] ? 1 : 0;
  } else if (t < T.zip[0]) {
    const p = eo(seg(t, ...T.out)); x = lerp(HERO.x - 10, 860, p); y = lerp(HERO.y - 70, 392, p) + bob(t) * p; rot = (1 - p) * -.9;
    const r = eo(seg(t, T.choo, T.choo + .18)) * (1 - ss(seg(t, T.choo + .25, T.choo + .9)));   // recoil on the sneeze
    x -= 46 * r; rot -= .35 * r;
  } else if (t < T.zip[1]) {
    const p = eio(seg(t, ...T.zip)); x = lerp(860, H2[0], p); y = lerp(392, H2[1], p) - 90 * Math.sin(Math.PI * p); rot = .2 * Math.sin(Math.PI * p);
  } else { x = H2[0] + knockOff(t, T.knock2); y = H2[1] + bob(t); }
  return { x, y, rot, sc, a, dusted: t >= T.out[0] };
}
function drawTrail(t) {           // a dotted flight path behind the bee while it travels
  const segs = [[1.0, 3.35], [T.zip[0], T.zip[1] + .2]];
  ctx.save();
  for (const [a, b] of segs) {
    if (t < a || t > b + 1.2) continue;
    for (let s = a; s < Math.min(t, b); s += .045) {
      const age = t - s, al = .38 * (1 - clamp(age / 1.2)); if (al <= 0) continue;
      const p = beeState(s); if (!p) continue;
      ctx.fillStyle = rgba(INK2, al); ctx.beginPath(); ctx.arc(p.x - 40, p.y + 6, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
function drawBee(t) {
  const b = beeState(t); if (!b || b.a <= 0) return;
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.scale(.76 * b.sc, .76 * b.sc);
  drawSpr(Math.floor(t * 60) % 2 ? WING_UP : WING_DN, .95);
  drawSpr(BEE_SPR);
  if (b.dusted) drawSpr(DUST_SPR, 1);
  // eye: blinks fast while batting its lashes on the punchline
  const bat = t > 11.6 && t < 13.2 && Math.floor(t * 8) % 2 === 0;
  ctx.fillStyle = rgba(PAPER, .95); ctx.beginPath(); ctx.arc(54, -12, 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = rgba(INK, .9); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  if (bat) { ctx.beginPath(); ctx.moveTo(47, -12); ctx.lineTo(61, -12); ctx.stroke(); for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(54 + k * 5, -12); ctx.lineTo(56 + k * 7, -19); ctx.stroke(); } }
  else { ctx.fillStyle = rgba(INK, .95); ctx.beginPath(); ctx.arc(57, -11, 3.4, 0, Math.PI * 2); ctx.fill(); }
  ctx.beginPath(); ctx.arc(55, 0, 6, Math.PI * .1, Math.PI * .9); ctx.stroke();      // grin
  ctx.restore();
}
function drawPollen(t) {
  const bursts = [[T.puff, HERO.x, HERO.y - 70, 1], [T.choo, null, null, 1.3]];
  for (const [t0, x0, y0, k] of bursts) {
    const p = seg(t, t0, t0 + 1.1); if (p <= 0 || p >= 1) continue;
    let cx = x0, cy = y0, dir = 0;
    if (x0 === null) { const b = beeState(t0); cx = b.x + 40; cy = b.y - 8; dir = 1; }
    for (const q of PUFF) {
      const r = q.r * k * eo(p), a = q.a, al = (1 - ss(p)) * .85;
      const px = cx + Math.cos(a) * r * (dir ? .6 : 1) + dir * r * .9, py = cy + Math.sin(a) * r * .8 - 20 * p;
      ctx.fillStyle = rgba(q.c, al); ctx.beginPath(); ctx.arc(px, py, q.s * (1 - .4 * p), 0, Math.PI * 2); ctx.fill();
    }
  }
}
function drawKnockMarks(t) {       // small ink ticks at each impact
  for (const [ks, tp] of [[T.knock1, HERO], [T.knock2, NEXT]]) for (const k of ks) {
    const p = seg(t, k, k + .3); if (p <= 0 || p >= 1) continue;
    const x = tp.x - 46 * tp.s, y = tp.y - 70 * tp.s;
    ctx.save(); ctx.strokeStyle = rgba(INK, .8 * (1 - p)); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const a of [-.6, 0, .6]) { const r0 = 14 + 10 * p, r1 = 26 + 14 * p; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x - Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke(); }
    ctx.restore();
  }
}
const wobble = (t, ks) => ks.reduce((m, k) => m + (t >= k ? .09 * Math.exp(-(t - k) * 6) * Math.sin((t - k) * 34) : 0), 0);

// ---------- handwritten Zz ----------
function drawZz(t) {
  const fade = 1 - ss(seg(t, 4.6, 5.2));
  for (const [tp, k] of [[HERO, 0], [TULIPS[0], 1], [NEXT, 2]]) {
    const show = k === 1 ? 1 : (k === 0 ? fade : 1 - ss(seg(t, 23.6, 24.2)));
    const p = seg(t, T.zz[0] + k * .15, T.zz[1] + k * .15); if (p <= 0 || show <= 0) continue;
    const x = tp.x + 60 * tp.s, y = tp.y - 150 * tp.s + 4 * Math.sin(t * 2 + k);
    ctx.save(); ctx.globalAlpha = show; ctx.font = `600 ${Math.round(34 * tp.s)}px Caveat`;
    ctx.beginPath(); ctx.rect(x - 10, y - 50, 90 * p, 70); ctx.clip();
    ctx.fillStyle = rgba(INK2, .7); ctx.fillText('z', x, y); ctx.font = `600 ${Math.round(46 * tp.s)}px Caveat`; ctx.fillText('Z', x + 18 * tp.s, y - 22 * tp.s);
    ctx.restore();
  }
}

// ---------- subtitles ----------
function drawSubs(t) {
  const s = SUBS.find(s => t >= s.t0 && t < s.t1); if (!s) return;
  const a = ss(seg(t, s.t0, s.t0 + .15)) * (1 - ss(seg(t, s.t1 - .2, s.t1)));
  ctx.font = 'italic 400 40px "Cormorant Garamond"'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  const w = ctx.measureText(s.text).width, y = H - 62;
  ctx.strokeStyle = rgba(PAPER, .8 * a); ctx.lineWidth = 9; ctx.strokeText(s.text, W / 2 + 14, y);
  ctx.fillStyle = rgba(INK, .78 * a); ctx.fillText(s.text, W / 2 + 14, y);
  ctx.fillStyle = rgba(s.who === 'bee' ? GOLD : PETAL, .95 * a); ctx.beginPath(); ctx.arc(W / 2 + 14 - w / 2 - 20, y - 12, 7, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'left';
}

// ---------- frame ----------
let PAPER_IMG, BG, SPR = {};
function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(PAPER_IMG, 0, 0);
  const c = cam(t); ctx.setTransform(c.z, 0, 0, c.z, W / 2 - c.x * c.z, H / 2 - c.y * c.z);
  if (t < T.paint.stems[1]) { for (const k of ['sky', 'hill', 'grass', 'stems']) drawList(ctx, BG[k], seg(t, ...T.paint[k])); }
  else drawSpr(SPR.bg);
  const budIn = seg(t, ...T.paint.buds);
  if (budIn > 0) {
    const open = t < T.bloom[0] ? 0 : back(seg(t, ...T.bloom), 1.6);
    const sway = k => .02 * Math.sin(t * 1.3 + k);
    ctx.save(); ctx.globalAlpha = ss(budIn);
    drawTulip(TULIPS[0], 0, sway(0));
    drawTulip(NEXT, 0, sway(2) + wobble(t, T.knock2));
    drawTulip(HERO, open, sway(1) + wobble(t, T.knock1));
    drawFace(t, open);
    ctx.restore();
  }
  drawZz(t); drawTrail(t); drawKnockMarks(t); drawBee(t); drawPollen(t);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawSubs(t);
}
window.render = render;
window.TEXTS = t => {   // the Zz notes are decorative (pass: true); subtitles are checked from the .srt
  if (t < T.zz[0] || t > 24.2) return [];
  const c = cam(t), [x0, y0] = toScreen(c, HERO.x + 60, HERO.y - 200), [x1, y1] = toScreen(c, HERO.x + 130, HERO.y - 130);
  return [{ id: 'zz', text: 'Zz', x0, y0, x1, y1, pass: true }];
};
function buildEvents() {
  const EV = [];
  for (const [, [a, b]] of Object.entries(T.paint)) EV.push({ t: a, type: 'brush', d: b - a, pan: 0 });
  EV.push({ t: T.zz[0], type: 'pencil', d: .8, pan: .1 });
  EV.push({ t: .4, type: 'snore', d: 1.6 }, { t: 5.6, type: 'snore', d: .8 });
  EV.push({ t: 1.0, type: 'buzz', d: T.dive[1] - 1.0, pan0: -1, pan1: -.15 }, { t: T.out[0], type: 'buzz', d: 30 - T.out[0], pan0: 0, pan1: .3 });
  for (const k of [...T.knock1, ...T.knock2]) EV.push({ t: k, type: 'knock', pan: k > 20 ? .3 : 0 });
  EV.push({ t: T.eye, type: 'tick' }, { t: T.bloom[0], type: 'whoosh', d: .8 }, { t: T.puff, type: 'pop' }, { t: T.choo, type: 'puff' });
  EV.push({ t: T.zip[0], type: 'zip', d: T.zip[1] - T.zip[0] });
  for (const v of VO) EV.push({ t: v.t, type: 'vo', id: v.id, who: v.who });
  for (const s of SUBS) EV.push({ t: s.t0, type: 'sub', t0: s.t0, t1: s.t1, text: s.text });
  EV.push({ t: 0, type: 'grid', bpm: BPM, bars: 12 });
  return EV.sort((a, b) => a.t - b.t);
}
function spriteAt(L, scale) {
  const [x0, y0, x1, y1] = bbox(L), c2 = document.createElement('canvas');
  c2.width = Math.max(1, Math.ceil((x1 - x0) * scale)); c2.height = Math.max(1, Math.ceil((y1 - y0) * scale));
  const c = c2.getContext('2d'); c.scale(scale, scale); c.translate(-x0, -y0); for (const s of L) drawS(c, s, 1);
  return { cv: c2, x0, y0, w: x1 - x0, h: y1 - y0 };
}
function drawSpr(sp, a = 1) { if (a <= 0) return; const g = ctx.globalAlpha; ctx.globalAlpha = g * a; ctx.drawImage(sp.cv, sp.x0, sp.y0, sp.w, sp.h); ctx.globalAlpha = g; }
function back(p, s = 1.70158) { p = clamp(p); const q = p - 1; return 1 + q * q * ((s + 1) * q + s); }

(async () => {
  PAPER_IMG = new Image(); PAPER_IMG.src = 'paper.jpg'; await PAPER_IMG.decode();
  await Promise.all(['600 46px Caveat', 'italic 400 40px "Cormorant Garamond"'].map(f => document.fonts.load(f)));
  BG = buildBG();
  const bgc = document.createElement('canvas'); bgc.width = W * 2; bgc.height = H * 2;
  const g = bgc.getContext('2d'); g.scale(2, 2); for (const s of Object.values(BG).flat()) drawS(g, s, 1);
  SPR.bg = { cv: bgc, x0: 0, y0: 0, w: W, h: H };
  buildTulips(); buildBee();
  window.EV = buildEvents();
  window.READY = true;
})();
