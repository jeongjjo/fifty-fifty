// 점수 체계 테스트: 연속 점수(cutScore) · 콤보 배수 · 근소 차이(nearMiss) · 저장 데이터 마이그레이션 · 기록 배너.
// node tests/score.test.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const file = fileURLToPath(new URL('../game.js', import.meta.url));
const src = fs.readFileSync(file, 'utf8');

function load(stored, extra = {}) {
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a) => { if (a.some(v => !Number.isFinite(v))) throw new Error(`ctx.${k} invalid ${JSON.stringify(a)}`); return { addColorStop() {} }; };
      if (k === 'createPattern') return () => ({ setTransform() {} });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      // 숫자 인자가 NaN/Infinity면 실패 (캔버스는 조용히 무시해서 화면만 깨짐), 음수 반지름도
      return (...a) => { if (a.some(v => typeof v === 'number' && !Number.isFinite(v)) || (k === 'arc' && a[2] < 0)) throw new Error(`ctx.${k} invalid ${JSON.stringify(a)}`); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const el = { getContext: () => ctx, style: {}, addEventListener(type, fn) { (sb.__on['cv:' + type] ||= []).push(fn); }, width: 0, height: 0, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const store = { banddeng_v2: stored };
  const sb = {
    console: { log() {}, warn() {}, error: console.error },
    document: { getElementById: () => el, addEventListener(type, fn) { (sb.__on['doc:' + type] ||= []).push(fn); }, createElement: () => el, hidden: false },
    window: { devicePixelRatio: 2, innerWidth: 400, innerHeight: 800, addEventListener() {} },
    navigator: { vibrate() {} },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    getComputedStyle: () => ({ paddingTop: '0', paddingBottom: '0' }),
    requestAnimationFrame() {}, performance: { now: () => 0 }, setTimeout, clearTimeout, Image: class { set src(v) {} },
    DOMMatrix: class {}, Math, JSON, Date, addEventListener(type, fn) { (sb.__on[type] ||= []).push(fn); }, __on: {},
  };
  Object.assign(sb.navigator, extra.navigator || {}); if (extra.store) Object.assign(store, extra.store); if (extra.storeObj) sb.localStorage = extra.storeObj;
  sb.AbortController = AbortController; if (extra.BroadcastChannel) sb.BroadcastChannel = extra.BroadcastChannel;
  vm.createContext(sb);
  vm.runInContext(src, sb, { filename: 'game.js' });
  const run = code => vm.runInContext(code, sb);
  run('resize && resize();');
  return { run, store };
}

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}${ok ? '' : ` (기대 ${JSON.stringify(want)})`}`);
};

const { run } = load(null);
// 연속 점수: 등급 칸 안에서도 오차가 작을수록 점수가 높아야 함
eq('cutScore 0/0.1/0.3/1/2.5/5/7', run('[0, 0.1, 0.3, 1, 2.5, 5, 7].map(cutScore)'), [1000, 960, 884, 640, 250, 0, 0]);
eq('cutScore 단조 감소', run('(() => { for (let d = 0; d < 5; d += 0.01) if (cutScore(d + 0.01) > cutScore(d)) return false; return true; })()'), true);
eq('comboMult 0/1/2/5/9/30', run('[0, 1, 2, 5, 9, 30].map(comboMult)'), [1, 1, 1.25, 2, 3, 3]);
// 근소 차이: 바로 위 등급 경계와의 거리
const nm = d => run(`(r => r && [r.grade.name, +r.gap.toFixed(2)])(nearMiss(${d}))`);
eq('nearMiss 0.1 (PERFECT)', nm(0.1), null);
eq('nearMiss 0.35 → PERFECT까지 0.05', nm(0.35), ['PERFECT!', 0.05]);
eq('nearMiss 0.301 → 최소 0.01', nm(0.301), ['PERFECT!', 0.01]);
eq('nearMiss 0.5 (멀다)', nm(0.5), null);
eq('nearMiss 1.15 → GREAT', nm(1.15), ['GREAT!', 0.15]);
eq('nearMiss 5.4 (빗나감) → 아쉽다', nm(5.4), ['아쉽다', 0.4]);
eq('nearMiss 8 (빗나감, 멀다)', nm(8), null);

// 저장 데이터: v3 이전 최고 점수는 체계가 달라 초기화, 나머지 기록은 유지
const old = load(JSON.stringify({ cuts: 12, perfects: 3, bestCombo: 4, bestScore: 900 }));
eq('구버전 마이그레이션', old.run('[game.stats.v, game.stats.bestScore, game.stats.cuts, game.stats.perfects, game.stats.bestCombo, JSON.stringify(game.stats.foodBest)]'), [3, 0, 12, 3, 4, '{}']);
const cur = load(JSON.stringify({ v: 3, bestScore: 4321, foodBest: { 식빵: 0.5 } }));
eq('v3 유지', cur.run('[game.stats.bestScore, game.stats.foodBest.식빵]'), [4321, 0.5]);
eq('깨진 저장값', load('null').run('[game.stats.v, game.stats.bestScore]'), [3, 0]);
eq('JSON 아님', load('{oops').run('[game.stats.v, game.stats.cuts]'), [3, 0]);

// 실제 절단 1번: 점수 = cutScore × 콤보배수, 음식 최고 기록·최고 점수 갱신 배너
const g = load(JSON.stringify({ v: 3, bestScore: 1, foodBest: { 식빵: 4.9 } }));
const r = g.run(`(() => {
  startGame();
  const def = FOODS.find(f => f.name === '식빵');
  halves = []; food = spawnFood(def); aimKnife(food);
  knife.phi = 0; knife.d = 0; knife.cut = knifeFrame(); game.state = 'chop';
  impact();
  const diff = Math.abs(result.leftPct - 50);
  for (let i = 0; i < 120; i++) { update(1 / 60, 1 / 60); draw(); }
  return { diff, score: game.score, want: Math.round(cutScore(diff) * comboMult(game.combo)), shown: game.shownScore,
    banners: result.banners.map(b => b.icon), played: result.banners.every(b => b.played),
    foodBest: game.stats.foodBest.식빵, savedBest: JSON.parse(localStorageGet()).bestScore };
})()`.replace('localStorageGet()', "localStorage.getItem('banddeng_v2')"));
eq('중앙 절단 오차 < 4.9 (배너 조건 전제)', r.diff < 4.9, true);
eq('점수 = cutScore × 배수', r.score, r.want);
eq('HUD 카운트업 완료', r.shown, r.score);
eq('배너 🏆 + 👑', r.banners, ['🏆', '👑']);
eq('배너 효과음 재생됨', r.played, true);
eq('음식 최고 기록 저장(원값)', r.foodBest, r.diff);
eq('최고 점수 저장', r.savedBest, r.score);

// 처음 하는 사람(최고 점수 0, 기록 없음)은 배너 없이 기록만
const n = load(null);
eq('첫 플레이 배너 없음', n.run(`(() => {
  startGame(); halves = []; food = spawnFood(FOODS.find(f => f.name === '식빵')); aimKnife(food);
  knife.phi = 0; knife.d = 0; knife.cut = knifeFrame(); game.state = 'chop'; impact();
  return [result.banners.length, game.stats.foodBest.식빵 != null];
})()`), [0, true]);

// ===== 도전 모드 =====
eq('stageFor 1/10/11/20/21/31/41/99', run('[1, 10, 11, 20, 21, 31, 41, 99].map(stageFor)'), [0, 0, 1, 1, 2, 3, 4, 4]);
eq('targetDiff 목표 30: 31%→1, 68%→2(70 기준)', run('[targetDiff(31, 30), targetDiff(68, 30)].map(r => [+r.diff.toFixed(2), r.goal])'), [[1, 30], [2, 70]]);
eq('targetDiff 목표 50 = 기존 |x−50|', run('targetDiff(47.5, 50).diff'), 2.5);

// 원하는 오차로 자르는 칼 위치를 찾아 한 판 진행 (목표 오차 want, timeout=시간 초과로 자르기)
const c = load(JSON.stringify({ v: 3, bestScore: 0 }));
c.run(`
  function playRound(want, timeout) {
    if (game.state === 'result') advance();
    for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1 / 60, 1 / 60);
    let bd = 0, be = 1e9;
    for (let d = -knife.dMax; d <= knife.dMax; d += 0.05) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue;
      const e = Math.abs(targetDiff(cb.aL / (cb.aL + cb.aR) * 100, game.target).diff - want); if (e < be) { be = e; bd = d; } }
    knife.d = bd; // 각도는 현재 값 그대로 (고정 단계면 고정 각도)
    if (timeout) { for (let i = 0; i < 60 * 12 && game.state === 'aim'; i++) update(1 / 60, 1 / 60); }
    else chop();
    for (let i = 0; i < 60 && game.state !== 'result'; i++) update(1 / 60, 1 / 60);
    for (let i = 0; i < 40; i++) update(1 / 60, 1 / 60);
    return [game.lives, +targetDiff(result.leftPct, game.target).diff.toFixed(1), result.lifeD];
  }
  startGame('challenge');
