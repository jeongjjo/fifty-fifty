// game.js 절단 헤드리스 테스트: DOM/캔버스 스텁 위에서 실제 game.js 코드를 그대로 실행.
// node tests/cut.test.mjs [음식이름] [--tex]   (기본: 식빵. '테스트산형빵' = 오목한 lean 물체 고정 데이터, 게임엔 없음)   (--tex: 이미지 로드 성공 시뮬레이션, 없으면 로드 실패 경로)
import fs from 'node:fs'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
// .pathname은 공백·한글·#이 %인코딩된 채라 readFileSync가 ENOENT → fileURLToPath
const file = fileURLToPath(new URL('../game.js', import.meta.url)); const flags = process.argv.slice(2); const FOOD = flags.find(a => !a.startsWith('--')) || '식빵';
const TEXOK = flags.includes('--tex');
let calls = 0, imgDraws = 0, patFills = 0;
const bad = (m, args) => { throw new Error(`ctx.${m} invalid args: ${JSON.stringify(args)}`); };
const ctx = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a) => { if (a.some(v => !Number.isFinite(v))) bad(k, a); return { addColorStop() {} }; };
    if (k === 'createPattern') return () => ({ setTransform() {}, __pat: true });
    if (k === 'measureText') return () => ({ width: 10 });
    if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    return (...a) => {
      calls++;
      if (a.some(v => typeof v === 'number' && !Number.isFinite(v))) bad(k, a);
      if (k === 'arc' && a[2] < 0) bad(k, a);
      if (k === 'ellipse' && (a[2] < 0 || a[3] < 0)) bad(k, a);
      if (k === 'drawImage') imgDraws++;
    };
  },
  set(t, k, v) { if ((k === 'fillStyle' || k === 'strokeStyle') && v && v.__pat) patFills++; t[k] = v; return true; },
});
const el = { getContext: () => ctx, style: {}, addEventListener() {}, width: 0, height: 0, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
class FakeImage { set src(v) { this._src = v; setTimeout(() => { if (TEXOK) { this.complete = true; this.naturalWidth = 512; this.naturalHeight = 512; this.onload && this.onload(); } else { this.failed = false; this.complete = true; this.naturalWidth = 0; this.onerror && this.onerror(); } }, 0); } }
const sandbox = {
  console: { log() {}, warn() {}, error: console.error },
  document: { getElementById: () => el, addEventListener() {}, createElement: () => el },
  window: { devicePixelRatio: 2, innerWidth: 400, innerHeight: 800, addEventListener() {} },
  navigator: { vibrate() {} }, localStorage: { getItem: () => null, setItem() {} },
  getComputedStyle: () => ({ paddingTop: '0', paddingBottom: '0' }),
  requestAnimationFrame() {}, performance: { now: () => 0 }, setTimeout, Image: FakeImage,
  DOMMatrix: class { constructor(a) { this.a = a; } }, Math, JSON, Date,
};
sandbox.window.addEventListener = () => {}; sandbox.addEventListener = () => {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'game.js' });
await new Promise(r => setTimeout(r, 5));

const run = code => vm.runInContext(code, sandbox);
run(`resize && resize();`);
// 오목 + lean 단면 회귀용 고정 데이터: 예전 산형 식빵(봉우리 4개) 외곽선. 게임 음식 목록엔 없고 테스트에서만 주입.
// (봉우리만 스치는 얕은 절단에서 단면이 교차 구간별로 나뉘는지 / 단면이 아예 안 그려지는 회귀를 잡는다)
const LOAF = [[0,-0.436],[0.162,-0.485],[0.257,-0.5],[0.422,-0.486],[0.602,-0.429],[0.845,-0.493],[0.946,-0.492],[1.027,-0.473],[1.143,-0.416],[1.202,-0.362],[1.233,-0.319],[1.284,-0.192],[1.3,-0.023],[1.282,0.157],[1.231,0.295],[1.155,0.392],[1.094,0.436],[1.039,0.463],[0.96,0.484],[0.867,0.49],[0.607,0.449],[0.397,0.491],[0.275,0.496],[0.173,0.487],[0,0.448],[-0.072,0.453],[-0.242,0.496],[-0.329,0.502],[-0.43,0.494],[-0.615,0.451],[-0.859,0.491],[-0.953,0.486],[-1.033,0.465],[-1.145,0.405],[-1.198,0.355],[-1.236,0.302],[-1.288,0.17],[-1.302,0.017],[-1.285,-0.163],[-1.233,-0.302],[-1.185,-0.368],[-1.132,-0.418],[-1.015,-0.479],[-0.923,-0.496],[-0.827,-0.492],[-0.754,-0.476],[-0.649,-0.433],[-0.606,-0.428],[-0.416,-0.491],[-0.273,-0.503],[-0.179,-0.491],[-0.048,-0.441]];
run(`FOODS.push({ name: '테스트산형빵', fx: { kind: 'soft' }, size: 24, juice: '#fff0d0', sound: 'soft',
  sec: { type: 'loaf', hz: 0.95, flesh: '#fbe5ba', pat: 'crumb', lean: true, rimColor: '#c9741f' },
  parts: () => [{ pts: ${JSON.stringify(LOAF)}.map(([x, y]) => ({ x, y })), skin: '#c9741f', main: true }] });`);
