#!/usr/bin/env bash
# 퍼펙트 캠 GIF: 음식이 떨어짐 → 칼이 정답 위치로 → 탭 → 퍼펙트 캠 → 조각 벌어짐 (실제 game.js를 24fps로 돌림)
# 사용: bash tools/gif.sh <음식이름=수박> [출력=.shots/perfect_cam_<음식>.gif]
# 필요: Pillow (없으면 tools/.venv 를 만들어 설치, gitignore). 소리는 안 들어감
source "$(dirname "$0")/lib/headless.sh"
FOOD="${1:-수박}"; OUT="${2:-$OUT_DIR/perfect_cam_$FOOD.gif}"
VENV="$ROOT/tools/.venv"
if [ ! -x "$VENV/bin/python" ]; then
  PY="$(command -v python3.12 || echo /opt/homebrew/opt/python@3.12/libexec/bin/python)"; [ -x "$PY" ] || PY=python3
  echo "Pillow용 가상환경 생성: $VENV" >&2
  "$PY" -m venv "$VENV" && "$VENV/bin/pip" install -q pillow || { echo "Pillow 설치 실패" >&2; exit 1; }
fi
start_server || exit 1
make_page "
  const FPS = 24, r = 1 / FPS, frames = [], cv = document.getElementById('game');
  const snap = () => frames.push(cv.toDataURL('image/jpeg', 0.82));
  const step = n => { for (let i = 0; i < n; i++) { update(r * timeScale(r), r); draw(); snap(); } };
  startGame('practice'); halves = []; stains = []; bits = [];
  food = spawnFood(FOODS.find(f => f.name === '$FOOD')); aimKnife(food); game.state = 'drop';
  knife.d = -knife.dMax * 0.7;
  for (let i = 0; i < 40 && game.state !== 'aim'; i++) { update(r, r); draw(); snap(); }
  const d0 = knife.d; aimPerfect(); const bd = knife.d;
  for (let i = 1; i <= 18; i++) { const u = i / 18; knife.d = d0 + (bd + 6 - d0) * (1 - (1 - u) ** 3); update(r, r); draw(); snap(); }
  for (let i = 1; i <= 8; i++) { knife.d = bd + 6 * (1 - i / 8); update(r, r); draw(); snap(); }
  knife.d = bd; step(4); chop();
  for (let i = 0; i < FPS * 5 && cam; i++) step(1);
  step(Math.round(FPS * 1.4));
" "out.textContent = JSON.stringify(frames);"
TMP_JSON="$OUT_DIR/.frames-$$.json"
run_page 400,760 1 8000 > "$TMP_JSON"
if head -c 3 "$TMP_JSON" | grep -q ERR; then cat "$TMP_JSON" >&2; rm -f "$TMP_JSON"; exit 1; fi
"$VENV/bin/python" - "$TMP_JSON" "$OUT" <<'EOF'
import sys, json, base64, io, os
from PIL import Image
urls = json.load(open(sys.argv[1]))
frames = []
for u in urls:
    im = Image.open(io.BytesIO(base64.b64decode(u.split(',', 1)[1]))).convert('RGB')
    frames.append(im.resize((360, round(im.height * 360 / im.width)), Image.LANCZOS))
src = Image.new('RGB', (360, frames[0].height * 3))  # 공통 팔레트 → 프레임 간 색 깜빡임 줄임
for i, f in enumerate([frames[0], frames[len(frames) // 2], frames[-1]]): src.paste(f, (0, i * f.height))
pal = src.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
q = [f.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG) for f in frames]
q[0].save(sys.argv[2], save_all=True, append_images=q[1:], duration=round(1000 / 24), loop=0, optimize=True)
print(f'{sys.argv[2]}  ({len(frames)}프레임, {os.path.getsize(sys.argv[2]) // 1024}KB)')
EOF
rm -f "$TMP_JSON"