`);
eq('시작 목숨', c.run('[game.lives, game.round, game.stage, curStage().time]'), [3, 1, 0, 10]);
eq('오차 1.5 → 목숨 유지', c.run('playRound(1.5)'), [3, 1.5, 0]);
eq('오차 4 → −1', c.run('playRound(4)'), [2, 4, -1]);
eq('PERFECT → +1', c.run('playRound(0)'), [3, 0, 1]);
eq('PERFECT 최대 3 넘지 않음', c.run('playRound(0)'), [3, 0, 0]);
eq('시간 초과 → 잘 잘라도 −1', c.run('(r => [r[0], r[2], texts[0].sub.startsWith("시간 초과")])(playRound(0, true))'), [2, -1, true]);
eq('빗나감 2번 → 0 → 결과 탭에 게임 오버 (PERFECT 3 = 시간 초과 판 포함)', c.run('playRound(4); playRound(4); const l = game.lives; advance(); [l, game.state, game.over.round, game.over.perfects]'), [0, 'over', 7, 3]);
eq('최고 판 수 저장', c.run('JSON.parse(localStorage.getItem("banddeng_v2")).bestRound'), 7);
eq('다시 하기 → 초기화', c.run('startGame("challenge"); [game.lives, game.round, game.score, game.over]'), [3, 1, 0, null]);
// 단계: 1단계 0° 리셋, 11판 기울어진 시작·7초, 21판 각도 고정, 31판 움직임, 41판 목표 비율
eq('1단계: 판마다 0°로 리셋', c.run('startGame("challenge"); knife.phi = 0.4; nextRound(); knife.phi'), 0);
eq('11판 단계: 10~30° 기울어진 채 시작 + 돌릴 수 있음', c.run('(() => { game.round = 10; nextRound(); const deg = Math.abs(knife.phi) * 180 / Math.PI; rotateKnife(0.01); snapAngle(); return [game.stage, curStage().time, deg >= 10 && deg <= 30, knife.phi, texts[0].text]; })()'), [1, 7, true, 0.01, '2단계!']);
eq('2단계: 판마다 각도 다름', c.run('(() => { const s = new Set(); for (let i = 0; i < 5; i++) { game.round = 11 + i; nextRound(); s.add(knife.phi.toFixed(4)); } return s.size > 1; })()'), true);
eq('21판 각도 고정: 15~60° + 슬라이더/스냅 무시', c.run('game.round = 20; nextRound(); const p = knife.phi, deg = Math.abs(p) * 180 / Math.PI; rotateKnife(0); snapAngle(); [game.stage, curStage().lock, deg >= 15 && deg <= 60, knife.phi === p, texts[0].text]'), [2, true, true, true, '3단계!']);
eq('21판 고정 각도로 판정', c.run('playRound(0.3)[1]'), 0.3);
eq('고정 각도는 판마다 바뀜', c.run('(() => { const s = new Set(); for (let i = 0; i < 5; i++) { game.round = 21 + i; nextRound(); s.add(knife.phi.toFixed(4)); } return s.size > 1; })()'), true);
eq('31판: 고정 해제 → 기울어진 채 시작 + 회전 가능', c.run('(() => { game.round = 30; nextRound(); const deg = Math.abs(knife.phi) * 180 / Math.PI; rotateKnife(0.3); return [game.stage, deg >= 10 && deg <= 30, knife.phi]; })()'), [3, true, 0.3]);
eq('31판 물체 이동', c.run('knife.phi = 0; game.round = 30; nextRound(); for (let i = 0; i < 90; i++) update(1/60, 1/60); [game.stage, !!food.move, Math.abs(food.x - food.move.x0) > 0]'), [3, true, true]);
eq('31판 화면 크기 바뀌어도 움직임 유지', c.run('const dm0 = knife.dMax; __on.resize.forEach(f => f()); const x0 = food.x; for (let i = 0; i < 60; i++) update(1/60, 1/60); [!!food.move, Math.abs(food.x - x0) > 0.5, knife.dMax > 0]'), [true, true, true]);
eq('타이머가 콤보 줄과 안 겹침(세로)', c.run('board.y0 + 22 * S - 15 * S > safeTop + 70 * S + 17 * S'), true);
eq('41판 목표 비율', c.run('game.round = 40; nextRound(); [game.stage, [40, 30].includes(game.target), curStage().time]'), [4, true, 5]);
eq('41판 목표 비율 판정', c.run('playRound(0.5)[1]'), 0.5);
// 연습 모드: 목숨·시간 없음, 최고 점수 안 바뀜
const pr = load(JSON.stringify({ v: 3, bestScore: 10 }));
pr.run(c.run('playRound.toString()').replace(/^/, '') + '; startGame("practice");');
eq('연습: 시간 초과 없음 + 목숨 그대로 + 최고 점수 유지', pr.run('for (let i = 0; i < 60 * 15; i++) update(1/60, 1/60); const st = game.state; playRound(4); [st, game.lives, game.stats.bestScore, curStage().time]'), ['aim', 3, 10, 0]);
eq('연습: 결과 탭 → 다음 판(게임 오버 없음)', pr.run('game.lives = 0; advance(); game.state'), 'drop');

// 기록 정밀도: 저장값과 같은 정밀도로 비교 → 더 나쁜 오차는 신기록 아님
const pz = load(JSON.stringify({ v: 3, foodBest: {} }));
eq('같은 오차로 다시 자르면 신기록 아님', pz.run(`(() => {
  const R = Math.random; Math.random = () => 0.3; // 두 판을 같은 회전·위치로
  try {
    const cutOnce = () => { halves = []; food = spawnFood(FOODS.find(f => f.name === '식빵')); aimKnife(food);
      knife.phi = 0; knife.d = 0; knife.cut = knifeFrame(); game.state = 'chop'; impact(); return targetDiff(result.leftPct, 50).diff; };
    startGame('practice');
    const d1 = cutOnce(), saved = game.stats.foodBest.식빵;
    const d2 = cutOnce();
    return [d1 === d2, saved === d1, result.banners.length];
  } finally { Math.random = R; }
})()`), [true, true, 0]);

// 제한시간: 실제 경과(wdt)로 깎임 (물리 dt 상한 0.05와 무관), 탭 숨김 후 복귀 시 기준 시각 재설정
const tm = load(null);
eq('10FPS에서도 10초 = 실제 10초', tm.run(`(() => { startGame('challenge'); for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1/60, 1/60);
  const t0 = game.timer; for (let i = 0; i < 50; i++) update(0.05, 0.05, 0.1); return +(t0 - game.timer).toFixed(3); })()`), 5);
eq('탭 복귀 리스너 등록', tm.run('(__on["doc:visibilitychange"] || []).length'), 1);

// 키보드: 타이틀에서 ↓ 선택 → Enter = 연습, P 바로가기, 연습에서 Esc = 타이틀, 게임 오버에서도 선택 가능
const kb = load(null);
kb.run('globalThis.key = code => __on.keydown.forEach(f => f({ code, shiftKey: false, preventDefault() {} }));');
eq('타이틀 첫 ↓는 선택 표시만', kb.run('toTitle(); key("ArrowDown"); [game.kbd, game.sel]'), [true, 0]);
eq('↓ 한 번 더 → 연습 선택, Enter → 연습', kb.run('key("ArrowDown"); const s = game.sel; key("Enter"); [s, game.mode, game.state]'), [1, 'practice', 'drop']);
eq('연습에서 Esc → 타이틀', kb.run('key("Escape"); game.state'), 'title');
eq('타이틀 P → 연습', kb.run('key("KeyP"); game.mode'), 'practice');
eq('도전 중 Esc는 무시', kb.run('toTitle(); key("Enter"); key("Escape"); [game.mode, game.state]'), ['challenge', 'drop']);
eq('게임 오버에서 ↓+Enter → 연습', kb.run('game.lives = 0; gameOver(); update(1, 1); key("ArrowDown"); key("Enter"); game.mode'), 'practice');

// 키 자동 반복: 꾹 누른 Enter/Space는 시작·자르기·다음 판을 다시 일으키지 않음 (조준 화살표는 반복 허용)
const rp = load(null);
rp.run('globalThis.key = (code, repeat) => __on.keydown.forEach(f => f({ code, repeat: !!repeat, shiftKey: false, preventDefault() {} }));');
eq('반복 Enter로는 시작 안 함', rp.run('toTitle(); key("Enter", true); game.state'), 'title');
eq('새로 누른 Enter = 시작, 반복은 자르기 안 함', rp.run('(() => { key("Enter"); for (let i = 0; i < 60; i++) update(1/60, 1/60); const s = game.state; key("Enter", true); return [s, game.state]; })()'), ['aim', 'aim']);
eq('반복 화살표는 조준 이동', rp.run('(() => { const d0 = knife.d; key("ArrowRight", true); return knife.d !== d0; })()'), true);
eq('결과 화면 반복 Enter로 다음 판 안 넘어감', rp.run('(() => { key("Enter"); for (let i = 0; i < 90; i++) update(1/60, 1/60); const s = game.state; key("Enter", true); return [s, game.state]; })()'), ['result', 'result']);

// 식빵 이미지: 폴리곤이 좌우 반전돼도 이미지는 반전 취소(하이라이트 방향 고정)
const sp = load(null);
eq('반전 판: 이미지 그리기 전 scale(-1,1)로 되돌림', sp.run(`(() => {
  TEX.breadSlice = { complete: true, naturalWidth: 10, naturalHeight: 10 };
  const log = []; const c = new Proxy({}, { get: (t, k) => (...a) => log.push(k + (k === 'scale' ? a.join(',') : '')) });
  TOP.sliceTop(c, { flip: -1 }); const flipped = log.slice(); log.length = 0;
  TOP.sliceTop(c, { flip: 1 });
  return [flipped.join(' '), log.join(' ')];
})()`), ['save scale-1,1 drawImage restore', 'save drawImage restore']);

// ===== 퍼펙트 캠 =====
const pc = load(null);
pc.run(`
  // 원하는 오차가 나는 칼 위치로 탭(chop) → frame과 같은 방식(timeScale)으로 실시간 진행
  globalThis.aimAt = want => {
    for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1 / 60, 1 / 60);
    let bd = 0, be = 1e9;
    for (let d = -knife.dMax; d <= knife.dMax; d += 0.02) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue;
      const e = Math.abs(targetDiff(cb.aL / (cb.aL + cb.aR) * 100, game.target).diff - want); if (e < be) { be = e; bd = d; } }
    knife.d = bd;
  };
  globalThis.run = (sec, onFrame) => { const log = []; for (let i = 0; i < sec * 60; i++) { const r = 1 / 60, dt = r * timeScale(r); update(dt, r); draw(); log.push([cam ? cam.kind + ':' + cam.phase : '-', game.state]); if (onFrame) onFrame(i); } return log; };
  startGame('practice');
