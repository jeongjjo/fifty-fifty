'use strict';
/* 반띵! — 위에서 내려다본 도마 위 물체를, 칼 위치를 직접 정해 정확히 반으로 자르는 게임.
 * 판정은 위에서 본 면적(footprint) 기준 50:50. 게임오버 없는 무한 모드(시간 때우기용).
 * 잘린 조각은 높이(z)를 가진 2.5D 강체: 튀어올랐다 떨어지며 바깥으로 넘어가 단면을 보여주고 도마 마찰로 멈춘다. */

// ===== 캔버스 / 레이아웃 =====
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const safeProbe = document.getElementById('safe');
const FONT = "-apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
// 시안의 둥글고 통통한 숫자·배지용 (index.html에서 Google Fonts 'Jua' 로드, 실패하면 FONT로)
const FONT_FUN = "'Jua', " + FONT;
// 캔버스만 쓰면 웹폰트 다운로드가 늦게 시작됨 → 미리 요청(비동기, 실패해도 무시). 받기 전 프레임은 시스템 글꼴
// index.html의 글꼴 시트는 비동기(media=print→all)라 @font-face 등록이 늦을 수 있어 받아질 때까지 1초 간격 재시도(최대 15회).
// Jua는 한글이라 unicode-range 조각 수십 개로 나뉨 → 텍스트 없이 load/check하면 공백 조각만 봄. 게임에 쓰는 글자로 요청.
const FUN_GLYPHS = '0123456789.,:%+°× PERFECTGOD!빗나감아쉽다최고점수콤보각도탭해서다음식빵반띵위에보고정확히으로동전피버끝보유너스끊김때까지칼상장착중구매기본식도사시미황금뒤로필요해번더누르면균형잡힌제한간판정개목숨＋－→다른탭에서플레이이하기';
// 주의: fonts.check()는 그 이름의 @font-face가 아직 등록 안 됐어도 true(대체 글꼴로 그릴 수 있음)를 준다 → 등록 여부를 먼저 본다.
(function preloadFunFont(n) {
  try {
    if (!document.fonts || n > 15) return;
    let registered = false;
    document.fonts.forEach(f => { if (f.family.replace(/["']/g, '') === 'Jua') registered = true; });
    if (registered && document.fonts.check("20px 'Jua'", FUN_GLYPHS)) return;
    const again = () => setTimeout(() => preloadFunFont(n + 1), 1000);
    if (!registered) { again(); return; }
    document.fonts.load("20px 'Jua'", FUN_GLYPHS).catch(() => {}).then(again);
  } catch (e) { /* fonts API 없음 → 시스템 글꼴 */ }
})(0);

let W = 0, H = 0, DPR = 1, S = 1, safeTop = 0, safeBot = 0, GZ = 0, foodCY = 0;
let board = { x0: 0, x1: 0, y0: 0, y1: 0 };

// 호스팅이 화면 오른쪽 아래에 배지를 덮어씌우는 곳(Netlify 무료 공개 사이트 "Powered by Netlify")에선 아래 UI를 그만큼 올림.
// 배지는 Netlify가 별도 프레임으로 넣어 우리 CSS로는 못 옮김. 프로젝트 설정에서 배지를 끌 수 있으면 ?nobadge=1로 해제.
const HOST_BOTTOM = (() => {
  try {
    if (new URLSearchParams(location.search).has('nobadge')) return 0;
    return /\.netlify\.app$/i.test(location.hostname) ? 52 : 0;
  } catch (e) { return 0; }
})();
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  S = Math.min(W / 400, H / 760);
  const cs = getComputedStyle(safeProbe);
  safeTop = parseFloat(cs.paddingTop) || 0;
  safeBot = (parseFloat(cs.paddingBottom) || 0) + HOST_BOTTOM;
  board = { x0: 12 * S, x1: W - 12 * S, y0: safeTop + 146 * S, y1: H - safeBot - 74 * S }; // 위: 점수·콤보·비율 바, 아래: 각도 슬라이더
  const bh = board.y1 - board.y0;
  foodCY = board.y0 + bh * 0.52; // 도마 위쪽은 결과 배지 자리 → 음식은 중앙보다 살짝 아래
  GZ = 1800 * S;
}

// ===== 유틸 =====
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInQuad = t => t * t;
const easeOutCubic = t => 1 - (1 - t) ** 3;
const easeInOutQuad = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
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

// ===== 이미지 에셋 =====
// 비동기 로드. 실패하거나 아직 안 왔으면 ready()가 false → 각 그리기 함수가 기존 도형/단색으로 대체.
const TEX = {};
function loadTex(key, src) {
  const img = new Image();
  img.onerror = () => { img.failed = true; console.warn('[반띵] 이미지 로드 실패, 기본 도형 사용:', src); };
  img.src = src;
  TEX[key] = img;
}
const texReady = key => { const i = TEX[key]; return !!i && !i.failed && i.complete && i.naturalWidth > 0 && i.naturalHeight > 0; };
const patCache = {};
// 반복 텍스처 패턴. 패턴 좌표는 그리는 순간의 변환 기준이라, 몸체 로컬 좌표에서 쓰면 조각과 함께 움직인다.
// unit = 텍스처 한 장이 차지할 길이(px)
function texPattern(c, key, unit) {
  if (!texReady(key)) return null;
  let p = patCache[key];
  if (!p) { try { p = patCache[key] = c.createPattern(TEX[key], 'repeat'); } catch (e) { return null; } }
  if (!p) return null;
  const s = unit / TEX[key].naturalWidth;
  if (p.setTransform) p.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
  return p;
}
loadTex('breadSlice', 'assets/bread/game/slice.png');
loadTex('board', 'assets/board/game/wood.jpg');
loadTex('table', 'assets/bg/game/table.jpg');
loadTex('knife', 'assets/knife/game/knife.png');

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
// 식빵 슬라이스 외곽선 (assets/bread/bread_slice_top.png 알파에서 추출, IoU 0.9975, 좌우대칭 0.989)
// 긴 쪽(세로) 2.6 기준. 이미지는 (-SLICE_W/2, -1.3) ~ (SLICE_W/2, 1.3)에 그리면 정확히 겹침
// ===== 이미지 음식 (윗면 + 단면) ===== (오렌지 단면은 v2: 클립아트풍 v1이 실사풍 토마토·수박과 안 맞아 교체)
// outline = 윗면 PNG 알파에서 뽑은 판정 폴리곤(지름 2 기준, IoU 0.997+). rect = 같은 좌표계에서 이미지 전체를 놓을 자리 [x, y, w, h].
// 윗면은 `assets/foods/game/<name>_top.png`, 단면은 `<name>_section.jpg`(원이 정사각을 꽉 채움 → 단면 타원 단위좌표 -1~1에 그대로).
// 이미지가 아직 없거나 실패하면 음식 정의의 기존 도형·패턴(fb)으로 그린다.
const IMG_FOOD = {
  orange: { rect: [-1.0773, -1.0973, 2.179, 2.179], outline: [[0,-0.999],[0.07,-0.999],[0.199,-0.98],[0.337,-0.938],[0.428,-0.897],[0.521,-0.841],[0.66,-0.726],[0.732,-0.648],[0.801,-0.561],[0.869,-0.452],[0.905,-0.38],[0.96,-0.222],[0.976,-0.129],[0.986,0],[0.982,0.086],[0.964,0.201],[0.94,0.287],[0.906,0.375],[0.869,0.452],[0.818,0.537],[0.755,0.622],[0.68,0.704],[0.547,0.819],[0.456,0.877],[0.364,0.923],[0.199,0.977],[0.096,0.994],[0,0.999],[-0.165,0.987],[-0.275,0.96],[-0.341,0.937],[-0.412,0.905],[-0.502,0.853],[-0.582,0.794],[-0.653,0.732],[-0.698,0.686],[-0.79,0.574],[-0.85,0.481],[-0.894,0.398],[-0.958,0.23],[-0.98,0.116],[-0.988,0.013],[-0.975,-0.154],[-0.952,-0.255],[-0.917,-0.352],[-0.881,-0.43],[-0.815,-0.54],[-0.753,-0.621],[-0.681,-0.7],[-0.541,-0.818],[-0.374,-0.915],[-0.253,-0.962],[-0.169,-0.983],[-0.061,-0.997]] },
  tomato: { rect: [-1.0365, -1.0564, 2.0796, 2.0796], outline: [[0,-0.996],[0.069,-0.994],[0.173,-0.98],[0.249,-0.962],[0.318,-0.937],[0.423,-0.886],[0.521,-0.826],[0.61,-0.76],[0.692,-0.686],[0.751,-0.619],[0.823,-0.524],[0.874,-0.441],[0.916,-0.356],[0.945,-0.28],[0.979,-0.159],[0.994,-0.069],[0.999,0.009],[0.995,0.091],[0.98,0.191],[0.951,0.295],[0.914,0.388],[0.833,0.53],[0.767,0.615],[0.692,0.698],[0.609,0.772],[0.546,0.818],[0.477,0.861],[0.381,0.91],[0.269,0.953],[0.193,0.972],[0.087,0.989],[0,0.994],[-0.096,0.992],[-0.195,0.981],[-0.285,0.961],[-0.392,0.924],[-0.479,0.883],[-0.564,0.829],[-0.66,0.752],[-0.715,0.697],[-0.78,0.62],[-0.836,0.538],[-0.883,0.455],[-0.931,0.348],[-0.959,0.27],[-0.985,0.165],[-0.999,0.061],[-1.001,-0.031],[-0.994,-0.113],[-0.977,-0.203],[-0.953,-0.282],[-0.911,-0.382],[-0.864,-0.469],[-0.82,-0.538],[-0.767,-0.605],[-0.697,-0.679],[-0.603,-0.765],[-0.539,-0.815],[-0.461,-0.867],[-0.363,-0.92],[-0.298,-0.946],[-0.202,-0.973],[-0.1,-0.99]] },
  watermelon: { rect: [-1.0749, -1.1067, 2.1583, 2.1583], outline: [[0,-1.001],[0.109,-0.995],[0.182,-0.983],[0.283,-0.956],[0.376,-0.92],[0.454,-0.881],[0.544,-0.822],[0.617,-0.762],[0.688,-0.694],[0.765,-0.603],[0.823,-0.519],[0.871,-0.434],[0.912,-0.341],[0.937,-0.264],[0.965,-0.14],[0.975,-0.047],[0.976,0.034],[0.97,0.132],[0.956,0.216],[0.93,0.311],[0.894,0.403],[0.849,0.49],[0.801,0.566],[0.741,0.644],[0.662,0.728],[0.59,0.79],[0.506,0.85],[0.427,0.895],[0.352,0.929],[0.279,0.956],[0.186,0.98],[0.096,0.994],[0,0.999],[-0.109,0.993],[-0.173,0.983],[-0.34,0.935],[-0.408,0.906],[-0.506,0.851],[-0.583,0.796],[-0.652,0.737],[-0.726,0.66],[-0.783,0.59],[-0.848,0.49],[-0.895,0.398],[-0.933,0.303],[-0.955,0.22],[-0.973,0.107],[-0.977,0.034],[-0.975,-0.047],[-0.962,-0.157],[-0.937,-0.264],[-0.906,-0.353],[-0.822,-0.519],[-0.762,-0.606],[-0.693,-0.687],[-0.616,-0.761],[-0.539,-0.823],[-0.46,-0.875],[-0.379,-0.916],[-0.266,-0.959],[-0.178,-0.983],[-0.087,-0.997]] },
  lemon: { rect: [-1.1136, -1.1189, 2.2254, 2.2254], outline: [[0,-0.698],[0.116,-0.692],[0.286,-0.651],[0.39,-0.612],[0.518,-0.541],[0.593,-0.48],[0.669,-0.398],[0.761,-0.284],[0.8,-0.222],[0.875,-0.135],[0.981,-0.056],[0.999,-0.009],[0.978,0.047],[0.882,0.128],[0.836,0.181],[0.731,0.36],[0.628,0.469],[0.529,0.543],[0.451,0.588],[0.31,0.644],[0.139,0.683],[0,0.694],[-0.115,0.69],[-0.242,0.674],[-0.297,0.66],[-0.438,0.608],[-0.58,0.527],[-0.645,0.473],[-0.714,0.404],[-0.766,0.329],[-0.85,0.185],[-0.887,0.133],[-0.984,0.047],[-1.001,-0.004],[-0.991,-0.048],[-0.977,-0.073],[-0.869,-0.153],[-0.821,-0.216],[-0.784,-0.282],[-0.688,-0.401],[-0.551,-0.523],[-0.469,-0.574],[-0.393,-0.611],[-0.242,-0.665],[-0.14,-0.689]] },
};
for (const n of Object.keys(IMG_FOOD)) { loadTex(n + 'Top', `assets/foods/game/${n}_top.png`); loadTex(n + 'Sec', `assets/foods/game/${n}_section.jpg`); }
const imgOutline = n => IMG_FOOD[n].outline.map(([x, y]) => ({ x, y }));
// 윗면 이미지가 준비됐으면 이미지 외곽선 1개, 아니면 기존 도형 parts (판마다 spawnFood가 호출)
const imgParts = (n, skin, fb, fallback) => () => texReady(n + 'Top') ? [{ pts: imgOutline(n), skin, main: true, pat: 'imgTop', img: n, fb }] : fallback();
const SLICE_W = 2.166;
const SLICE_OUTLINE = [[0,-1.299],[0.21,-1.287],[0.417,-1.245],[0.604,-1.172],[0.731,-1.095],[0.821,-1.022],[0.886,-0.958],[0.96,-0.856],[1.02,-0.748],[1.051,-0.676],[1.07,-0.606],[1.082,-0.504],[1.062,-0.392],[1.004,-0.278],[0.993,-0.238],[1.026,-0.14],[1.044,-0.009],[1.046,0.28],[1.061,0.656],[1.063,1.044],[1.051,1.127],[1.023,1.198],[0.992,1.237],[0.954,1.266],[0.878,1.289],[0,1.296],[-0.801,1.294],[-0.903,1.29],[-0.94,1.281],[-1.018,1.235],[-1.055,1.182],[-1.071,1.138],[-1.081,1.072],[-1.085,0.96],[-1.067,0.331],[-1.049,0.005],[-1.033,-0.109],[-0.994,-0.239],[-1.008,-0.284],[-1.044,-0.339],[-1.066,-0.393],[-1.084,-0.483],[-1.078,-0.585],[-1.059,-0.662],[-1.032,-0.729],[-0.936,-0.888],[-0.873,-0.961],[-0.828,-1.005],[-0.657,-1.127],[-0.531,-1.192],[-0.386,-1.243],[-0.192,-1.285]];
const FOODS = [
  { name: '사과', fx: { kind: 'crisp', seeds: '#5d4037', nSeeds: 3 }, size: 8, juice: '#fff3c4', sound: 'crisp', sec: { tip: true, type: 'round', hz: 0.95, flesh: '#fff6d5', pat: 'appleCore' },
    parts: () => [
      { pts: polar(64, 1, 1, t => 1 + 0.035 * Math.cos(3 * t + 0.5)), skin: '#d32f2f', main: true, pat: 'apple' },
      { pts: [{ x: -0.03, y: -0.13 }, { x: 0.03, y: -0.13 }, { x: 0.06, y: 0.1 }, { x: 0, y: 0.1 }], skin: '#5d4037' },
      { pts: ellipse(0.24, -0.2, 0.3, 0.12, -0.5), skin: '#43a047', pat: 'leaf' },
    ] },
  { name: '오렌지', fx: { kind: 'juicy' }, size: 8, juice: '#ffa726', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.92, flesh: '#ffa040', pat: 'imgSec', img: 'orange', fb: 'citrus' },
    parts: imgParts('orange', '#fb8c00', 'dimples', () => [
      { pts: polar(64, 1, 1, t => 1 + 0.02 * Math.sin(7 * t)), skin: '#fb8c00', main: true, pat: 'dimples' },
      { pts: star(5, 0.12, 0.05), skin: '#558b2f' },
    ]) },
  { name: '수박', fx: { kind: 'juicy', seeds: '#212121', nSeeds: 9 }, size: 30, juice: '#ff6b7a', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.9, flesh: '#ff4d5e', pat: 'imgSec', img: 'watermelon', fb: 'melon' },
    parts: imgParts('watermelon', '#2e7d32', 'stripes', () => [{ pts: polar(72, 1, 1, t => 1 + 0.015 * Math.sin(5 * t)), skin: '#2e7d32', main: true, pat: 'stripes' }]) },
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
  // 식빵 슬라이스(위에서 본 한 장). 판정 폴리곤 = 이미지 외곽선이라 보이는 모양과 판정이 같다.
  // 얇은 한 장이라 넘어지거나 기울며 단면이 보이지 않음 → 단면 띠도 생략(band: false)
  { name: '식빵', fx: { kind: 'soft' }, size: 22, juice: '#fff0d0', sound: 'soft',
    sec: { type: 'rect', hz: 0.1, flesh: '#fbe5ba', pat: 'crumb', band: false },
    parts: () => [{ pts: SLICE_OUTLINE.map(([x, y]) => ({ x, y })), skin: '#d98a3d', main: true, pat: 'sliceTop' }] },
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
  { name: '레몬', fx: { kind: 'juicy', seeds: '#fff9c4', nSeeds: 3 }, size: 9, juice: '#fff59d', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.85, flesh: '#fff176', pat: 'imgSec', img: 'lemon', fb: 'citrus' },
    parts: imgParts('lemon', '#fdd835', 'dimples', () => [{ pts: polar(96, 1.15, 0.82, t => {
      const a = angDist(t, 0), b = angDist(t, Math.PI);
      return 1 + 0.14 * Math.exp(-a * a / 0.012) + 0.14 * Math.exp(-b * b / 0.012);
    }), skin: '#fdd835', main: true, pat: 'dimples' }]) },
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
  { name: '토마토', fx: { kind: 'juicy', seeds: '#fff59d', nSeeds: 7 }, size: 7, juice: '#ff5252', sound: 'juicy', sec: { tip: true, type: 'round', hz: 0.85, flesh: '#ef5350', pat: 'imgSec', img: 'tomato', fb: 'tomato' },
    parts: imgParts('tomato', '#e53935', 'gloss', () => [
      { pts: polar(64, 1, 0.95, t => 1 + 0.035 * Math.cos(5 * t)), skin: '#e53935', main: true, pat: 'gloss' },
      { pts: star(5, 0.36, 0.12, 0.3), skin: '#388e3c' },
      { pts: ellipse(0, 0, 0.06, 0.06), skin: '#2e7d32' },
    ]) },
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
  imgTop(c, p) { // 이미지 음식 윗면. 반전 판에서도 이미지는 되돌려 그림(하이라이트 왼쪽 위 유지, 외곽선이 거의 원이라 맞음)
    const key = p.img + 'Top';
    if (!texReady(key)) { if (TOP[p.fb]) TOP[p.fb](c, p); return; }
    c.save(); if (p.flip < 0) c.scale(-1, 1);
    const [x, y, w, h] = IMG_FOOD[p.img].rect; c.drawImage(TEX[key], x, y, w, h); c.restore();
  },
  sliceTop(c, p) {
    // 패턴 좌표계는 폴리곤과 함께 좌우 반전(scale(k·flip, k))돼 있음 → 이미지는 반전을 되돌려 그려 하이라이트가 항상 왼쪽 위(조명 방향).
    // 외곽선이 거의 좌우대칭(IoU 0.989)이라 반전된 폴리곤에도 맞음. 로드 전/실패 시엔 단색 + 속살 테두리만
    if (texReady('breadSlice')) {
      c.save(); if (p && p.flip < 0) c.scale(-1, 1);
      c.drawImage(TEX.breadSlice, -SLICE_W / 2, -1.3, SLICE_W, 2.6); c.restore(); return;
    }
    c.save(); c.scale(0.9, 0.93); c.fillStyle = '#fbe5ba'; c.beginPath();
    SLICE_OUTLINE.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fill(); c.restore();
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
  imgSec(c, side, sec) { // 이미지 단면: 단위 원(-1~1)에 그대로. 없으면 기존 패턴
    const key = sec.img + 'Sec';
    if (texReady(key)) c.drawImage(TEX[key], -1, -1, 2, 2);
    else if (SEC[sec.fb]) SEC[sec.fb](c, side, sec);
  },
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
  return { pts, yc, L, D, tip: !!def.tip, lean: !!def.lean, band: def.band !== false, flesh: def.flesh, pat: def.pat, img: def.img, fb: def.fb, tex: def.tex, rimTex: def.rimTex, rimColor: def.rimColor, k,
    rim: Math.max(2 * S, (def.type === 'round' ? L : k) * 0.06) };
}

// 기울기(lean): 넘어가지 않는 각진 물체(식빵)가 칼날에 밀려 바깥으로 기울었다 돌아오는 각도(rad).
// 0→PEAK(공중에서 벌어지며) → 감쇠 진동하며 REST로 안착. REST가 남아 있어 멈춘 뒤에도 단면 두께가 보인다.
const LEAN_PEAK = 0.62, LEAN_REST = 0.2, LEAN_RISE = 0.16;
function leanAngle(t) {
  if (t < LEAN_RISE) return LEAN_PEAK * Math.sin(t / LEAN_RISE * Math.PI / 2);
  const u = t - LEAN_RISE;
  return Math.max(0.02, LEAN_REST + (LEAN_PEAK - LEAN_REST) * Math.exp(-u / 0.17) * Math.cos(u * 15));
}

// 넘어짐(tip)을 반영한 현재 도형 (몸체 로컬).
// 반구가 바깥으로 기울면 위에서 볼 때: 껍질 쪽 실루엣은 그대로, 단면 원판은 잘린 선(구의 중심)을 중심으로
// 폭 D·sinθ 타원으로 드러난다. (껍질과 단면을 따로 떼어 그리면 한 조각이 두 덩어리로 보여 4등분처럼 보였음)
const TIP_MAX = Math.PI * 0.36;
function geom(b) {
  const skins = b.parts.map(p => p.pts);
  if (b.cutX == null || !b.sec) return { skins, face: null, sn: 0 };
  if (b.sec.lean) {
    // 바깥으로 기운 조각: 자른 면(높이 D)이 잘린 선에서 조각 안쪽으로 D·sinθ 폭만큼 드러난다.
    // 칼이 실제로 빵을 지난 구간(b.secs)마다 단면을 따로 만든다 — 봉우리만 스친 얕은 절단에서
    // 골(빈 공간)까지 속살이 이어져 그려지지 않게. 폭은 그 구간 조각 폭의 85%로 제한(얇은 가장자리 조각).
    const ang = Math.sin(b.lean || 0), faces = [];
    let lean = 0;
    for (const sec of b.secs || [b.sec]) {
      if (sec.uw == null) {
        const ya = sec.yc - sec.L / 2 - 1e-6, yb = sec.yc + sec.L / 2 + 1e-6;
        let w = 0;
        for (const p of b.parts) if (p.main) for (const q of p.pts) if (q.y >= ya && q.y <= yb) w = Math.max(w, b.side * (q.x - b.cutX));
        sec.uw = w;
      }
      const sn = Math.min(ang, sec.uw * 0.85 / sec.D);
      if (sn > 0.01) { faces.push({ pts: sec.pts.map(q => ({ x: b.cutX + b.side * sn * q.o, y: q.y })), sec, sn, x0: b.cutX, x1: b.cutX + b.side * sn * sec.D }); lean = Math.max(lean, sn); }
    }
    return { skins, face: null, faces, sn: 0, lean };
  }
  if (!b.sec.tip) return { skins, face: null, sn: 0 };
  const sn = Math.sin(b.tip * TIP_MAX), s = b.side, D = b.sec.D;
  const face = sn > 0.01 ? b.sec.pts.map(q => ({ x: b.cutX + s * sn * (q.o - D / 2), y: q.y })) : null;
  return { skins, face, sn };
}

function stepBody(b, dt) {
  if (b.sec && b.sec.tip && b.tipT < 1) { b.tipT = Math.min(1, b.tipT + dt / 0.45); b.tip = easeOutBounce(b.tipT); }
  if (b.sec && b.sec.lean) { b.tipT += dt; b.lean = leanAngle(b.tipT); }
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
  if (g.faces) for (const f of g.faces) f.pts.forEach(acc);
  if (!(x0 < board.x0 && x1 > board.x1)) {
    if (x0 < board.x0) { b.x += board.x0 - x0; if (b.vx < 0) b.vx = -b.vx * 0.15; }
    else if (x1 > board.x1) { b.x -= x1 - board.x1; if (b.vx > 0) b.vx = -b.vx * 0.15; }
  }
  if (!(y0 < board.y0 && y1 > board.y1)) {
    if (y0 < board.y0) { b.y += board.y0 - y0; if (b.vy < 0) b.vy = -b.vy * 0.15; }
    else if (y1 > board.y1) { b.y -= y1 - board.y1; if (b.vy > 0) b.vy = -b.vy * 0.15; }
  }
}

// 칼 좌표계 다각형이 x=0 직선과 겹치는 y 구간들 (짝홀 규칙). 오목한 도형이면 여러 개.
function cutSpans(pts) {
  const ys = [];
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if ((a.x > 0) !== (b.x > 0)) ys.push(a.y + (b.y - a.y) * (0 - a.x) / (b.x - a.x));
  }
  ys.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i], ys[i + 1]]);
  return out;
}

