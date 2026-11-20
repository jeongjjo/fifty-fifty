#!/usr/bin/env node
// 음식 윗면 PNG(투명 배경)의 알파 윤곽 → 게임 판정 폴리곤 + 이미지 자리(rect).
// 결과를 game.js `IMG_FOOD`에 그대로 붙여 넣으면 이미지와 판정 모양이 일치한다.
//
// 사용: node tools/food_outline.mjs <top.png> [--size 2] [--tol 0.004] [--name orange]
//   --size : 긴 축 길이(게임 단위). 원형 과일은 2(지름 2). 식빵 슬라이스는 2.6을 썼음
//   --tol  : 꼭짓점 단순화 허용 오차(게임 단위). 작을수록 점이 많아짐
//   --name : 출력할 IMG_FOOD 키 (기본: 파일명에서 _top 앞부분)
// 출력: <top>.outline.json (분석용 전체 결과) + 표준출력에 IMG_FOOD 한 줄과 IoU
// 원본(고해상도) PNG에 돌릴 것. 게임용 경량본은 같은 비율로 줄인 거라 rect가 그대로 맞는다.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!file) { console.error('사용: node tools/food_outline.mjs <top.png> [--size 2] [--tol 0.004] [--name orange]'); process.exit(2); }
const SIZE = +opt('--size', 2), TOL = +opt('--tol', 0.004);
const name = opt('--name', path.basename(file).replace(/_top.*$/, '').replace(/\.png$/, ''));

// ---- PNG 디코드 (RGBA 8bit, 비인터레이스만) ----
const buf = fs.readFileSync(file);
if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') { console.error('PNG 아님:', file); process.exit(1); }
let pos = 8, ih = null; const idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos), ty = buf.toString('ascii', pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len);
  pos += 12 + len;
  if (ty === 'IHDR') ih = { w: d.readUInt32BE(0), h: d.readUInt32BE(4), depth: d[8], ct: d[9], il: d[12] };
  else if (ty === 'IDAT') idat.push(d);
  else if (ty === 'IEND') break;
}
if (!ih || ih.ct !== 6 || ih.depth !== 8 || ih.il) { console.error('RGBA 8bit 비인터레이스 PNG만 지원 (투명 배경 윗면 이미지):', JSON.stringify(ih)); process.exit(1); }
const ch = 4, raw = zlib.inflateSync(Buffer.concat(idat)), st = ih.w * ch, px = Buffer.alloc(st * ih.h);
for (let y = 0; y < ih.h; y++) {
  const ft = raw[y * (st + 1)], s = y * (st + 1) + 1, o = y * st;
  for (let x = 0; x < st; x++) {
    const a = x >= ch ? px[o + x - ch] : 0, b = y ? px[o - st + x] : 0, c = x >= ch && y ? px[o - st + x - ch] : 0;
    let v = raw[s + x];
    if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    px[o + x] = v & 255;
  }
}
const W = ih.w, H = ih.h, A = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? 0 : px[(y * W + x) * 4 + 3];
const Af = (x, y) => { // 서브픽셀 알파(쌍선형)
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  return A(x0, y0) * (1 - fx) * (1 - fy) + A(x0 + 1, y0) * fx * (1 - fy) + A(x0, y0 + 1) * (1 - fx) * fy + A(x0 + 1, y0 + 1) * fx * fy;
};

// ---- 내용 bbox ----
let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (A(x, y) >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
if (x1 < 0) { console.error('불투명 픽셀이 없음'); process.exit(1); }
const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, bw = x1 - x0 + 1, bh = y1 - y0 + 1;

// ---- 1) 경계: 1440방향 레이, 바깥→안 alpha 128 첫 교차(서브픽셀) ----
const N = 1440, R = Math.hypot(W, H) / 2, rawPts = [];
for (let i = 0; i < N; i++) {
  const t = i / N * Math.PI * 2 - Math.PI / 2, c = Math.cos(t), s = Math.sin(t);
  let r = R; while (r > 0 && Af(cx + c * r, cy + s * r) < 128) r -= 1;
  let lo = r, hi = r + 1; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (Af(cx + c * m, cy + s * m) >= 128) lo = m; else hi = m; }
  rawPts.push([cx + c * lo, cy + s * lo]);
}
// 오목한 곳이 레이 하나에 두 번 걸리는 모양(바나나 등)은 이 방식으로 못 땀 → IoU가 낮게 나오면 의심

// ---- 2) 게임 단위: 긴 축 = SIZE, 중심 = bbox 중심 ----
const S = SIZE / Math.max(bw, bh), U = rawPts.map(([x, y]) => [(x - cx) * S, (y - cy) * S]);

// ---- 3) Douglas–Peucker (닫힌 다각형: 반으로 나눠 각각) ----
function dp(P, tol) {
  if (P.length < 3) return P;
  const a = P[0], b = P[P.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
  let md = 0, mi = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = Math.abs(dy * P[i][0] - dx * P[i][1] + b[0] * a[1] - b[1] * a[0]) / L; if (d > md) { md = d; mi = i; } }
  return md > tol ? [...dp(P.slice(0, mi + 1), tol).slice(0, -1), ...dp(P.slice(mi), tol)] : [a, b];
}
const half = N / 2, simp = [...dp(U.slice(0, half + 1), TOL).slice(0, -1), ...dp([...U.slice(half), U[0]], TOL).slice(0, -1)];
const r3 = v => +v.toFixed(3), r4 = v => +v.toFixed(4);
const outline = simp.map(([x, y]) => [r3(x), r3(y)]);

// ---- 4) 검증: 폴리곤 vs 알파 마스크 IoU ----
const inPoly = (x, y) => { let c = false; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const [ax, ay] = outline[i], [bx, by] = outline[j]; if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) c = !c; } return c; };
let I = 0, Un = 0;
for (let y = y0 - 4; y <= y1 + 4; y += 2) for (let x = x0 - 4; x <= x1 + 4; x += 2) {
  const M = A(x, y) >= 128, P = inPoly((x + 0.5 - cx) * S, (y + 0.5 - cy) * S);
  if (M && P) I++; if (M || P) Un++;
}
const iou = +(I / Un).toFixed(4);

// ---- 5) 이미지 전체를 같은 좌표계에 놓을 자리 [x, y, w, h] ----
const rect = [r4(-cx * S), r4(-cy * S), r4(W * S), r4(H * S)];

const out = { source: file, imageSize: [W, H], contentBBox: { x: x0, y: y0, w: bw, h: bh }, size: SIZE, tol: TOL, points: outline.length, iou, game: { rect, outline } };
const outFile = file.replace(/\.png$/i, '') + '.outline.json';
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.error(`${name}: 점 ${outline.length}개, IoU ${iou}${iou < 0.98 ? '  ⚠ 낮음 (오목한 모양? 이미지 확인)' : ''} → ${outFile}`);
console.log(`  ${name}: { rect: ${JSON.stringify(rect)}, outline: ${JSON.stringify(outline)} },`);