`);
eq('오차 ≤0.05 → 탭 순간 full 캠 (칼 내려가기 전)', pc.run('aimAt(0); chop(); [cam && cam.kind, cam && cam.phase, knife.phase, game.state]'), ['full', 'in', 'windup', 'chop']);
eq('full 캠 단계 순서 + 끝나면 결과', pc.run(`(() => { const log = run(4); const ph = []; for (const [c] of log) if (ph[ph.length - 1] !== c) ph.push(c);
  return [ph.join(' > '), game.state, cam]; })()`), ['full:in > full:cut > full:hit > full:out > -', 'result', null]);
eq('full 캠 길이 1.8~2.8초', pc.run(`(() => { nextRound(); aimAt(0); chop(); let n = 0; for (let i = 0; i < 300 && cam; i++) { const dt = timeScale(1/60) / 60; update(dt, 1/60); n++; } return n / 60 >= 1.8 && n / 60 <= 2.8; })()`), true);
eq('full 캠 판은 flawless 기록 + 도장 문구', pc.run(`(() => { nextRound(); aimAt(0); chop(); const split = cam.split; run(4); return [game.stats.flawless >= 2, /^\\d+\\.\\d\\d : \\d+\\.\\d\\d$/.test(split)]; })()`), [true, true]);
eq('줌인 중 시간 정지 (칼 안 내려감)', pc.run('nextRound(); aimAt(0); chop(); run(0.2); [cam.phase, knife.phase, knife.t]'), ['in', 'windup', 0]);
eq('탭으로 건너뛰기 → 바로 줌아웃 + 칼 마저 내려감 + 결과', pc.run('const sk = skipCam(); const ph = cam.phase; run(1.5); [sk, ph, game.state, cam]'), [true, 'out', 'result', null]);
eq('PERFECT(0.2) → 짧은 줌만, 탭 순간엔 캠 없음', pc.run(`(() => { nextRound(); aimAt(0.2); chop(); const before = cam; run(0.6, i => {}); return [before, game.state]; })()`), [null, 'result']);
eq('PERFECT(0.2) 착지 시 short 캠 생겼다 사라짐', pc.run(`(() => { nextRound(); aimAt(0.2); chop(); const seen = new Set(); run(1.5, () => seen.add(cam ? cam.kind : '-')); return [[...seen].sort().join(','), cam]; })()`), ['-,short', null]);
eq('오차 1 → 캠 없음', pc.run(`(() => { nextRound(); aimAt(1); chop(); const seen = new Set(); run(1.5, () => seen.add(cam ? cam.kind : '-')); return [...seen]; })()`), ['-']);
eq('도전 모드 4단계 목표 비율에서도 목표 기준으로 발동', pc.run(`(() => { startGame('challenge'); game.round = 40; nextRound(); game.target = 30; aimAt(0); chop(); return cam && cam.kind; })()`), 'full');

eq('퍼펙트 캠 중 화면 크기 바뀌어도 미리 본 절단 그대로', pc.run(`(() => { startGame('practice'); nextRound(); aimAt(0); chop();
  const f0 = food, split = cam.split; __on.resize.forEach(f => f());
  const same = food === f0; run(4);
  return [same, cam, game.state, Math.abs(result.leftPct - 50) <= 0.05, split === result.leftPct.toFixed(2) + ' : ' + (100 - result.leftPct).toFixed(2)]; })()`), [true, null, 'result', true, true]);
eq('조준 중 화면 크기 바뀌면 음식은 다시 만듦(기존 동작)', pc.run(`(() => { nextRound(); for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1/60, 1/60); const f0 = food; __on.resize.forEach(f => f()); return food !== f0; })()`), true);

eq('퍼펙트 캠 중 화면이 좁아지면 음식·칼선·캠을 새 도마로 옮김 (판정 그대로)', pc.run(`(() => { startGame('practice'); aimAt(0); chop();
  const split = cam.split, f0 = food; window.innerWidth = 300; window.innerHeight = 560; __on.resize.forEach(f => f());
  const inside = (x, y) => x >= board.x0 && x <= board.x1 && y >= board.y0 && y <= board.y1;
  let ok = true; for (const p of food.parts) for (const q of p.pts) { const w = toWorld(food, q); if (!inside(w.x, w.y)) ok = false; }
  const camIn = cam.p.x >= 0 && cam.p.x <= W && cam.p.y >= 0 && cam.p.y <= H;
  run(4); const same = split === result.leftPct.toFixed(2) + ' : ' + (100 - result.leftPct).toFixed(2);
  window.innerWidth = 400; window.innerHeight = 800; __on.resize.forEach(f => f());
  return [food === null, ok, camIn, same, game.state]; })()`), [true, true, true, true, 'result']);
eq('자르기 시작하면 슬라이더/비틀기 제스처 종료', pc.run(`(() => { startGame('practice'); aimAt(1); sliderDrag = { id: 1, lastX: 0 }; twist = { ang0: 0, phi0: 0 }; chop(); return [sliderDrag, twist]; })()`), [null, null]);
eq('내리는 중 칼 그림은 확정된 칼선', pc.run(`(() => { startGame('practice'); aimAt(1); chop(); const phi0 = knife.cut.phi; knife.phi = phi0 + 0.5;
  const seen = []; const orig = drawKnifeAt; drawKnifeAt = (F, ...a) => { seen.push(F.phi); return orig(F, ...a); };
  try { draw(); } finally { drawKnifeAt = orig; } knife.phi = phi0; return seen.length > 0 && seen.every(p => p === phi0); })()`), true);


// ===== 동전 · 피버 =====
eq('cutCoins PERFECT 0.2 + 남은 5초', run('cutCoins(0, 0.2, false, 5, false)'), 125);
eq('cutCoins GREAT 0.8 + 3.2초 → 30+16', run('cutCoins(1, 0.8, false, 3.2, false)'), 46);
eq('cutCoins GOOD 2 (시간 보너스 없음)', run('cutCoins(2, 2, false, 9, false)'), 10);
eq('cutCoins 아쉽다/빗나감 = 0', run('[cutCoins(3, 4, false, 9, true), cutCoins(-1, 9, false, 9, true)]'), [0, 0]);
eq('cutCoins 50.00 + 피버 ×2', run('cutCoins(0, 0.03, true, 2, true)'), 620);
eq('동전 저장: 정상값 유지 / 깨진 값 0', [load(JSON.stringify({ v: 3, coins: 123 })).run('game.stats.coins'), load(JSON.stringify({ v: 3, coins: -5 })).run('game.stats.coins'), load(JSON.stringify({ v: 3, coins: 'x' })).run('game.stats.coins'), load(JSON.stringify({ v: 2, coins: 50 })).run('game.stats.coins')], [123, 0, 0, 50]);

const co = load(JSON.stringify({ v: 3, coins: 1000 }));
co.run(`
  globalThis.play = want => {
    if (game.state === 'result') advance();
    for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1 / 60, 1 / 60);
    let bd = 0, be = 1e9;
    for (let d = -knife.dMax; d <= knife.dMax; d += 0.02) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue;
      const e = Math.abs(targetDiff(cb.aL / (cb.aL + cb.aR) * 100, game.target).diff - want); if (e < be) { be = e; bd = d; } }
    knife.d = bd; const c0 = game.stats.coins, timer = game.timer; chop();
    for (let i = 0; i < 400 && game.state !== 'result'; i++) { const r = 1 / 60; update(r * timeScale(r), r); }
    for (let i = 0; i < 90; i++) { update(1 / 60, 1 / 60); draw(); }
    const badge = texts.find(t => t.grade), diff = targetDiff(result.leftPct, game.target).diff;
    return { got: game.stats.coins - c0, badge: badge.coins || 0, fever: !!badge.coinFever, timer, diff, banners: result.banners.map(b => b.icon) };
  };
  startGame('challenge');