// 칼 직선 F로 강체를 두 개로 자른다. 한쪽이 비면 null.
// 칼 좌표계(u=법선, v=날 방향)로 돌려 u=0 수직선으로 클리핑하고, 조각은 각도 φ인 몸체로 만든다
// → 조각 로컬에선 항상 x=cutX 세로선이라 단면/넘어짐 로직이 각도와 무관하게 동작.
// 반환 y0,y1(현)은 칼 좌표계 v. L = 법선 반대쪽(u<0).
function cutBody(b, F) {
  const toK = w => { const x = w.x - F.px, y = w.y - F.py; return { x: x * F.c + y * F.s, y: -x * F.s + y * F.c }; };
  const L = [], R = [], chordY = [], spans = [];
  let aL = 0, aR = 0;
  for (const p of b.parts) {
    const kp = p.pts.map(q => toK(toWorld(b, q))), po = toK(toWorld(b, p.po)), rot = (p.rot || 0) + b.a - F.phi;
    const l = clipX(kp, 0, true), r = clipX(kp, 0, false), cut = !!(l && r);
    if (l) { L.push({ ...p, pts: l, po, rot, cut }); if (p.main) aL += Math.abs(polyArea(l)); }
    if (r) { R.push({ ...p, pts: r, po, rot, cut }); if (p.main) aR += Math.abs(polyArea(r)); }
    if (cut && p.main) for (const q of l) if (Math.abs(q.x) < 1e-6) chordY.push(q.y);
    if (cut && p.main) spans.push(...cutSpans(kp));
  }
  if (!L.length || !R.length) return null;
  const bl = makeBody(L), br = makeBody(R);
  let y0 = 0, y1 = 0;
  if (chordY.length) { y0 = Math.min(...chordY); y1 = Math.max(...chordY); }
  [[bl, -1], [br, 1]].forEach(([h, side]) => {
    h.cutX = -h.x; h.side = side;
    if (b.def.sec.lean) {
      // 오목한 외곽(식빵 봉우리 사이 골)은 칼선과 여러 구간에서 만난다 → 구간마다 단면
      h.secs = spans.filter(([a, c]) => c - a > 3 * S).map(([a, c]) => makeSection(b.def.sec, a - h.y, c - h.y, b.k));
      h.sec = h.secs.length ? h.secs.reduce((m, q) => q.L > m.L ? q : m) : null;
    } else if (y1 - y0 > 3 * S) h.sec = makeSection(b.def.sec, y0 - h.y, y1 - h.y, b.k);
    const w = kToWorld(F, h.x, h.y);
    h.x = w.x; h.y = w.y; h.a = F.phi;
  });
  return { L: bl, R: br, aL, aR, y0, y1 };
}

// ===== 게임 상태 =====
const GRADES = [
  { max: 0.3, name: 'PERFECT!', color: '#ffd54f', perfect: true, pal: ['#fff7c2', '#ffc61a', '#ff8f00'], line: '#6b2f00', burst: '255,214,90' },
  { max: 1, name: 'GREAT!', color: '#69f0ae', pal: ['#e3ffc4', '#6be35f', '#1f9d3f'], line: '#0b4419', burst: '200,255,150' },
  { max: 2.5, name: 'GOOD', color: '#4fc3f7', pal: ['#d4f6ff', '#4cc3ff', '#1a6fe0'], line: '#0b2a66', burst: '255,224,120' },
  { max: 5, name: '아쉽다', color: '#eeeeee', pal: ['#ffffff', '#dde1e6', '#9aa4ae'], line: '#353a42', burst: null },
];

