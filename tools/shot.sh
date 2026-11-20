#!/usr/bin/env bash
# 게임 화면 한 장 캡처 (헤드리스 브라우저, 서버는 스스로 띄움)
# 사용: bash tools/shot.sh <이름> '<JS>' [폭,높이=400,760] [배율=2]
#   JS 안에서 쓸 수 있는 것: game.js 전역 전부 + U(n)=시뮬 n프레임, R(n)=실제 루프처럼 n프레임, aimPerfect()
# 예:
#   bash tools/shot.sh title 'U(30);'
#   bash tools/shot.sh orange_cut "startGame('practice'); halves=[]; food=spawnFood(FOODS.find(f=>f.name==='오렌지')); aimKnife(food); game.state='drop'; U(60); knife.cut=knifeFrame(); game.state='chop'; impact(); for(let i=0;i<120;i++){flash=null;U(1);} texts=[];"
# 결과: .shots/<이름>.png (gitignore)
# 기록값을 미리 넣으려면 STORE='{"v":3,"bestScore":5200}' bash tools/shot.sh ...
source "$(dirname "$0")/lib/headless.sh"
NAME="${1:?이름}"; JS="${2:?JS}"; SIZE="${3:-400,760}"; SCALE="${4:-2}"
start_server || exit 1
make_page "$JS" "draw(); out.textContent = document.getElementById('game').toDataURL();"
TMP_OUT="$OUT_DIR/.shot-$$.txt" # 데이터 URL은 수 MB라 명령 인자(ARG_MAX)로 넘기지 않고 파일로
run_page "$SIZE" "$SCALE" 6000 > "$TMP_OUT"
if head -c 3 "$TMP_OUT" | grep -q ERR; then cat "$TMP_OUT" >&2; rm -f "$TMP_OUT"; exit 1; fi
python3 - "$TMP_OUT" "$OUT_DIR/$NAME.png" <<'EOF'
import sys, base64
open(sys.argv[2], 'wb').write(base64.b64decode(open(sys.argv[1]).read().strip().split(',', 1)[1]))
EOF
rm -f "$TMP_OUT"
echo "$OUT_DIR/$NAME.png"
