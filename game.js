'use strict';
/* 반띵! — 위에서 내려다본 도마 위 물체를, 칼 위치를 직접 정해 정확히 반으로 자르는 게임.
 * 판정은 위에서 본 면적(footprint) 기준 50:50. 게임오버 없는 무한 모드(시간 때우기용).
 * 잘린 조각은 높이(z)를 가진 2.5D 강체: 튀어올랐다 떨어지며 바깥으로 넘어가 단면을 보여주고 도마 마찰로 멈춘다. */

// ===== 캔버스 / 레이아웃 =====
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const safeProbe = document.getElementById('safe');
const FONT = "-apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";

let W = 0, H = 0, DPR = 1, S = 1, safeTop = 0, safeBot = 0, GZ = 0, foodCY = 0;
let board = { x0: 0, x1: 0, y0: 0, y1: 0 };

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  S = Math.min(W / 400, H / 760);
  const cs = getComputedStyle(safeProbe);
  safeTop = parseFloat(cs.paddingTop) || 0;
  safeBot = parseFloat(cs.paddingBottom) || 0;
  board = { x0: 12 * S, x1: W - 12 * S, y0: safeTop + 112 * S, y1: H - safeBot - 74 * S }; // 아래는 각도 슬라이더
  const bh = board.y1 - board.y0;
  foodCY = board.y0 + bh * 0.42;
  GZ = 1800 * S;
}

// ===== 유틸 =====
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInQuad = t => t * t;
const easeOutCubic = t => 1 - (1 - t) ** 3;
const easeOutBack = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
function easeOutBounce(t) {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}
function angDist(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// ===== 기하 =====
function polyArea(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q.x * r.y - r.x * q.y; }
  return a / 2;
}

// 면적, 1차 모멘트 (방향 무관하게 양수로 정규화)
function polyMoments(p) {
  let A = 0, sx = 0, sy = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], cr = a.x * b.y - b.x * a.y;
    A += cr; sx += (a.x + b.x) * cr; sy += (a.y + b.y) * cr;
  }
  const s = Math.sign(A) || 1;
  return { A: A / 2 * s, Sx: sx / 6 * s, Sy: sy / 6 * s };
}

// 수직선 x=c 기준으로 다각형을 한쪽만 남긴다 (Sutherland–Hodgman, 평면 1개)
function clipX(pts, c, keepLeft) {
  const out = [];
  const inside = p => keepLeft ? p.x <= c : p.x >= c;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) { const t = (c - a.x) / (b.x - a.x); out.push({ x: c, y: a.y + (b.y - a.y) * t }); }
  }
  return out.length >= 3 && Math.abs(polyArea(out)) > 1e-3 ? out : null;
}

function polar(n, rx, ry, f) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i / n * TAU - Math.PI / 2, r = f ? f(t) : 1;
    out.push({ x: Math.cos(t) * r * rx, y: Math.sin(t) * r * ry });
  }
  return out;
}
function ellipse(cx, cy, rx, ry, rot = 0, n = 20) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return polar(n, rx, ry).map(p => ({ x: cx + p.x * c - p.y * s, y: cy + p.x * s + p.y * c }));
}
// 길쭉한 물체: x0→x1 중심선을 따라 두께 w(u), 중심선 높이 cy(u)
function profile(x0, x1, n, w, cy = () => 0) {
  const top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = lerp(x0, x1, u), h = w(u), y = cy(u);
    top.push({ x, y: y - h }); bot.push({ x, y: y + h });
  }
  return top.concat(bot.reverse());
}
function star(n, ro, ri, rot = 0) {
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + i / (n * 2) * TAU, r = i % 2 ? ri : ro;
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return out;
}

// ===== 음식 정의 (위에서 본 모습, 단위 좌표) =====
// main: 면적 판정 대상. 나머지(꼭지/잎)는 장식.
// sec: 단면. tip=true(구형)만 넘어가며 단면이 드러나고, 나머지(원기둥·각진 것)는 실제처럼 그대로 누워 과육 띠만 보임
// size: 실제 가장 긴 길이(cm). 화면 크기는 (size/30)^0.3 로 압축 반영 — 그대로면 딸기가 너무 작아 자르기 힘듦
// sound: crisp(아삭) / juicy(즙) / soft(부드러움)
// fx: 자를 때 튀는 것. kind별 양은 FX 참고, seeds=씨 색/개수
const FX = {
  juicy: { drops: 46, mist: 22, chips: 2, crumbs: 0, splats: 4 },
  crisp: { drops: 10, mist: 0, chips: 16, crumbs: 0, splats: 0 },
  soft: { drops: 0, mist: 0, chips: 3, crumbs: 30, splats: 0 },
  mushy: { drops: 14, mist: 0, chips: 7, crumbs: 0, splats: 1 },
};
const FOODS = [
  { name: '사과', fx: { kind: 'crisp', seeds: '#5d4037', nSeeds: 3 }, size: 8, juice: '#fff3c4', sound: 'crisp', sec: { tip: true, type: 'round', hz: 0.95, flesh: '#fff6d5', pat: 'appleCore' },
    parts: () => [
      { pts: polar(64, 1, 1, t => 1 + 0.035 * Math.cos(3 * t + 0.5)), skin: '#d32f2f', main: true, pat: 'apple' },
      { pts: [{ x: -0.03, y: -0.13 }, { x: 0.03, y: -0.13 }, { x: 0.06, y: 0.1 }, { x: 0, y: 0.1 }], skin: '#5d4037' },
      { pts: ellipse(0.24, -0.2, 0.3, 0.12, -0.5), skin: '#43a047', pat: 'leaf' },
    ] },
  { name: '오렌지', fx: { kind: 'juicy' }, size: 8, juice: '#ffa726', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.92, flesh: '#ffa040', pat: 'citrus' },
    parts: () => [
      { pts: polar(64, 1, 1, t => 1 + 0.02 * Math.sin(7 * t)), skin: '#fb8c00', main: true, pat: 'dimples' },
      { pts: star(5, 0.12, 0.05), skin: '#558b2f' },
    ] },
  { name: '수박', fx: { kind: 'juicy', seeds: '#212121', nSeeds: 9 }, size: 30, juice: '#ff6b7a', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.9, flesh: '#ff4d5e', pat: 'melon' },
    parts: () => [{ pts: polar(72, 1, 1, t => 1 + 0.015 * Math.sin(5 * t)), skin: '#2e7d32', main: true, pat: 'stripes' }] },
  { name: '바나나', fx: { kind: 'mushy' }, size: 19, juice: '#fff8e1', sound: 'soft', sec: { type: 'round', hz: 1.0, flesh: '#fff8e1', pat: 'banana' },
    parts() {
      const pts = [], cy = -1.25, Ro = 2.0, a0 = 0.3 * Math.PI, a1 = 0.7 * Math.PI, n = 40;
      for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); pts.push({ x: Math.cos(a) * Ro, y: cy + Math.sin(a) * Ro }); }
      for (let i = n; i >= 0; i--) {
        const u = i / n, a = lerp(a0, a1, u);
        const r = Ro - (0.05 + 0.5 * Math.pow(Math.sin(Math.PI * u), 0.7) * (0.7 + 0.6 * u));
        pts.push({ x: Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      return [
        { pts, skin: '#ffd54f', main: true, pat: 'gloss' },
        { pts: [{ x: -1.1, y: 0.3 }, { x: -1.22, y: 0.42 }, { x: -1.45, y: 0.2 }, { x: -1.36, y: 0.1 }], skin: '#8d6e63' },
      ];
    } },
  { name: '당근', fx: { kind: 'crisp' }, size: 18, juice: '#ffcc80', sound: 'crisp', sec: { type: 'round', hz: 1.0, flesh: '#ff9f30', pat: 'carrot' },
    parts() {
      const body = profile(-1.2, 1.25, 44,
        u => 0.4 * Math.pow(1 - u, 0.85) * Math.sqrt(Math.sin(Math.PI / 2 * Math.min(1, u / 0.08))),
        u => 0.06 * u);
      const leaves = [-0.5, 0, 0.5].map(a => ({ pts: ellipse(-1.15 - 0.33 * Math.cos(a), -0.33 * Math.sin(a), 0.36, 0.08, a, 14), skin: '#43a047' }));
      return [{ pts: body, skin: '#fb8c00', main: true, pat: 'ridges' }, ...leaves];
    } },
  { name: '치즈', fx: { kind: 'soft' }, size: 11, juice: '#fff59d', sound: 'soft', sec: { type: 'rect', hz: 0.55, flesh: '#ffe57f', pat: 'holes' },
    parts: () => [{ pts: [{ x: -1.15, y: -0.75 }, { x: 1.2, y: 0.55 }, { x: -1.15, y: 0.55 }], skin: '#ffca28', main: true, pat: 'holes' }] },
  { name: '식빵', fx: { kind: 'soft' }, size: 24, juice: '#fff0d0', sound: 'soft', sec: { type: 'loaf', hz: 1.1, flesh: '#fff0d0', pat: 'crumb' },
    parts: () => [{ pts: polar(56, 1.3, 0.78, t => Math.pow(Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4, -0.25)), skin: '#c97c32', main: true, pat: 'loafTop' }] },
  { name: '가지', fx: { kind: 'mushy' }, size: 20, juice: '#f3ecd5', sound: 'soft', sec: { type: 'round', hz: 1.0, flesh: '#f3ecd5', pat: 'eggplant' },
    parts: () => [
      { pts: profile(-1.15, 1.3, 44,
        u => (0.2 + 0.45 * Math.pow(u, 1.4)) * Math.pow(Math.sin(Math.PI * u), 0.45),
        u => -0.18 * Math.sin(Math.PI * u) + 0.1 * u), skin: '#5e35b1', main: true, pat: 'gloss' },
      { pts: [{ x: -1.25, y: -0.04 }, { x: -1.05, y: -0.26 }, { x: -0.65, y: -0.32 }, { x: -0.8, y: -0.14 }, { x: -0.55, y: 0.02 }, { x: -0.92, y: 0.08 }, { x: -1.08, y: 0.16 }], skin: '#558b2f' },
      { pts: [{ x: -1.2, y: -0.1 }, { x: -1.62, y: -0.2 }, { x: -1.66, y: -0.08 }, { x: -1.2, y: 0.02 }], skin: '#689f38' },
    ] },
  { name: '딸기', fx: { kind: 'juicy' }, size: 4.5, juice: '#ff8a80', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.95, flesh: '#ff6f6f', pat: 'berry' },
    parts() {
      // 옆으로 누운 딸기: 꼭지가 왼쪽, 뾰족한 끝이 오른쪽
      const rot = p => ({ x: p.y, y: p.x });
      const body = [];
      for (let i = 0; i < 48; i++) {
        const t = i / 48 * TAU, s = Math.sin(t);
        body.push(rot({ x: Math.cos(t) * (1 - 0.45 * Math.pow(Math.max(0, s), 1.2)), y: s * (s < 0 ? 0.7 : 1.1) }));
      }
      return [
        { pts: body, skin: '#e8303a', main: true, pat: 'seeds' },
        { pts: [{ x: -0.75, y: -0.62 }, { x: -0.45, y: -0.85 }, { x: -0.25, y: -0.7 }, { x: 0, y: -0.95 }, { x: 0.25, y: -0.7 }, { x: 0.45, y: -0.85 }, { x: 0.75, y: -0.62 }, { x: 0.3, y: -0.52 }, { x: 0, y: -0.58 }, { x: -0.3, y: -0.52 }].map(rot), skin: '#43a047' },
        { pts: [{ x: -0.06, y: -0.85 }, { x: 0.06, y: -0.85 }, { x: 0.1, y: -1.15 }, { x: 0, y: -1.15 }].map(rot), skin: '#558b2f' },
      ];
    } },
  { name: '레몬', fx: { kind: 'juicy', seeds: '#fff9c4', nSeeds: 3 }, size: 9, juice: '#fff59d', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.85, flesh: '#fff176', pat: 'citrus' },
    parts: () => [{ pts: polar(96, 1.15, 0.82, t => {
      const a = angDist(t, 0), b = angDist(t, Math.PI);
      return 1 + 0.14 * Math.exp(-a * a / 0.012) + 0.14 * Math.exp(-b * b / 0.012);
    }), skin: '#fdd835', main: true, pat: 'dimples' }] },
  { name: '아보카도', fx: { kind: 'mushy' }, size: 11, juice: '#dcedc8', sound: 'soft', sec: { tip: true, type: 'round', hz: 0.9, flesh: '#c5e1a5', pat: 'avocado' },
    parts: () => [
      { pts: profile(-1.1, 1.15, 44, u => (0.42 + 0.4 * Math.pow(u, 1.3)) * Math.pow(Math.sin(Math.PI * u), 0.5)), skin: '#33691e', main: true, pat: 'spots' },
      { pts: ellipse(-1.12, 0, 0.07, 0.05), skin: '#4e342e' },
    ] },
  { name: '오이', fx: { kind: 'crisp' }, size: 22, juice: '#dcedc8', sound: 'crisp', sec: { type: 'round', hz: 1.0, flesh: '#c5e1a5', pat: 'cucumber' },
    parts: () => [
      { pts: profile(-1.45, 1.45, 48, u => 0.34 * Math.pow(Math.sin(Math.PI * u), 0.3) * (0.85 + 0.25 * u), u => 0.15 * Math.sin(Math.PI * u)), skin: '#2e7d32', main: true, pat: 'bumps' },
      { pts: ellipse(-1.47, 0, 0.07, 0.05), skin: '#827717' },
    ] },
  { name: '토마토', fx: { kind: 'juicy', seeds: '#fff59d', nSeeds: 7 }, size: 7, juice: '#ff5252', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.85, flesh: '#ef5350', pat: 'tomato' },
    parts: () => [
      { pts: polar(64, 1, 0.95, t => 1 + 0.035 * Math.cos(5 * t)), skin: '#e53935', main: true, pat: 'gloss' },
      { pts: star(5, 0.36, 0.12, 0.3), skin: '#388e3c' },
      { pts: ellipse(0, 0, 0.06, 0.06), skin: '#2e7d32' },
    ] },
];

