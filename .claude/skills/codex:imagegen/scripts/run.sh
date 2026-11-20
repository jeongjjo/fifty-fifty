#!/usr/bin/env bash
# Codex(내장 image_gen)로 이미지 에셋 생성 → 프로젝트 assets/에 저장 → 검증.
#
# 사용:
#   run.sh --spec <spec.txt> --out assets/foods/apple_top.png [--out ...] [--transparent] [--overwrite]
#   run.sh ... --ref .imagegen/refs/x.png   # 참고 이미지 첨부(여러 번 가능)
#   run.sh --check            # 이미지 생성 없이 연동 점검 (codex/로그인/기능 플래그/명령 조립)
#   run.sh --check --probe    # + Codex에게 imagegen 스킬·image_gen 도구 인식 여부만 물어봄(생성 X)
#
# 종료 코드: 0 성공, 1 생성/검증 실패, 2 사용법/환경 오류
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$(cd "$SKILL_DIR/../../.." && pwd)"
LOG_ROOT="$PROJECT/.imagegen/logs"

SPEC=""; OUTS=(); REFS=(); TRANSPARENT=0; OVERWRITE=0; CHECK=0; PROBE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --spec) SPEC="$2"; shift 2;;
    --out) # 스냅샷(git ls-files 형식)과 비교하므로 ./, //, /./ 를 정규화
      o="$(printf '%s' "$2" | sed -E 's#/\./#/#g; s#/+#/#g; s#^(\./)+##')"; OUTS+=("$o"); shift 2;;
    --ref) REFS+=("$2"); shift 2;;   # 참고 이미지(codex exec -i). 배열이라 경로에 공백 있어도 됨
    --transparent) TRANSPARENT=1; shift;;
    --overwrite) OVERWRITE=1; shift;;
    --check) CHECK=1; shift;;
    --probe) PROBE=1; shift;;
    *) echo "unknown arg: $1" >&2; exit 2;;
  esac
done

say() { printf '[imagegen] %s\n' "$*"; }
fail() { say "FAIL: $1"; exit "${2:-1}"; }

# ---------- 사전 점검 ----------
command -v codex >/dev/null || fail "codex CLI 없음 (npm i -g @openai/codex)" 2
command -v node >/dev/null || fail "node 없음 (검증 스크립트에 필요)" 2
say "codex: $(codex --version 2>&1)"
LOGIN="$(codex login status 2>&1 | head -1)"
say "login: $LOGIN"
case "$LOGIN" in
  *ChatGPT*) ;;
  *API*) fail "API 키 로그인 상태. 이 스킬은 ChatGPT 로그인(내장 image_gen) 경로만 기본 사용 → 'codex login'으로 ChatGPT 로그인" 2;;
  *) fail "Codex 로그인 안 됨 → 터미널에서 'codex login'" 2;;
esac
FEATURES="$(codex features list 2>/dev/null)"   # pipefail+grep -q는 SIGPIPE로 오탐 → 먼저 캡처
grep -Eq '^image_generation[[:space:]].*true' <<<"$FEATURES" \
  || fail "image_generation 기능 꺼짐 → 'codex features enable image_generation' 또는 --enable image_generation" 2
CODEX_DIR="${CODEX_HOME:-$HOME/.codex}"   # Codex와 같은 규칙: CODEX_HOME 우선, 없으면 ~/.codex
GEN_DIR="$CODEX_DIR/generated_images"
[ -d "$CODEX_DIR/skills/.system/imagegen" ] || say "WARN: $CODEX_DIR/skills/.system/imagegen 없음 (Codex 업데이트 필요할 수 있음)"

# Codex 호출 공통 옵션
#  -C           프로젝트 루트를 작업 디렉터리로 (쓰기 허용 범위 = 여기)
#  -s workspace-write  프로젝트 안만 쓰기 가능. ~/.codex/generated_images 읽기는 허용 → assets/로 복사 가능
#  approval_policy=never  비대화형이라 승인 프롬프트 대기 없이 진행(샌드박스 밖 쓰기는 거부됨)
#  --skip-git-repo-check  git 저장소 아닐 때도 동작
#  --enable image_generation  내장 image_gen 도구 보장
CODEX_ARGS=(exec -C "$PROJECT" -s workspace-write -c 'approval_policy="never"'
  --skip-git-repo-check --enable image_generation --color never --json)