// 점수 = 오차(%p)에 비례한 연속값. 등급은 이름/연출용이고 점수는 등급 칸 안에서도 갈린다.
// 0→1000, 0.1→960, 0.3→884, 1→640, 2.5→250, 5→0 (5%p 넘으면 빗나감 0점)
const SCORE_MAX = 1000, SCORE_CUTOFF = 5, COMBO_MAX = 3;
function cutScore(diff) { const r = Math.max(0, 1 - diff / SCORE_CUTOFF); return Math.round(SCORE_MAX * r * r); }
const comboMult = c => Math.min(comboCap(), 1 + 0.25 * Math.max(0, c - 1)); // GREAT 이상 연속 n번째 = 1+0.25(n-1), 최대 ×3(칼에 따라 다름)
// 바로 위 등급 경계까지 남은 오차가 작으면 { grade, gap } → "PERFECT까지 0.08%p" 연출
function nearMiss(diff) {
  const g = gradeFor(diff), i = g ? GRADES.indexOf(g) : GRADES.length;
  if (i === 0) return null;
  const better = GRADES[i - 1], bm = gradeMax(i - 1), gap = diff - bm;
  return gap <= Math.max(0.15, bm * 0.2) ? { grade: better, gap: Math.max(0.01, gap) } : null;
}
const STATS_V = 3; // 저장 데이터 버전 (loadStats 마이그레이션)
// 동전(🪙): 게임 밖에서 계속 쌓이는 재화(스킨 구매용). DESIGN.md 여행 모드의 런 안 '코인'과는 별개.
// 도전 모드에서만 번다(연습은 시간·목숨이 없어 퍼펙트만 천천히 노려 쌓을 수 있음). 자를 때마다 바로 stats.coins에 더해 저장 → 중간에 닫아도 안 잃음.
// 판당 = 등급(PERFECT/GREAT/GOOD) + 정확히 50.00(퍼펙트 캠 판) 보너스 + GREAT 이상이면 남은 시간 1초당 perSec, 피버면 전부 ×fever. 게임 오버 때 점수 × scoreRate 추가.
const COIN = { grade: [100, 30, 10], flawless: 200, perSec: 5, scoreRate: 0.01, fever: 2 };
// 피버 = 콤보 배수가 최대(×3)인 동안. 판정·시간은 그대로 두고 연출 + 동전 배수만 (정밀 게임의 긴장감 유지)
const inFever = () => comboMult(game.combo) >= comboCap();
const feverShown = () => inFever() && ['drop', 'aim', 'chop', 'result'].includes(game.state);
function cutCoins(gi, diff, flawless, timeLeft, fever) {
  if (gi < 0 || gi >= COIN.grade.length) return 0; // 아쉽다·빗나감 = 0
  const c = COIN.grade[gi] + (flawless ? COIN.flawless : 0) + (diff <= 1 ? Math.round(Math.max(0, timeLeft) * COIN.perSec) : 0);
  return fever ? c * COIN.fever : c;
}
// ===== 칼 (상점, 동전으로 구매) =====
// 장점 하나 + 대가 하나(사이드그레이드): 그냥 센 칼이면 최고 점수 비교가 무의미해지고 실력 게임이 돈 모으기가 됨.
// fx: time=판당 제한시간 +초, score=점수 배수, perfect=PERFECT 판정 상한(%p), comboMax=콤보 배수 상한, coin=동전 배수, lives=도전 목숨
// look: 게임 칼(위에서 본 세운 칼) 색 입히기 — blade/handle=덧칠 색, bw=날(등) 폭 배수. icon=상점 카드 이미지(없으면 코드로 그린 옆모습)
// 효과는 두 모드 다 적용(시간·목숨·동전은 원래 도전 모드에서만 의미). 칼은 판 사이(타이틀·상점)에서만 바뀜.
const KNIVES = [
  { id: 'basic', name: '기본 식칼', price: 0, pros: '균형 잡힌 기본 칼', cons: '', fx: {}, look: null,
    icon: 'assets/knife/game/icon_basic.png', draw: { blade: '#cfd8dc', handle: '#4e342e', shape: 'chef' } },
  { id: 'cleaver', name: '중식도', price: 500, pros: '제한시간 +3초', cons: '점수 ×0.85', fx: { time: 3, score: 0.85 },
    look: { bw: 2.2, handle: 'rgba(214,160,90,0.55)' }, icon: 'assets/knife/game/icon_cleaver.png', draw: { blade: '#b0bec5', handle: '#c79a5b', shape: 'cleaver' } },
  { id: 'sashimi', name: '사시미칼', price: 1500, pros: 'PERFECT 판정 0.3 → 0.4%p', cons: '콤보 최대 ×2.5', fx: { perfect: 0.4, comboMax: 2.5 },
    look: { bw: 0.75, blade: 'rgba(225,240,255,0.35)', handle: 'rgba(240,222,180,0.65)' }, icon: 'assets/knife/game/icon_sashimi.png', draw: { blade: '#eceff1', handle: '#e8d6ab', shape: 'long' } },
  { id: 'gold', name: '황금칼', price: 4000, pros: '동전 +50%', cons: '도전 목숨 2개', fx: { coin: 1.5, lives: 2 },
    look: { blade: 'rgba(255,196,30,0.62)', handle: 'rgba(170,16,30,0.6)' }, icon: 'assets/knife/game/icon_gold.png', draw: { blade: '#ffca28', handle: '#a3141f', shape: 'chef' } },
];
for (const k of KNIVES) loadTex('icon_' + k.id, k.icon);
// 지금 효과를 내는 칼: 게임 중(결과·게임 오버 포함)엔 startGame 때 고정한 game.runKnife, 타이틀·상점에선 장착 칼.
// 다른 탭에서 장착을 바꿔도 진행 중인 판의 목숨·배수가 섞이지 않게 (다음 게임부터 반영)
const knifeDef = () => { const id = game.runKnife && game.state !== 'title' && game.state !== 'shop' ? game.runKnife : game.stats.knife; return KNIVES.find(k => k.id === id) || KNIVES[0]; };
const kfx = () => knifeDef().fx;
const perfectMax = () => kfx().perfect || GRADES[0].max;
const gradeMax = i => i === 0 ? perfectMax() : GRADES[i].max;
// 등급 판정은 항상 이걸로 (사시미칼이 PERFECT 상한을 바꿈). 5%p 넘으면 undefined = 빗나감
const gradeFor = diff => GRADES.find((gr, i) => diff <= gradeMax(i));
const comboCap = () => kfx().comboMax || COMBO_MAX;
const livesMax = () => kfx().lives || LIVES_MAX;
const scoreMul = () => kfx().score || 1;
const coinMul = () => kfx().coin || 1;
// 판당 제한시간 (단계 시간 + 칼 보너스). 연습(0)은 0
const stageTime = () => { const t = curStage().time; return t > 0 ? t + (kfx().time || 0) : 0; };
// 도전 모드: 목숨 3개. 오차 > LIFE_LOSS_DIFF 또는 시간 초과면 −1, PERFECT면 +1(최대 LIVES_MAX). 0이면 게임 오버.
const LIVES_MAX = 3, LIFE_LOSS_DIFF = 2.5;
// 판 수(from)부터 적용되는 단계. time=판당 제한시간(초), start=시작 각도(아래), snap=0° 자동 맞춤, lock=각도 고정, move=물체가 좌우로 미끄러지며 살짝 돎, targets=목표 비율 후보(작은 쪽 %)
const STAGES = [
  { from: 1, time: 10, start: 'zero', snap: true, lock: false, move: false, targets: [50], desc: '' },
  { from: 11, time: 7, start: 'tilt', snap: false, lock: false, move: false, targets: [50], desc: '칼이 기울어진 채 시작 · 제한시간 7초' },
  { from: 21, time: 7, start: 'lock', snap: false, lock: true, move: false, targets: [50], desc: '각도 고정 · 위치만 조절' },
  { from: 31, time: 7, start: 'tilt', snap: false, lock: false, move: true, targets: [50], desc: '물체가 움직인다' },
  { from: 41, time: 5, start: 'tilt', snap: false, lock: false, move: true, targets: [40, 30], desc: '목표 비율이 바뀐다 · 제한시간 5초' },
];
// start = 판 시작 시 칼 각도: zero=0°로 리셋 / tilt=±TILT_MIN~TILT_MAX 무작위(직접 돌려 맞춰야 함) / lock=±LOCK_MIN~LOCK_MAX 무작위 + 돌리기 금지
const TILT_MIN = 10 * Math.PI / 180, TILT_MAX = 30 * Math.PI / 180;
// lock: 판마다 칼 각도를 LOCK_MIN~LOCK_MAX(좌우 무작위)로 정하고 돌리지 못하게 함 (슬라이더·두 손가락·Q/E 전부)
const LOCK_MIN = 15 * Math.PI / 180, LOCK_MAX = 60 * Math.PI / 180;
const PRACTICE = { from: 1, time: 0, start: 'keep', snap: true, lock: false, move: false, targets: [50], desc: '' }; // 연습 모드: 제한 없음
function stageFor(round) { let i = 0; while (i + 1 < STAGES.length && round >= STAGES[i + 1].from) i++; return i; }
const curStage = () => game.mode === 'challenge' ? STAGES[game.stage] : PRACTICE;
// 목표 T(작은 쪽 %)에 대한 오차: 어느 쪽이 작은 조각이든 상관없이 가까운 쪽 기준. goal = 그 조각이 노려야 했던 %
function targetDiff(leftPct, T) {
  const goal = Math.abs(leftPct - T) <= Math.abs(leftPct - (100 - T)) ? T : 100 - T;
  return { diff: Math.abs(leftPct - goal), goal };
}
const MISS = { name: '빗나감', color: '#ff8a80', pal: ['#ffd6d1', '#ff6d60', '#d3281d'], line: '#4f0c07', burst: null };
const game = { state: 'title', mode: 'practice', score: 0, shownScore: 0, combo: 0, time: 0, timer: 0, muted: false, stats: loadStats(), bestAtStart: 0, bestBroken: false,
  lives: LIVES_MAX, round: 0, stage: 0, target: 50, timedOut: false, lifeFx: null, run: null, over: null, sel: 0, kbd: false, shop: null, runKnife: null, blocked: false };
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
// ===== 퍼펙트 캠 (스나이퍼 엘리트 X-ray 킬캠처럼) =====
// full: 오차 ≤ CAM_FULL → 탭 순간(chop)에 미리 판정해 칼이 내려가기 전부터 연출
//   in(줌인, 시간 정지) → cut(0.18배속으로 칼이 들어감, 단면 빛남) → hit(닿음, 도장) → out(줌아웃, 정상 속도)
// short: 그 외 PERFECT → 착지 순간 짧은 줌 펄스(시간은 기존 slowmo)
const CAM_FULL = 0.05, CAM_ZOOM = 2.4, CAM_SHORT_ZOOM = 1.35;
const CAM_T = { in: 0.4, hit: 0.55, out: 0.45, short: 0.5 }, CAM_CUT_SCALE = 0.18, CAM_HIT_SCALE = 0.1;
let cam = null;
function startFullCam(F, prev, leftPct) {
  const p = kToWorld(F, 0, (prev.y0 + prev.y1) / 2);
  cam = { kind: 'full', phase: 'in', t: 0, k: 0, k0: 0, scale: 0, p, F, y0: prev.y0, y1: prev.y1, hit: false,
    split: `${leftPct.toFixed(2)} : ${(100 - leftPct).toFixed(2)}` };
  sfxCamIn(); vibrate(15);
}
// 실시간 rdt만큼 캠을 진행하고 이번 프레임 시뮬 배율을 돌려줌 (full 캠 중엔 hitstop/slowmo 대신 이 값)
function stepCam(rdt) {
  const c = cam;
  if (!c) return 1;
  c.t += rdt;
  if (c.kind === 'short') { c.k = Math.sin(Math.PI * Math.min(1, c.t / CAM_T.short)); if (c.t >= CAM_T.short) cam = null; return 1; }
  if (c.phase === 'in') { c.k = easeOutCubic(Math.min(1, c.t / CAM_T.in)); c.scale = 0; if (c.t >= CAM_T.in) { c.phase = 'cut'; c.t = 0; } }
  else if (c.phase === 'cut') { c.k = 1; c.scale = CAM_CUT_SCALE; if (c.hit) { c.phase = 'hit'; c.t = 0; } }
  else if (c.phase === 'hit') { c.k = 1; c.scale = CAM_HIT_SCALE; if (c.t >= CAM_T.hit) { c.phase = 'out'; c.t = 0; c.k0 = 1; } }
  else if (c.phase === 'out') {
    const u = Math.min(1, c.t / CAM_T.out);
    c.k = c.k0 * (1 - easeInOutQuad(u)); c.scale = lerp(CAM_HIT_SCALE, 1, u);
    if (u >= 1 && c.hit) { cam = null; return 1; }
    if (u >= 1) c.scale = 1; // 건너뛰기로 칼이 아직 안 닿았으면 정상 속도로 마저 내려감
  }
  return c.scale;
}
// 탭/키로 건너뛰기: 지금 줌에서 바로 줌아웃
function skipCam() { if (cam && cam.kind === 'full' && cam.phase !== 'out') { cam.phase = 'out'; cam.t = 0; cam.k0 = cam.k; return true; } return false; }
// 이번 프레임 시뮬레이션 시간 배율: 퍼펙트 캠 > 타격 정지 > PERFECT 슬로모션
function timeScale(rdt) {
  if (cam && cam.kind === 'full') return stepCam(rdt);
  stepCam(rdt);
  if (hitstop > 0) { hitstop -= rdt; return 0; }
  if (slowmo > 0) { slowmo -= rdt; return 0.3; }
  return 1;
}

function loadStats() {
  // foodBest: 음식 이름 → 최소 오차(%p). bestDiff: 전체 최소 오차
  const base = () => ({ v: STATS_V, cuts: 0, perfects: 0, bestCombo: 0, bestScore: 0, bestRound: 0, bestDiff: null, muted: false, foodBest: {}, coins: 0, knives: ['basic'], knife: 'basic', bestKnife: null });
  try {
    const s = JSON.parse(localStorage.getItem('banddeng_v2') || '{}');
    if (!s || typeof s !== 'object') return base();
    if (s.v !== STATS_V) { s.bestScore = 0; s.v = STATS_V; } // v3: 판당 최대 100→1000점으로 바뀌어 예전 최고 점수는 비교 불가 → 초기화
    const o = Object.assign(base(), s, { foodBest: Object.assign({}, s.foodBest) });
    o.coins = Number.isFinite(o.coins) && o.coins > 0 ? Math.floor(o.coins) : 0; // 깨진 값이면 0
    // 보유 칼: 아는 id만, 기본 식칼은 항상. 장착 칼이 보유 목록에 없으면 기본
    o.knives = ['basic', ...(Array.isArray(s.knives) ? s.knives : []).filter(id => id !== 'basic' && KNIVES.some(k => k.id === id))].filter((v, i, a) => a.indexOf(v) === i);
    if (!o.knives.includes(o.knife)) o.knife = 'basic';
    return o;
  } catch (e) { return base(); }
}
// 저장 실패(용량 초과 등)여도 메모리의 기록은 그대로 두고 다음 저장 때 다시 씀. 성공 여부를 돌려줌(구매 안내용)
function saveStats() {
  if (game.blocked) return false; // 다른 탭이 플레이 중이면 쓰지 않음 (그 탭의 저장을 덮어쓰지 않게)
  try { localStorage.setItem('banddeng_v2', JSON.stringify(game.stats)); return true; } catch (e) { return false; }
}
// ===== 한 번에 한 탭만 플레이 =====
// 탭마다 게임이 따로 돌며 같은 저장값을 통째로 덮어쓰므로, 두 탭에서 하면 한쪽의 동전·구매가 사라진다.
// Web Locks로 먼저 연 탭만 플레이(잠금을 쥐고 놓지 않음), 나머지는 '다른 탭에서 플레이 중' 화면 + [이 탭에서 하기].
// [이 탭에서 하기] = 넘겨받기: 줄을 선 뒤 BroadcastChannel로 '놓아줘'를 보냄 → 플레이 중 탭이 먼저 멈추고(저장 중단) 잠금을 놓음
//  → 이 탭이 잠금을 얻고 최신 저장값을 읽음. steal로 바로 빼앗으면 이전 탭은 거부 통지를 처리할 때까지 계속 저장할 수 있어
//  이 탭이 읽은 뒤의 구매·동전이 덮어써짐. 응답이 없으면(멈춘 탭) TAKE_WAIT 뒤에야 steal.
// 빼앗긴 탭은 다시 대기 → 앞 탭이 닫히면 자동으로 이어받음. 잠금을 얻을 때마다 저장값을 새로 읽어 다른 탭이 쓴 기록을 반영.
// Web Locks 미지원 브라우저는 제한 없이 동작하되, 다른 탭이 저장하면(storage 이벤트) 메모리 기록을 그 값으로 갱신.
const PLAY_LOCK = 'banddeng-play', TAKE_WAIT = 1500, TAB_ID = Math.random().toString(36).slice(2);
const tabLocks = () => { try { return navigator.locks && navigator.locks.request ? navigator.locks : null; } catch (e) { return null; } };
let tabWait = null;    // 줄 서 있는 대기 요청 취소용 (가져오기 전에 취소해야 내 옛 대기 요청이 다른 탭 앞에 남지 않음)
let tabRelease = null; // 쥐고 있는 잠금을 놓는 함수
let tabYield = null;   // 넘겨받으려는 다른 탭 { id, until }: 그동안 잠금을 얻어도 바로 양보
let takeTimer = null;  // 넘겨받기 응답 대기 (시간 넘으면 steal)
let tabBus;
function bus() {
  if (tabBus === undefined) {
    tabBus = null;
    try { if (typeof BroadcastChannel === 'function') { tabBus = new BroadcastChannel(PLAY_LOCK); tabBus.onmessage = e => onTabMsg(e.data); } } catch (e) { tabBus = null; }
  }
  return tabBus;
}
function onTabMsg(m) {
  if (!m || !m.take || m.take === TAB_ID) return;
  tabYield = { id: m.take, until: Date.now() + TAKE_WAIT * 2 };
  if (tabRelease) { const r = tabRelease; tabRelease = null; loseTab(); r(); } // 먼저 멈추고(저장 중단) 놓음
}
function takeTab() {
  if (tabYield && tabYield.id !== TAB_ID && tabYield.until > Date.now()) { loseTab(); return; } // 넘겨받으려는 탭이 있으면 바로 양보
  tabYield = null; if (takeTimer) { clearTimeout(takeTimer); takeTimer = null; }
  game.blocked = false; game.stats = loadStats(); game.muted = !!game.stats.muted; last = performance.now();
  return new Promise(res => { tabRelease = res; }); // 탭이 닫히거나 넘겨줄 때까지 쥐고 있음
}
function loseTab() {
  game.blocked = true; drag = sliderDrag = twist = null; tabRelease = null;
  const L = tabLocks(); if (!L) return;
  const ac = typeof AbortController === 'function' ? new AbortController() : null; tabWait = ac;
  L.request(PLAY_LOCK, ac ? { signal: ac.signal } : {}, takeTab).catch(() => { if (!(ac && ac.signal.aborted)) loseTab(); }); // 줄 서서 기다림
}
function claimTab() {
  const L = tabLocks(); if (!L) return;
  bus(); // 다른 탭의 넘겨받기 요청을 들으려면 플레이 중에도 열어 둬야 함
  L.request(PLAY_LOCK, { ifAvailable: true }, lock => { if (lock) return takeTab(); loseTab(); }).catch(loseTab);
}
function stealTab() {
  const L = tabLocks(); if (!L || !game.blocked || takeTimer) return;
  tabYield = null;
  if (tabWait) { tabWait.abort(); tabWait = null; }
  const steal = () => { // 응답 없는 탭(멈춤 등)에서만: 바로 빼앗음
    takeTimer = null; if (!game.blocked) return;
    if (tabWait) { tabWait.abort(); tabWait = null; }
    L.request(PLAY_LOCK, { steal: true }, takeTab).catch(loseTab);
  };
  const b = bus(); if (!b) return steal();
  const ac = typeof AbortController === 'function' ? new AbortController() : null; tabWait = ac;
  L.request(PLAY_LOCK, ac ? { signal: ac.signal } : {}, takeTab).catch(() => { if (!(ac && ac.signal.aborted)) loseTab(); }); // 먼저 줄을 서고
  b.postMessage({ take: TAB_ID }); // 놓아달라고 알림
  takeTimer = setTimeout(steal, TAKE_WAIT);
}
// Web Locks 미지원: 탭이 여러 개 돌 수 있으니 다른 탭이 저장한 값을 따라감 (안 그러면 이 탭의 다음 저장이 그 구매를 덮어씀)
addEventListener('storage', e => {
  if (tabLocks() || (e && e.key !== 'banddeng_v2')) return;
  game.stats = loadStats(); game.muted = !!game.stats.muted;
});
const blockedBtn = () => { const w = Math.min(240 * S, W - 60 * S); return { x: (W - w) / 2, y: H / 2 + 30 * S, w, h: 56 * S }; };

// 테스트용: ?food=식빵 (쉼표로 여러 개: ?food=식빵,사과, 이미지 음식만: ?food=img) → 그 음식만 나옴. 이름이 하나도 안 맞으면 전체.
const FOOD_POOL = (() => {
  let q = null;
  try { q = new URLSearchParams(location.search).get('food'); } catch (e) { /* location 없는 환경 */ }
  if (!q) return FOODS;
  const names = q.split(',').map(t => t.trim()).filter(Boolean);
  // ?food=img : 이미지 에셋이 적용된 음식만 (식빵 슬라이스 + IMG_FOOD). 이름과 섞어 써도 됨 (?food=img,사과)
  const hasImg = f => !!(f.sec && f.sec.img) || f.name === '식빵';
  const pool = FOODS.filter(f => names.includes(f.name) || (names.includes('img') && hasImg(f)));
  if (!pool.length) console.warn('[반띵] ?food 이름이 없음, 전체 사용:', q, '/ 가능:', FOODS.map(f => f.name).join(','));
  return pool.length ? pool : FOODS;
})();

