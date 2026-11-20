# tools/shot.sh, tools/gif.sh 공용: 헤드리스 브라우저로 게임을 띄워 JS를 실행하고 DOM을 덤프한다.
# 헤드리스 --screenshot은 캔버스가 비어 찍혀서, 페이지 안에서 canvas.toDataURL()을 DOM에 넣고 --dump-dom으로 꺼낸다.
# 게임 루프는 requestAnimationFrame을 막고 update()/draw()를 직접 돌려 시점을 고정한다.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${OUT_DIR:-$ROOT/.shots}"
mkdir -p "$OUT_DIR"

# 브라우저: $BROWSER > Edge > Chrome > PATH의 chrome/chromium
find_browser() {
  if [ -n "${BROWSER:-}" ]; then echo "$BROWSER"; return; fi
  for b in "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
           "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
           "/Applications/Chromium.app/Contents/MacOS/Chromium"; do
    [ -x "$b" ] && { echo "$b"; return; }
  done
  for b in google-chrome chromium chromium-browser microsoft-edge msedge; do
    command -v "$b" >/dev/null 2>&1 && { command -v "$b"; return; }
  done
  echo "브라우저를 못 찾음: BROWSER=<경로>로 지정" >&2; return 1
}

# 프로젝트 루트를 임시 포트로 서빙(에셋 경로가 루트 기준). 끝나면 종료
SERVER_PID=""
start_server() {
  PORT="${PORT:-$(( 8700 + RANDOM % 200 ))}"
  (cd "$ROOT" && exec python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1) &
  SERVER_PID=$!
  for _ in $(seq 1 30); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && return 0; sleep 0.1; done
  echo "임시 서버 시작 실패 (포트 $PORT)" >&2; return 1
}
TMP_HTML=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null; [ -n "$TMP_HTML" ] && rm -f "$ROOT/$TMP_HTML"; }
trap cleanup EXIT INT TERM

# make_page <JS 본문> <이 JS가 끝난 뒤 결과를 DOM에 넣는 JS> → 루트에 임시 HTML 생성(index.html 기반)
make_page() {
  TMP_HTML=".headless-$$.html"
  python3 - "$ROOT/index.html" "$ROOT/$TMP_HTML" "$1" "$2" "${STORE:-}" <<'EOF'
import sys
src, dst, body, emit, store = sys.argv[1:6]
s = open(src, encoding='utf-8').read()
pre = "window.requestAnimationFrame = () => 0;"
if store: pre = "localStorage.setItem('banddeng_v2', %r); " % store + pre
inj = '''<script>%s</script>
<script src="game.js"></script>
<script>
const U = n => { for (let i = 0; i < n; i++) update(1/60, 1/60); };              // 시뮬만 n프레임
const R = n => { for (let i = 0; i < n; i++) { const r = 1/60; update(r * timeScale(r), r); } }; // 실제 루프처럼(퍼펙트 캠·슬로모션 반영)
const aimPerfect = (target = 50) => { let bd = 0, be = 1e9;                       // 오차 최소 칼 위치로
  for (let d = -knife.dMax; d <= knife.dMax; d += 0.01) { const cb = cutBody(food, knifeFrame(d, knife.phi)); if (!cb) continue;
    const e = Math.abs(targetDiff(cb.aL / (cb.aL + cb.aR) * 100, target).diff); if (e < be) { be = e; bd = d; } }
  knife.d = bd; return be; };
setTimeout(() => { const out = document.createElement('pre'); out.id = 'out';
  try { %s
    %s
  } catch (e) { out.textContent = 'ERR ' + e.stack; }
  document.body.appendChild(out); }, 2500);
</script>''' % (pre, body, emit)
assert '<script src="game.js"></script>' in s
open(dst, 'w', encoding='utf-8').write(s.replace('<script src="game.js"></script>', inj))
EOF
}

# run_page <W,H> <배율> <가상 시간 ms> → 표준출력에 <pre id="out"> 내용
run_page() {
  local B; B="$(find_browser)" || return 1
  "$B" --headless=new --disable-gpu --hide-scrollbars --window-size="$1" --force-device-scale-factor="$2" \
    --virtual-time-budget="$3" --user-data-dir="$OUT_DIR/.profile" \
    --dump-dom "http://127.0.0.1:$PORT/$TMP_HTML" 2>/dev/null \
  | python3 -c 'import sys,re,html; m=re.search(r"<pre id=\"out\">(.*?)</pre>", sys.stdin.read(), re.S); print(html.unescape(m.group(1)) if m else "ERR 결과 없음 (페이지 로드 실패?)")'
}