// 껍질 무늬 (물체 단위 좌표)
const TOP = {
  gloss(c) {
    c.fillStyle = 'rgba(255,255,255,0.3)';
    c.beginPath(); c.ellipse(-0.42, -0.42, 0.22, 0.11, -0.7, 0, TAU); c.fill();
  },
  apple(c) {
    c.fillStyle = 'rgba(110,0,0,0.35)'; c.beginPath(); c.arc(0, 0, 0.22, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,190,110,0.22)'; c.lineWidth = 0.04;
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * TAU;
      c.beginPath(); c.moveTo(Math.cos(a) * 0.3, Math.sin(a) * 0.3); c.lineTo(Math.cos(a) * 0.92, Math.sin(a) * 0.92); c.stroke();
    }
    TOP.gloss(c);
  },
  leaf(c) {
    c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 0.025;
    c.beginPath(); c.moveTo(0.0, -0.08); c.lineTo(0.48, -0.32); c.stroke();
  },
  dimples(c) {
    c.fillStyle = 'rgba(160,70,0,0.25)';
    for (let i = 0; i < 90; i++) {
      const a = i * 2.39996, r = Math.sqrt(i / 90) * 1.1;
      c.beginPath(); c.arc(Math.cos(a) * r, Math.sin(a) * r, 0.022, 0, TAU); c.fill();
    }
    TOP.gloss(c);
  },
  stripes(c) {
    c.strokeStyle = '#1b5e20'; c.lineWidth = 0.13;
    for (let i = -4; i <= 4; i++) {
      c.beginPath();
      for (let j = 0; j <= 12; j++) {
        const y = -1.05 + j * 0.175, x = i * 0.34 + Math.sin(j * 1.3 + i) * 0.05;
        j ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke();
    }
    TOP.gloss(c);
  },
  seeds(c) {
    c.fillStyle = '#ffe082';
    for (let row = 0; row < 7; row++) for (let col = 0; col < 8; col++) {
      const x = -1.0 + col * 0.28 + (row % 2) * 0.14, y = -0.8 + row * 0.26;
      c.beginPath(); c.ellipse(x, y, 0.035, 0.055, 0.3, 0, TAU); c.fill();
    }
    TOP.gloss(c);
  },
  ridges(c) {
    c.strokeStyle = 'rgba(150,60,0,0.45)'; c.lineWidth = 0.04; c.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const x = -0.95 + i * 0.28;
      c.beginPath(); c.moveTo(x, -0.18); c.lineTo(x + 0.05, 0.02); c.stroke();
    }
  },
  holes(c) {
    c.fillStyle = 'rgba(200,140,0,0.55)';
    for (const [x, y, r] of [[-0.7, 0.15, 0.15], [-0.2, 0.32, 0.1], [-0.85, -0.38, 0.09], [0.4, 0.4, 0.08], [-0.45, -0.1, 0.06]]) {
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
  },
  loafTop(c) {
    c.strokeStyle = 'rgba(255,225,170,0.7)'; c.lineWidth = 0.1; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-0.95, 0); c.bezierCurveTo(-0.3, -0.1, 0.3, 0.1, 0.95, 0); c.stroke();
    TOP.gloss(c);
  },
  spots(c) {
    c.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 60; i++) {
      const a = i * 2.39996, r = Math.sqrt(i / 60);
      c.beginPath(); c.arc(Math.cos(a) * r * 1.1, Math.sin(a) * r * 0.7, 0.03, 0, TAU); c.fill();
    }
  },
  bumps(c) {
    c.fillStyle = 'rgba(200,230,160,0.45)';
    for (let i = 0; i < 26; i++) {
      c.beginPath(); c.arc(-1.3 + i * 0.105, 0.12 + Math.sin(i * 2.1) * 0.15, 0.03, 0, TAU); c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(-1.3, -0.08, 2.6, 0.08);
  },
};