function spawnFood(def) {
  // 후보가 1개면 "직전과 다른 것" 조건이 무한 루프가 되므로 그대로 사용
  if (!def) { if (FOOD_POOL.length === 1) def = FOOD_POOL[0]; else do def = FOOD_POOL[(Math.random() * FOOD_POOL.length) | 0]; while (def === lastDef); }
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

function startGame(mode = 'challenge') {
  game.runKnife = game.stats.knife; // 이번 게임 칼 고정 (목숨 수도 이 칼 기준, 게임 중 장착이 바뀌어도 섞이지 않게)
  Object.assign(game, { mode, score: 0, shownScore: 0, combo: 0, bestAtStart: game.stats.bestScore || 0, bestBroken: false,
    lives: livesMax(), round: 0, stage: 0, target: 50, timedOut: false, lifeFx: null, over: null,
    run: { perfects: 0, bestDiff: null, bestFood: null, coins: 0 } });
  knife.phi = 0; knife.phase = 'idle'; knife.h = 1; knife.ghosts = []; cam = null; // 내려가던 칼이 새 판에서 착지(impact)하지 않게
  drops = []; sparks = []; texts = [];
  if (food) halves.push(food);
  food = null;
  nextRound();
}

function nextRound() {
  cam = null;
  for (const h of halves) h.fade = true;
  food = spawnFood();
  aimKnife(food);
  result = null; texts = [];
  game.round++;
  const prevStage = game.stage;
  if (game.mode === 'challenge') game.stage = stageFor(game.round);
  const st = curStage();
  game.target = st.targets[(Math.random() * st.targets.length) | 0];
  game.timer = stageTime(); game.timedOut = false;
  const sgn = () => (Math.random() < 0.5 ? -1 : 1);
  if (st.start === 'zero') knife.phi = 0;
  else if (st.start === 'tilt') knife.phi = rand(TILT_MIN, TILT_MAX) * sgn();
  else if (st.start === 'lock') knife.phi = rand(LOCK_MIN, LOCK_MAX) * sgn();
  // 'keep'(연습): 직전 각도 그대로
  setupMove(food);
  if (game.mode === 'challenge' && game.stage > prevStage) {
    texts.push({ text: `${game.stage + 1}단계!`, sub: st.desc, x: W / 2, y: board.y0 + 76 * S, size: 40 * S, color: '#ffd54f', t: 0, dur: 2.2 });
    sfxNotes([523, 659, 784, 1047]);
  }
  game.state = 'drop';
}
// 결과 화면에서 탭: 목숨이 남았으면 다음 판, 다 잃었으면 게임 오버
function advance() { if (game.mode === 'challenge' && game.lives <= 0) gameOver(); else nextRound(); }
// 3단계부터: 좌우로 미끄러지는 폭 = 도마 안에 머무는 만큼, 칼 범위도 그만큼 넓힘. nextRound와 resize(음식 재생성) 둘 다 호출
function setupMove(f) {
  if (!curStage().move) return;
  let x0 = Infinity, x1 = -Infinity;
  for (const p of f.parts) for (const q of p.pts) { const w = toWorld(f, q); x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x); }
  const amp = Math.max(0, Math.min(36 * S, board.x1 - 8 * S - x1, x0 - board.x0 - 8 * S));
  f.move = { x0: f.x, a0: f.a, amp: amp * (Math.random() < 0.5 ? -1 : 1), t: 0 }; // t=0에서 시작 → 착지 위치에서 튀지 않음
  knife.dMax += amp;
}
function toTitle() {
  for (const h of halves) h.fade = true;
  food = spawnFood(); food.enterT = 1; aimKnife(food);
  result = null; texts = []; game.over = null; game.mode = 'practice';
  game.state = 'title'; game.sel = 0;
}
// ===== 칼 상점 (타이틀·게임 오버에서 진입, 판 중엔 못 바꿈) =====
// 산 적 없는 칼은 두 번 탭해야 삼(첫 탭 = '구매?' 확인). 동전 부족이면 흔들림 + 남은 양 안내
function openShop() {
  if (game.state === 'over') { const o = game.over; o.t = Math.max(o.t, 1.7); o.tickN = 12; } // 정산 카운트업은 상점에 있는 동안 멈추므로 완료 처리 (돌아왔을 때 보유가 음수로 안 보이게)
  game.shop = { from: game.state, sel: Math.max(0, KNIVES.findIndex(k => k.id === game.stats.knife)), confirm: -1, msg: null, shake: null, t: 0 }; game.state = 'shop'; }
function closeShop() { game.state = game.shop.from; game.sel = 0; game.shop = null; }
function shopAct(i) {
  const sh = game.shop, st = game.stats;
  if (i >= KNIVES.length) { closeShop(); return; }
  const k = KNIVES[i]; sh.sel = i;
  if (st.knives.includes(k.id)) {
    if (st.knife !== k.id) { st.knife = k.id; saveStats(); sfxNotes([660, 880]); sh.msg = { text: `${k.name} 장착!`, t: 0 }; }
    sh.confirm = -1; return;
  }
  if (st.coins < k.price) { sh.confirm = -1; sh.shake = { i, t: 0 }; sh.msg = { text: `동전 ${(k.price - st.coins).toLocaleString('en-US')}개 더 필요해`, t: 0, bad: true }; sfxNotes([300, 240]); vibrate(30); return; }
  if (sh.confirm !== i) { sh.confirm = i; sh.msg = null; sfxTick(); return; }
  st.coins -= k.price; st.knives.push(k.id); st.knife = k.id;
  const saved = saveStats(); // 실패해도 이번 세션엔 유지(메모리), 다음 저장 때 다시 씀
  sh.confirm = -1; sh.msg = saved ? { text: `${k.name} 구매 · 장착!`, t: 0 } : { text: '구매됨 · 저장 실패 (새로고침하면 사라질 수 있어)', t: 0, bad: true }; sh.buyFx = { i, t: 0 };
  sfxNotes([784, 988, 1319, 1568]); vibrate([20, 30, 40]);
}
function gameOver() {
  const st = game.stats, r = game.run;
  st.bestRound = Math.max(st.bestRound || 0, game.round);
  const bonus = Math.round(game.score * COIN.scoreRate * coinMul()); // 점수 정산 (황금칼 배수 포함)
  st.coins += bonus;
  saveStats();
  game.over = { t: 0, score: game.score, round: game.round, perfects: r.perfects, bestDiff: r.bestDiff, bestFood: r.bestFood,
    newBest: game.score > game.bestAtStart && game.score > 0, coins: { cut: r.coins, bonus, total: r.coins + bonus, bank: st.coins }, tickN: 0 };
  game.state = 'over'; game.sel = 0;
  sfxNotes(game.over.newBest ? [784, 988, 1319, 1568, 2093] : [392, 330, 262]);
}

function chop() {
  if (game.state !== 'aim') return;
  game.state = 'chop';
  drag = sliderDrag = twist = null; // 키로 자르는 동안 슬라이더/비틀기가 각도를 계속 바꾸지 않게
  knife.phase = 'windup'; knife.t = 0; knife.cut = knifeFrame();
  // 칼 위치는 지금 확정 → 결과를 미리 계산해 완벽하면 칼이 내려가기 전부터 퍼펙트 캠 (cutBody는 원본을 안 바꿈)
  const prev = cutBody(food, knife.cut);
  if (prev && prev.aL > 0 && prev.aR > 0) {
    const lp = prev.aL / (prev.aL + prev.aR) * 100;
    if (targetDiff(lp, game.target).diff <= CAM_FULL) startFullCam(knife.cut, prev, lp);
  }
}