if [ "$CHECK" = 1 ]; then
  say "project: $PROJECT"
  say "command: codex ${CODEX_ARGS[*]} -o <log>/last_message.txt - < <log>/prompt.txt"
  if [ "$PROBE" = 1 ]; then
    P="$(mktemp -d)"
    codex exec -C "$PROJECT" -s read-only -c 'approval_policy="never"' --skip-git-repo-check \
      --enable image_generation --color never --ephemeral -o "$P/last.txt" \
      'Do NOT generate any image and do NOT run commands or modify files. Answer only with one line of JSON: {"imagegen_skill": <true if a skill named imagegen is available to you>, "image_gen_tool": <true if a built-in image generation tool (image_gen / imagegen) is available to you>, "tool_name": "<exact tool name or null>"}' \
      </dev/null >"$P/stdout.log" 2>"$P/stderr.log" || { cat "$P/stderr.log" | tail -20; fail "probe 실행 실패 (로그: $P)"; }
    say "probe: $(cat "$P/last.txt" 2>/dev/null)"
    # 응답이 JSON이 아니거나 스킬/도구 중 하나라도 false면 실패 (모델이 JSON 앞뒤에 글을 붙여도 첫 {...}만 파싱)
    node -e '
      const t = require("fs").readFileSync(process.argv[1], "utf8"), m = t.match(/\{[\s\S]*\}/);
      let j; try { j = JSON.parse(m[0]); } catch (e) { console.error("probe 응답이 JSON 아님"); process.exit(1); }
      if (j.imagegen_skill !== true) { console.error("imagegen 스킬 없음"); process.exit(1); }
      if (j.image_gen_tool !== true) { console.error("image_gen 도구 없음"); process.exit(1); }
    ' "$P/last.txt" 2>"$P/verify.log" || fail "probe 검증 실패: $(cat "$P/verify.log") (로그: $P)"
  fi
  say "OK: 연동 점검 통과 (이미지 생성 안 함)"
  exit 0
fi