// 단면 무늬 (단면 단위 좌표: x=바깥 방향, y=현 방향, 범위 [-1,1])
const SEC = {
  appleCore(c) {
    c.fillStyle = '#f3e2a0'; c.beginPath(); c.ellipse(0, 0, 0.42, 0.38, 0, 0, TAU); c.fill();
    c.fillStyle = '#5d4037';
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * TAU - Math.PI / 2;
      c.beginPath(); c.ellipse(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.08, 0.045, a, 0, TAU); c.fill();
    }
  },
  citrus(c) {
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 0.05;
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * TAU;
      c.beginPath(); c.moveTo(Math.cos(a) * 0.12, Math.sin(a) * 0.12); c.lineTo(Math.cos(a) * 0.85, Math.sin(a) * 0.85); c.stroke();
    }
    c.lineWidth = 0.1; c.beginPath(); c.arc(0, 0, 0.93, 0, TAU); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 0.1, 0, TAU); c.fill();
  },
  melon(c) {
    c.strokeStyle = '#e8f5e9'; c.lineWidth = 0.12; c.beginPath(); c.arc(0, 0, 0.9, 0, TAU); c.stroke();
    c.fillStyle = '#212121';
    for (const [x, y, a] of [[-0.4, -0.3, 0.5], [0.1, -0.5, 1.2], [0.45, -0.1, 2], [0.2, 0.35, -0.6], [-0.3, 0.4, 0.9], [-0.55, 0.05, 1.6], [0.5, 0.45, 0.2]]) {
      c.beginPath(); c.ellipse(x, y, 0.07, 0.04, a, 0, TAU); c.fill();
    }
  },
  banana(c) {
    c.fillStyle = 'rgba(170,130,60,0.6)';
    for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; c.beginPath(); c.arc(Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.07, 0, TAU); c.fill(); }
  },
  carrot(c) {
    c.fillStyle = '#ffc06a'; c.beginPath(); c.arc(0, 0, 0.52, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 0.03;
    for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * 0.5, Math.sin(a) * 0.5); c.stroke(); }
  },
  eggplant(c) {
    c.fillStyle = '#b8a77a';
    for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; c.beginPath(); c.arc(Math.cos(a) * 0.48, Math.sin(a) * 0.48, 0.045, 0, TAU); c.fill(); }
  },
  berry(c) {
    c.fillStyle = '#ffd6d6'; c.beginPath(); c.ellipse(0, 0, 0.5, 0.32, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,220,220,0.8)'; c.lineWidth = 0.03;
    for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; c.beginPath(); c.moveTo(Math.cos(a) * 0.45, Math.sin(a) * 0.3); c.lineTo(Math.cos(a) * 0.9, Math.sin(a) * 0.9); c.stroke(); }
  },
  avocado(c, side) {
    c.fillStyle = '#e6ee9c'; c.beginPath(); c.arc(0, 0, 0.75, 0, TAU); c.fill();
    if (side > 0) { // 씨는 한쪽에만 남는다
      c.fillStyle = '#795548'; c.beginPath(); c.arc(0, 0, 0.42, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.25)'; c.beginPath(); c.ellipse(-0.12, -0.14, 0.12, 0.07, -0.6, 0, TAU); c.fill();
    } else {
      c.fillStyle = '#d4e157'; c.beginPath(); c.arc(0, 0, 0.42, 0, TAU); c.fill();
      c.fillStyle = 'rgba(0,0,0,0.08)'; c.beginPath(); c.arc(0.05, 0.05, 0.36, 0, TAU); c.fill();
    }
  },
  cucumber(c) {
    c.fillStyle = '#f1f8e9'; c.beginPath(); c.arc(0, 0, 0.6, 0, TAU); c.fill();
    c.fillStyle = '#e6ee9c';
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * TAU + 0.5;
      for (let j = 0; j < 3; j++) { c.beginPath(); c.ellipse(Math.cos(a) * (0.18 + j * 0.12), Math.sin(a) * (0.18 + j * 0.12), 0.06, 0.035, a, 0, TAU); c.fill(); }
    }
  },
  tomato(c) {
    c.fillStyle = '#ff8a80';
    for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + 0.4; c.beginPath(); c.ellipse(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.28, 0.18, a, 0, TAU); c.fill(); }
    c.fillStyle = '#fff59d';
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + 0.4; c.beginPath(); c.arc(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.04, 0, TAU); c.fill(); }
    c.fillStyle = '#ffcdd2'; c.beginPath(); c.arc(0, 0, 0.15, 0, TAU); c.fill();
  },
  holes(c) {
    c.fillStyle = 'rgba(210,150,0,0.6)';
    for (const [x, y, r] of [[-0.4, -0.5, 0.18], [0.3, 0.1, 0.22], [-0.3, 0.55, 0.14], [0.55, -0.6, 0.12]]) {
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
  },
  crumb(c) {
    c.fillStyle = 'rgba(200,160,100,0.35)';
    for (let i = 0; i < 40; i++) {
      const x = Math.sin(i * 12.9898) * 0.85, y = Math.sin(i * 78.233) * 0.85;
      c.beginPath(); c.ellipse(x, y, 0.05, 0.03, i, 0, TAU); c.fill();
    }
  },
};

// ===== 강체 =====
function makeBody(parts) {
  let M = 0, Sx = 0, Sy = 0;
  for (const p of parts) { const m = polyMoments(p.pts); M += m.A; Sx += m.Sx; Sy += m.Sy; }
  const cx = Sx / M, cy = Sy / M;
  return {
    x: cx, y: cy, a: 0, vx: 0, vy: 0, va: 0, z: 0, vz: 0, alpha: 1,
    cutX: null, side: 0, sec: null, tipT: 0, tip: 0,
    parts: parts.map(p => ({ ...p, pts: p.pts.map(q => ({ x: q.x - cx, y: q.y - cy })), po: { x: p.po.x - cx, y: p.po.y - cy } })),
  };
}

function toWorld(b, q) {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return { x: b.x + q.x * c - q.y * s, y: b.y + q.x * s + q.y * c };
}

// 단면 도형: o=자른 면에서 바깥쪽 거리, y=현 방향 (몸체 로컬)
function makeSection(def, y0, y1, k) {
  const L = y1 - y0, yc = (y0 + y1) / 2, n = 32, pts = [];
  const D = def.type === 'round' ? def.hz * L : def.hz * k;
  if (def.type === 'round') {
    for (let i = 0; i < n; i++) { const t = i / n * TAU; pts.push({ o: D / 2 + Math.cos(t) * D / 2, y: yc + Math.sin(t) * L / 2 }); }
  } else if (def.type === 'rect') {
    pts.push({ o: 0, y: y0 }, { o: D, y: y0 }, { o: D, y: y1 }, { o: 0, y: y1 });
  } else { // loaf: 바깥쪽이 둥근 식빵 단면
    pts.push({ o: 0, y: y0 });
    for (let i = 0; i <= n; i++) { const u = -1 + 2 * i / n; pts.push({ o: D * (0.72 + 0.28 * Math.sqrt(1 - u * u)), y: yc + u * L / 2 }); }
    pts.push({ o: 0, y: y1 });
  }
  return { pts, yc, L, D, tip: !!def.tip, flesh: def.flesh, pat: def.pat, rim: Math.max(2 * S, (def.type === 'round' ? L : k) * 0.06) };
}

// 넘어짐(tip)을 반영한 현재 도형 (몸체 로컬).
// 반구가 바깥으로 기울면 위에서 볼 때: 껍질 쪽 실루엣은 그대로, 단면 원판은 잘린 선(구의 중심)을 중심으로
// 폭 D·sinθ 타원으로 드러난다. (껍질과 단면을 따로 떼어 그리면 한 조각이 두 덩어리로 보여 4등분처럼 보였음)
const TIP_MAX = Math.PI * 0.36;
function geom(b) {
  const skins = b.parts.map(p => p.pts);
  if (b.cutX == null || !b.sec || !b.sec.tip) return { skins, face: null, sn: 0 };
  const sn = Math.sin(b.tip * TIP_MAX), s = b.side, D = b.sec.D;
  const face = sn > 0.01 ? b.sec.pts.map(q => ({ x: b.cutX + s * sn * (q.o - D / 2), y: q.y })) : null;
  return { skins, face, sn };
}

function stepBody(b, dt) {
  if (b.sec && b.sec.tip && b.tipT < 1) { b.tipT = Math.min(1, b.tipT + dt / 0.45); b.tip = easeOutBounce(b.tipT); }
  b.vz -= GZ * dt; b.z += b.vz * dt;
  if (b.z <= 0) {
    b.z = 0;
    if (b.vz < -90 * S) { b.vz = -b.vz * 0.3; sfxTick(); } else b.vz = 0;
  }
  b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
  const grounded = b.z <= 0.5;
  const d = Math.exp(-(grounded ? 3.2 : 0.3) * dt);
  b.vx *= d; b.vy *= d; b.va *= Math.exp(-(grounded ? 4 : 0.2) * dt);

  // 도마 가장자리에 부딪힘 (현재 도형의 AABB)
  const g = geom(b), c = Math.cos(b.a), s = Math.sin(b.a);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const acc = q => {
    const wx = b.x + q.x * c - q.y * s, wy = b.y + q.x * s + q.y * c;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx; if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
  };
  for (const pts of g.skins) pts.forEach(acc);
  if (g.face) g.face.forEach(acc);
  if (!(x0 < board.x0 && x1 > board.x1)) {
    if (x0 < board.x0) { b.x += board.x0 - x0; if (b.vx < 0) b.vx = -b.vx * 0.15; }
    else if (x1 > board.x1) { b.x -= x1 - board.x1; if (b.vx > 0) b.vx = -b.vx * 0.15; }
  }
  if (!(y0 < board.y0 && y1 > board.y1)) {
    if (y0 < board.y0) { b.y += board.y0 - y0; if (b.vy < 0) b.vy = -b.vy * 0.15; }
    else if (y1 > board.y1) { b.y -= y1 - board.y1; if (b.vy > 0) b.vy = -b.vy * 0.15; }
  }
}