function moveKnife(dd) {
  knife.d = clamp(knife.d + dd, -knife.dMax, knife.dMax);
}
function rotateKnife(phi) {
  if (curStage().lock) return; // 각도 고정 단계
  knife.phi = clamp(phi, -PHI_MAX, PHI_MAX);
}
function snapAngle() { // 0° 근처면 딱 맞춰줌 (도전 2단계부터는 없음)
  if (curStage().lock) return;
  if (curStage().snap && Math.abs(knife.phi) < 1.5 * Math.PI / 180) knife.phi = 0;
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
    const pow = targetDiff(leftPct, game.target).diff <= perfectMax() ? 1.4 : 1;
    for (const [h, s] of [[cut.L, -1], [cut.R, 1]]) {
      // 이동 거리 ≈ 0.6×속도(공중 0.29s + 지면 마찰). 넘어지는 조각은 단면 타원 절반 폭만큼 벌어지게
      const want = h.sec && h.sec.tip ? h.sec.L * 0.5 + 24 * S : h.sec && h.sec.lean ? h.sec.D * 0.35 + 50 * S : 70 * S;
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

  const { diff, goal } = targetDiff(leftPct, game.target);
  const g = gradeFor(diff);
  shakeT = 0.3; shakeMag = (g && g.perfect ? 12 : 7) * S; hitstop = 0.06;
  sfxChop(def.sound);
  vibrate(g && g.perfect ? [30, 40, 60] : 20);

  const st = game.stats;
  st.cuts++;
  const popY = board.y0 + 46 * S; // 배지는 도마 위쪽 고정 (조각 라벨과 덜 겹치게)
  const hold = Infinity; // 결과는 탭할 때까지 유지
  const split = `${leftPct.toFixed(2)} : ${(100 - leftPct).toFixed(2)}`;
  const near = nearMiss(diff), banners = [];
  let errTxt = !near ? `오차 ${diff.toFixed(2)}%p`
    : g ? `${near.grade.name.replace('!', '')}까지 ${near.gap.toFixed(2)}%p!` : `${near.gap.toFixed(2)}%p 차이로 빗나감`;
  const timedOut = game.timedOut; game.timedOut = false;
  if (timedOut) errTxt = `시간 초과! · 오차 ${diff.toFixed(2)}%p`;
  // 목숨 (도전 모드만)
  let lifeD = 0;
  if (game.mode === 'challenge') {
    if (timedOut || diff > LIFE_LOSS_DIFF) lifeD = -1;
    else if (g && g.perfect && game.lives < livesMax()) lifeD = 1;
    game.lives += lifeD;
    if (lifeD) game.lifeFx = { t: 0, d: lifeD, i: lifeD < 0 ? game.lives : game.lives - 1 };
    if (lifeD < 0) { vibrate([60, 40, 60]); shakeMag *= 1.4; }
    const r = game.run;
    if (g && g.perfect) r.perfects++;
    if (cut && cut.aL > 0 && cut.aR > 0 && (r.bestDiff == null || diff < r.bestDiff)) { r.bestDiff = diff; r.bestFood = def.name; }
  }
  // 음식별 최고 정확도: 실제로 두 조각이 난 판만. 처음 자른 음식은 기록만 남기고 배너는 안 띄움
  if (g && cut && cut.aL > 0 && cut.aR > 0) {
    const prev = st.foodBest[def.name];
    if (prev == null || diff < prev - 1e-9) {
      st.foodBest[def.name] = diff; // 반올림해 저장하면 더 나쁜 오차가 '신기록'으로 잡힐 수 있음 → 원값 그대로 비교·저장
      if (prev != null) banners.push({ icon: '🏆', text: `${def.name} 최고 기록 ${diff.toFixed(2)}%p`, sub: `이전 ${prev.toFixed(2)}%p` });
    }
    if (st.bestDiff == null || diff < st.bestDiff) st.bestDiff = diff;
  }
  const feverBefore = inFever(), comboBefore = game.combo;
  if (g) {
    game.combo = diff <= 1 ? game.combo + 1 : 0;
    const base = cutScore(diff), mult = comboMult(game.combo) * scoreMul(), pts = Math.round(base * mult);
    game.score += pts;
    // 최고 점수는 도전 모드만 (연습은 끝이 없어 비교 의미 없음)
    if (game.mode === 'challenge' && game.score > (st.bestScore || 0)) { st.bestScore = game.score; st.bestKnife = knifeDef().id; } // 어떤 칼로 세운 기록인지
    // 이번 게임에서 처음으로 이전 최고 점수를 넘은 순간 1번만 (처음 하는 사람은 제외)
    if (game.mode === 'challenge' && !game.bestBroken && game.bestAtStart > 0 && game.score > game.bestAtStart) {
      game.bestBroken = true;
      banners.push({ icon: '👑', text: '최고 점수 갱신!', sub: `${game.score.toLocaleString('en-US')}점` });
    }
    const multTxt = Math.abs(mult - 1) > 1e-9 ? ` ×${+mult.toFixed(2)}` : '';
    texts.push({ text: g.name, sub: errTxt, subColor: near ? '#ffe082' : '#fff', sub2: `+${base.toLocaleString('en-US')}${multTxt}`, x: W / 2, y: popY, size: 48 * S, color: g.color, grade: g, t: 0, dur: hold });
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
    texts.push({ text: MISS.name, sub: errTxt, subColor: near ? '#ffe082' : '#fff', x: W / 2, y: popY, size: 44 * S, color: MISS.color, grade: MISS, t: 0, dur: hold });
  }
  st.bestCombo = Math.max(st.bestCombo, game.combo);
  // 동전 (도전 모드만) + 피버 시작/끝
  const fever = inFever(), badge = texts[texts.length - 1];
  if (game.mode === 'challenge' && g) {
    const flawless = !!(cut && cut.aL > 0 && cut.aR > 0 && diff <= CAM_FULL);
    const coins = Math.round(cutCoins(GRADES.indexOf(g), diff, flawless, timedOut ? 0 : game.timer, fever) * coinMul());
    if (coins > 0) { st.coins += coins; game.run.coins += coins; badge.coins = coins; badge.coinFever = fever; }
  }
  if (!feverBefore && fever) {
    banners.push({ icon: '🔥', text: '피버!', sub: game.mode === 'challenge' ? `콤보가 끊길 때까지 동전 ×${COIN.fever}` : '콤보가 끊길 때까지', sfx: [523, 784, 1047, 1319, 1568] });
    game.feverFx = { t: 0, on: true };
  } else if (feverBefore && !fever) {
    banners.push({ icon: '💨', text: '피버 끝', sub: `콤보 ${comboBefore}에서 끊김`, sfx: [523, 392, 262], cool: true });
    game.feverFx = { t: 0, on: false };
  }
  if (cam && cam.kind === 'full') {
    cam.hit = true; hitstop = 0; slowmo = 0; // 시간은 캠이 조절
    st.flawless = (st.flawless || 0) + 1;
    sfxCamHit(); vibrate([40, 30, 140]);
  } else if (g && g.perfect) {
    cam = { kind: 'short', t: 0, k: 0, p: kToWorld(F, 0, cut ? (cut.y0 + cut.y1) / 2 : 0) };
  }
  saveStats();
  result = { leftPct, goal, t: 0, grade: g || MISS, banners, lifeD };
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

function update(dt, rdt, wdt = rdt) { // dt=시뮬(슬로모 반영), rdt=실시간(0.05 상한), wdt=실제 경과(상한 없음, 제한시간용)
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
  if (result) {
    result.t += dt;
    result.banners.forEach((b, i) => { if (!b.played && result.t > BANNER_T0 + i * BANNER_GAP) { b.played = true; sfxNotes(b.sfx || [880, 1175, 1568]); vibrate(b.cool ? 15 : 25); if (b.icon === '🔥') flash = { c: '255,120,40', t: 0.25, dur: 0.25 }; } });
  }
  // HUD 점수는 실제 점수를 빠르게 따라가며 올라간다
  const ds = game.score - game.shownScore;
  game.shownScore = Math.abs(ds) < 1 ? game.score : game.shownScore + ds * Math.min(1, rdt * 7);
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
    case 'aim': {
      const stg = curStage();
      if (food.move) { // 좌우로 미끄러지며 살짝 회전 (칼 기준점 knife.fx는 그대로 → 정답 위치가 움직임)
        const m = food.move; m.t += dt;
        food.x = m.x0 + m.amp * Math.sin(m.t * 1.3);
        food.a = m.a0 + 0.12 * Math.sin(m.t * 0.9);
      }
      if (stg.time > 0) {
        const before = game.timer;
        // 물리용 dt는 프레임당 0.05초 상한이라 20FPS 아래에선 시간이 늦게 감 → 실제 경과(wdt)로 깎음
        game.timer = Math.max(0, game.timer - wdt);
        if (game.timer < 3 && Math.ceil(game.timer) < Math.ceil(before)) sfxNotes([1200]); // 마지막 3초 째깍
        if (game.timer <= 0) { game.timedOut = true; drag = sliderDrag = twist = null; chop(); }
      }
      break;
    }
    case 'result':
      break;
    case 'shop': {
      const sh = game.shop; sh.t += rdt;
      if (sh.msg && (sh.msg.t += rdt) > 2) sh.msg = null;
      if (sh.shake && (sh.shake.t += rdt) > 0.4) sh.shake = null;
      if (sh.buyFx && (sh.buyFx.t += rdt) > 1) sh.buyFx = null;
      break;
    }
    case 'over': {
      const o = game.over; o.t += rdt;
      const n = Math.floor(overCoinP(o) * 12); // 동전 정산 카운트업 짤랑
      if (o.coins.total > 0 && n > o.tickN) { o.tickN = n; sfxCoin(); }
      break;
    }
  }
  if (game.lifeFx && (game.lifeFx.t += rdt) > 1.2) game.lifeFx = null;
  if (game.feverFx && (game.feverFx.t += rdt) > 1.5) game.feverFx = null;
  // 피버: 칼날에서 불씨가 피어오름 (sparks 재사용, 'lighter'로 그려져 불꽃처럼)
  if (feverShown() && game.state !== 'result' && rdt > 0) {
    const F = knife.phase !== 'idle' && knife.cut ? knife.cut : knifeFrame();
    game.ember = (game.ember || 0) + rdt * 45; // 초당 45개
    for (; game.ember >= 1; game.ember--) {
      const p = kToWorld(F, rand(-2, 2) * S, rand(-0.9, 0.9) * knife.half);
      sparks.push({ x: p.x, y: p.y, vx: rand(-30, 30) * S, vy: rand(-140, -60) * S, life: rand(0.5, 0.9), size: rand(1.5, 3.5) * S, c: ['#ff7043', '#ffb300', '#ffd54f'][(Math.random() * 3) | 0] });
    }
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
function pill(x, y, w, h, alpha = 0.55) {
  rr(x, y, w, h, h / 2); ctx.fillStyle = `rgba(32,16,6,${alpha})`; ctx.fill();
  ctx.strokeStyle = 'rgba(255,230,200,0.14)'; ctx.lineWidth = 1.2 * S; ctx.stroke();
}
function funText(str, x, y, size, color, align = 'center', stroke = 'rgba(40,20,8,0.9)', sw = 0.18) {
  ctx.font = `${size}px ${FONT_FUN}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * sw; ctx.strokeStyle = stroke; ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
  return ctx.measureText(str).width;
}
// 동전 아이콘(직접 그림: 🪙 이모지는 기기마다 회색이거나 없음) + 옆에 글자. align은 아이콘+글자 묶음 기준
function coinIcon(x, y, r) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, '#fff3a0'); g.addColorStop(0.55, '#ffc928'); g.addColorStop(1, '#e08a00');
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.16); ctx.strokeStyle = '#8a4b00'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, TAU); ctx.lineWidth = Math.max(1, r * 0.1); ctx.strokeStyle = 'rgba(160,90,0,0.7)'; ctx.stroke();
}
function coinText(str, x, y, size, color, align = 'center', stroke, sw) {
  ctx.font = `${size}px ${FONT_FUN}`; const tw = ctx.measureText(str).width, r = size * 0.42, gap = size * 0.25, w = r * 2 + gap + tw;
  const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  coinIcon(x0 + r, y, r);
  funText(str, x0 + r * 2 + gap, y, size, color, 'left', stroke, sw);
  return w;
}
function text(str, x, y, size, color, align = 'center', weight = 900) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.16; ctx.strokeStyle = 'rgba(40,30,25,0.85)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawCounter() {
  if (texReady('table')) { // 테이블 + 소품(냅킨·잼·버터). 화면 비율이 달라도 꽉 차게 cover, 위쪽 기준(소품이 위에 있음)
    const img = TEX.table, sc = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
    ctx.drawImage(img, (W - dw) / 2, 0, dw, dh);
    return;
  }
  ctx.fillStyle = '#4f6470'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 2 * S;
  const t = 64 * S;
  ctx.beginPath();
  for (let y = 0; y < H; y += t) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  for (let x = 0; x < W; x += t) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  ctx.stroke();
}

function drawBoard() {
  const { x0, y0, x1, y1 } = board, r = 26 * S, T = 12 * S; // T = 도마 두께(아래로 보이는 옆면)
  ctx.save(); // 테이블에 드리운 그림자
  ctx.shadowColor = 'rgba(20,8,0,0.55)'; ctx.shadowBlur = 26 * S; ctx.shadowOffsetY = 14 * S;
  ctx.fillStyle = '#5a3013'; rr(x0, y0 + T, x1 - x0, y1 - y0, r); ctx.fill();
  ctx.restore();
  const side = ctx.createLinearGradient(0, y1 - r, 0, y1 + T); // 옆면: 아래로 갈수록 어둡게
  side.addColorStop(0, '#b36d33'); side.addColorStop(1, '#6e3a15');
  ctx.fillStyle = side; rr(x0, y0 + T, x1 - x0, y1 - y0, r); ctx.fill();
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#e2b07a'); g.addColorStop(1, '#cf9a60');
  const wood = texPattern(ctx, 'board', 300 * S); // 반복 나무결 (assets/board/game/wood.jpg, 좌우 이음새 보정본)
  ctx.fillStyle = wood || g; rr(x0, y0, x1 - x0, y1 - y0, r); ctx.fill();
  ctx.save(); rr(x0, y0, x1 - x0, y1 - y0, r); ctx.clip();
  if (wood) { // 텍스처는 조명이 평평 → 왼쪽 위 밝고 오른쪽 아래 살짝 어둡게
    const sh = ctx.createLinearGradient(x0, y0, x1, y1);
    sh.addColorStop(0, 'rgba(255,240,215,0.10)'); sh.addColorStop(1, 'rgba(90,45,10,0.12)');
    ctx.fillStyle = sh; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  } else {
    ctx.strokeStyle = 'rgba(120,70,30,0.13)'; ctx.lineWidth = 1.5 * S;
    for (let i = 0; i < 26; i++) {
      const y = y0 + (i + 0.5) * (y1 - y0) / 26;
      ctx.beginPath(); ctx.moveTo(x0, y);
      for (let x = x0; x <= x1 + 20; x += 20) ctx.lineTo(x, y + Math.sin(x * 0.015 + i * 1.7) * 3 * S);
      ctx.stroke();
    }
  }
  for (const s of stains) { // 즙 얼룩 (도마 안에서만)
    ctx.globalAlpha = Math.min(0.55, s.life); ctx.fillStyle = s.c;
    ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx, s.ry, s.rot || 0, 0, TAU); ctx.fill();
  }
  for (const b of bits) { ctx.globalAlpha = Math.min(1, b.life * 2); drawBit(b, b.x, b.y, b.r); }
  ctx.globalAlpha = 1;
  ctx.restore();
  // 윗면 가장자리: 둥글게 깎인 모서리 하이라이트 + 바깥 테두리
  ctx.strokeStyle = 'rgba(255,236,205,0.45)'; ctx.lineWidth = 3 * S; rr(x0 + 3 * S, y0 + 3 * S, x1 - x0 - 6 * S, y1 - y0 - 6 * S, r - 3 * S); ctx.stroke();
  ctx.strokeStyle = 'rgba(110,55,15,0.55)'; ctx.lineWidth = 1.5 * S; rr(x0, y0, x1 - x0, y1 - y0, r); ctx.stroke();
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
  if (g.faces && g.faces.length) { ctx.save(); path(g.skins[0]); ctx.clip(); for (const f of g.faces) { path(f.pts); ctx.fill(); } ctx.restore(); }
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
      TOP[p.pat](ctx, p); ctx.restore();
    }
    if (p.cut && b.cutX != null && b.sec && !b.sec.lean && b.sec.band) { // 자른 직후 보이는 단면 띠 (lean 물체는 아래에서 단면을 따로 그림)
      const bw = b.k ? b.k * 0.1 : 6 * S;
      ctx.fillStyle = b.sec.flesh; ctx.fillRect(b.cutX - bw, -1e4, bw * 2, 2e4);
    }
    ctx.restore();
    if (g.lean > 0.01) { // 바깥으로 기울면 윗면이 빛(왼쪽 위)에서 살짝 돌아감
      ctx.save(); path(pts); ctx.clip();
      ctx.fillStyle = `rgba(40,20,0,${0.14 * g.lean})`; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
      ctx.restore();
    }
    if (g.sn > 0) { // 기울어 돌아가는 껍질 쪽 그늘
      ctx.save(); path(pts); ctx.clip();
      ctx.fillStyle = `rgba(0,0,0,${0.18 * g.sn})`; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
      ctx.restore();
    }
    path(pts); ctx.lineWidth = 2 * S; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
  });
  if (g.faces && g.faces.length) {
    // 많이 기울면 단면 안쪽 끝이 반대편 골(오목한 곳)을 넘을 수 있어 조각 모양으로 한 번 더 clip
    ctx.save(); b.parts.forEach((p, i) => { if (p.main) { path(g.skins[i]); ctx.clip(); } });
    for (const f of g.faces) drawLeanFace(f);
    ctx.restore();
  }
  if (g.face) {
    const sec = b.sec;
    path(g.face); ctx.fillStyle = sec.flesh; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.translate(b.cutX, 0); ctx.scale(b.side * g.sn, 1); ctx.translate(0, sec.yc); ctx.scale(sec.D / 2, sec.L / 2);
    if (sec.pat) SEC[sec.pat](ctx, b.side, sec);
    // 기울기 음영: 자른 면 쪽(위로 들린 쪽)은 밝고, 바닥 쪽은 어둡게
    // 이미지 단면은 자체 명암이 있어 약하게 (그대로 두면 색이 바래 보임)
    const imgSec = sec.pat === 'imgSec' && texReady(sec.img + 'Sec');
    const sh = ctx.createLinearGradient(-1, 0, 1, 0);
    sh.addColorStop(0, `rgba(255,255,255,${imgSec ? 0.05 : 0.18})`); sh.addColorStop(1, `rgba(60,20,0,${imgSec ? 0.16 : 0.22})`);
    ctx.fillStyle = sh; ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();
    path(g.face); ctx.lineWidth = sec.rim; ctx.strokeStyle = b.parts.find(p => p.main)?.skin || '#000'; ctx.stroke();
    path(g.face); ctx.lineWidth = 1.5 * S; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.stroke();
  }
  ctx.restore();
}

// 기울어 드러난 식빵 단면: 속살 텍스처 + 잘린 선(바닥) 쪽 그늘 + 껍질 테두리.
// 텍스처는 몸체 로컬 좌표 패턴이라 조각과 함께 움직이고, 로드 실패 시 단색(flesh/rimColor)으로 대체.
function drawLeanFace(f) {
  const sec = f.sec, k = sec.k, x0 = f.x0, x1 = f.x1; // 잘린 선(바닥) → 단면 꼭대기(껍질)
  path(f.pts); ctx.fillStyle = texPattern(ctx, sec.tex, k * 0.6) || sec.flesh; ctx.fill();
  ctx.save(); path(f.pts); ctx.clip();
  const gr = ctx.createLinearGradient(x0, 0, x1, 0);
  gr.addColorStop(0, 'rgba(90,50,10,0.32)'); gr.addColorStop(0.3, 'rgba(90,50,10,0.06)'); gr.addColorStop(1, 'rgba(255,250,235,0.12)');
  ctx.fillStyle = gr; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  ctx.restore();
  path(f.pts); ctx.lineWidth = Math.max(2 * S, k * 0.055); ctx.lineJoin = 'round';
  ctx.strokeStyle = texPattern(ctx, sec.rimTex, k * 0.6) || sec.rimColor; ctx.stroke();
  path(f.pts); ctx.lineWidth = 1.2 * S; ctx.strokeStyle = 'rgba(60,30,0,0.35)'; ctx.stroke();
}

// 위에서 본 칼: 날이 절단선을 따라 세로로 놓이고 손잡이는 아래쪽. 높이 h가 클수록 크고 그림자가 멀다.
// 칼 이미지(assets/knife/game/knife.png, 96×1488): 위에서 본 세운 칼 → 날은 등(spine)만 보이는 가는 띠.
// 날 구간(tip~bolster)은 칼 길이(knife.half, 음식 크기마다 다름)에 맞춰 세로로만 늘리고, 볼스터+손잡이는 고정 크기.
const KNIFE_IMG = { tip: 9, bolster: 930, h: 1488, cx: 48, handle: 130 }; // handle: 볼스터~손잡이 끝 길이(S 단위)
let knifeShadowCv = null;
function knifeShadow() { // 칼 실루엣만 어둡게 칠한 캐시 (그림자용)
  if (knifeShadowCv) return knifeShadowCv;
  const img = TEX.knife, c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#1e0f05'; g.fillRect(0, 0, c.width, c.height);
  return (knifeShadowCv = c);
}
// 장착한 칼 색: 원본 칼 이미지에 날/손잡이 구역별로 색을 덧칠한 캐시 (칼 id별 1장)
const knifeSkinCv = {};
function knifeSkin() {
  const kd = knifeDef(), L = kd.look;
  if (!L || (!L.blade && !L.handle)) return TEX.knife;
  if (knifeSkinCv[kd.id]) return knifeSkinCv[kd.id];
  const img = TEX.knife, c = document.createElement('canvas'), K = KNIFE_IMG;
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-atop'; // 칼 실루엣 안에만
  if (L.blade) { g.fillStyle = L.blade; g.fillRect(0, 0, c.width, K.bolster); }
  if (L.handle) { g.fillStyle = L.handle; g.fillRect(0, K.bolster + 40, c.width, c.height); } // 볼스터(쇠)는 살짝 남김
  return (knifeSkinCv[kd.id] = c);
}
function knifeImage(x, alpha, shadow) {
  const K = KNIFE_IMG, img = shadow ? knifeShadow() : knifeSkin(), iw = img.width || img.naturalWidth;
  const hs = K.handle * S / (K.h - K.bolster); // 손잡이 쪽 배율 = 가로 배율(날 폭도 이 배율 → 약 4S)
  const bw = (knifeDef().look && knifeDef().look.bw) || 1; // 날(등) 폭: 중식도 두껍게, 사시미 얇게
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, 0, K.tip, iw, K.bolster - K.tip, x - K.cx * hs * bw, -knife.half, iw * hs * bw, 2 * knife.half);
  ctx.drawImage(img, 0, K.bolster, iw, K.h - K.bolster, x - K.cx * hs, knife.half, iw * hs, (K.h - K.bolster) * hs);
  ctx.globalAlpha = 1;
}
function knifeShape(x, alpha, fill) {
  if (texReady('knife')) { try { knifeImage(x, alpha, fill === 'shadow'); return; } catch (e) { TEX.knife.failed = true; } }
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
  // 내리는 중엔 확정된 칼선(knife.cut)으로 그림 → 판정·퍼펙트 캠 미리보기와 화면이 항상 같은 선
  const F = knife.phase !== 'idle' && knife.cut ? knife.cut : knifeFrame();
  for (const g of knife.ghosts) drawKnifeAt(F, g.h, g.a);
  const wob = knife.phase === 'stuck' ? Math.sin(knife.t * 70) * 2 * S * (1 - knife.t / 0.22) : 0;
  drawKnifeAt(F, knife.h + bob, 1, wob);
  if (feverShown()) { // 피버: 칼날이 달아오름 (주황 빛, 일렁임)
    const sc = 1 + 0.16 * (knife.h + bob);
    ctx.save(); ctx.translate(F.px + wob, F.py); ctx.rotate(F.phi); ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45 + 0.2 * Math.sin(game.time * 13);
    ctx.strokeStyle = 'rgba(255,120,30,0.9)'; ctx.lineCap = 'round'; ctx.lineWidth = 5 * S * sc;
    ctx.shadowColor = 'rgba(255,80,0,1)'; ctx.shadowBlur = 16 * S;
    ctx.beginPath(); ctx.moveTo(0, -knife.half * sc); ctx.lineTo(0, knife.half * sc); ctx.stroke();
    ctx.restore();
  }

  if (aiming) { // 조준 표시: 얇은 칼날 자체가 절단선. 칼끝 위 삼각형 + 조작 중엔 칼날에 주황 빛
    const on = !!((drag && drag.moved > 0) || sliderDrag || twist);
    const yT = -knife.half, yB = knife.half;
    ctx.save();
    ctx.translate(F.px, F.py); ctx.rotate(F.phi);
    if (on) {
      const sc = 1 + 0.16 * (knife.h + 0.05), bladeHalf = texReady('knife') ? 9 * KNIFE_IMG.handle * S / (KNIFE_IMG.h - KNIFE_IMG.bolster) : 6 * S;
      ctx.strokeStyle = 'rgba(255,140,80,0.5)'; ctx.lineWidth = Math.max(2 * S, bladeHalf * 2 * sc); ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(255,80,40,0.95)'; ctx.shadowBlur = 10 * S;
      ctx.beginPath(); ctx.moveTo(0, yT); ctx.lineTo(0, yB); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = on ? '#ff7043' : '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 3 * S;
    ctx.beginPath(); ctx.moveTo(0, yT - 16 * S); ctx.lineTo(-7 * S, yT - 28 * S); ctx.lineTo(7 * S, yT - 28 * S); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

// 하단 알약(px0~px1) 안: 왼쪽 '각도', 가운데 트랙(x0~x1), 오른쪽 값. 입력 판정도 이 트랙 기준
const slider = () => { const px0 = 16 * S, px1 = W - 16 * S; return { px0, px1, x0: px0 + 64 * S, x1: px1 - 58 * S, y: H - safeBot - 38 * S }; };
function drawSlider() {
  const sl = slider(), mid = (sl.x0 + sl.x1) / 2, hw = (sl.x1 - sl.x0) / 2;
  const locked = curStage().lock && game.state !== 'title', active = !locked && !!(sliderDrag || twist);
  pill(sl.px0, sl.y - 23 * S, sl.px1 - sl.px0, 46 * S, 0.6);
  if (locked) ctx.globalAlpha = 0.45;
  funText('각도', sl.px0 + 20 * S, sl.y + 1 * S, 16 * S, '#fff3e0', 'left', 'rgba(30,15,5,0.6)', 0.1);
  funText(`${Math.round(knife.phi * 180 / Math.PI)}°`, sl.px1 - 20 * S, sl.y + 1 * S, 17 * S, '#fff', 'right', 'rgba(30,15,5,0.6)', 0.1);
  const th = 8 * S;
  rr(sl.x0, sl.y - th / 2, sl.x1 - sl.x0, th, th / 2); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  const tg = ctx.createLinearGradient(sl.x0, 0, sl.x1, 0); tg.addColorStop(0, '#5fd3ff'); tg.addColorStop(1, '#2a7de1');
  rr(sl.x0, sl.y - th / 2, sl.x1 - sl.x0, th, th / 2); ctx.fillStyle = tg; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(mid - 1 * S, sl.y - th / 2 - 5 * S, 2 * S, th + 10 * S); // 0° 표시
  const tx = mid + knife.phi / PHI_MAX * hw, kr = (active ? 15 : 13) * S;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 6 * S; ctx.shadowOffsetY = 2 * S;
  const kg = ctx.createRadialGradient(tx - kr * 0.3, sl.y - kr * 0.4, kr * 0.2, tx, sl.y, kr);
  kg.addColorStop(0, '#ffffff'); kg.addColorStop(1, active ? '#ffd0bd' : '#dfe6ec');
  ctx.fillStyle = kg; ctx.beginPath(); ctx.arc(tx, sl.y, kr, 0, TAU); ctx.fill(); ctx.restore();
  ctx.save(); ctx.translate(tx, sl.y); ctx.rotate(knife.phi); // 손잡이 안에 현재 칼 방향
  ctx.strokeStyle = active ? '#ff7043' : '#7b8c97'; ctx.lineWidth = 2.5 * S; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -6 * S); ctx.lineTo(0, 6 * S); ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
  if (locked) { // 자물쇠 + 고정 문구
    const lx = mid, ly = sl.y - 32 * S;
    ctx.font = `${16 * S}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    pill(lx - 62 * S, ly - 14 * S, 124 * S, 28 * S, 0.7);
    ctx.fillText('🔒', lx - 40 * S, ly + 1 * S);
    funText('각도 고정', lx + 10 * S, ly + 1 * S, 15 * S, '#ffd54f', 'center', 'rgba(30,15,5,0.7)', 0.12);
  }
}

const soundBtn = () => ({ x: W - 34 * S, y: safeTop + 34 * S, r: 20 * S });
function drawSoundBtn() {
  const b = soundBtn();
  ctx.fillStyle = 'rgba(32,16,6,0.6)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(255,230,200,0.14)'; ctx.lineWidth = 1.2 * S; ctx.stroke();
  ctx.save(); ctx.translate(b.x, b.y); ctx.scale(S, S);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(-9, -4); ctx.lineTo(-4, -4); ctx.lineTo(2, -9); ctx.lineTo(2, 9); ctx.lineTo(-4, 4); ctx.lineTo(-9, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  if (game.muted) { ctx.beginPath(); ctx.moveTo(6, -5); ctx.lineTo(12, 5); ctx.moveTo(12, -5); ctx.lineTo(6, 5); ctx.stroke(); }
  else { ctx.beginPath(); ctx.arc(3, 0, 6, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(3, 0, 10, -0.8, 0.8); ctx.stroke(); }
  ctx.restore();
}

function drawHUD() {
  const st = game.stats, y = safeTop + 30 * S, x = 14 * S;
  // 점수 | 👑 최고 점수
  const shown = String(Math.round(game.shownScore)), counting = game.shownScore !== game.score;
  ctx.font = `${32 * S}px ${FONT_FUN}`; const sw = ctx.measureText(shown).width;
  const practice = game.mode === 'practice';
  const bestLabel = practice ? '연습 모드' : `최고 점수 ${Math.max(st.bestScore || 0, game.score).toLocaleString('en-US')}`;
  ctx.font = `${15 * S}px ${FONT_FUN}`; const bw = ctx.measureText(bestLabel).width;
  pill(x, y - 21 * S, sw + bw + 74 * S, 42 * S);
  funText(shown, x + 14 * S, y + 1 * S, 32 * S, counting ? '#ffe082' : '#fff', 'left');
  ctx.fillStyle = 'rgba(255,230,200,0.35)'; ctx.fillRect(x + sw + 24 * S, y - 10 * S, 1.5 * S, 20 * S);
  ctx.font = `${16 * S}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd54f'; ctx.fillText(practice ? '🔪' : '👑', x + sw + 32 * S, y + 1 * S);
  funText(bestLabel, x + sw + 54 * S, y + 1 * S, 15 * S, '#fff3e0', 'left', 'rgba(40,20,8,0.6)', 0.12);
  // 🔥 콤보
  if (game.combo >= 1) {
    const m = comboMult(game.combo), cy = y + 40 * S, fv = inFever();
    const label = fv ? `피버! 콤보 ${game.combo} ×${+m.toFixed(2)}` : m > 1 ? `콤보 ${game.combo} ×${+m.toFixed(2)}` : `콤보 ${game.combo}`;
    ctx.font = `${18 * S}px ${FONT_FUN}`; const cw = ctx.measureText(label).width, pw = cw + 56 * S;
    if (fv) { // 피버: 주황→빨강 알약이 숨쉬듯 빛남 + 시작 순간 크게 튐
      const ff = game.feverFx && game.feverFx.on ? game.feverFx.t : 9, sc = ff < 0.35 ? 1 + 0.35 * Math.sin(ff / 0.35 * Math.PI) : 1;
      ctx.save(); ctx.translate(x, cy); ctx.scale(sc, sc); ctx.translate(-x, -cy);
      const gg = ctx.createLinearGradient(x, 0, x + pw, 0); gg.addColorStop(0, '#ff6d00'); gg.addColorStop(1, '#d50000');
      ctx.shadowColor = 'rgba(255,110,0,0.9)'; ctx.shadowBlur = (10 + 6 * Math.sin(game.time * 8)) * S;
      rr(x, cy - 17 * S, pw, 34 * S, 17 * S); ctx.fillStyle = gg; ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = 2 * S; ctx.strokeStyle = '#ffe082'; ctx.stroke();
      ctx.font = `${17 * S}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('🔥', x + 12 * S, cy + 1 * S);
      funText(label, x + 38 * S, cy + 1 * S, 18 * S, '#fff8e1', 'left', 'rgba(110,20,0,0.95)', 0.2);
      ctx.restore();
    } else {
    pill(x, cy - 17 * S, pw, 34 * S);
    ctx.font = `${17 * S}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('🔥', x + 12 * S, cy + 1 * S);
    funText(label, x + 38 * S, cy + 1 * S, 18 * S, '#ffd54f', 'left');
    }
  }
  drawSoundBtn();
  drawLivesOrMenu(y + 40 * S);
  // 타이머는 콤보와 같은 줄이면 콤보 배수 글자와 겹침 → 도마 위쪽 안 (결과 배지는 결과 때만이라 안 겹침)
  if (game.mode === 'challenge' && curStage().time > 0 && ['drop', 'aim', 'chop'].includes(game.state)) drawTimer(board.y0 + 22 * S);
  const y2 = safeTop + 118 * S; // 비율 바 / 안내문 줄 (도마 위쪽 146S 전에 끝남)
  if (game.state === 'aim' && st.cuts < 3) {
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(game.time * 5);
    text('칼날과 수직으로 끌어서 위치 · 탭하면 자른다', W / 2, y2 - 8 * S, 13 * S, '#fff', 'center', 800);
    text('각도는 아래 슬라이더나 두 손가락 회전', W / 2, y2 + 10 * S, 12 * S, '#ffe082', 'center', 800);
    ctx.globalAlpha = 1;
  } else if (game.state === 'aim' || game.state === 'drop') {
    const name = food ? food.def.name : '';
    if (game.target !== 50) { // 목표 비율이 50이 아니면 크게 강조
      funText(`${name} · ${game.target} : ${100 - game.target}로 자르기`, W / 2, y2, 18 * S, '#ffd54f');
    } else funText(name, W / 2, y2, 17 * S, '#ffe0b2');
  }
  drawMeter(y2);
  drawSlider();
  if (game.state === 'result' && result.t > 1) {
    ctx.globalAlpha = Math.min(1, (result.t - 1) * 3) * (0.6 + 0.4 * Math.sin(game.time * 4));
    funText(game.mode === 'challenge' && game.lives <= 0 ? '탭해서 결과 보기' : '탭해서 다음', W / 2, board.y1 - 26 * S, 15 * S, '#fff');
    ctx.globalAlpha = 1;
  }
}

function heart(x, y, r, fill) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.8, y - r * 1.2, x, y - r * 0.45);
  ctx.bezierCurveTo(x + r * 0.8, y - r * 1.2, x + r * 1.5, y - r * 0.1, x, y + r * 0.9);
  ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 2 * S; ctx.strokeStyle = fill === '#ff4d5e' ? 'rgba(60,10,10,0.8)' : 'rgba(255,230,200,0.45)'; ctx.stroke();
}
// 오른쪽 2번째 줄: 도전 = 목숨 하트, 연습 = '메뉴' 버튼
const menuBtn = () => ({ x: W - 14 * S - 70 * S, y: safeTop + 70 * S - 17 * S, w: 70 * S, h: 34 * S });
function drawLivesOrMenu(cy) {
  if (game.mode === 'practice') {
    const b = menuBtn(); pill(b.x, b.y, b.w, b.h);
    funText(game.kbd ? '메뉴 Esc' : '메뉴', b.x + b.w / 2, b.y + b.h / 2 + 1 * S, (game.kbd ? 13 : 16) * S, '#fff');
    return;
  }
  const r = 10 * S, gap = 26 * S, LM = livesMax(), w = gap * LM + 14 * S, x0 = W - 14 * S - w;
  pill(x0, cy - 17 * S, w, 34 * S);
  const fx = game.lifeFx;
  for (let i = 0; i < LM; i++) {
    const hx = x0 + 7 * S + gap * (i + 0.5);
    let sc = 1, dx = 0;
    if (fx && fx.i === i) {
      if (fx.d < 0) { dx = Math.sin(fx.t * 40) * 4 * S * Math.max(0, 1 - fx.t * 2); sc = 1 + 0.4 * Math.max(0, 1 - fx.t * 3); }
      else sc = fx.t < 0.3 ? easeOutBack(fx.t / 0.3) * 1.3 : 1.3 - 0.3 * Math.min(1, (fx.t - 0.3) * 3);
    }
    ctx.save(); ctx.translate(hx + dx, cy + 1 * S); ctx.scale(sc, sc);
    heart(0, 0, r, i < game.lives ? '#ff4d5e' : 'rgba(40,20,10,0.55)');
    ctx.restore();
  }
}
// 가운데 2번째 줄: 남은 시간 막대 (조준 중에만 줄어듦, 3초 이하 빨강+깜빡)
function drawTimer(cy) {
  const k = clamp(game.timer / stageTime(), 0, 1), w = 120 * S, x = W / 2 - w / 2 + 8 * S, h = 12 * S;
  const low = game.timer < 3 && game.state === 'aim';
  ctx.globalAlpha = low ? 0.75 + 0.25 * Math.sin(game.time * 14) : 1;
  pill(x - 30 * S, cy - 15 * S, w + 40 * S, 30 * S);
  funText(String(Math.ceil(game.timer)), x - 14 * S, cy + 1 * S, 18 * S, low ? '#ff8a80' : '#fff'); // 남은 초
  rr(x, cy - h / 2, w, h, h / 2); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill();
  if (k > 0) { rr(x, cy - h / 2, Math.max(h, w * k), h, h / 2); ctx.fillStyle = low ? '#ff5252' : k < 0.5 ? '#ffc93c' : '#6be35f'; ctx.fill(); }
  ctx.globalAlpha = 1;
}
// 둥근 버튼 (primary = 주황 그라데이션)
function button(b, label, primary, focused) {
  if (focused) { ctx.lineWidth = 3 * S; ctx.strokeStyle = '#fff'; rr(b.x - 5 * S, b.y - 5 * S, b.w + 10 * S, b.h + 10 * S, b.h / 2 + 5 * S); ctx.stroke(); } // 키보드 선택
  const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  if (primary) { g.addColorStop(0, '#ffb74d'); g.addColorStop(1, '#f4511e'); } else { g.addColorStop(0, '#8d6e63'); g.addColorStop(1, '#5d4037'); }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; rr(b.x, b.y + 4 * S, b.w, b.h, b.h / 2); ctx.fill();
  rr(b.x, b.y, b.w, b.h, b.h / 2); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 2.5 * S; ctx.strokeStyle = primary ? '#7a2400' : '#2e1a12'; ctx.stroke();
  funText(label, b.x + b.w / 2, b.y + b.h / 2 + 1 * S, (primary ? 22 : 18) * S, '#fff', 'center', primary ? 'rgba(110,30,0,0.95)' : 'rgba(30,15,5,0.9)', 0.18);
}
// 마우스가 있는 기기(데스크톱)에서만 키보드 안내 표시
const HAS_HOVER = (() => { try { return matchMedia('(hover: hover)').matches; } catch (e) { return false; } })();
const hit = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
// 큰 버튼 1개 + 아래 작은 버튼 2개 나란히([연습 모드] [칼 상점]). 키보드 선택 순서 = 반환 순서
const btnRow = (y, big) => { const w = Math.min(260 * S, W - 60 * S), x = (W - w) / 2, hw = (w - 10 * S) / 2;
  return { [big]: { x, y, w, h: 58 * S }, practice: { x, y: y + 72 * S, w: hw, h: 46 * S }, shop: { x: x + hw + 10 * S, y: y + 72 * S, w: hw, h: 46 * S } }; };
const titleBtns = () => btnRow(H * 0.24 + 128 * S, 'challenge');
const overBtns = () => btnRow(H * 0.24 + 302 * S, 'again');
// 게임 오버 동전 정산 카운트업 진행도 (0.7초부터 1초 동안)
const overCoinP = o => easeOutCubic(clamp((o.t - 0.7) / 1, 0, 1));
function drawOver() {
  const o = game.over, k = easeOutBack(Math.min(1, o.t / 0.35)), st = game.stats;
  const cp = overCoinP(o), earned = Math.round(o.coins.total * cp), bank = Math.max(0, game.stats.coins - o.coins.total + earned); // 실제 잔액 기준 (정산 뒤 상점에서 쓴 동전 반영)
  ctx.fillStyle = `rgba(20,12,6,${0.62 * Math.min(1, o.t * 4)})`; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(W / 2, H * 0.24); ctx.scale(k, k);
  funText('게임 오버', 0, 0, 54 * S, '#ff8a65', 'center', 'rgba(70,20,5,0.95)', 0.22);
  funText(o.score.toLocaleString('en-US'), 0, 74 * S, 64 * S, '#fff', 'center', 'rgba(70,30,5,0.95)', 0.2);
  if (o.newBest) {
    const a = 0.75 + 0.25 * Math.sin(game.time * 6);
    ctx.globalAlpha = a; funText('👑 최고 기록!', 0, 122 * S, 22 * S, '#ffd54f', 'center', 'rgba(90,40,0,0.95)', 0.2); ctx.globalAlpha = 1;
  } else funText(`최고 점수 ${(st.bestScore || 0).toLocaleString('en-US')}`, 0, 122 * S, 17 * S, '#ffe0b2', 'center', 'rgba(40,20,8,0.8)', 0.16);
  const rows = [
    ['도달', `${o.round}판 · ${stageFor(o.round) + 1}단계`],
    ['PERFECT', `${o.perfects}개`],
    ['가장 정확', o.bestDiff == null ? '-' : `${o.bestFood} ${o.bestDiff.toFixed(2)}%p`],
    ['동전', `+${earned.toLocaleString('en-US')}${o.coins.bonus ? ` (점수 보너스 ${o.coins.bonus.toLocaleString('en-US')})` : ''}`, '#ffd54f'],
    ['보유', bank.toLocaleString('en-US'), '#ffd54f', true],
  ];
  const pw = Math.min(280 * S, W - 50 * S);
  pill(-pw / 2, 146 * S, pw, rows.length * 26 * S + 14 * S, 0.5);
  rows.forEach(([a, b, col, icon], i) => {
    const ry = 146 * S + 20 * S + i * 26 * S, pop = col && cp > 0 && cp < 1 ? 1 + 0.06 * Math.sin(o.t * 40) : 1;
    funText(a, -pw / 2 + 18 * S, ry, 15 * S, '#ffe0b2', 'left', 'rgba(30,15,5,0.6)', 0.1);
    if (icon) coinText(b, pw / 2 - 18 * S, ry, 16 * S * pop, col, 'right', 'rgba(30,15,5,0.6)', 0.1);
    else funText(b, pw / 2 - 18 * S, ry, 16 * S * pop, col || '#fff', 'right', 'rgba(30,15,5,0.6)', 0.1);
  });
  ctx.restore();
  if (o.t > 0.6) { const b = overBtns(); ctx.globalAlpha = Math.min(1, (o.t - 0.6) * 4); button(b.again, '다시 하기', true, game.kbd && game.sel === 0); button(b.practice, '연습 모드', false, game.kbd && game.sel === 1); button(b.shop, '칼 상점', false, game.kbd && game.sel === 2); ctx.globalAlpha = 1; }
}

// ----- 상점 화면 -----
const shopLayout = () => {
  const x = 16 * S, w = W - 32 * S, h = 96 * S, gap = 10 * S, y0 = safeTop + 86 * S;
  const cards = KNIVES.map((k, i) => ({ x, y: y0 + i * (h + gap), w, h }));
  return { cards, back: { x: W / 2 - 90 * S, y: y0 + KNIVES.length * (h + gap) + 6 * S, w: 180 * S, h: 50 * S } };
};
// 상점 카드 아이콘: 생성 이미지(옆모습)가 있으면 그걸, 없으면 코드로 그린 옆모습 (칼날 오른쪽)
function drawKnifeIcon(k, cx, cy, w, h) {
  const key = 'icon_' + k.id;
  if (texReady(key)) {
    const img = TEX[key], sc = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    ctx.drawImage(img, cx - img.naturalWidth * sc / 2, cy - img.naturalHeight * sc / 2, img.naturalWidth * sc, img.naturalHeight * sc);
    return;
  }
  const d = k.draw, L = w * 0.92, x0 = cx - L / 2, hl = L * 0.34, bx = x0 + hl;
  ctx.fillStyle = d.handle; rr(x0, cy - h * 0.07, hl, h * 0.14 + 2 * S, 5 * S); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; for (const f of [0.3, 0.55, 0.8]) { ctx.beginPath(); ctx.arc(x0 + hl * f, cy, 2 * S, 0, TAU); ctx.fill(); }
  ctx.fillStyle = d.blade; ctx.strokeStyle = 'rgba(30,40,50,0.6)'; ctx.lineWidth = 1.2 * S; ctx.beginPath();
  if (d.shape === 'cleaver') { const bh = h * 0.62; ctx.moveTo(bx, cy - bh * 0.35); ctx.lineTo(x0 + L, cy - bh * 0.35); ctx.lineTo(x0 + L, cy + bh * 0.65); ctx.lineTo(bx, cy + bh * 0.65); }
  else if (d.shape === 'long') { ctx.moveTo(bx, cy - h * 0.08); ctx.lineTo(x0 + L, cy - h * 0.06); ctx.lineTo(bx, cy + h * 0.14); }
  else { ctx.moveTo(bx, cy - h * 0.1); ctx.lineTo(x0 + L * 0.95, cy - h * 0.08); ctx.quadraticCurveTo(x0 + L * 0.9, cy + h * 0.1, bx, cy + h * 0.26); }
  ctx.closePath(); ctx.fill(); ctx.stroke();
}
function drawShop() {
  const sh = game.shop, st = game.stats, L = shopLayout();
  ctx.fillStyle = 'rgba(20,14,10,0.72)'; ctx.fillRect(0, 0, W, H);
  funText('칼 상점', W / 2, safeTop + 44 * S, 34 * S, '#ffd54f', 'center', 'rgba(70,30,5,0.95)', 0.22);
  drawCoinPill(st.coins);
  KNIVES.forEach((k, i) => {
    const c = L.cards[i], owned = st.knives.includes(k.id), on = st.knife === k.id, sel = game.kbd && sh.sel === i;
    const dx = sh.shake && sh.shake.i === i ? Math.sin(sh.shake.t * 50) * 6 * S * (1 - sh.shake.t / 0.4) : 0;
    const pop = sh.buyFx && sh.buyFx.i === i ? 1 + 0.06 * Math.sin(Math.min(1, sh.buyFx.t / 0.3) * Math.PI) : 1;
    ctx.save(); ctx.translate(c.x + c.w / 2 + dx, c.y + c.h / 2); ctx.scale(pop, pop); ctx.translate(-c.w / 2, -c.h / 2);
    rr(0, 0, c.w, c.h, 18 * S); ctx.fillStyle = on ? 'rgba(120,60,10,0.9)' : owned ? 'rgba(70,45,28,0.9)' : 'rgba(40,28,20,0.9)'; ctx.fill();
    ctx.lineWidth = (on ? 3 : 1.5) * S; ctx.strokeStyle = on ? '#ffb74d' : sel ? '#fff' : 'rgba(255,220,180,0.25)'; ctx.stroke();
    if (sel && on) { rr(-4 * S, -4 * S, c.w + 8 * S, c.h + 8 * S, 22 * S); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * S; ctx.stroke(); }
    ctx.globalAlpha = owned || st.coins >= k.price ? 1 : 0.6;
    drawKnifeIcon(k, 62 * S, c.h / 2 + 4 * S, 104 * S, 64 * S);
    ctx.globalAlpha = 1;
    const tx = 122 * S;
    // 오른쪽: 장착 중 / 장착 / 가격 / 구매?  설명은 버튼 앞까지만 (대체 글꼴로 넓어지면 글자를 줄여 맞춤)
    const bw = 78 * S, bh = 34 * S, bx = c.w - bw - 12 * S, by = c.h / 2 - bh / 2, maxW = bx - tx - 8 * S;
    const fit = (str, size) => { ctx.font = `${size}px ${FONT_FUN}`; const w = ctx.measureText(str).width; return w > maxW ? size * maxW / w : size; };
    const pros = `＋ ${k.pros}`, cons = `－ ${k.cons}`;
    funText(k.name, tx, 24 * S, fit(k.name, 19 * S), '#fff', 'left', 'rgba(30,15,5,0.8)', 0.14);
    funText(pros, tx, 50 * S, fit(pros, 12.5 * S), '#a5e6a0', 'left', 'rgba(20,10,5,0.7)', 0.12);
    if (k.cons) funText(cons, tx, 72 * S, fit(cons, 12.5 * S), '#ff9e8f', 'left', 'rgba(20,10,5,0.7)', 0.12);
    if (on) funText('장착 중', bx + bw / 2, c.h / 2, 15 * S, '#ffd54f', 'center', 'rgba(60,25,0,0.9)', 0.16);
    else {
      const confirm = sh.confirm === i, can = owned || st.coins >= k.price;
      rr(bx, by, bw, bh, bh / 2);
      ctx.fillStyle = confirm ? '#f4511e' : owned ? '#6d4c41' : can ? 'rgba(255,193,7,0.22)' : 'rgba(0,0,0,0.35)'; ctx.fill();
      ctx.lineWidth = 1.5 * S; ctx.strokeStyle = confirm ? '#ffccbc' : owned ? '#bcaaa4' : can ? '#ffca28' : 'rgba(255,255,255,0.15)'; ctx.stroke();
      if (owned) funText('장착', bx + bw / 2, c.h / 2 + 1 * S, 15 * S, '#fff');
      else if (confirm) funText('구매?', bx + bw / 2, c.h / 2 + 1 * S, 15 * S, '#fff', 'center', 'rgba(110,30,0,0.95)', 0.18);
      else coinText(k.price.toLocaleString('en-US'), bx + bw / 2, c.h / 2 + 1 * S, 14 * S, can ? '#ffd54f' : '#9e9e9e', 'center', 'rgba(30,15,5,0.8)', 0.14);
    }
    ctx.restore();
  });
  button(L.back, '뒤로', false, game.kbd && sh.sel === KNIVES.length);
  if (sh.msg) {
    const a = Math.min(1, (2 - sh.msg.t) * 3), y = L.back.y + L.back.h + 30 * S;
    ctx.globalAlpha = a; funText(sh.msg.text, W / 2, y, 17 * S, sh.msg.bad ? '#ff8a80' : '#ffe082', 'center', 'rgba(40,15,5,0.9)', 0.18); ctx.globalAlpha = 1;
  } else if (sh.confirm >= 0) funText('한 번 더 누르면 구매', W / 2, L.back.y + L.back.h + 30 * S, 15 * S, '#ffccbc', 'center', 'rgba(40,15,5,0.9)', 0.16);
  drawSoundBtn();
}
// 왼쪽 위 보유 동전 알약 (타이틀·상점)
function drawCoinPill(n) {
  const lb = (n || 0).toLocaleString('en-US'); ctx.font = `${18 * S}px ${FONT_FUN}`; const cw = ctx.measureText(lb).width + 18 * S * 1.09;
  pill(14 * S, safeTop + 14 * S, cw + 28 * S, 40 * S); coinText(lb, 28 * S, safeTop + 35 * S, 18 * S, '#ffd54f', 'left');
}

// 기록 배너(🏆 음식별 최고 정확도 / 👑 최고 점수 갱신): 도마 아래쪽, 결과 뒤에 차례로 튀어나옴
const BANNER_T0 = 0.5, BANNER_GAP = 0.25;
function drawBanners() {
  if (!result || !result.banners.length) return;
  result.banners.forEach((b, i) => {
    const t = result.t - BANNER_T0 - i * BANNER_GAP;
    if (t <= 0) return;
    const sc = t < 0.25 ? easeOutBack(t / 0.25) : 1, h = 46 * S, cy = board.y1 - 82 * S - i * (h + 8 * S);
    ctx.font = `${17 * S}px ${FONT_FUN}`; const tw = ctx.measureText(b.text).width;
    ctx.font = `${12 * S}px ${FONT_FUN}`; const w = Math.max(tw, ctx.measureText(b.sub).width) + 74 * S;
    ctx.save(); ctx.translate(W / 2, cy); ctx.scale(sc, sc); ctx.globalAlpha = Math.min(1, t * 6);
    const gg = ctx.createLinearGradient(0, -h / 2, 0, h / 2); gg.addColorStop(0, '#ffe27a'); gg.addColorStop(1, '#f59e0b');
    rr(-w / 2, -h / 2, w, h, h / 2); ctx.fillStyle = gg; ctx.fill();
    ctx.lineWidth = 2.5 * S; ctx.strokeStyle = '#7a3d00'; ctx.stroke();
    ctx.font = `${22 * S}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.icon, -w / 2 + 28 * S, 1 * S);
    funText(b.text, 14 * S, -7 * S, 17 * S, '#fff', 'center', 'rgba(110,50,0,0.95)', 0.2);
    funText(b.sub, 14 * S, 12 * S, 12 * S, '#fff8e1', 'center', 'rgba(110,50,0,0.8)', 0.18);
    ctx.restore();
  });
}

// 결과 배지: 회전하는 후광(GOOD 이상) + 반짝이 + 그라데이션 글자 + 두꺼운 외곽선 + 비율/점수
function drawBadge(t) {
  const g = t.grade, sc = t.t < 0.22 ? easeOutBack(t.t / 0.22) : 1, size = t.size * 1.12;
  ctx.save(); ctx.translate(t.x, t.y - Math.min(t.t, 0.4) * 20 * S);
  if (g.burst) {
    const R = size * 3.1, rot = game.time * 0.35;
    ctx.save(); ctx.globalAlpha = Math.min(1, t.t * 4) * 0.85; ctx.rotate(rot);
    const rg = ctx.createRadialGradient(0, 0, size * 0.2, 0, 0, R);
    rg.addColorStop(0, `rgba(${g.burst},0.85)`); rg.addColorStop(0.45, `rgba(${g.burst},0.35)`); rg.addColorStop(1, `rgba(${g.burst},0)`);
    ctx.fillStyle = rg;
    for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a - 0.09, a + 0.09); ctx.closePath(); ctx.fill(); }
    ctx.beginPath(); ctx.arc(0, 0, size * 1.25, 0, TAU); ctx.fill();
    ctx.restore();
    for (const [sx, sy, ss, ph] of [[-2.25, -0.25, 0.32, 0], [2.3, 0.05, 0.28, 1.7], [-1.85, 0.45, 0.18, 3.1], [1.95, -0.6, 0.2, 4.4]]) { // 반짝이 ✦
      const tw = 0.55 + 0.45 * Math.sin(game.time * 6 + ph), r = size * ss * tw;
      ctx.save(); ctx.translate(sx * size, sy * size); ctx.fillStyle = 'rgba(255,250,220,0.95)';
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r); ctx.fill();
      ctx.restore();
    }
  }
  ctx.save(); ctx.scale(sc, sc);
  ctx.font = `${size}px ${FONT_FUN}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.3; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.strokeText(g.name, 0, size * 0.07); // 아래 그림자
  ctx.lineWidth = size * 0.24; ctx.strokeStyle = g.line; ctx.strokeText(g.name, 0, 0);
  const fg = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
  fg.addColorStop(0, g.pal[0]); fg.addColorStop(0.48, g.pal[1]); fg.addColorStop(1, g.pal[2]);
  ctx.fillStyle = fg; ctx.fillText(g.name, 0, 0);
  ctx.save(); ctx.beginPath(); ctx.rect(-size * 4, -size, size * 8, size * 0.62); ctx.clip(); // 윗부분 광택
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillText(g.name, 0, 0); ctx.restore();
  ctx.restore();
  if (t.sub) funText(t.sub, 0, size * 0.92, size * 0.5, t.subColor || '#fff', 'center', 'rgba(60,30,10,0.95)', 0.2);
  if (t.sub2) {
    const s2 = size * 0.48, y2 = size * 1.58;
    ctx.font = `${s2}px ${FONT_FUN}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = s2 * 0.24; ctx.strokeStyle = 'rgba(70,35,0,0.95)'; ctx.strokeText(t.sub2, 0, y2);
    const yg = ctx.createLinearGradient(0, y2 - s2 / 2, 0, y2 + s2 / 2); yg.addColorStop(0, '#fff6a8'); yg.addColorStop(1, '#ffb300');
    ctx.fillStyle = yg; ctx.fillText(t.sub2, 0, y2);
  }
  if (t.coins && t.t > 0.25) { // 🪙 +동전 (피버면 주황 + ×2 표시), 살짝 늦게 튀어나옴
    const k = Math.min(1, (t.t - 0.25) / 0.2), y3 = size * 2.12;
    ctx.save(); ctx.translate(0, y3); ctx.scale(easeOutBack(k), easeOutBack(k));
    coinText(`+${t.coins.toLocaleString('en-US')}${t.coinFever ? ` 피버 ×${COIN.fever}` : ''}`, 0, 0, size * 0.42, t.coinFever ? '#ffab40' : '#ffe082', 'center', 'rgba(70,35,0,0.95)', 0.22);
    ctx.restore();
  }
  ctx.restore();
}