# ---------- 생성 ----------
# 흐름: Codex는 .imagegen/staging/<run>/ 에만 쓴다 → 종료 코드·원본 일치·이미지 검증·무단 변경 검사를 전부 통과해야
# 최종 경로로 게시(publish). 게시 중 하나라도 실패하면 이미 게시한 것까지 백업에서 되돌린다.
# (예전엔 Codex가 최종 경로에 바로 복사 → --overwrite 실패 시 멀쩡한 에셋이 덮이거나 일부만 바뀐 채 남았음)
[ -n "$SPEC" ] && [ -f "$SPEC" ] || fail "--spec 파일 필요" 2
[ ${#OUTS[@]} -gt 0 ] || fail "--out 최소 1개 필요" 2
for o in "${OUTS[@]}"; do
  case "$o" in /*|*..*) fail "--out은 프로젝트 상대경로만: $o" 2;; esac
  case "$o" in assets/*) ;; *) say "WARN: assets/ 밖 경로: $o";; esac
  if [ -e "$PROJECT/$o" ] && [ "$OVERWRITE" = 0 ]; then fail "이미 존재: $o (교체하려면 --overwrite, 아니면 -v2 같은 새 이름)" 2; fi
done

RUN_ID="$(date +%Y%m%d-%H%M%S)-$$"
LOG="$LOG_ROOT/$RUN_ID"; mkdir -p "$LOG"
STAGE_REL=".imagegen/staging/$RUN_ID"; STAGE="$PROJECT/$STAGE_REL"; mkdir -p "$STAGE"
# 프로젝트 전체 파일의 내용 해시 (최종 출력 경로 포함: Codex는 거기에 쓰면 안 됨). 빼는 건 실행 로그/staging뿐 —
# .imagegen/specs·refs(생성 입력, 커밋 대상)도 Codex가 고치면 잡아야 함.
# git status 라벨만 비교하면 이미 수정 중(M)인 파일을 Codex가 또 고쳐도 못 잡음 → 내용으로 비교
snapshot() {
  # -z: git 기본 경로 인용(한글 등 비ASCII → "\355\225...")을 끔. 인용된 이름을 그대로 쓰면 MISSING으로만 찍혀 변경을 못 잡음
  # --exclude-standard 없이 -o: gitignore된 파일(dist/, dist.zip 등)도 감시. 빼는 건 실행 로그·staging, Finder가 수시로 바꾸는 .DS_Store뿐
  (cd "$PROJECT" && { git ls-files -z -co 2>/dev/null | tr '\0' '\n' || find . -type f -not -path './.git/*' | sed 's|^\./||'; } \
    | grep -v -E '^\.imagegen/(logs|staging)/|(^|/)\.DS_Store$' | sort -u | while IFS= read -r f; do
        # 못 읽는 파일이 있으면 실패로 끝냄(일부만 해시한 목록 두 개가 같다고 통과하면 안 됨)
        if [ -f "$f" ]; then shasum "$f" || { echo "ERROR: 해시 실패 $f" >&2; exit 1; }; else echo "MISSING  $f"; fi
      done)
}
# 스냅샷이 실패하거나 비면 변경 감지를 못 하므로 생성 전에 중단
{ snapshot > "$LOG/before.sha" && [ -s "$LOG/before.sha" ]; } || fail "작업 폴더 스냅샷 실패 → 생성 안 함 (로그: ${LOG#$PROJECT/})"
# Codex가 규칙을 어기고 최종 경로에 직접 써도 되돌릴 수 있게, 기존 출력 파일 원본을 실행 전에 보관
# 백업이 하나라도 실패하면 Codex 실행 전에 중단 (백업 없이 진행하면 복구 때 '원래 없던 파일'로 보고 원본을 지울 수 있음).
# 원래 있던 출력은 existed.txt에 따로 적어, 백업 파일 유무만으로 "원래 없었다"고 판단하지 않게 함
: > "$LOG/existed.txt"
for o in "${OUTS[@]}"; do
  if [ -e "$PROJECT/$o" ]; then
    echo "$o" >> "$LOG/existed.txt"
    { mkdir -p "$(dirname "$LOG/orig/$o")" && cp -p "$PROJECT/$o" "$LOG/orig/$o" && cmp -s "$PROJECT/$o" "$LOG/orig/$o"; } \
      || fail "기존 출력 백업 실패: $o → 생성 안 함 (로그: ${LOG#$PROJECT/})"
  fi
done
existed() { grep -qxF -- "$1" "$LOG/existed.txt"; }
RESTORE_FAILED="" # 복구 못 한 경로 (있으면 "실행 전 상태 유지"라고 보고하면 안 됨)
restore_one() { # 최종 경로 하나를 실행 전 상태로 (원래 없던 파일이면 삭제, 있었는데 백업이 없으면 건드리지 않음)
  local o="$1"
  if [ -f "$LOG/orig/$o" ]; then
    cmp -s "$LOG/orig/$o" "$PROJECT/$o" && return 0
    # 상위 폴더째 지워졌을 수 있음 → 다시 만들고 복사, 복사 후 내용까지 확인
    if mkdir -p "$(dirname "$PROJECT/$o")" && cp -p "$LOG/orig/$o" "$PROJECT/$o" && cmp -s "$LOG/orig/$o" "$PROJECT/$o"; then say "restored: $o"
    else say "FAIL: 복구 실패: $o (원본: ${LOG#$PROJECT/}/orig/$o)"; RESTORE_FAILED="$RESTORE_FAILED $o"; fi
  elif existed "$o"; then say "WARN: 원래 있던 $o 의 백업이 없어 그대로 둠 (확인 필요)"; RESTORE_FAILED="$RESTORE_FAILED $o"
  elif [ -e "$PROJECT/$o" ]; then # 원래 없던 경로: 파일이면 지움. 폴더 등으로 남아 안 지워지면 실패로 보고(rm -rf는 안 함)
    rm -f "$PROJECT/$o" 2>/dev/null
    if [ -e "$PROJECT/$o" ]; then say "FAIL: 원래 없던 $o 를 지우지 못함 (폴더?) → 직접 확인"; RESTORE_FAILED="$RESTORE_FAILED $o"
    else say "removed (원래 없던 파일): $o"; fi
  fi
}
restore_outputs() { for o in "${OUTS[@]}"; do restore_one "$o"; done; }
# 복구 결과에 맞는 문구: 하나라도 못 되돌렸으면 "유지"라고 하지 않음
restored_msg() { if [ -n "$RESTORE_FAILED" ]; then echo "최종 경로 복구 실패:$RESTORE_FAILED → 직접 확인 필요 (원래 파일 백업: ${LOG#$PROJECT/}/orig)"; else echo "$1"; fi; }
# 중단(Ctrl-C/kill) 시: 게시 도중이면 일부만 새 파일인 상태가 남음 → 전부 실행 전 상태로. 게시가 다 끝나면 해제
on_interrupt() {
  trap - INT TERM HUP
  say "중단됨 → 최종 경로를 실행 전 상태로 되돌림"
  for o in "${OUTS[@]}"; do rm -f "$PROJECT/$o.tmp-$RUN_ID"; done
  restore_outputs
  fail "중단 → $(restored_msg '최종 경로는 실행 전 상태') (staging: $STAGE_REL, 로그: ${LOG#$PROJECT/})" 130
}
trap on_interrupt INT TERM HUP

{
  cat <<EOF
You are an image-asset generator for this project. Follow these rules strictly.

1. Use the \$imagegen skill in its DEFAULT built-in mode: call the built-in image generation tool \`image_gen.imagegen\` once per requested file. Do NOT use the scripts/image_gen.py CLI fallback, do NOT use OPENAI_API_KEY, do NOT draw images with code/SVG/canvas.
2. The built-in tool saves into \$CODEX_HOME/generated_images/. After generating, COPY the final image to EXACTLY these project-relative STAGING paths (create folders if needed). Never write to assets/ or anywhere else; a script publishes the files after validation:
EOF
  for o in "${OUTS[@]}"; do echo "   - $STAGE_REL/$o"; done
  if [ "$TRANSPARENT" = 1 ]; then
    echo "3. Background MUST be genuinely transparent (real alpha channel). Never paint a checkerboard. Preserve the generated alpha; output PNG."
  else
    echo "3. Output PNG."
  fi
  cat <<EOF
3b. Copy the generated file byte-for-byte. Do NOT resize, crop, re-encode or convert it, even if the spec mentions a pixel size (sizes in the spec are guidance for the image tool only; Claude post-processes later).
4. Do NOT modify any other file in the repository (no source code, no docs, no existing assets). Only write the staging files listed above.
5. If the image tool fails or is unavailable, stop and report the exact error. Do not fall back to another method.
6. Finish with a short report: for each file, the staging path, the source path under generated_images, and the exact prompt you used.

--- ASSET SPEC ---
EOF
  cat "$SPEC"
} > "$LOG/prompt.txt"

say "run: $RUN_ID  (log: ${LOG#$PROJECT/})"
START=$(date +%s)
# -i와 경로를 배열 원소로 따로 넣어야 프로젝트 경로에 공백이 있어도 안 쪼개짐. 빈 배열은 bash 3.2 set -u 대비 ${A[@]+...} 형태로 펼침
IMG_ARGS=()
for r in ${REFS[@]+"${REFS[@]}"}; do [ -f "$PROJECT/$r" ] || fail "참고 이미지 없음: $r" 2; IMG_ARGS+=(-i "$PROJECT/$r"); done
codex "${CODEX_ARGS[@]}" ${IMG_ARGS[@]+"${IMG_ARGS[@]}"} -o "$LOG/last_message.txt" - < "$LOG/prompt.txt" > "$LOG/events.jsonl" 2> "$LOG/stderr.log"
RC=$?
say "codex exit=$RC  ($(( $(date +%s) - START ))s)"

# ---------- 검증 (아직 최종 경로는 안 건드림) ----------
STATUS=0
[ "$RC" = 0 ] || { say "NG: codex 비정상 종료 (exit=$RC)"; STATUS=1; }
# 내장 image_gen 호출은 --json 이벤트에 안 찍힘(0.169.0 확인) → 실행 중 generated_images에 새로 생긴 파일로 판단
GEN_NEW="$(find "$GEN_DIR" -type f -newer "$LOG/prompt.txt" 2>/dev/null)"
if [ -n "$GEN_NEW" ]; then
  say "tool: 내장 image_gen 결과 $(echo "$GEN_NEW" | wc -l | tr -d ' ')개 생성됨"
  echo "$GEN_NEW" > "$LOG/generated_sources.txt"
else
  say "WARN: generated_images에 새 파일 없음 → image_gen을 안 썼을 수 있음"; STATUS=1
fi

for o in "${OUTS[@]}"; do
  st="$STAGE/$o"
  FLAG=""; [ "$TRANSPARENT" = 1 ] && FLAG="--expect-transparent"   # bash 3.2: 빈 배열 + set -u 는 unbound 에러
  if [ ! -f "$st" ]; then say "NG: staging에 없음: $STAGE_REL/$o"; STATUS=1; continue; fi
  SRC_MATCH="no"   # 경로에 공백이 있어도 안 쪼개지게 한 줄씩 읽음 (for g in $GEN_NEW 는 단어 분리됨)
  while IFS= read -r g; do [ -n "$g" ] && cmp -s "$g" "$st" && SRC_MATCH="$g"; done <<<"$GEN_NEW"
  if [ "$SRC_MATCH" = "no" ]; then
    say "NG: $o 가 이번 실행에서 생성된 이미지와 일치하지 않음 (리사이즈·변환됐거나 다른 파일)"; STATUS=1
  else
    say "source: $SRC_MATCH"
  fi
  # shellcheck disable=SC2086
  if node "$SKILL_DIR/scripts/check_image.mjs" "$st" $FLAG > "$LOG/check-$(basename "$o").json"; then
    say "OK: $o (staging)"
  else
    say "NG: $o"; STATUS=1
  fi
  cat "$LOG/check-$(basename "$o").json"
done

if ! { snapshot > "$LOG/after.sha" && [ -s "$LOG/after.sha" ]; }; then say "FAIL: 실행 후 작업 폴더 스냅샷 실패 → 무단 변경 여부 확인 불가"; STATUS=1; fi
STRAY="$(diff "$LOG/before.sha" "$LOG/after.sha" | grep -E '^[<>]' | sed -E 's/^[<>] [0-9a-f]+  //; s/^[<>] MISSING  //' | sort -u || true)"
if [ -n "$STRAY" ]; then say "FAIL: staging 밖 파일이 생기거나 바뀜 (Codex가 건드림?):"; echo "$STRAY"; STATUS=1; fi

if [ "$STATUS" != 0 ]; then
  say "---- stderr tail ----"; tail -20 "$LOG/stderr.log"
  say "---- last message ----"; cat "$LOG/last_message.txt" 2>/dev/null
  restore_outputs
  fail "생성 또는 검증 실패 → $(restored_msg '최종 경로는 실행 전 상태 유지') (staging: $STAGE_REL, 로그: ${LOG#$PROJECT/})"
fi

# ---------- 게시: 기존 파일 백업 → 임시 이름으로 복사 → rename. 하나라도 실패하면 전부 되돌림 ----------
PUBLISHED=()
rollback() {
  for p in ${PUBLISHED[@]+"${PUBLISHED[@]}"}; do
    restore_one "$p"; say "rollback: $p"
  done
}
for o in "${OUTS[@]}"; do
  dst="$PROJECT/$o"; tmp="$dst.tmp-$RUN_ID"
  if mkdir -p "$(dirname "$dst")" && cp "$STAGE/$o" "$tmp" && mv -f "$tmp" "$dst" && cmp -s "$STAGE/$o" "$dst"; then
    PUBLISHED+=("$o"); say "published: $o"
  else
    rm -f "$tmp"; PUBLISHED+=("$o"); rollback; fail "게시 실패: $o → $(restored_msg '전부 되돌림') (원본: ${LOG#$PROJECT/}/orig)"
  fi
done
trap - INT TERM HUP # 전부 게시 완료 → 이제 중단돼도 되돌리지 않음
rm -rf "$STAGE"
say "---- codex report ----"; cat "$LOG/last_message.txt"
say "DONE"