const IS_LEAN = run(`!!(FOODS.find(f => f.name === '${FOOD}') || {}).sec?.lean`);
if (!run(`!!FOODS.find(f => f.name === '${FOOD}')`)) { console.error('음식 없음:', FOOD); process.exit(2); }
const results = [];
const cases = [
  // frac = 칼 법선 방향 물체 투영 범위에서의 위치 (0=한쪽 끝, 0.5=가운데, 1=반대쪽 끝)
  ['세로 중앙', 0, 0.5], ['가로 중앙', Math.PI / 2, 0.5], ['가로(−90°)', -Math.PI / 2, 0.5], ['대각 45°', Math.PI / 4, 0.5], ['대각 −30°', -Math.PI / 6, 0.62],
  ['세로 봉우리 골', 0, 0.73], ['가장자리 5%(세로)', 0, 0.95], ['가장자리 3%(가로)', Math.PI / 2, 0.03], ['대각 가장자리 4%', Math.PI / 4, 0.96],
  ['가장자리 1%(세로)', 0, 0.99], ['완전히 빗나감', 0, 1.05],
  // 'PAR' = 칼을 물체 긴 축과 평행하게 (식빵이면 봉우리만 스치고 골은 안 닿는 얕은 절단)
  ['긴 변 평행 얕게(봉우리만)', 'PAR', 0.035], ['긴 변 평행 반대쪽', 'PAR', 0.965], ['긴 변 평행 중앙', 'PAR', 0.5],
];
// lean 물체 기대 단면 수: 양쪽 조각이 생기면 최소 1개, 산형빵 얕은 평행 절단은 봉우리 4개 → 정확히 4개.
// (단면이 아예 안 그려지는 회귀를 잡기 위함 — faceOut 검사는 존재하는 단면만 보므로 0개면 통과해버림)
const EXPECT_FACES = FOOD !== '테스트산형빵' ? {} : { '긴 변 평행 얕게(봉우리만)': [4, 4], '긴 변 평행 반대쪽': [4, 4] };
const minFacesIfCut = IS_LEAN ? 1 : 0;
const phiExpr = phi => phi === 'PAR'
  ? '(() => { let a = (food.parts[0].rot || 0) + Math.PI / 2; while (a > Math.PI / 2) a -= Math.PI; while (a < -Math.PI / 2) a += Math.PI; return a; })()'
  : String(phi);