// 칼 직선 F로 강체를 두 개로 자른다. 한쪽이 비면 null.
// 칼 좌표계(u=법선, v=날 방향)로 돌려 u=0 수직선으로 클리핑하고, 조각은 각도 φ인 몸체로 만든다
// → 조각 로컬에선 항상 x=cutX 세로선이라 단면/넘어짐 로직이 각도와 무관하게 동작.
// 반환 y0,y1(현)은 칼 좌표계 v. L = 법선 반대쪽(u<0).
function cutBody(b, F) {
  const toK = w => { const x = w.x - F.px, y = w.y - F.py; return { x: x * F.c + y * F.s, y: -x * F.s + y * F.c }; };
  const L = [], R = [], chordY = [];
  let aL = 0, aR = 0;
  for (const p of b.parts) {
    const kp = p.pts.map(q => toK(toWorld(b, q))), po = toK(toWorld(b, p.po)), rot = (p.rot || 0) + b.a - F.phi;
    const l = clipX(kp, 0, true), r = clipX(kp, 0, false), cut = !!(l && r);
    if (l) { L.push({ ...p, pts: l, po, rot, cut }); if (p.main) aL += Math.abs(polyArea(l)); }
    if (r) { R.push({ ...p, pts: r, po, rot, cut }); if (p.main) aR += Math.abs(polyArea(r)); }
    if (cut && p.main) for (const q of l) if (Math.abs(q.x) < 1e-6) chordY.push(q.y);
  }
  if (!L.length || !R.length) return null;
  const bl = makeBody(L), br = makeBody(R);
  let y0 = 0, y1 = 0;
  if (chordY.length) { y0 = Math.min(...chordY); y1 = Math.max(...chordY); }
  [[bl, -1], [br, 1]].forEach(([h, side]) => {
    h.cutX = -h.x; h.side = side;
    if (y1 - y0 > 3 * S) h.sec = makeSection(b.def.sec, y0 - h.y, y1 - h.y, b.k);
    const w = kToWorld(F, h.x, h.y);
    h.x = w.x; h.y = w.y; h.a = F.phi;
  });
  return { L: bl, R: br, aL, aR, y0, y1 };
}

// ===== 게임 상태 =====
const GRADES = [
  { max: 0.3, name: 'PERFECT!', pts: 100, color: '#ffd54f', perfect: true },
  { max: 1, name: 'GREAT!', pts: 50, color: '#69f0ae' },
  { max: 2.5, name: 'GOOD', pts: 20, color: '#4fc3f7' },
  { max: 5, name: '아쉽다', pts: 5, color: '#eeeeee' },
];

const game = { state: 'title', score: 0, combo: 0, time: 0, timer: 0, muted: false, stats: loadStats() };
game.muted = !!game.stats.muted;
let food = null, lastDef = null, result = null, slash = null;
let halves = [], drops = [], stains = [], bits = [], sparks = [], texts = [];
// 칼 = 물체 중심(fx,fy)에서 법선 (cosφ, sinφ) 방향으로 d만큼 떨어진 직선. φ=0이면 세로 칼.
const knife = { d: 0, phi: 0, fx: 0, fy: 0, dMax: 1, half: 1, h: 1, start: 0, dir: 1, phase: 'idle', t: 0, h0: 1, cut: null, ghosts: [] };
const PHI_MAX = Math.PI / 2;
function knifeFrame(d = knife.d, phi = knife.phi) {
  const c = Math.cos(phi), s = Math.sin(phi);
  return { px: knife.fx + c * d, py: knife.fy + s * d, c, s, phi };
}
// 칼 좌표계(u=법선, v=날 방향) → 월드
const kToWorld = (F, u, v) => ({ x: F.px + u * F.c - v * F.s, y: F.py + u * F.s + v * F.c });
let shakeT = 0, shakeMag = 0, hitstop = 0, slowmo = 0, flash = null;

function loadStats() {
  try { return Object.assign({ cuts: 0, perfects: 0, bestCombo: 0, muted: false }, JSON.parse(localStorage.getItem('banddeng_v2') || '{}')); }
  catch (e) { return { cuts: 0, perfects: 0, bestCombo: 0, muted: false }; }
}
function saveStats() { try { localStorage.setItem('banddeng_v2', JSON.stringify(game.stats)); } catch (e) { /* 저장 불가 환경 무시 */ } }

function spawnFood(def) {
  if (!def) { do def = FOODS[(Math.random() * FOODS.length) | 0]; while (def === lastDef); }
  lastDef = def;
  // 매 판 랜덤 각도 + 좌우 반전 → 비대칭 물체의 정답 위치가 매번 달라짐
  const rot = rand(-0.6, 0.6), flip = Math.random() < 0.5 ? -1 : 1, rc = Math.cos(rot), rs = Math.sin(rot);
  const tf = q => { const x = q.x * flip; return { x: x * rc - q.y * rs, y: x * rs + q.y * rc }; };
  const raw = def.parts().map(p => ({ ...p, pts: p.pts.map(tf) }));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of raw) for (const q of p.pts) {
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  let ux0 = Infinity, ux1 = -Infinity, uy0 = Infinity, uy1 = -Infinity; // 회전 전 기준 가장 긴 길이
  for (const p of def.parts()) for (const q of p.pts) { ux0 = Math.min(ux0, q.x); ux1 = Math.max(ux1, q.x); uy0 = Math.min(uy0, q.y); uy1 = Math.max(uy1, q.y); }
  const bh = board.y1 - board.y0, maxPx = Math.min(W * 0.46, bh * 0.42); // 가장 큰 수박의 지름 (기울어진 반쪽 두 개가 도마 폭에 들어가는 한계)
  const k = Math.min(maxPx * Math.pow(def.size / 30, 0.3) / Math.max(ux1 - ux0, uy1 - uy0), W * 0.74 / (x1 - x0), bh * 0.42 / (y1 - y0));
  const ox = W / 2 + rand(-0.05, 0.05) * W - (x0 + x1) / 2 * k;
  const oy = foodCY - (y0 + y1) / 2 * k;
  const b = makeBody(raw.map(p => ({ ...p, k, rot, flip, pts: p.pts.map(q => ({ x: ox + q.x * k, y: oy + q.y * k })), po: { x: ox, y: oy } })));
  b.def = def; b.k = k; b.enterT = 0;
  b.top = oy + y0 * k; b.bottom = oy + y1 * k;
  return b;
}

function aimKnife(f) {
  let rMain = 0, rAll = 0;
  for (const p of f.parts) for (const q of p.pts) {
    const r = Math.hypot(q.x, q.y);
    rAll = Math.max(rAll, r); if (p.main) rMain = Math.max(rMain, r);
  }
  knife.fx = f.x; knife.fy = f.y;
  knife.dMax = rMain * 1.08;
  knife.half = rAll + 30 * S;
  knife.start = rand(-knife.dMax, knife.dMax); // 시작 위치가 정답 근처로 고정되지 않게 랜덤
  knife.d = clamp(knife.d, -knife.dMax, knife.dMax);
}

function startGame() {
  Object.assign(game, { score: 0, combo: 0 });
  knife.phi = 0;
  drops = []; sparks = []; texts = [];
  if (food) halves.push(food);
  food = null;
  nextRound();
}

function nextRound() {
  for (const h of halves) h.fade = true;
  food = spawnFood();
  aimKnife(food);
  result = null; texts = [];
  game.state = 'drop';
}

function chop() {
  if (game.state !== 'aim') return;
  game.state = 'chop';
  knife.phase = 'windup'; knife.t = 0; knife.cut = knifeFrame();
}

function moveKnife(dd) {
  knife.d = clamp(knife.d + dd, -knife.dMax, knife.dMax);
}
function rotateKnife(phi) {
  knife.phi = clamp(phi, -PHI_MAX, PHI_MAX);
}
function snapAngle() { // 0° 근처면 딱 맞춰줌
  if (Math.abs(knife.phi) < 1.5 * Math.PI / 180) knife.phi = 0;
}