// 조각이 갈라지는 순간 바깥쪽 위에서 튀는 노란 효과선 3개 (k: 0→1 진행도)
function drawPop(b, k) {
  const n = { x: Math.cos(b.a) * b.side, y: Math.sin(b.a) * b.side }; // 조각이 벌어지는 방향(칼 법선)
  let top = Infinity; for (const p of b.parts) if (p.main) for (const q of p.pts) top = Math.min(top, q.y);
  const base = toWorld(b, { x: b.cutX + b.side * b.uwLabel * 0.85, y: top * 0.75 });
  const len = 16 * S * (0.6 + 0.4 * easeOutCubic(k)), off = 10 * S + 14 * S * easeOutCubic(k);
  ctx.save(); ctx.globalAlpha = (1 - k) * Math.min(1, k * 8); ctx.strokeStyle = '#ffe27a'; ctx.lineCap = 'round'; ctx.lineWidth = 4 * S;
  for (const ang of [-0.75, -0.2, 0.35]) { // 바깥 + 위쪽으로 부채꼴
    const vx = n.x * Math.cos(ang) - n.y * Math.sin(ang), vy = n.x * Math.sin(ang) + n.y * Math.cos(ang) - 0.55; // 법선을 ang만큼 돌리고 위로 기울임
    const L = Math.hypot(vx, vy) || 1, ux = vx / L, uy = vy / L;
    ctx.beginPath(); ctx.moveTo(base.x + ux * off, base.y + uy * off); ctx.lineTo(base.x + ux * (off + len), base.y + uy * (off + len)); ctx.stroke();
  }
  ctx.restore();
}