for (const [name, phi, dRel] of cases) {
  const r = run(`(() => {
    const def = FOODS.find(f => f.name === '${FOOD}');
    halves = []; drops = []; bits = []; stains = []; texts = []; result = null;
    food = spawnFood(def); aimKnife(food);
    const PHI = ${phiExpr(phi)};
    const n = [Math.cos(PHI), Math.sin(PHI)];
    let lo = Infinity, hi = -Infinity;
    for (const p of food.parts) for (const q of p.pts) { const w = toWorld(food, q), u = (w.x - knife.fx) * n[0] + (w.y - knife.fy) * n[1]; lo = Math.min(lo, u); hi = Math.max(hi, u); }
    knife.phi = PHI; knife.d = lo + ${dRel} * (hi - lo); knife.cut = knifeFrame();
    const total = food.parts.filter(p => p.main).reduce((s, p) => s + Math.abs(polyArea(p.pts)), 0);
    const k = food.k;
    game.state = 'chop';
    impact();
    const hs = halves.slice();
    let maxLean = 0, leanFrames = 0, faceOut = 0, nan = false, maxFaces = 0;
    const inPoly = (P, p) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) r = !r; } return r; };
    for (let i = 0; i < 240; i++) { // 4초
      update(1 / 60, 1 / 60); draw();
      for (const h of hs) {
        const g = geom(h);
        if (g.lean) { maxLean = Math.max(maxLean, g.lean); leanFrames++; }
        if (g.faces) { // lean 단면: 칼선을 따라 단면이 덮는 구간이 전부 조각 안이어야 함 (봉우리 사이 빈 공간을 가로지르면 실패)
          maxFaces = Math.max(maxFaces, g.faces.length);
          const skin = h.parts.find(p => p.main).pts;
          for (const f of g.faces) {
            const xs = skin.map(q => q.x), fx = f.pts.map(q => q.x), y0 = f.sec.yc - f.sec.L / 2, y1 = f.sec.yc + f.sec.L / 2;
            let gapHit = false; // 잘린 선 바로 안쪽(0.2px)을 구간 양끝 10%를 뺀 범위에서 샘플링 (끝은 얇은 쐐기라 제외)
            for (let t = 0.1; t <= 0.9; t += 0.02) if (!inPoly(skin, { x: h.cutX + h.side * 0.2, y: y0 + (y1 - y0) * t })) gapHit = true;
            if (gapHit || Math.min(...fx) < Math.min(...xs) - 1 || Math.max(...fx) > Math.max(...xs) + 1) faceOut++;
          }
        }
        if (![h.x, h.y, h.z, h.a].every(Number.isFinite)) nan = true;
      }
    }
    const inBoard = hs.every(h => h.x > board.x0 && h.x < board.x1 && h.y > board.y0 && h.y < board.y1);
    const areas = hs.map(h => h.parts.filter(p => p.main).reduce((s, p) => s + Math.abs(polyArea(p.pts)), 0));
    // 두 조각 겹침 검사: 한 조각의 꼭짓점이 다른 조각 안에 들어가는지 (월드 좌표)
    const world = h => h.parts[0].pts.map(q => toWorld(h, q));
    const inside = (P, p) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) r = !r; } return r; };
    let overlap = 0; if (hs.length === 2) { const A = world(hs[0]), B = world(hs[1]); overlap = A.filter(p => inside(B, p)).length + B.filter(p => inside(A, p)).length; }
    let gap = Infinity; if (hs.length === 2) { const A = world(hs[0]), B = world(hs[1]); for (const a of A) for (const b of B) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y)); }
    return { pieces: hs.length, total: +total.toFixed(1), sum: +areas.reduce((a, b) => a + b, 0).toFixed(1),
      split: result ? null : null, label: hs.map(h => h.label || '-').join(' / '),
      maxLeanDeg: +(Math.asin(Math.min(1, maxLean)) * 180 / Math.PI).toFixed(1), restLeanDeg: hs.map(h => +(Math.asin(Math.min(1, geom(h).lean || 0)) * 180 / Math.PI).toFixed(1)).join('/'),
      faces: maxFaces, faceOut, nan, inBoard, overlap, gapPx: hs.length === 2 ? +gap.toFixed(1) : null, k: +k.toFixed(1) };
  })()`);
  const [lo, hi] = EXPECT_FACES[name] || [r.pieces === 2 ? minFacesIfCut : 0, Infinity];
  r.facesOk = r.faces >= lo && r.faces <= hi;
  results.push({ case: name, ...r });
}
console.log(`[${TEXOK ? '이미지 로드 성공' : '이미지 로드 실패'}] ctx calls=${calls} drawImage=${imgDraws} patternFills=${patFills}`);
console.table(results);
const fails = results.filter(r => !r.facesOk || r.nan || r.faceOut || !r.inBoard || r.overlap || Math.abs(r.total - r.sum) > 0.5);
console.log(fails.length ? 'FAIL: ' + fails.map(f => f.case).join(', ') : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