// 칼이 도마에 닿는 순간: 자르기 + 판정 + 연출
function impact() {
  const F = knife.cut, f = food, def = f.def;
  const cut = cutBody(f, F);
  const uC = (f.x - F.px) * F.c + (f.y - F.py) * F.s; // 물체 중심이 칼의 어느 쪽인지
  let leftPct;
  if (cut) {
    const tot = cut.aL + cut.aR;
    leftPct = tot > 0 ? cut.aL / tot * 100 : (uC > 0 ? 0 : 100);
    const pow = Math.abs(leftPct - 50) <= 0.3 ? 1.4 : 1;
    for (const [h, s] of [[cut.L, -1], [cut.R, 1]]) {
      // 이동 거리 ≈ 0.6×속도(공중 0.29s + 지면 마찰). 넘어지는 조각은 단면 타원 절반 폭만큼 벌어지게
      const want = h.sec && h.sec.tip ? h.sec.L * 0.5 + 24 * S : 70 * S;
      const lu = s * (want / 0.6) * rand(0.95, 1.1) * pow, lv = rand(-30, 30) * S; // 칼 좌표계 속도 → 월드
      h.vx = lu * F.c - lv * F.s; h.vy = lu * F.s + lv * F.c; h.vz = rand(230, 300) * S * pow; h.va = rand(-0.25, 0.25);
      h.labelT = 0;
    }
    if (cut.aL > 0 && cut.aR > 0) {
      cut.L.label = leftPct.toFixed(2) + '%'; cut.R.label = (100 - leftPct).toFixed(2) + '%';
      spawnDebris(F, cut.y0, cut.y1, def, pow);
    }
    halves.push(cut.L, cut.R);
  } else {
    // 완전히 빗나감: 충격으로 통째로 들썩
    leftPct = uC > 0 ? 0 : 100;
    f.vz = rand(150, 200) * S; f.va = rand(-0.3, 0.3);
    halves.push(f);
  }
  food = null;
  slash = { F, t: 0.18 };
  stains.push({ x: F.px, y: F.py, rx: 1.2 * S, ry: knife.half * 0.7, rot: F.phi, c: '#6d3f1a', life: 1.2 });

  const diff = Math.abs(leftPct - 50);
  const g = GRADES.find(gr => diff <= gr.max);
  shakeT = 0.3; shakeMag = (g && g.perfect ? 12 : 7) * S; hitstop = 0.06;
  sfxChop(def.sound);
  vibrate(g && g.perfect ? [30, 40, 60] : 20);

  const st = game.stats;
  st.cuts++;
  const popY = Math.max(board.y0 + 48 * S, f.top - 20 * S);
  const hold = Infinity; // 결과는 탭할 때까지 유지
  const split = `${leftPct.toFixed(2)} : ${(100 - leftPct).toFixed(2)}`;
  if (g) {
    game.combo = diff <= 1 ? game.combo + 1 : 0;
    const pts = Math.round(g.pts * (1 + 0.25 * Math.max(0, game.combo - 1)));
    game.score += pts;
    texts.push({ text: g.name, sub: split, sub2: `+${pts}`, x: W / 2, y: popY, size: 48 * S, color: g.color, t: 0, dur: hold });
    if (g.perfect) {
      st.perfects++;
      slowmo = 0.55;
      flash = { c: '255,236,150', t: 0.2, dur: 0.2 };
      const mid = kToWorld(F, 0, (cut ? (cut.y0 + cut.y1) / 2 : 0));
      for (let i = 0; i < 40; i++) {
        const a = rand(0, TAU), v = rand(150, 650) * S;
        sparks.push({ x: mid.x, y: mid.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, size: rand(2, 5) * S, c: Math.random() < 0.6 ? '#ffd54f' : '#ffffff' });
      }
      sfxPerfect();
    } else if (diff <= 1) sfxNotes([660, 990]);
    else if (diff <= 2.5) sfxNotes([660]);
  } else {
    game.combo = 0;
    texts.push({ text: '빗나감', sub: split, x: W / 2, y: popY, size: 44 * S, color: '#ff8a80', t: 0, dur: hold });
  }
  st.bestCombo = Math.max(st.bestCombo, game.combo);
  saveStats();
  result = { leftPct, t: 0 };
  game.state = 'result';
}

// 물체 특성별 파편: drop(즙) / mist(물보라) / chip(과육 조각) / seed(씨) / crumb(부스러기)
function spawnDebris(F, y0, y1, def, pow) {
  const fx = FX[def.fx.kind], skin = (def.parts().find(p => p.main) || {}).skin || '#888', flesh = def.sec.flesh;
  const add = (type, n, o) => {
    n = Math.round(n * pow);
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1, sp = o.speed || 1;
      const pos = kToWorld(F, side * rand(0, 3) * S, rand(y0, y1));
      const lu = side * rand(60, 460) * S * sp, lv = rand(-150, 150) * S * sp;
      drops.push({
        type, x: pos.x, y: pos.y, z: rand(10, 40) * S,
        vx: lu * F.c - lv * F.s, vy: lu * F.s + lv * F.c, vz: rand(80, 460) * S * sp,
        a: rand(0, TAU), va: rand(-14, 14), r: rand(o.r[0], o.r[1]) * S,
        c: o.colors[(Math.random() * o.colors.length) | 0],
        shape: type === 'chip' ? Array.from({ length: 5 }, (_, j) => { const t = j / 5 * TAU; return { x: Math.cos(t) * rand(0.6, 1.2), y: Math.sin(t) * rand(0.6, 1.2) }; }) : null,
        skin,
      });
    }
  };
  add('drop', fx.drops, { r: [2, 5.5], colors: [def.juice] });
  add('mist', fx.mist, { r: [0.8, 1.8], colors: [def.juice], speed: 1.5 });
  add('chip', fx.chips, { r: [3, 7], colors: [flesh] });
  add('crumb', fx.crumbs, { r: [1.5, 3.5], colors: [flesh, skin] });
  if (def.fx.seeds) add('seed', def.fx.nSeeds, { r: [2.5, 3.5], colors: [def.fx.seeds] });
  for (let i = 0; i < fx.splats; i++) { // 자른 자리 큰 즙 웅덩이
    const pos = kToWorld(F, rand(-14, 14) * S, rand(y0, y1));
    stains.push({ x: pos.x, y: pos.y, rx: rand(10, 22) * S, ry: rand(7, 14) * S, rot: F.phi, c: def.juice, life: 1 });
  }
}

function drawBit(d, x, y, r) {
  ctx.fillStyle = d.c;
  if (d.type === 'chip') {
    ctx.save(); ctx.translate(x, y); ctx.rotate(d.a); ctx.scale(r, r);
    path(d.shape); ctx.fill();
    ctx.lineWidth = 0.35; ctx.strokeStyle = d.skin; ctx.stroke();
    ctx.restore();
  } else if (d.type === 'seed') {
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, d.a, 0, TAU); ctx.fill();
  } else if (d.type === 'crumb') {
    ctx.save(); ctx.translate(x, y); ctx.rotate(d.a); ctx.fillRect(-r, -r * 0.8, r * 2, r * 1.6); ctx.restore();
  } else {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
}

// ===== 업데이트 =====
function swingKnife(dt) { // 타이틀 화면 데모용 왕복 + 천천히 회전
  knife.d += knife.dir * 120 * S * dt;
  if (knife.d >= knife.dMax) { knife.d = knife.dMax; knife.dir = -1; }
  else if (knife.d <= -knife.dMax) { knife.d = -knife.dMax; knife.dir = 1; }
  knife.phi = 0.6 * Math.sin(game.time * 0.6);
}

function updateChop(dt) {
  const k = knife;
  if (k.phase === 'idle') return;
  k.t += dt;
  if (k.phase === 'windup') { // 살짝 들어올리는 예비 동작
    const u = Math.min(1, k.t / 0.07);
    k.h = 1 + 0.3 * easeOutCubic(u);
    if (u >= 1) { k.phase = 'drop'; k.t = 0; k.h0 = k.h; sfxWhoosh(); }
  } else if (k.phase === 'drop') { // 가속하며 내려찍기
    k.ghosts.push({ h: k.h, a: 0.3 });
    const u = Math.min(1, k.t / 0.08);
    k.h = k.h0 * (1 - easeInQuad(u));
    if (u >= 1) { k.phase = 'stuck'; k.t = 0; impact(); }
  } else if (k.phase === 'stuck') { // 도마에 박혀 부르르
    if (k.t >= 0.22) { k.phase = 'rise'; k.t = 0; }
  } else if (k.phase === 'rise') {
    const u = Math.min(1, k.t / 0.25);
    k.h = easeOutCubic(u);
    if (u >= 1) k.phase = 'idle';
  }
}