function drawMeter(y) {
  if (!result) return;
  const W2 = Math.min(W - 28 * S, 360 * S), x = (W - W2) / 2, h = 40 * S, pad = 76 * S;
  const shown = lerp(50, result.leftPct, easeOutCubic(Math.min(1, result.t / 0.4)));
  ctx.globalAlpha = Math.min(1, result.t * 5);
  pill(x, y - h / 2, W2, h, 0.6);
  const bx = x + pad, bw = W2 - pad * 2, bh = 16 * S;
  rr(bx, y - bh / 2, bw, bh, bh / 2); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
  ctx.save(); rr(bx, y - bh / 2, bw, bh, bh / 2); ctx.clip();
  const gl = ctx.createLinearGradient(0, y - bh / 2, 0, y + bh / 2); gl.addColorStop(0, '#ffb3c1'); gl.addColorStop(1, '#ff5c7a');
  const gr = ctx.createLinearGradient(0, y - bh / 2, 0, y + bh / 2); gr.addColorStop(0, '#9be7ff'); gr.addColorStop(1, '#1fa8f0');
  ctx.fillStyle = gl; ctx.fillRect(bx, y - bh / 2, bw * shown / 100, bh);
  ctx.fillStyle = gr; ctx.fillRect(bx + bw * shown / 100, y - bh / 2, bw * (1 - shown / 100), bh);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx, y - bh / 2 + 2 * S, bw, 3 * S); // 광택
  ctx.restore();
  const gx = bx + bw * (result.goal != null ? result.goal : 50) / 100; // 목표 기준선 (기본 50%)
  ctx.fillStyle = '#fff'; rr(gx - 2 * S, y - bh / 2 - 6 * S, 4 * S, bh + 12 * S, 2 * S); ctx.fill();
  funText(`${shown.toFixed(2)}%`, x + pad / 2 + 2 * S, y + 1 * S, 16 * S, '#ff8fa3', 'center', 'rgba(30,10,10,0.8)', 0.14);
  funText(`${(100 - shown).toFixed(2)}%`, x + W2 - pad / 2 - 2 * S, y + 1 * S, 16 * S, '#79d8ff', 'center', 'rgba(5,20,35,0.8)', 0.14);
  ctx.globalAlpha = 1;
}

// 카메라: 초점 p를 화면 중앙 쪽으로 끌어오며 확대. 배경이 화면을 못 덮는 쪽으로는 이동을 막음
function applyCam() {
  if (!cam || cam.k <= 0) return;
  const Z = cam.kind === 'full' ? CAM_ZOOM : CAM_SHORT_ZOOM, z = 1 + (Z - 1) * cam.k, k = cam.k;
  const sx = lerp(cam.p.x, W / 2, k), sy = lerp(cam.p.y, H * 0.46, k);
  const tx = clamp(sx - cam.p.x * z, W - W * z, 0), ty = clamp(sy - cam.p.y * z, H - H * z, 0);
  ctx.translate(tx, ty); ctx.scale(z, z);
}
// X-ray: 잘리는 선(현)이 칼이 들어갈수록 빛나고, 닿는 순간 번쩍
function drawCamXray() {
  const c = cam;
  if (!c || c.kind !== 'full' || c.phase === 'in') return;
  const r = c.hit ? 1 : knife.phase === 'drop' ? 0.35 + 0.65 * clamp(1 - knife.h / (knife.h0 || 1), 0, 1) : 0.35;
  const fade = c.phase === 'out' ? 1 - Math.min(1, c.t / CAM_T.out) : 1;
  const burst = c.phase === 'hit' ? Math.max(0, 1 - c.t / 0.25) : 0;
  const a = kToWorld(c.F, 0, c.y0), b = kToWorld(c.F, 0, c.y1);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const [w, al] of [[28, 0.16], [12, 0.35], [4, 0.9]]) {
    ctx.strokeStyle = `rgba(255,240,200,${al * (0.25 + 0.75 * r) * fade})`; ctx.lineWidth = w * S * (1 + burst * 1.5) / (1 + (CAM_ZOOM - 1) * c.k) * 1.6;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.restore();
}
// 화면 오버레이: 레터박스 + 비네트 + "50.00 : 50.00" 도장
function drawCamOverlay() {
  const c = cam;
  if (!c || c.kind !== 'full') return;
  const k = c.k;
  const vg = ctx.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.25, W / 2, H * 0.46, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${0.7 * k})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  const bh = H * 0.1 * k; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh);
  if (c.phase === 'in' || c.phase === 'cut') {
    ctx.globalAlpha = k * (0.6 + 0.4 * Math.sin(game.time * 20));
    funText('PERFECT CUT', W / 2, bh / 2 + 2 * S, 16 * S, '#ffd54f', 'center', 'rgba(0,0,0,0.9)', 0.12);
    ctx.globalAlpha = 1;
  }
  if (c.hit && (c.phase === 'hit' || c.phase === 'out')) {
    const t = c.phase === 'hit' ? c.t : CAM_T.hit + c.t, sc = t < 0.18 ? 2.2 - 1.2 * easeOutBack(t / 0.18) : 1;
    // 위치: 화면 아래쪽(줌인된 재료 아래). 위쪽은 줌아웃 때 PERFECT 배지 자리라 겹침. 줌아웃 앞부분에 빨리 사라짐
    ctx.save(); ctx.globalAlpha = c.phase === 'out' ? Math.max(0, 1 - c.t / (CAM_T.out * 0.5)) : 1;
    ctx.translate(W / 2, H * 0.76); ctx.rotate(-0.08); ctx.scale(sc, sc);
    const sz = Math.min(54 * S, W / 7.5);
    rr(-sz * 3.6, -sz * 0.75, sz * 7.2, sz * 1.5, sz * 0.3); ctx.lineWidth = 4 * S; ctx.strokeStyle = '#ffd54f'; ctx.stroke();
    funText(c.split, 0, 2 * S, sz, '#ffe27a', 'center', 'rgba(90,30,0,0.95)', 0.22);
    ctx.restore();
  }
}