`);
eq('PERFECT(0.2) → 100 + 남은 시간×5, 배지·저장 일치', co.run(`(r => [r.got === 100 + Math.round(r.timer * 5), r.badge === r.got, JSON.parse(localStorage.getItem('banddeng_v2')).coins === game.stats.coins])(play(0.2))`), [true, true, true]);
eq('GOOD(2) → 10', co.run('play(2).got'), 10);
eq('아쉽다(4) → 0, 배지에 동전 없음', co.run('(r => [r.got, r.badge])(play(4))'), [0, 0]);
eq('50.00 컷 → +200 보너스', co.run('(r => r.diff <= CAM_FULL ? r.got === 300 + Math.round(r.timer * 5) : "diff " + r.diff)(play(0))'), true);
eq('콤보 9 도달 = 피버 시작 배너 + 동전 ×2', co.run(`(() => { game.combo = 8; const r = play(0.6); return [inFever(), r.fever, r.got === 2 * (30 + Math.round(r.timer * 5)), r.banners.includes('🔥')]; })()`), [true, true, true, true]);
eq('피버 중 칼 불씨', co.run(`(() => { advance(); sparks = []; for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1 / 60, 1 / 60); update(1 / 60, 1 / 60); draw(); return [feverShown(), sparks.length > 0]; })()`), [true, true]);
eq('콤보 끊기면 피버 끝 배너', co.run(`(r => [inFever(), r.fever, r.banners.includes('💨')])(play(2))`), [false, false, true]);
eq('run.coins = 이번 게임에서 번 합', co.run('game.run.coins === game.stats.coins - 1000'), true);
eq('게임 오버 정산: 점수 1% 추가 + 카운트업 끝나면 보유와 일치', co.run(`(() => { const before = game.stats.coins; game.lives = 0; advance(); const o = game.over;
  for (let i = 0; i < 150; i++) { update(1 / 60, 1 / 60); draw(); }
  return [o.coins.bonus === Math.round(game.score * 0.01), game.stats.coins === before + o.coins.bonus, o.coins.bank === game.stats.coins, o.coins.total === game.run.coins + o.coins.bonus, o.tickN]; })()`), [true, true, true, true, 12]);
eq('게임 오버 버튼이 정산 줄 아래 + 화면 안', co.run('(() => { const b = overBtns(); return [b.again.y > H * 0.24 + (146 + 5 * 26 + 14) * S, b.practice.y + b.practice.h < H]; })()'), [true, true]);
eq('새 게임은 피버·이번 동전 초기화', co.run(`startGame('challenge'); [inFever(), game.run.coins]`), [false, 0]);
const cp = load(JSON.stringify({ v: 3, coins: 7 }));
eq('연습 모드는 동전 없음 (피버 연출은 있음)', cp.run(`(() => { startGame('practice'); for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1/60, 1/60);
  game.combo = 8; knife.d = 0; let bd = 0, be = 1e9; for (let d = -knife.dMax; d <= knife.dMax; d += 0.02) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue; const e = Math.abs(cb.aL / (cb.aL + cb.aR) * 100 - 50.5); if (e < be) { be = e; bd = d; } }
  knife.d = bd; chop(); for (let i = 0; i < 300 && game.state !== 'result'; i++) update(1/60, 1/60); for (let i = 0; i < 60; i++) { update(1/60, 1/60); draw(); }
  return [game.stats.coins, inFever(), result.banners.find(b => b.icon === '🔥').sub]; })()`), [7, true, '콤보가 끊길 때까지']);
eq('타이틀 그리기 (보유 동전)', cp.run(`toTitle(); draw(); game.state`), 'title');


// ===== 칼 상점 =====
const kn = load(JSON.stringify({ v: 3, coins: 600 }));
kn.run('globalThis.key = (code, repeat) => __on.keydown.forEach(f => f({ code, repeat: !!repeat, shiftKey: false, preventDefault() {} }));');
eq('기본 보유 = 기본 식칼 장착', kn.run('[game.stats.knives, game.stats.knife, livesMax(), comboCap(), perfectMax(), scoreMul(), coinMul()]'), [['basic'], 'basic', 3, 3, 0.3, 1, 1]);
eq('저장값 정리: 모르는 칼 제거·중복 제거·미보유 장착 해제', load(JSON.stringify({ v: 3, knives: ['gold', 'zzz', 'gold'], knife: 'sashimi' })).run('[game.stats.knives, game.stats.knife]'), [['basic', 'gold'], 'basic']);
eq('보유 칼 장착 유지', load(JSON.stringify({ v: 3, knives: ['gold'], knife: 'gold' })).run('[game.stats.knife, livesMax()]'), ['gold', 2]);
eq('상점 열기 → 동전 부족한 칼 탭 = 안 삼 + 안내', kn.run('toTitle(); openShop(); shopAct(2); [game.state, game.stats.coins, game.stats.knives.length, game.shop.msg.bad]'), ['shop', 600, 1, true]);
eq('살 수 있는 칼 첫 탭 = 확인만', kn.run('shopAct(1); [game.shop.confirm, game.stats.coins]'), [1, 600]);
eq('두 번째 탭 = 구매 + 장착 + 저장', kn.run('shopAct(1); const sv = JSON.parse(localStorage.getItem("banddeng_v2")); [game.stats.coins, game.stats.knife, sv.knives, sv.coins]'), [100, 'cleaver', ['basic', 'cleaver'], 100]);
eq('보유 칼 탭 = 바로 장착(무료)', kn.run('shopAct(0); [game.stats.knife, game.stats.coins]'), ['basic', 100]);
eq('키보드: ↓로 선택 → Enter 장착 → Esc 타이틀', kn.run('key("ArrowDown"); game.shop.sel = 0; key("ArrowDown"); key("Enter"); const k = game.stats.knife; key("Escape"); [k, game.state]'), ['cleaver', 'title']);
eq('타이틀 ↓↓ → 상점 선택, Enter → 상점', kn.run('game.sel = 0; key("ArrowDown"); key("ArrowDown"); key("Enter"); [game.state]'), ['shop']);
eq('상점 그리기 (이미지 없으면 코드 아이콘)', kn.run('for (let i = 0; i < 30; i++) { update(1/60, 1/60); draw(); } closeShop(); draw(); game.state'), 'title');
eq('중식도: 제한시간 +3초 + 점수 ×0.85', kn.run(`(() => { startGame('challenge'); const t = game.timer;
  for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1/60, 1/60); knife.d = 0; chop(); for (let i = 0; i < 300 && game.state !== 'result'; i++) update(1/60, 1/60);
  const diff = targetDiff(result.leftPct, game.target).diff; return [t, diff > 5 || game.score === Math.round(cutScore(diff) * comboMult(game.combo) * 0.85)]; })()`), [13, true]);
eq('게임 오버 → 상점 → 뒤로 = 게임 오버 화면', kn.run('game.lives = 0; gameOver(); update(1, 1); openShop(); closeShop(); game.state'), 'over');
const ss = load(JSON.stringify({ v: 3, knives: ['sashimi'], knife: 'sashimi' }));
eq('사시미칼: 0.35 = PERFECT, 콤보 상한 2.5, 피버는 ×2.5에서', ss.run('[gradeFor(0.35).name, gradeFor(0.45).name, comboMult(30), (game.combo = 7, inFever()), (game.combo = 6, inFever())]'), ['PERFECT!', 'GREAT!', 2.5, true, false]);
eq('사시미칼 nearMiss 기준도 0.4', ss.run('(r => r && [r.grade.name, +r.gap.toFixed(2)])(nearMiss(0.45))'), ['PERFECT!', 0.05]);
const gd = load(JSON.stringify({ v: 3, knives: ['gold'], knife: 'gold', coins: 0 }));
eq('황금칼: 목숨 2 + 동전 ×1.5 + PERFECT로 3 안 넘음', gd.run(`(() => { startGame('challenge'); const l0 = game.lives;
  for (let i = 0; i < 60 && game.state !== 'aim'; i++) update(1/60, 1/60);
  let bd = 0, be = 1e9; for (let d = -knife.dMax; d <= knife.dMax; d += 0.02) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue; const e = Math.abs(Math.abs(cb.aL / (cb.aL + cb.aR) * 100 - 50) - 0.2); if (e < be) { be = e; bd = d; } }
  knife.d = bd; const timer = game.timer; chop(); for (let i = 0; i < 400 && game.state !== 'result'; i++) { const r = 1/60; update(r * timeScale(r), r); }
  return [l0, game.lives, game.stats.coins === Math.round((100 + Math.round(timer * 5)) * 1.5)]; })()`), [2, 2, true]);
eq('황금칼 최고 점수엔 칼 기록', gd.run('game.stats.bestKnife'), 'gold');
eq('황금칼 하트 2개만 그림', gd.run(`(() => { let n = 0; const o = heart; heart = (...a) => { n++; return o(...a); }; try { drawLivesOrMenu(100); } finally { heart = o; } return n; })()`), 2);
eq('칼 색 입히기 캐시 (그리기 오류 없음)', gd.run(`(() => { TEX.knife = { complete: true, naturalWidth: 96, naturalHeight: 1488, width: 96 }; draw(); return !!knifeSkinCv.gold; })()`), true);

// 리뷰 회귀: 게임 오버 → 상점에서 구매 → 돌아오면 '보유'는 실제 잔액
const ob = load(JSON.stringify({ v: 3, coins: 600 }));
eq('게임 오버 후 상점 구매 → 보유 표시 = 실제 잔액', ob.run(`(() => { startGame('challenge'); game.lives = 0; gameOver(); update(3, 3);
  openShop(); shopAct(1); shopAct(1); closeShop();
  const seen = []; const o = coinText; coinText = (str, ...a) => { seen.push(str); return o(str, ...a); }; try { drawOver(); } finally { coinText = o; }
  return [game.stats.coins, seen]; })()`), [100, ['100']]);
// 리뷰 회귀: 설명이 버튼 영역을 넘으면 글자를 줄여 버튼 앞에서 끝남 (넓은 대체 글꼴 흉내: 글자당 9px)
eq('상점 설명이 버튼과 안 겹침', ob.run(`(() => { openShop(); const fonts = []; let cur = '';
  const mt = ctx.measureText; ctx.measureText = str => ({ width: str.length * 9 * parseFloat(cur) / 12.5 });
  const of = funText; funText = (str, x, y, size, ...a) => { fonts.push([str, x, size]); return of(str, x, y, size, ...a); };
  const desc = Object.getOwnPropertyDescriptor(ctx, 'font'); Object.defineProperty(ctx, 'font', { set(v) { cur = v; }, get() { return cur; }, configurable: true });
  try { drawShop(); } finally { funText = of; ctx.measureText = mt; delete ctx.font; }
  const L = shopLayout(), bx = L.cards[0].w - 78 * S - 12 * S;
  const pros = fonts.find(f => f[0].includes('PERFECT'));
  return pros[1] + pros[0].length * 9 * pros[2] / 12.5 <= bx - 8 * S + 0.01; })()`), true);

// 리뷰 회귀: 정산 카운트업 전에 상점에서 사고 돌아와도 보유가 음수/틀린 값으로 안 보임
const os = load(JSON.stringify({ v: 3, coins: 0 }));
eq('정산 전 상점 구매 → 보유 = 실제 잔액', os.run(`(() => { startGame('challenge'); game.run.coins = 500; game.lives = 0; gameOver(); update(0.65, 0.65);
  openShop(); shopAct(1); shopAct(1); closeShop();
  const seen = []; const o = coinText; coinText = (str, ...a) => { seen.push(str); return o(str, ...a); }; try { drawOver(); } finally { coinText = o; }
  return [game.stats.coins, seen]; })()`), [0, ['0']]);
os.run('globalThis.key = (code, repeat) => __on.keydown.forEach(f => f({ code, repeat: !!repeat, shiftKey: false, preventDefault() {} }));');
eq('S 꾹 누름: 닫은 뒤 반복으로 다시 안 열림', os.run('toTitle(); key("KeyS"); const a = game.state; key("KeyS", true); const b = game.state; key("KeyS"); key("KeyS", true); [a, b, game.state]'), ['shop', 'shop', 'title']);

// 리뷰 회귀(3차): 상점은 뗄 때 실행 → 누른 채 카드 밖으로 끌면 취소
const tp = load(JSON.stringify({ v: 3, coins: 600 }));
tp.run(`globalThis.tap = (x, y, x2 = x, y2 = y) => { const ev = (type, cx, cy) => ({ type, pointerId: 1, clientX: cx, clientY: cy, preventDefault() {} });
  __on['cv:pointerdown'].forEach(f => f(ev('pointerdown', x, y))); __on['cv:pointerup'].forEach(f => f(ev('pointerup', x2, y2))); };
  toTitle(); openShop();`);
eq('구매? 상태에서 누른 채 밖으로 끌면 안 삼', tp.run(`(() => { const c = shopLayout().cards[1]; tap(c.x + 20, c.y + 20); const cf = game.shop.confirm;
  tap(c.x + 20, c.y + 20, c.x + 20, c.y + c.h + 60); return [cf, game.stats.coins, game.stats.knives.length]; })()`), [1, 600, 1]);
eq('같은 카드에서 누르고 떼면 구매', tp.run(`(() => { const c = shopLayout().cards[1]; tap(c.x + 20, c.y + 20); return [game.stats.coins, game.stats.knife]; })()`), [100, 'cleaver']);
eq('뒤로 버튼도 뗄 때', tp.run(`(() => { const b = shopLayout().back; tap(b.x + 10, b.y + 10); return game.state; })()`), 'title');

// ===== 한 번에 한 탭 (Web Locks) =====
// 같은 브라우저 탭 여러 개 흉내: 잠금 관리자 + localStorage를 공유하는 게임 두 개
function lockHub() {
  let cur = null; const queue = [];
  const grant = req => { cur = req; Promise.resolve().then(() => req.cb({ name: 'x' })).then(v => { if (cur === req) { cur = null; req.resolve(v); next(); } }); };
  const next = () => { if (!cur && queue.length) grant(queue.shift()); };
  const request = (name, opts, cb) => { if (typeof opts === 'function') { cb = opts; opts = {}; }
    return new Promise((resolve, reject) => { const req = { cb, resolve, reject };
      if (opts.steal) { if (cur) { const old = cur; cur = null; setTimeout(() => old.reject(Object.assign(new Error('stolen'), { name: 'AbortError' })), 0); } grant(req); }
      else if (opts.ifAvailable && cur) Promise.resolve(cb(null)).then(resolve, reject);
      else if (!cur) grant(req); else { queue.push(req);
        if (opts.signal) opts.signal.addEventListener('abort', () => { const i = queue.indexOf(req); if (i >= 0) { queue.splice(i, 1); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); } }); } }); };
  return { locks: { request }, closeHolder() { if (cur) { cur = null; next(); } } };
}
// 같은 이름 채널끼리 메시지 전달 (자기 자신 제외, 다음 작업 큐에서). mute = 응답 없는 탭 흉내
function busHub() {
  const chans = []; const hub = { muted: new Set() };
  hub.BC = class { constructor() { chans.push(this); this.onmessage = null; }
    postMessage(data) { for (const c of chans) if (c !== this) setTimeout(() => { if (!hub.muted.has(c) && c.onmessage) c.onmessage({ data }); }, 0); } };
  hub.chans = chans; return hub;
}
const tick = () => new Promise(r => setTimeout(r, 0));
{
  const hub = lockHub(), data = { banddeng_v2: JSON.stringify({ v: 3, coins: 600 }) };
  const shared = { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  const A = load(null, { navigator: { locks: hub.locks }, storeObj: shared }); await tick();
  const B = load(null, { navigator: { locks: hub.locks }, storeObj: shared }); await tick();
  eq('먼저 연 탭만 플레이, 나중 탭은 막힘', [A.run('game.blocked'), B.run('game.blocked')], [false, true]);
  eq('막힌 탭은 저장 안 함 + 시간 안 감 + 입력 무시', B.run(`(() => { game.stats.coins = 99999; const ok = saveStats(); toTitle(); key = c => __on.keydown.forEach(f => f({ code: c, repeat: false, shiftKey: false, preventDefault() {} })); return [ok, JSON.parse(localStorage.getItem('banddeng_v2')).coins]; })()`), [false, 600]);
  eq('막힌 화면 그리기', B.run('draw(); game.blocked'), true);
  A.run(`toTitle(); openShop(); shopAct(1); shopAct(1);`);
  eq('A에서 구매 → 저장', JSON.parse(data.banddeng_v2).coins, 100);
  B.run(`stealTab();`); await tick(); await tick();
  eq('(BroadcastChannel 없음 → 바로 steal) B가 [이 탭에서 하기] → B 플레이, A 막힘, B는 A의 구매를 읽어옴', [A.run('game.blocked'), B.run('game.blocked'), B.run('[game.stats.coins, game.stats.knives]')], [true, false, [100, ['basic', 'cleaver']]]);
  eq('빼앗긴 A의 이후 동작은 저장 안 됨', A.run('game.stats.coins = 5000; saveStats()'), false);
  eq('저장값은 B 기준 그대로', JSON.parse(data.banddeng_v2).coins, 100);
  hub.closeHolder(); await tick(); await tick();
  eq('B 탭을 닫으면 줄 서 있던 A가 이어받고 최신 저장값을 읽음', [A.run('game.blocked'), A.run('game.stats.coins')], [false, 100]);
}
// 넘겨받기: 이전 탭이 멈추고 잠금을 놓은 뒤에야 새 탭이 읽음 → 그 사이 이전 탭의 구매도 남음
const shareStore = coins => { const data = { banddeng_v2: JSON.stringify({ v: 3, coins }) }; return { data, obj: { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } } }; };
{
  const hub = lockHub(), bh = busHub(), st = shareStore(600), opt = { navigator: { locks: hub.locks }, storeObj: st.obj, BroadcastChannel: bh.BC };
  const A = load(null, opt); await tick(); const B = load(null, opt); await tick();
  B.run('stealTab();'); await Promise.resolve(); await Promise.resolve();
  A.run('toTitle(); openShop(); shopAct(1); shopAct(1);'); // 넘겨받기를 누른 직후, A가 통지를 처리하기 전에 구매
  await tick(); await tick(); await tick();
  eq('넘겨받기 직전 A의 구매가 B에 반영 (B가 A보다 먼저 읽지 않음)', [A.run('game.blocked'), B.run('game.blocked'), B.run('[game.stats.coins, game.stats.knives]')], [true, false, [100, ['basic', 'cleaver']]]);
  B.run('game.muted = game.stats.muted = true; saveStats();');
  eq('B의 다음 저장 뒤에도 A의 구매 유지', [JSON.parse(st.data.banddeng_v2).coins, JSON.parse(st.data.banddeng_v2).knives], [100, ['basic', 'cleaver']]);
  eq('넘겨준 A는 저장 안 함', A.run('game.stats.coins = 5000; saveStats()'), false);
  hub.closeHolder(); await tick(); await tick();
  eq('B를 닫으면 A가 이어받음', A.run('game.blocked'), false);
}
{ // 세 탭: A 플레이, C가 먼저 줄 서 있어도 [이 탭에서 하기]를 누른 B가 가져감
  const hub = lockHub(), bh = busHub(), st = shareStore(0), opt = { navigator: { locks: hub.locks }, storeObj: st.obj, BroadcastChannel: bh.BC };
  const A = load(null, opt); await tick(); const C = load(null, opt); await tick(); const B = load(null, opt); await tick();
  B.run('stealTab();'); for (let i = 0; i < 6; i++) await tick();
  eq('세 탭: 누른 B가 플레이, A·C 대기', [A.run('game.blocked'), B.run('game.blocked'), C.run('game.blocked')], [true, false, true]);
}
{ // 플레이 중 탭이 응답 없으면(멈춤) 기다렸다가 빼앗음
  const hub = lockHub(), bh = busHub(), st = shareStore(0), opt = { navigator: { locks: hub.locks }, storeObj: st.obj, BroadcastChannel: bh.BC };
  const A = load(null, opt); await tick(); bh.muted.add(bh.chans[0]); const B = load(null, opt); await tick();
  B.run('stealTab();'); await tick(); await tick();
  const before = B.run('game.blocked');
  await new Promise(r => setTimeout(r, B.run('TAKE_WAIT') + 50)); await tick(); await tick();
  eq('응답 없는 탭: 기다리는 동안은 막힘, 시간 지나면 빼앗음', [before, B.run('game.blocked'), A.run('game.blocked')], [true, false, true]);
}
eq('Web Locks 미지원 브라우저 = 제한 없음', load(null).run('game.blocked'), false);
{ // Web Locks 미지원: 한 탭의 구매 뒤 다른 탭이 음소거를 저장해도 구매가 남음 (storage 이벤트로 따라감)
  const st = shareStore(600), A = load(null, { storeObj: st.obj }), B = load(null, { storeObj: st.obj });
  A.run('toTitle(); openShop(); shopAct(1); shopAct(1);');
  B.run(`__on.storage.forEach(f => f({ key: 'banddeng_v2' })); game.muted = game.stats.muted = true; saveStats();`);
  const d = JSON.parse(st.data.banddeng_v2);
  eq('잠금 없는 두 탭: A 구매 → B 음소거 저장 → 구매 유지', [d.coins, d.knives, d.muted], [100, ['basic', 'cleaver'], true]);
}
// 저장 실패(용량 초과 등): 메모리 기록 유지 + 구매 안내에 실패 표시, 다음 동작에서 되돌아가지 않음
{
  const data = { banddeng_v2: JSON.stringify({ v: 3, coins: 600 }) }; let fail = true;
  const flaky = { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { if (fail) throw new Error('QuotaExceededError'); data[k] = v; } };
  const F = load(null, { storeObj: flaky });
  eq('저장 실패해도 구매는 이번 세션에 유지 + 실패 안내', F.run(`(() => { toTitle(); openShop(); shopAct(1); shopAct(1); const m = game.shop.msg; closeShop();
    startGame('challenge'); return [game.stats.coins, game.stats.knives, m.bad, game.lives]; })()`), [100, ['basic', 'cleaver'], true, 3]);
  fail = false;
  eq('다음 저장이 성공하면 그때까지의 기록이 써짐', F.run('saveStats()') && JSON.parse(data.banddeng_v2).coins, 100);
}
// 게임 중 칼 고정: 진행 중에 장착이 바뀌어도(상점은 판 사이만이지만 방어) 이번 게임은 시작한 칼
const lk = load(JSON.stringify({ v: 3, coins: 0, knives: ['gold'], knife: 'basic' }));
eq('게임 중 장착이 바뀌어도 이번 게임은 기본 식칼, 다음 게임부터 황금칼', lk.run(`(() => {
  startGame('challenge'); const l0 = game.lives; game.stats.knife = 'gold';
  const during = [knifeDef().id, coinMul(), livesMax()];
  game.lives = 0; gameOver(); const over = knifeDef().id; toTitle(); const title = knifeDef().id; startGame('challenge');
  return [l0, during, over, title, game.lives, knifeDef().id]; })()`), [3, ['basic', 1, 3], 'basic', 'gold', 2, 'gold']);

console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
process.exit(fails ? 1 : 0);