function update(dt, rdt) {
  game.time += dt;

  if (dt > 0) {
    const n = Math.ceil(dt / (1 / 120)), h = dt / n;
    for (const b of halves) for (let i = 0; i < n; i++) stepBody(b, h);
  }
  for (const b of halves) { if (b.fade) b.alpha -= rdt * 3.5; if (b.labelT != null) b.labelT += dt; }
  halves = halves.filter(b => b.alpha > 0);

  for (const d of drops) {
    d.vz -= GZ * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.z > 0) d.a += d.va * dt;
    else if (d.type === 'drop' || d.type === 'mist') { // 즙은 바닥에 닿으면 얼룩
      stains.push({ x: d.x, y: d.y, rx: d.r * rand(1.3, 2.2), ry: d.r * rand(1.0, 1.6), c: d.c, life: d.type === 'mist' ? 0.6 : 1 });
      d.dead = true;
    } else if (d.vz < -70 * S) { // 조각은 통통 튀다가
      d.z = 0; d.vz = -d.vz * 0.35; d.vx *= 0.55; d.vy *= 0.55; d.va *= 0.5;
      if (Math.random() < 0.3) sfxTick();
    } else { // 멈추면 도마에 남는다
      d.dead = true; d.life = 1; d.vx = d.vy = d.vz = d.z = 0;
      bits.push(d);
    }
    if (d.x < -40 || d.x > W + 40 || d.y < -40 || d.y > H + 40) d.dead = true;
  }
  drops = drops.filter(d => !d.dead);
  for (const s of stains) s.life -= dt * 0.05; // 얼룩/파편은 오래 남아 쌓인다
  stains = stains.filter(s => s.life > 0);
  if (stains.length > 500) stains.splice(0, stains.length - 500);
  for (const b of bits) b.life -= dt * 0.05;
  bits = bits.filter(b => b.life > 0);
  if (bits.length > 250) bits.splice(0, bits.length - 250);
  for (const p of sparks) { p.vx *= 0.95; p.vy *= 0.95; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 1.5; }
  sparks = sparks.filter(p => p.life > 0);
  for (const t of texts) t.t += dt;
  texts = texts.filter(t => t.t < t.dur);
  for (const g of knife.ghosts) g.a -= dt * 6;
  knife.ghosts = knife.ghosts.filter(g => g.a > 0);
  if (result) result.t += dt;
  if (slash && (slash.t -= dt) <= 0) slash = null;

  updateChop(dt);

  switch (game.state) {
    case 'title':
      swingKnife(dt);
      break;
    case 'drop': {
      food.enterT = Math.min(1, food.enterT + dt / 0.55);
      food.z = (1 - easeOutBounce(food.enterT)) * 220 * S;
      food.alpha = Math.min(1, food.enterT * 5);
      const e = 1 - Math.exp(-dt * 12);
      knife.d = lerp(knife.d, knife.start, e);
      if (food.enterT >= 1 && knife.phase === 'idle') { game.state = 'aim'; knife.d = knife.start; }
      break;
    }
    case 'result':
      break;
  }
}

// ===== 그리기 =====
function path(pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 900) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.16; ctx.strokeStyle = 'rgba(40,30,25,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawCounter() {
  ctx.fillStyle = '#4f6470'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 2 * S;
  const t = 64 * S;
  ctx.beginPath();
  for (let y = 0; y < H; y += t) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 0; x < W; x += t) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  ctx.stroke();
}

function drawBoard() {
  const { x0, y0, x1, y1 } = board, r = 22 * S;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; rr(x0 + 4 * S, y0 + 7 * S, x1 - x0, y1 - y0, r); ctx.fill();
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#e2b07a'); g.addColorStop(1, '#cf9a60');
  ctx.fillStyle = g; rr(x0, y0, x1 - x0, y1 - y0, r); ctx.fill();
  ctx.save(); rr(x0, y0, x1 - x0, y1 - y0, r); ctx.clip();
  ctx.strokeStyle = 'rgba(120,70,30,0.13)'; ctx.lineWidth = 1.5 * S;
  for (let i = 0; i < 26; i++) {
    const y = y0 + (i + 0.5) * (y1 - y0) / 26;
    ctx.beginPath(); ctx.moveTo(x0, y);
    for (let x = x0; x <= x1 + 20; x += 20) ctx.lineTo(x, y + Math.sin(x * 0.015 + i * 1.7) * 3 * S);
    ctx.stroke();
  }
  for (const s of stains) { // 즙 얼룩 (도마 안에서만)
    ctx.globalAlpha = Math.min(0.55, s.life); ctx.fillStyle = s.c;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx, s.ry, s.rot || 0, 0, TAU); ctx.fill();
  }
  for (const b of bits) { ctx.globalAlpha = Math.min(1, b.life * 2); drawBit(b, b.x, b.y, b.r); }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2 * S; rr(x0 + 3 * S, y0 + 3 * S, x1 - x0 - 6 * S, y1 - y0 - 6 * S, r - 3 * S); ctx.stroke();
}

function drawBody(b) {
  const g = geom(b), sc = 1 + b.z / (300 * S);
  // 그림자: 높이 뜰수록 멀어지고 옅어짐
  ctx.save();
  ctx.globalAlpha = Math.max(0, b.alpha) * clamp(0.28 - b.z / (900 * S), 0.08, 0.28);
  ctx.translate(b.x + 3 * S + b.z * 0.35, b.y + 5 * S + b.z * 0.5); ctx.rotate(b.a); ctx.scale(sc, sc);
  ctx.fillStyle = '#2b1a0c';
  for (const pts of g.skins) { path(pts); ctx.fill(); }
  if (g.face) { path(g.face); ctx.fill(); }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = Math.max(0, b.alpha);
  ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.scale(sc, sc);
  ctx.lineJoin = 'round';
  g.skins.forEach((pts, i) => {
    const p = b.parts[i];
    path(pts); ctx.fillStyle = p.skin; ctx.fill();
    ctx.save(); ctx.clip();
    if (p.pat) {
      ctx.save(); ctx.translate(p.po.x, p.po.y); ctx.rotate(p.rot); ctx.scale(p.k * p.flip, p.k);
      TOP[p.pat](ctx); ctx.restore();
    }
    if (p.cut && b.cutX != null && b.sec) { // 자른 직후 보이는 단면 띠
      const bw = b.k ? b.k * 0.1 : 6 * S;
      ctx.fillStyle = b.sec.flesh; ctx.fillRect(b.cutX - bw, -1e4, bw * 2, 2e4);
    }
    ctx.restore();
    if (g.sn > 0) { // 기울어 돌아가는 껍질 쪽 그늘
      ctx.save(); path(pts); ctx.clip();
      ctx.fillStyle = `rgba(0,0,0,${0.18 * g.sn})`; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
      ctx.restore();
    }
    path(pts); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
  });
  if (g.face) {
    const sec = b.sec;
    path(g.face); ctx.fillStyle = sec.flesh; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.translate(b.cutX, 0); ctx.scale(b.side * g.sn, 1); ctx.translate(0, sec.yc); ctx.scale(sec.D / 2, sec.L / 2);
    if (sec.pat) SEC[sec.pat](ctx, b.side);
    // 기울기 음영: 자른 면 쪽(위로 들린 쪽)은 밝고, 바닥 쪽은 어둡게
    const sh = ctx.createLinearGradient(-1, 0, 1, 0);
    sh.addColorStop(0, 'rgba(255,255,255,0.18)'); sh.addColorStop(1, 'rgba(60,20,0,0.22)');
    ctx.fillStyle = sh; ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();
    path(g.face); ctx.lineWidth = sec.rim; ctx.strokeStyle = b.parts.find(p => p.main)?.skin || '#000'; ctx.stroke();
    path(g.face); ctx.lineWidth = 1.5 * S; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
  }
  ctx.restore();
}

// 위에서 본 칼: 날이 절단선을 따라 세로로 놓이고 손잡이는 아래쪽. 높이 h가 클수록 크고 그림자가 멀다.
function knifeShape(x, alpha, fill) {
  const yT = -knife.half, yB = knife.half, hl = 110 * S, bw = 12 * S;
  if (fill === 'shadow') {
    ctx.fillStyle = `rgba(30,15,5,${alpha})`;
    ctx.beginPath(); ctx.moveTo(x, yT); ctx.lineTo(x + bw / 2, yT + 40 * S); ctx.lineTo(x + bw / 2, yB); ctx.lineTo(x - bw / 2, yB); ctx.lineTo(x - bw / 2, yT + 40 * S); ctx.closePath(); ctx.fill();
    rr(x - 10 * S, yB, 20 * S, hl, 9 * S); ctx.fill();
    return;
  }
  ctx.globalAlpha = alpha;
  // 날: 왼쪽 반은 밝은 면, 오른쪽 반은 어두운 등
  const g = ctx.createLinearGradient(x - bw / 2, 0, x + bw / 2, 0);
  g.addColorStop(0, '#f5f7f8'); g.addColorStop(0.5, '#cfd8dc'); g.addColorStop(0.51, '#90a4ae'); g.addColorStop(1, '#607d8b');
  ctx.beginPath(); ctx.moveTo(x, yT); ctx.lineTo(x + bw / 2, yT + 40 * S); ctx.lineTo(x + bw / 2, yB); ctx.lineTo(x - bw / 2, yB); ctx.lineTo(x - bw / 2, yT + 40 * S); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,50,0.6)'; ctx.lineWidth = 1.2 * S; ctx.stroke();
  // 볼스터 + 손잡이
  ctx.fillStyle = '#78909c'; rr(x - bw * 0.8, yB - 2 * S, bw * 1.6, 12 * S, 4 * S); ctx.fill();
  ctx.fillStyle = '#4e342e'; rr(x - 10 * S, yB + 10 * S, 20 * S, hl - 10 * S, 9 * S); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(x - 6 * S, yB + 14 * S, 4 * S, hl - 20 * S, 2 * S); ctx.fill();
  ctx.fillStyle = '#cfd8dc';
  for (const f of [0.3, 0.55, 0.8]) { ctx.beginPath(); ctx.arc(x, yB + hl * f, 2.8 * S, 0, TAU); ctx.fill(); }
  ctx.globalAlpha = 1;
}