// 피버: 화면 가장자리가 불타듯 주황으로 일렁임 (가운데는 비워 조준 방해 안 함)
function drawFeverEdge() {
  const a = 0.5 + 0.12 * Math.sin(game.time * 6) + 0.06 * Math.sin(game.time * 17);
  const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.hypot(W, H) * 0.52);
  rg.addColorStop(0, 'rgba(255,90,0,0)'); rg.addColorStop(0.6, `rgba(255,100,0,${a * 0.35})`); rg.addColorStop(1, `rgba(230,40,0,${a})`);
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
}
function draw() {
  drawScene();
  if (game.blocked) { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); drawBlocked(); }
}
function drawScene() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#3b2314'; ctx.fillRect(0, 0, W, H);
  ctx.save(); applyCam();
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
  drawCamXray();
  for (const b of halves) {
    if (!b.label || !b.sec) continue;
    // 라벨은 조각 안쪽(잘린 선에서 조각 쪽으로 살짝)에, 어두운 알약으로
    if (b.uwLabel == null) { let w = 0; for (const p of b.parts) if (p.main) for (const q of p.pts) w = Math.max(w, b.side * (q.x - b.cutX)); b.uwLabel = w; }
    const ctr = toWorld(b, { x: b.cutX + b.side * Math.min(b.uwLabel * 0.45, 60 * S), y: b.sec.yc });
    const a = Math.max(0, Math.min(1, b.labelT * 3, b.alpha));
    ctx.globalAlpha = a;
    ctx.font = `${17 * S}px ${FONT_FUN}`; const lw = ctx.measureText(b.label).width + 22 * S;
    pill(ctr.x - lw / 2, ctr.y - 15 * S, lw, 30 * S, 0.55);
    funText(b.label, ctr.x, ctr.y + 1 * S, 17 * S, '#fff', 'center', 'rgba(30,15,5,0.5)', 0.08);
    if (result && result.grade && result.grade.burst && b.labelT < 0.9) drawPop(b, b.labelT / 0.9);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  for (const p of sparks) {
    ctx.globalAlpha = p.life; ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.restore();
  ctx.restore(); // applyCam

  if (flash) { ctx.fillStyle = `rgba(${flash.c},${0.4 * flash.t / flash.dur})`; ctx.fillRect(0, 0, W, H); }
  drawCamOverlay(); // 번쩍임 위에 레터박스·도장 (레터박스가 물들지 않게)
  if (feverShown() && !(cam && cam.kind === 'full')) drawFeverEdge();

  if (game.state === 'title') {
    ctx.fillStyle = 'rgba(20,25,30,0.5)'; ctx.fillRect(0, 0, W, H);
    const y = H * 0.24, st = game.stats;
    funText('반띵!', W / 2, y, 80 * S, '#ffd54f', 'center', 'rgba(70,30,5,0.95)', 0.22);
    text('위에서 보고, 정확히 반으로', W / 2, y + 60 * S, 18 * S, '#ffe082', 'center', 800);
    text('끌어서 조준 · 슬라이더로 각도 · 탭하면 자른다', W / 2, y + 92 * S, 14 * S, '#fff', 'center', 700);
    const tb = titleBtns();
    button(tb.challenge, '도전 모드', true, game.kbd && game.sel === 0);
    button(tb.practice, '연습 모드', false, game.kbd && game.sel === 1);
    button(tb.shop, '칼 상점', false, game.kbd && game.sel === 2);
    const ly = tb.practice.y + tb.practice.h + 30 * S;
    text(`도전: 목숨 ${livesMax()}개 · 오차 2.5%p 넘으면 −1 · PERFECT면 +1`, W / 2, ly, 12 * S, '#ffe0b2', 'center', 700);
    const bk = st.bestScore && st.bestKnife && st.bestKnife !== 'basic' ? KNIVES.find(k => k.id === st.bestKnife) : null;
    if (st.bestScore || st.bestDiff != null) text(`최고 점수 ${(st.bestScore || 0).toLocaleString('en-US')}${bk ? `(${bk.name})` : ''}${st.bestRound ? ` · 최고 ${st.bestRound}판` : ''}${st.bestDiff != null ? ` · 최소 오차 ${st.bestDiff.toFixed(2)}%p` : ''}`, W / 2, ly + 26 * S, 13 * S, '#ffe082', 'center', 700);
    const equipped = knifeDef().id !== 'basic', kbY = H - safeBot - 92 * S;
    if (equipped) text(`장착: ${knifeDef().name} · ${knifeDef().pros} / ${knifeDef().cons}`, W / 2, ly + 70 * S, 12 * S, '#ffcc80', 'center', 700);
    // 키보드 안내는 위 안내 줄들과 겹치면 숨김 (낮은 창 + Netlify 배지 여백)
    if (HAS_HOVER && kbY > ly + (equipped ? 70 : 48) * S + 18 * S) text('키보드: ↑↓ 선택 · Enter 시작 · P 연습 · S 상점 · Esc 메뉴', W / 2, kbY, 12 * S, 'rgba(255,240,220,0.75)', 'center', 700);
    if (st.cuts) text(`지금까지 ${st.cuts}개 · PERFECT ${st.perfects} · 최고 콤보 ${st.bestCombo}`, W / 2, ly + 48 * S, 13 * S, '#e0f2f1', 'center', 700);
    drawCoinPill(st.coins); // 보유 동전 (왼쪽 위)
    drawSoundBtn();
    return;
  }
  if (game.state === 'shop') { drawShop(); return; }
  if (cam && cam.kind === 'full' && cam.phase !== 'out') return; // 캠 중엔 HUD·배지 숨김 (줌아웃부터 보임)
  drawHUD();
  for (const t of texts) {
    if (t.grade) { drawBadge(t); continue; }
    const sc = t.t < 0.18 ? easeOutBack(t.t / 0.18) : 1;
    ctx.globalAlpha = t.t > t.dur - 0.3 ? (t.dur - t.t) / 0.3 : 1;
    ctx.save(); ctx.translate(t.x, t.y - Math.min(t.t, 0.4) * 20 * S); ctx.scale(sc, sc);
    text(t.text, 0, 0, t.size, t.color);
    if (t.sub) text(t.sub, 0, t.size * 0.9, t.size * 0.55, '#fff');
    if (t.sub2) text(t.sub2, 0, t.size * 1.55, t.size * 0.36, '#ffe082', 'center', 800);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  drawBanners();
  if (game.state === 'over') drawOver();
}
function drawBlocked() {
  ctx.fillStyle = 'rgba(15,10,8,0.86)'; ctx.fillRect(0, 0, W, H);
  funText('다른 탭에서 플레이 중', W / 2, H / 2 - 40 * S, 28 * S, '#ffd54f', 'center', 'rgba(70,30,5,0.95)', 0.2);
  text('기록이 겹치지 않게 한 번에 한 탭만 플레이해', W / 2, H / 2 - 6 * S, 13 * S, '#ffe0b2', 'center', 700);
  button(blockedBtn(), '이 탭에서 하기', true, game.kbd);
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
function sfxCoin() { if (!audioOn()) return; const t = AC.currentTime + 0.01; tone(1976, t, 0.06, 'square', 0.04); tone(2637, t + 0.05, 0.08, 'square', 0.04); }
function sfxPerfect() { sfxNotes([784, 988, 1319, 1568]); }
function sfxCamIn() { if (!audioOn()) return; const t = AC.currentTime + 0.02; tone(55, t, 0.18, 'sine', 0.35); tone(55, t + 0.22, 0.18, 'sine', 0.25); } // 심장 쿵쿵
function sfxCamHit() { // 낮은 쿵 + 금속 울림
  if (!audioOn()) return; const t = AC.currentTime + 0.01;
  tone(60, t, 0.7, 'sine', 0.5); tone(90, t, 0.5, 'triangle', 0.25);
  tone(2093, t + 0.02, 1.1, 'sine', 0.07); tone(2637, t + 0.02, 0.9, 'sine', 0.05);
  noiseHit(t, 0.12, 'lowpass', 900, 0.8, 0.002, 0.35, 0.1);
}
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
  game.kbd = false; // 포인터를 쓰면 키보드 선택 표시 숨김
  if (game.blocked) { if (hit(blockedBtn(), e.clientX, e.clientY)) stealTab(); return; }
  if (skipCam()) return; // 퍼펙트 캠 중 탭 = 건너뛰기
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 미지원 */ }
  if (pointers.size === 2 && canAim()) { twist = { ang0: pairAngle(), phi0: knife.phi }; drag = sliderDrag = null; return; }
  if (pointers.size > 1) return;
  const sb = soundBtn();
  if (Math.hypot(e.clientX - sb.x, e.clientY - sb.y) < sb.r + 8 * S) {
    game.muted = game.stats.muted = !game.muted; saveStats(); return;
  }
  const px = e.clientX, py = e.clientY;
  if (game.state === 'shop') { const t = shopTarget(px, py); shopPress = t == null ? null : { id: e.pointerId, t, x: px, y: py }; return; } // 실행은 뗄 때 (끌어서 취소 가능)
  if (game.state === 'title') { const b = titleBtns(); if (hit(b.challenge, px, py)) startGame('challenge'); else if (hit(b.practice, px, py)) startGame('practice'); else if (hit(b.shop, px, py)) openShop(); return; }
  if (game.state === 'over') { if (game.over.t < 0.6) return; const b = overBtns(); if (hit(b.again, px, py)) startGame('challenge'); else if (hit(b.practice, px, py)) startGame('practice'); else if (hit(b.shop, px, py)) openShop(); return; }
  if (game.mode === 'practice' && hit(menuBtn(), px, py) && game.state !== 'chop') { toTitle(); return; }
  if (game.state === 'result') { if (result.t > 0.5) advance(); return; }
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
// 상점: 누른 곳 = 카드 i(0~) / 뒤로(KNIVES.length) / 없음(null)
const shopTarget = (x, y) => { const L = shopLayout(), i = L.cards.findIndex(c => hit(c, x, y)); return i >= 0 ? i : hit(L.back, x, y) ? KNIVES.length : null; };
let shopPress = null;
function endPointer(e) {
  if (shopPress && shopPress.id === e.pointerId) { // 같은 카드 위에서 거의 안 움직이고 뗐을 때만 구매·장착·뒤로
    const p = shopPress; shopPress = null;
    if (e.type === 'pointerup' && game.state === 'shop' && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 12 * S && shopTarget(e.clientX, e.clientY) === p.t) shopAct(p.t);
  }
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
  const deg = Math.PI / 180, wasKbd = game.kbd;
  game.kbd = true;
  if (game.blocked) { if (!e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); stealTab(); } return; }
  if (!e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') && skipCam()) { e.preventDefault(); return; }
  if (game.state === 'shop') { // 상점: ↑↓/Tab 선택(칼 4개 + 뒤로), Enter/Space 실행, Esc 뒤로
    const n = KNIVES.length + 1, sh = game.shop;
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'Tab') { e.preventDefault(); if (wasKbd) { sh.sel = (sh.sel + (e.code === 'ArrowUp' ? n - 1 : 1)) % n; sh.confirm = -1; } }
    else if (e.repeat) e.preventDefault();
    else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); audioInit(); shopAct(sh.sel); }
    else if (e.code === 'Escape' || e.code === 'KeyS') closeShop();
    return;
  }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    if (game.state === 'aim') moveKnife((e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 8 : 0.5) * S);
  } else if (e.code === 'KeyQ' || e.code === 'KeyE') {
    if (canAim()) rotateKnife(knife.phi + (e.code === 'KeyQ' ? -1 : 1) * (e.shiftKey ? 5 : 1) * deg);
  } else if ((e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'Tab') && (game.state === 'title' || game.state === 'over')) {
    // 타이틀/게임 오버: 위아래(또는 Tab)로 버튼 선택 → Enter/Space로 실행
    e.preventDefault(); if (wasKbd) game.sel = (game.sel + (e.code === 'ArrowUp' ? 2 : 1)) % 3; // 첫 키는 선택 표시만. 0=시작 1=연습 2=상점
  } else if (e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyP' || e.code === 'KeyS' || e.code === 'Escape')) {
    e.preventDefault(); // 꾹 누른 키의 자동 반복으로 시작→자르기→다음 판이 연달아 일어나지 않게 (조준 키는 반복 허용)
  } else if (e.code === 'KeyS' && (game.state === 'title' || (game.state === 'over' && game.over.t > 0.6))) {
    openShop();
  } else if (e.code === 'KeyP' && (game.state === 'title' || (game.state === 'over' && game.over.t > 0.6))) {
    audioInit(); startGame('practice'); // 연습 모드 바로가기
  } else if (e.code === 'Escape' && game.mode === 'practice' && game.state !== 'title' && game.state !== 'chop') {
    toTitle(); // 연습 모드 '메뉴' 버튼과 같음
  } else if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    audioInit();
    const pick = game.sel ? 'practice' : 'challenge';
    if ((game.state === 'title' || (game.state === 'over' && game.over.t > 0.6)) && game.sel === 2) openShop();
    else if (game.state === 'title') startGame(pick);
    else if (game.state === 'over') { if (game.over.t > 0.6) startGame(pick); }
    else if (game.state === 'result') { if (result.t > 0.5) advance(); }
    else chop();
  }
});
// 칼을 내리는 중 화면 크기가 바뀌면: 음식·칼선·캠 초점을 옛 도마 → 새 도마로 같은 비율(균일 배율)로 옮김.
// 다시 만들면 미리 본 절단과 달라지고, 그대로 두면 좁아진 화면 밖에서 잘릴 수 있음. 균일 배율이라 면적 비율(판정)은 그대로.
function remapChop(ob) {
  const s = Math.min((board.x1 - board.x0) / (ob.x1 - ob.x0), (board.y1 - board.y0) / (ob.y1 - ob.y0));
  const ocx = (ob.x0 + ob.x1) / 2, ocy = (ob.y0 + ob.y1) / 2, ncx = (board.x0 + board.x1) / 2, ncy = (board.y0 + board.y1) / 2;
  const m = (x, y) => ({ x: ncx + (x - ocx) * s, y: ncy + (y - ocy) * s });
  const w = m(food.x, food.y); food.x = w.x; food.y = w.y;
  for (const p of food.parts) { p.pts = p.pts.map(q => ({ x: q.x * s, y: q.y * s })); p.po = { x: p.po.x * s, y: p.po.y * s }; p.k *= s; }
  food.k *= s; if (food.top != null) { food.top = m(0, food.top).y; food.bottom = m(0, food.bottom).y; }
  const f = m(knife.fx, knife.fy); knife.fx = f.x; knife.fy = f.y;
  knife.d *= s; knife.dMax *= s; knife.half *= s;
  if (knife.cut) { const c = m(knife.cut.px, knife.cut.py); knife.cut = { ...knife.cut, px: c.x, py: c.y }; }
  if (cam) { cam.p = m(cam.p.x, cam.p.y); if (cam.F) cam.F = knife.cut; if (cam.y0 != null) { cam.y0 *= s; cam.y1 *= s; } }
}
addEventListener('resize', () => {
  const ob = board;
  resize();
  if (game.state === 'chop' && food && ob) remapChop(ob);
  halves = []; drops = []; stains = []; bits = [];
  // 칼을 내리는 중(chop)이면 음식·칼 위치가 이미 확정(퍼펙트 캠은 이 모양으로 미리 판정) → 다시 만들면 미리 본 결과와 실제 절단이 달라짐. 그대로 둠
  if (food && game.state !== 'chop') {
    const e = food.enterT;
    food = spawnFood(food.def); food.enterT = e;
    aimKnife(food);
    if (game.state === 'drop' || game.state === 'aim') setupMove(food); // 안 하면 화면 회전 시 그 판은 물체가 멈춤
  }
});

resize();
food = spawnFood(FOODS[0]); food.enterT = 1;
aimKnife(food);
knife.d = -knife.dMax;

let last = performance.now();
// 탭이 숨겨진 동안은 일시정지: 돌아오면 기준 시각을 다시 잡아 그 사이 시간이 제한시간에서 빠지지 않게
document.addEventListener('visibilitychange', () => { if (!document.hidden) last = performance.now(); });
function frame(now) {
  const wdt = Math.min(1, Math.max(0, (now - last) / 1000)); // 실제 경과 (탭 숨김 구간은 visibilitychange에서 빼줌)
  const rdt = Math.min(0.05, wdt);
  last = now;
  const dt = rdt * timeScale(rdt); // 퍼펙트 캠 / 타격 순간 정지 / PERFECT 슬로모션
  if (shakeT > 0) shakeT -= rdt;
  if (flash && (flash.t -= rdt) <= 0) flash = null;
  if (!game.blocked) update(dt, rdt, wdt); // 다른 탭이 플레이 중이면 일시정지 (제한시간도 안 감)
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
claimTab(); // 한 번에 한 탭만 (위 PLAY_LOCK)
