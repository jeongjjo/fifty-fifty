#!/usr/bin/env bash
# 외부 공유용 배포본 dist/ + dist.zip 생성 (Netlify Drop 등에 폴더째 올림)
# 내용: index.html + game.js + game.js가 실제로 불러오는 에셋만 (안 쓰는 원본·구버전 에셋은 제외)
# 사용: bash tools/build_dist.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
node --check game.js
# game.js가 불러오는 경로: 문자열 리터럴 'assets/...' + IMG_FOOD 키마다 윗면/단면
ASSETS="$(node -e '
const s = require("fs").readFileSync("game.js", "utf8"), out = new Set();
for (const m of s.matchAll(/[\x27"](assets\/[^\x27"$`]+\.(?:png|jpe?g|webp))[\x27"]/g)) out.add(m[1]);
const blk = s.slice(s.indexOf("const IMG_FOOD = {"), s.indexOf("\n};", s.indexOf("const IMG_FOOD = {")));
for (const m of blk.matchAll(/^\s{2}(\w+): \{ rect:/gm)) { out.add(`assets/foods/game/${m[1]}_top.png`); out.add(`assets/foods/game/${m[1]}_section.jpg`); }
console.log([...out].join("\n"));')"
rm -rf dist dist.zip; mkdir -p dist
cp index.html game.js dist/
n=0; while IFS= read -r a; do
  [ -f "$a" ] || { echo "없는 에셋: $a (game.js가 불러오는데 파일이 없음)" >&2; exit 1; }
  mkdir -p "dist/$(dirname "$a")"; cp "$a" "dist/$a"; n=$((n + 1))
done <<< "$ASSETS"
(cd dist && zip -qr ../dist.zip .)
echo "dist/ : index.html, game.js + 에셋 ${n}개 ($(du -sh dist | cut -f1)), dist.zip $(du -h dist.zip | cut -f1)"