// 칼 좌표계(F)에서 세로 칼을 그린다. 그림자는 빛 방향(왼쪽 위)이 고정이라 회전 전에 월드에서 민다.
function drawKnifeAt(F, h, alpha, wob = 0) {
  const mid = 110 * S / 2, sc = 1 + 0.16 * h;
  ctx.save();
  ctx.translate(F.px + (2 + 24 * h) * S, F.py + (3 + 32 * h) * S); ctx.rotate(F.phi);
  ctx.translate(0, mid); ctx.scale(sc, sc); ctx.translate(0, -mid);
  knifeShape(0, alpha * (0.3 - 0.12 * Math.min(1, h)), 'shadow');
  ctx.restore();
  ctx.save();
  ctx.translate(F.px, F.py); ctx.rotate(F.phi);
  ctx.translate(wob, mid); ctx.scale(sc, sc); ctx.translate(0, -mid);
  knifeShape(0, alpha);
  ctx.restore();
}

function drawKnifeAll() {
  const aiming = game.state === 'aim';
  const bob = aiming || game.state === 'title' ? 0.05 * Math.sin(game.time * 3) : 0;
  const F = knifeFrame();
  for (const g of knife.ghosts) drawKnifeAt(F, g.h, g.a);
  const wob = knife.phase === 'stuck' ? Math.sin(knife.t * 70) * 2 * S * (1 - knife.t / 0.22) : 0;
  drawKnifeAt(F, knife.h + bob, 1, wob);

  if (aiming) { // 절단 미리보기 선 (칼 위에 그려 항상 보이게)
    const on = !!((drag && drag.moved > 0) || sliderDrag || twist);
    const yT = -knife.half, yB = knife.half;
    ctx.save();
    ctx.translate(F.px, F.py); ctx.rotate(F.phi);
    ctx.strokeStyle = on ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = (on ? 2.2 : 1.6) * S; ctx.setLineDash([7 * S, 5 * S]);
    ctx.lineDashOffset = on ? -game.time * 40 * S : 0;
    ctx.shadowColor = on ? 'rgba(255,80,40,0.95)' : 'rgba(0,0,0,0.6)'; ctx.shadowBlur = (on ? 8 : 3) * S;
    ctx.beginPath(); ctx.moveTo(0, yT - 18 * S); ctx.lineTo(0, yB + 4 * S); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = on ? '#ff7043' : '#fff';
    ctx.beginPath(); ctx.moveTo(0, yT - 16 * S); ctx.lineTo(-7 * S, yT - 28 * S); ctx.lineTo(7 * S, yT - 28 * S); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

const slider = () => ({ x0: W * 0.24, x1: W * 0.76, y: H - safeBot - 38 * S });
function drawSlider() {
  const sl = slider(), mid = (sl.x0 + sl.x1) / 2, hw = (sl.x1 - sl.x0) / 2;
  const active = !!(sliderDrag || twist);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 8 * S;
  ctx.beginPath(); ctx.moveTo(sl.x0, sl.y); ctx.lineTo(sl.x1, sl.y); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (const deg of [-90, -45, 0, 45, 90]) {
    const x = mid + deg / 90 * hw, th = deg === 0 ? 9 : 5;
    ctx.fillRect(x - S, sl.y - th * S - 6 * S, 2 * S, th * S);
  }
  const tx = mid + knife.phi / PHI_MAX * hw;
  ctx.fillStyle = active ? '#ff7043' : '#fff';
  ctx.beginPath(); ctx.arc(tx, sl.y, (active ? 13 : 11) * S, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(tx, sl.y); ctx.rotate(knife.phi); // 손잡이 안에 현재 칼 방향 표시
  ctx.strokeStyle = active ? '#fff' : '#546e7a'; ctx.lineWidth = 2.5 * S;
  ctx.beginPath(); ctx.moveTo(0, -7 * S); ctx.lineTo(0, 7 * S); ctx.stroke();
  ctx.restore();
  ctx.lineCap = 'butt';
  text('각도', sl.x0 - 16 * S, sl.y, 13 * S, '#e0f2f1', 'right', 800);
  text(`${Math.round(knife.phi * 180 / Math.PI)}°`, sl.x1 + 16 * S, sl.y, 14 * S, '#fff', 'left', 800);
}

const soundBtn = () => ({ x: W - 34 * S, y: safeTop + 34 * S, r: 20 * S });
function drawSoundBtn() {
  const b = soundBtn();
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(b.x, b.y); ctx.scale(S, S);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(-9, -4); ctx.lineTo(-4, -4); ctx.lineTo(2, -9); ctx.lineTo(2, 9); ctx.lineTo(-4, 4); ctx.lineTo(-9, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  if (game.muted) { ctx.beginPath(); ctx.moveTo(6, -5); ctx.lineTo(12, 5); ctx.moveTo(12, -5); ctx.lineTo(6, 5); ctx.stroke(); }
  else { ctx.beginPath(); ctx.arc(3, 0, 6, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(3, 0, 10, -0.8, 0.8); ctx.stroke(); }
  ctx.restore();
}

function drawHUD() {
  const y = safeTop + 34 * S;
  text(String(game.score), 18 * S, y - 4 * S, 30 * S, '#fff', 'left');
  text(`썬 개수 ${game.stats.cuts} · 최고 콤보 ${game.stats.bestCombo}`, 18 * S, y + 24 * S, 12 * S, '#e0f2f1', 'left', 700);
  if (game.combo >= 2) text(`${game.combo} COMBO`, W / 2 + 20 * S, y - 4 * S, 20 * S, '#ffd54f');
  drawSoundBtn();
  const y2 = safeTop + 86 * S;
  if (game.state === 'aim' && game.stats.cuts < 3) {
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(game.time * 5);
    text('칼날과 수직으로 끌어서 위치 · 탭하면 자른다', W / 2, y2 - 8 * S, 13 * S, '#fff', 'center', 800);
    text('각도는 아래 슬라이더나 두 손가락 회전', W / 2, y2 + 10 * S, 12 * S, '#ffe082', 'center', 800);
    ctx.globalAlpha = 1;
  } else if (game.state === 'aim' || game.state === 'drop') {
    text(food ? food.def.name : '', W / 2, y2, 15 * S, '#ffe0b2', 'center', 800);
  }
  drawMeter(y2);
  drawSlider();
  if (game.state === 'result' && result.t > 1) {
    ctx.globalAlpha = Math.min(1, (result.t - 1) * 3) * (0.6 + 0.4 * Math.sin(game.time * 4));
    text('탭해서 다음', W / 2, board.y1 - 28 * S, 14 * S, '#fff', 'center', 800);
    ctx.globalAlpha = 1;
  }
}

function drawMeter(y) {
  if (!result) return;
  const w = Math.min(W * 0.62, 260 * S), x = (W - w) / 2, h = 12 * S;
  const shown = lerp(50, result.leftPct, easeOutCubic(Math.min(1, result.t / 0.4)));
  ctx.globalAlpha = Math.min(1, result.t * 5);
  rr(x - 3 * S, y - h / 2 - 3 * S, w + 6 * S, h + 6 * S, 9 * S); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
  ctx.save(); rr(x, y - h / 2, w, h, 6 * S); ctx.clip();
  ctx.fillStyle = '#ff8a65'; ctx.fillRect(x, y - h / 2, w * shown / 100, h);
  ctx.fillStyle = '#4dd0e1'; ctx.fillRect(x + w * shown / 100, y - h / 2, w * (1 - shown / 100), h);
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.fillRect(W / 2 - 1.5 * S, y - h / 2 - 5 * S, 3 * S, h + 10 * S);
  text(shown.toFixed(2), x - 8 * S, y, 13 * S, '#ffccbc', 'right', 800);
  text((100 - shown).toFixed(2), x + w + 8 * S, y, 13 * S, '#b2ebf2', 'left', 800);
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawCounter();

  ctx.save();
  if (shakeT > 0) { const m = shakeMag * shakeT / 0.3; ctx.translate(rand(-m, m), rand(-m, m)); }
  drawBoard();
  for (const b of halves) drawBody(b);
  if (food) drawBody(food);
  for (const d of drops) {
    const r = d.r * (1 + d.z / (250 * S));
    ctx.fillStyle = 'rgba(40,20,5,0.18)'; ctx.beginPath(); ctx.arc(d.x + d.z * 0.35, d.y + d.z * 0.5, d.r, 0, TAU); ctx.fill();
    drawBit(d, d.x, d.y, r);
  }
  if (slash) {
    const a = kToWorld(slash.F, 0, -knife.half), b = kToWorld(slash.F, 0, knife.half);
    ctx.strokeStyle = `rgba(255,255,255,${slash.t / 0.18})`; ctx.lineWidth = 6 * S * slash.t / 0.18 + 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  drawKnifeAll();
  for (const b of halves) {
    if (!b.label || !b.sec) continue;
    const ctr = toWorld(b, { x: b.cutX, y: b.sec.yc });
    ctx.globalAlpha = Math.max(0, Math.min(1, b.labelT * 3, b.alpha));
    text(b.label, ctr.x, ctr.y, 17 * S, '#fff');
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  for (const p of sparks) {
    ctx.globalAlpha = p.life; ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.restore();

  if (flash) { ctx.fillStyle = `rgba(${flash.c},${0.4 * flash.t / flash.dur})`; ctx.fillRect(0, 0, W, H); }

  if (game.state === 'title') {
    ctx.fillStyle = 'rgba(20,25,30,0.5)'; ctx.fillRect(0, 0, W, H);
    const y = H * 0.24, st = game.stats;
    text('반띵!', W / 2, y, 72 * S, '#fff');
    text('위에서 보고, 정확히 반으로', W / 2, y + 60 * S, 18 * S, '#ffe082', 'center', 800);
    text('끌어서 조준 · 슬라이더로 각도 · 탭하면 자른다', W / 2, y + 92 * S, 14 * S, '#fff', 'center', 700);
    if (Math.sin(game.time * 5) > -0.3) text('탭해서 시작', W / 2, y + 140 * S, 22 * S, '#fff', 'center', 800);
    if (st.cuts) text(`지금까지 ${st.cuts}개 · PERFECT ${st.perfects} · 최고 콤보 ${st.bestCombo}`, W / 2, y + 176 * S, 13 * S, '#e0f2f1', 'center', 700);
    drawSoundBtn();
    return;
  }
  drawHUD();
  for (const t of texts) {
    const sc = t.t < 0.18 ? easeOutBack(t.t / 0.18) : 1;
    ctx.globalAlpha = t.t > t.dur - 0.3 ? (t.dur - t.t) / 0.3 : 1;
    ctx.save(); ctx.translate(t.x, t.y - Math.min(t.t, 0.4) * 20 * S); ctx.scale(sc, sc);
    text(t.text, 0, 0, t.size, t.color);
    if (t.sub) text(t.sub, 0, t.size * 0.9, t.size * 0.55, '#fff');
    if (t.sub2) text(t.sub2, 0, t.size * 1.55, t.size * 0.36, '#ffe082', 'center', 800);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// ===== 사운드 (WebAudio 합성, 파일 없음) =====
let AC = null, lastTick = 0;
function audioInit() {
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
}
const audioOn = () => AC && !game.muted;
function noiseSrc(dur) {
  const n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(); s.buffer = buf; return s;
}
function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function noiseHit(t, dur, type, freq, q, a, peak, d) {
  const s = noiseSrc(dur), f = AC.createBiquadFilter(), g = AC.createGain();
  f.type = type; f.frequency.value = freq; f.Q.value = q; env(g, t, a, peak, d);
  s.connect(f).connect(g).connect(AC.destination); s.start(t); s.stop(t + dur);
}
function sfxWhoosh() {
  if (!audioOn()) return;
  const t = AC.currentTime, s = noiseSrc(0.25), f = AC.createBiquadFilter(), g = AC.createGain();
  f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(3500, t + 0.1);
  env(g, t, 0.04, 0.3, 0.12);
  s.connect(f).connect(g).connect(AC.destination); s.start(t); s.stop(t + 0.25);
}
function sfxChop(kind) {
  if (!audioOn()) return;
  const t = AC.currentTime;
  const o = AC.createOscillator(), og = AC.createGain(); // 도마 치는 둔탁한 소리
  o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
  env(og, t, 0.002, 0.7, 0.16);
  o.connect(og).connect(AC.destination); o.start(t); o.stop(t + 0.2);
  if (kind === 'crisp') { noiseHit(t, 0.08, 'highpass', 2500, 0.7, 0.002, 0.6, 0.06); noiseHit(t + 0.03, 0.06, 'bandpass', 4000, 2, 0.002, 0.3, 0.04); }
  else if (kind === 'juicy') { noiseHit(t, 0.08, 'lowpass', 2500, 0.7, 0.003, 0.4, 0.06); noiseHit(t + 0.02, 0.3, 'bandpass', 700, 3, 0.01, 0.35, 0.22); }
  else noiseHit(t, 0.12, 'lowpass', 900, 0.7, 0.004, 0.5, 0.1);
}
function sfxTick() {
  if (!audioOn() || AC.currentTime - lastTick < 0.06) return;
  lastTick = AC.currentTime;
  noiseHit(AC.currentTime, 0.05, 'lowpass', 700, 0.7, 0.002, 0.18, 0.04);
}
function tone(freq, t, dur, type = 'sine', vol = 0.18) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq; env(g, t, 0.01, vol, dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.05);
}
function sfxNotes(fs) { if (!audioOn()) return; const t = AC.currentTime + 0.05; fs.forEach((f, i) => tone(f, t + i * 0.08, 0.2, 'triangle')); }
function sfxPerfect() { sfxNotes([784, 988, 1319, 1568]); }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* 미지원 */ } }

// ===== 입력 / 루프 =====
// 위치: 칼날에 수직 방향으로 상대 드래그 + 속도 가속(천천히 끌면 미세 조정). 손가락이 선을 가리지 않음.
// 각도: 아래 슬라이더(한 손) 또는 두 손가락 비틀기. 짧은 탭 = 자르기, 끌고 떼기 = 조정만.
const pointers = new Map();
let drag = null, sliderDrag = null, twist = null;
const canAim = () => game.state === 'aim' || game.state === 'drop';
const accel = v => 0.3 + 0.9 * Math.min(1, Math.abs(v) / (10 * S));
const pairAngle = () => { const [a, b] = [...pointers.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };

cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  audioInit();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 미지원 */ }
  if (pointers.size === 2 && canAim()) { twist = { ang0: pairAngle(), phi0: knife.phi }; drag = sliderDrag = null; return; }
  if (pointers.size > 1) return;
  const sb = soundBtn();
  if (Math.hypot(e.clientX - sb.x, e.clientY - sb.y) < sb.r + 8 * S) {
    game.muted = game.stats.muted = !game.muted; saveStats(); return;
  }
  if (game.state === 'title') { startGame(); return; }
  if (game.state === 'result') { if (result.t > 0.5) nextRound(); return; }
  if (!canAim()) return;
  const sl = slider();
  if (Math.abs(e.clientY - sl.y) < 30 * S && e.clientX > sl.x0 - 50 * S && e.clientX < sl.x1 + 50 * S) {
    sliderDrag = { id: e.pointerId, lastX: e.clientX }; return;
  }
  if (game.state === 'aim') drag = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY, moved: 0, t0: performance.now() };
});
cv.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (twist && pointers.size >= 2) { rotateKnife(twist.phi0 + angDist(pairAngle(), twist.ang0)); return; }
  if (sliderDrag && sliderDrag.id === e.pointerId) {
    const dx = e.clientX - sliderDrag.lastX, sl = slider();
    sliderDrag.lastX = e.clientX;
    rotateKnife(knife.phi + dx / ((sl.x1 - sl.x0) / 2) * PHI_MAX * accel(dx));
    return;
  }
  if (drag && drag.id === e.pointerId) {
    const dx = e.clientX - drag.lastX, dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX; drag.lastY = e.clientY;
    drag.moved += Math.hypot(dx, dy);
    const dd = dx * Math.cos(knife.phi) + dy * Math.sin(knife.phi); // 칼날에 수직인 성분만
    if (game.state === 'aim') moveKnife(dd * accel(dd));
  }
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (twist && pointers.size < 2) { twist = null; snapAngle(); }
  if (sliderDrag && sliderDrag.id === e.pointerId) { sliderDrag = null; snapAngle(); }
  if (drag && drag.id === e.pointerId) {
    const tap = e.type === 'pointerup' && drag.moved < 6 * S && performance.now() - drag.t0 < 300;
    drag = null;
    if (tap) chop();
  }
}
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
addEventListener('keydown', e => {
  const deg = Math.PI / 180;
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    if (game.state === 'aim') moveKnife((e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 8 : 0.5) * S);
  } else if (e.code === 'KeyQ' || e.code === 'KeyE') {
    if (canAim()) rotateKnife(knife.phi + (e.code === 'KeyQ' ? -1 : 1) * (e.shiftKey ? 5 : 1) * deg);
  } else if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    audioInit();
    if (game.state === 'title') startGame();
    else if (game.state === 'result') { if (result.t > 0.5) nextRound(); }
    else chop();
  }
});
addEventListener('resize', () => {
  resize();
  halves = []; drops = []; stains = []; bits = [];
  if (food) {
    const e = food.enterT;
    food = spawnFood(food.def); food.enterT = e;
    aimKnife(food);
  }
});

resize();
food = spawnFood(FOODS[0]); food.enterT = 1;
aimKnife(food);
knife.d = -knife.dMax;

let last = performance.now();
function frame(now) {
  const rdt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  let dt = rdt;
  if (hitstop > 0) { hitstop -= rdt; dt = 0; }            // 타격 순간 정지
  else if (slowmo > 0) { slowmo -= rdt; dt = rdt * 0.3; } // PERFECT 슬로모션
  if (shakeT > 0) shakeT -= rdt;
  if (flash && (flash.t -= rdt) <= 0) flash = null;
  update(dt, rdt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
