---
name: codex:imagegen
description: Codex CLI의 내장 이미지 생성(imagegen 스킬 + image_gen 도구)으로 게임 이미지 에셋을 만들어 프로젝트 assets/에 저장하고 크기·투명도를 검증한다. "이미지 만들어줘", "에셋 생성", "스프라이트/텍스처 생성", "/codex:imagegen" 요청에 사용. 코드 수정은 하지 않는다.
argument-hint: "<자연어 에셋 요청> (예: 사과 윗면이랑 단면 만들어줘)"
allowed-tools: Bash, Read, Write
---

# /codex:imagegen — Codex로 이미지 에셋 생성

역할: **Claude** = 요구사항을 스펙으로 정리 → Codex 실행 → 결과 검토/보고.
**Codex** = 내장 `image_gen` 도구로 생성 후 지정 경로에 복사만. 게임 소스는 건드리지 않는다.

요청: $ARGUMENTS

## 절차

1. **스펙 정리** — 요청을 에셋 단위로 쪼갠다.
   - 각 에셋마다: 파일 경로, 용도(`top`/`section`/`ui`/`fx`), 시점, 투명 여부.
   - 기본값: 경로 `assets/<category>/<name>.png`, 투명 배경(절단면 텍스처 제외), 화풍은 `style-guide.md`의 공통 블록.
   - 절단 가능한 음식이면 윗면/절단면 두 파일로 나눈다(사용자가 하나만 원하면 그것만).
   - 대상 파일이 이미 있으면 덮어쓰지 말고 `-v2` 이름을 쓴다(사용자가 교체를 명시하면 `--overwrite`).
   - 결정적으로 막히는 정보가 없으면 묻지 말고 기본값으로 진행.

2. **스펙 파일 작성** — `.imagegen/specs/<name>.txt`에 Codex imagegen 스키마로 쓴다. 에셋 1개 = 스펙 1개 = 실행 1번 (투명/불투명이 섞이면 분리).
   ```
   Use case: stylized-concept
   Asset type: top-down game sprite for a food-cutting mobile game (object top surface)
   Primary request: a whole red apple
   Subject: one apple, stem at the right
   <style-guide.md 공통 스타일 블록>
   Composition/framing: strict orthographic top-down view, camera directly above, no perspective; centered; ~8% padding
   Avoid: cast shadow, cutting board, plate, text, watermark, checkerboard pattern
   ```

3. **실행** (Bash, `run_in_background: true` 권장 — 1장에 1~3분):
   ```bash
   bash ".claude/skills/codex:imagegen/scripts/run.sh" \
     --spec .imagegen/specs/apple_top.txt --out assets/foods/apple_top.png --transparent
   ```
   - 처음 쓰거나 환경이 바뀌었으면 먼저 `run.sh --check --probe`로 점검(이미지 생성 안 함).

4. **검증** — 스크립트 출력의 JSON 확인 후, `Read`로 이미지를 직접 열어 눈으로 본다.
   - 시점이 정확한 탑뷰인지, 원근/옆면이 보이지 않는지
   - 배경 투명(`transparentOk: true`), 체커보드를 그려 넣지 않았는지
   - 텍스트/워터마크/소품 없는지, 가장자리 잘림 경고 없는지
   - 기존 에셋과 화풍·조명 일관성
   - 문제 있으면 스펙에 **한 가지만** 고쳐 `-v2`로 재실행 (최대 2회, 그 이상은 사용자에게 보고)

5. **보고** (짧게):
   | 파일 | 크기(px) | 투명 | contentBBox | 결과 |
   - 성공/실패, 사용한 최종 프롬프트(스펙 경로), 로그 경로(`.imagegen/logs/<run>/`)
   - 판정 다각형과 외곽 차이가 생길 수 있음을 한 줄로 언급(적용 시 `contentBBox` 기준 정렬).

## 실패 시

`.imagegen/logs/<run>/`에서 순서대로 확인하고 원인을 보고한다.
- `stderr.log` — CLI 오류, 인증 만료(`codex login` 필요), 네트워크
- `events.jsonl` — Codex가 실제 `image_gen`을 호출했는지, 도구 오류 메시지
- `last_message.txt` — Codex 최종 보고(복사 실패, 정책 거부 등)
- 실패하면 최종 경로(assets/…)는 실행 전 상태 그대로다. Codex 결과물은 `.imagegen/staging/<run>/`에 남아 있으니 거기서 확인
- 스크립트가 실패로 막는 경우: 출력이 이번 실행 원본과 불일치(복사 실패), 요청 외 파일 변경(내용 해시 비교), 투명 요구인데 PNG 아님, probe에서 스킬/도구 false
- 흔한 원인: 로그인 만료 / 사용량 한도 / 파일이 `$CODEX_HOME/generated_images`(기본 `~/.codex`)에만 있고 복사 안 됨(이 경우 그 경로에서 직접 확인 후 사용자 확인 받고 복사) / 투명 배경 미적용

## 금지

- `OPENAI_API_KEY` / `scripts/image_gen.py` CLI 폴백 사용 금지 (사용자가 명시 요청할 때만).
- Codex에게 게임 코드 수정 지시 금지. 에셋을 게임에 적용하는 건 Claude가 별도 작업으로.
- `--dangerously-bypass-approvals-and-sandbox` 사용 금지.

## 참고

- 화풍/시점/파일명 규칙: `style-guide.md`
- 실행 스크립트: `scripts/run.sh` (옵션은 파일 상단 주석)
- 검증 스크립트: `scripts/check_image.mjs <file> [--expect-transparent]`
- Codex 쪽 원본 지침: `~/.codex/skills/.system/imagegen/SKILL.md`
