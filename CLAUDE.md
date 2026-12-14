# 반띵! (vibe_app)

위에서 내려다본 도마 위 물체를, 칼 위치를 직접 정해 면적 기준 정확히 반으로 자르는 모바일 웹 게임.
도전 모드(목숨 3개·단계별 난이도) + 연습 모드(무제한). 영어 제목/저장소: Fifty-Fifty (`jeongjjo/fifty-fifty`, 공개).
방향: 웹(Netlify → itch.io)으로 재미 검증 → 스팀 얼리액세스 저가(뱀파이어 서바이버즈 경로). 광고·방치형은 보류. 본편 설계는 `DESIGN.md`.

- 스택: 순수 HTML5 Canvas + JS (빌드/의존성 없음). `index.html` + `game.js`
- 실행: `python3 -m http.server 8000` → 같은 와이파이 폰에서 `http://<맥IP>:8000`. 특정 음식만: `?food=식빵` (쉼표로 여러 개, 이미지 에셋 적용된 음식만: `?food=img`)
- 검증: `node --check game.js` + `node tests/score.test.mjs`(점수·근소 차이·저장 마이그레이션·배너) + `node tests/cut.test.mjs [음식이름] [--tex]` (DOM 스텁 위에서 실제 game.js로 세로/가로/대각/가장자리/빗나감 절단 → 면적 보존·NaN·음수 반지름·조각 겹침·도마 이탈 검사. `--tex`=이미지 로드 성공, 없으면 실패 경로)
- 출시 계획(화면 구성·결제·광고·스토어·서버): `ROADMAP.md`
- 본편 설계(여행 모드 = 칩×배수 시너지 로그라이크, 칼 예리도·가이드 선 빌드 축, 웹→itch.io→스팀 얼리액세스): `DESIGN.md` (초안, 구현 5단계)
- Netlify 무료 공개 사이트는 오른쪽 아래에 "Powered by Netlify" 배지를 자동으로 붙임(별도 프레임이라 CSS로 못 옮김, 설정 Project configuration > General > Powered by Netlify badge, 무료면 잠겨 있을 수 있음). `*.netlify.app`에선 `HOST_BOTTOM`(52px)만큼 아래 UI를 올려 슬라이더를 피함. 배지를 끈 경우 `?nobadge=1`.
- 외부 공유용 배포본: `bash tools/build_dist.sh` → `dist/`(+`dist.zip`) = `index.html` + `game.js` + `game.js`가 실제로 불러오는 에셋만(문자열 경로 + `IMG_FOOD` 키에서 자동 수집, 없는 파일이면 실패). Netlify Drop에 폴더째 올림. 코드/에셋 바꾸면 다시 만들어야 함(gitignore).
- 웹 버전(Artifact): https://claude.ai/artifact/9TkxJytAzRYZMaQuJ2pkPJ — 래퍼 페이지는 스크래치패드, `game.js`는 이 저장소 파일을 그대로 올림

## Git (개인 프로젝트)
- 원격: `https://github.com/jeongjjo/fifty-fifty` (공개, `main`). **회사 계정·회사 이메일 사용 금지.**
- clone 후 이 저장소에만: `git config user.name jeongjjo` / `git config user.email 33612045+jeongjjo@users.noreply.github.com` (GitHub noreply). 전역 gitconfig가 회사 계정인 컴퓨터라 local 설정이 필수.
- gh에 회사 계정도 로그인돼 있으면 push 전 `gh auth switch -h github.com -u jeongjjo` (+ `gh auth setup-git`).
- 공개 저장소라 출처 불명 참고 이미지(`.imagegen/refs/`)는 gitignore. 필요하면 컴퓨터 간 직접 복사.

## 새 컴퓨터 세팅
1. Claude Code 설치·로그인. 전역 규칙(`~/.claude/CLAUDE.md`: 반말·CHANGELOG·Codex 커맨드 목록)은 저장소에 없으니 필요하면 복사. Claude 메모리(`~/.claude/projects/...`)도 기기별이라 따라오지 않음 → 중요한 규칙은 이 파일에 둔다.
2. Codex CLI 설치 후 `codex login` (**ChatGPT 계정**, API 키 불필요). Claude Code `/plugin`에서 openai-codex 플러그인 설치(`/codex:review` 등, 기기별).
3. Node.js(테스트·이미지 검증), python3(임시 서버·도구), 브라우저(Edge/Chrome, 헤드리스 캡처). macOS 전제: `check_image.mjs`의 비PNG 크기 확인이 `sips` 사용, `run.sh`는 bash 3.2 호환. Windows면 WSL 권장.
4. clone → 위 Git 설정 → 확인:
   - `node --check game.js && node tests/score.test.mjs && node tests/cut.test.mjs 식빵 --tex`
   - `bash ".claude/skills/codex:imagegen/scripts/run.sh" --check --probe` (이미지 생성 연동, 생성 안 함)
   - `bash tools/shot.sh title 'U(30);'` → `.shots/title.png`

## 도구 (`tools/`)
- `node tools/food_outline.mjs <원본 top.png> [--size 2] [--tol 0.004]`: 윗면 알파 → 판정 외곽선 + 이미지 자리. 출력 한 줄을 `IMG_FOOD`에 붙임(IoU 0.98 미만이면 경고: 오목한 모양은 레이 방식으로 못 땀).
- `bash tools/shot.sh <이름> '<JS>' [폭,높이] [배율]`: 헤드리스로 게임 한 장 캡처 → `.shots/`. JS에서 `U(n)`(시뮬), `R(n)`(실제 루프: 캠·슬로모션 반영), `aimPerfect()` 사용 가능. 서버는 임시 포트로 스스로 띄움.
- `bash tools/gif.sh [음식]`: 퍼펙트 캠 GIF(24fps, 소리 없음) → `.shots/`. Pillow는 `tools/.venv`에 자동 설치.
- `bash tools/build_dist.sh`: 배포본.
- 출력물 `.shots/`, `tools/.venv/`는 gitignore.

## 이미지 에셋
- `/codex:imagegen` 스킬(`.claude/skills/codex:imagegen/`)로 Codex 내장 image_gen 호출 → `assets/` 저장 + 검증. 규칙은 그 안의 `style-guide.md`.
- 실행 로그 `.imagegen/logs/`(gitignore), 스펙 `.imagegen/specs/`(커밋).
- 게임에서 쓰는 건 경량본 `assets/<food>/game/` (원본은 생성 결과 보관용). `TEX`/`loadTex`/`texReady`/`texPattern`: 로드 실패·미완료면 기존 도형/단색으로 대체.
- 이미지 음식(오렌지·토마토·수박·레몬): `IMG_FOOD[name]` = 윗면 알파에서 뽑은 판정 외곽선(지름 2) + 이미지 자리 `rect`. `imgParts`가 윗면 이미지가 준비됐으면 그 외곽선 1개, 아니면 기존 도형 parts를 돌려줌(판마다 `spawnFood`가 호출 → 늦게 로드돼도 다음 판부터 적용). 윗면 `TOP.imgTop`(반전 판에선 이미지 되돌림), 단면 `SEC.imgSec`(단위 원 -1~1에 `<name>_section.jpg`, 없으면 `fb` 패턴). 단면 이미지는 자체 명암이 있어 넘어진 면 그라데이션을 약하게. 단면은 실사풍(토마토 단면)을 `--ref`로 넣어 생성해야 톤이 맞음(오렌지 v1은 굵은 흰 선 클립아트풍이라 교체). 새 원형 과일은 `IMG_FOOD`에 한 줄 + 음식 정의 `pat`/`img`/`fb`만 바꾸면 됨. 외곽선 추출: `node tools/food_outline.mjs assets/foods/<name>_top.png` (결과 `assets/foods/<name>_top.outline.json`, 표준출력 = `IMG_FOOD` 한 줄).
- 식빵 = 슬라이스 한 장: `SLICE_OUTLINE` = `bread_slice_top.png` 알파에서 뽑은 판정 폴리곤 → 이미지와 판정 모양 일치. 윗면은 `TOP.sliceTop`이 패턴 좌표계에 이미지를 그려 폴리곤으로 clip하니 잘린 조각도 원래 텍스처 좌표 유지. 얇아서 단면 띠 없음(`sec.band: false`).
- 화면 스타일(시안 `.imagegen/refs/style_mockup_toast.png`): 배경 `assets/bg/game/table.jpg`(cover, 위 기준), 입체 도마(코드: 옆면 두께 `T`), HUD 알약(`pill`), 둥근 글꼴 `FONT_FUN`(Google Fonts 'Jua', index.html), 결과 배지 `drawBadge`(등급별 `pal`/`line`/`burst`), 효과선 `drawPop`. 세로 배치: 점수·콤보 → 비율 바(y=safeTop+118S) → 도마(y0=safeTop+146S, 배지는 y0+46S 고정, 음식 중심 bh×0.52) → 각도 슬라이더.

## 구조 (game.js)
- `FOODS`: 위에서 본 단위 좌표 다각형. `main: true` 파트만 면적 판정. `sec`=넘어졌을 때 단면, `fx`=파편 종류(`FX`), `sound`.
- `spawnFood`: 매 판 랜덤 회전 + 좌우 반전 → 비대칭 물체의 정답 위치가 매번 바뀜. 크기는 `size`(실제 cm)를 (size/30)^0.3으로 압축 반영.
- 칼 = `(d, phi)`: 물체 중심에서 법선 (cosφ,sinφ)로 d 떨어진 직선. `knifeFrame()`이 칼 좌표계(u=법선, v=날)를 줌.
- `cutBody(b, F)`: 칼 좌표계로 돌려 u=0에서 Sutherland–Hodgman 클리핑 → 조각은 각도 φ인 몸체라 로컬에선 항상 세로 절단선(`cutX`). 그래서 단면/넘어짐 코드는 각도와 무관.
- `sec.lean`(지금 게임 음식엔 없음, 각진 물체용 범용 기능. 테스트는 '테스트산형빵' 고정 데이터로 검증): 넘어가지 않는 물체가 벌어지며 바깥으로 기울었다 `LEAN_REST`로 안착(`leanAngle`). `geom()`이 잘린 선에서 조각 안쪽으로 D·sinθ 폭 단면을 만들고 `drawLeanFace`가 속살 텍스처+껍질 테두리로 그림. 단면은 칼선이 실제로 빵을 지난 구간마다 따로(`cutSpans` → `h.secs`), 폭은 그 구간 조각 폭×0.85로 제한하고 그릴 때 조각 모양으로 한 번 더 clip.
- 2.5D 물리 `stepBody`: z(높이)+중력으로 튀어오름, 착지 시 바닥 마찰, 도마 가장자리 AABB 충돌(반발 0.15). 구형(`sec.tip`)만 `tip`(0→1)으로 기울며, `geom()`은 껍질을 그대로 두고 단면 타원을 잘린 선 중심으로 그림.
- 칼 이미지: `assets/knife/game/knife.png`(위에서 본 세운 칼 = 날은 등만 보이는 가는 띠). `knifeImage`가 날 구간(`KNIFE_IMG.tip~bolster`)만 칼 길이 `2·knife.half`로 세로 늘리고 볼스터+손잡이는 고정 `handle`(130S). 그림자는 실루엣 캐시(`knifeShadow`). 도마는 `assets/board/game/wood.jpg` 반복 패턴 + 코드로 그린 모서리·그늘.
- 칼: 높이 `knife.h`(1=공중, 0=도마). 크기+그림자 오프셋으로 높이 표현. windup → drop → stuck → rise, 닿는 순간 `impact()`.
- 조작: 칼날에 수직 성분만 쓰는 상대 드래그(속도 가속: 느리면 0.3배), 각도는 하단 슬라이더/두 손가락 비틀기/Q·E(0° 근처 스냅). 짧은 탭(<6px, <300ms)=자르기. 결과는 탭할 때까지 유지.
- 판정: PERFECT ≤0.3%p, GREAT ≤1, GOOD ≤2.5, 아쉽다 ≤5. 콤보는 GREAT 이상.
- 점수: 등급과 별개로 오차 연속값 `cutScore(diff)` = 1000×(1−diff/5)² (0.3→884, 1→640) × `comboMult`(1+0.25(n−1), 최대 ×3). `nearMiss`가 바로 위 등급까지 남은 오차가 작으면 배지 둘째 줄을 "GREAT까지 0.11%p!"로. 기록 배너(`drawBanners`): 🏆 음식별 최소 오차 갱신(`stats.foodBest`, 처음 자른 음식은 기록만), 👑 이번 게임에서 이전 최고 점수 첫 돌파 1회. HUD 점수는 `shownScore`로 카운트업.
- 모드: 타이틀 [도전 모드]/[연습 모드](`titleBtns`). 연습 = 목숨·시간·단계 없음, 최고 점수 안 바뀜, 우상단 '메뉴'로 타이틀(`toTitle`). 도전 = 목숨 `LIVES_MAX`(3): 목표 대비 오차 > `LIFE_LOSS_DIFF`(2.5%p) 또는 시간 초과면 −1, PERFECT +1(최대 3). 0이면 결과 탭(`advance`) → `gameOver()` → `state 'over'`(`drawOver`, `overBtns`). 단계 `STAGES`(판 수 `from` 기준, `stageFor`/`curStage`): 판 시작 각도 `start`(`nextRound`): 1~10판 `zero`=매 판 0°로 리셋+0° 자동 맞춤(`snapAngle`), 10초 / 11~ `tilt`=±10~30° 무작위로 기울어진 채 시작, 직접 돌려 맞춤, 7초 / 21~ `lock`=±15~60° 무작위 + 돌리기 금지(`rotateKnife`·`snapAngle`가 무시, 슬라이더 흐리게+🔒) / 31~·41~도 `tilt`. 연습은 `keep`(직전 각도 유지) / 31~ 물체 좌우 이동+살짝 회전(`food.move`, 칼 범위 `dMax`도 그만큼 넓힘) / 41~ 목표 비율 40·30 + 5초. 목표 비율 판정은 `targetDiff`(어느 쪽이 작은 조각이든 가까운 목표 기준, `result.goal`이 비율 바 기준선).
- 동전(`stats.coins`, 스킨용 영구 재화, DESIGN.md 런 안 '코인'과 별개): 도전 모드만. `cutCoins`(등급 100/30/10 + 50.00 컷 +200 + GREAT 이상 남은 초×5, 피버 ×2)를 `impact`에서 바로 저장, 게임 오버 때 점수×1%. 피버 = `inFever()`(콤보 배수 최대 ×3) → 판정·시간은 그대로, 연출(`feverShown`, `drawFeverEdge`, 칼 불씨)과 동전 배수만. 동전 아이콘은 이모지 대신 `coinIcon`/`coinText`.
- 칼 상점(`KNIVES`, `state 'shop'`, `openShop`/`shopAct`/`closeShop`): 칼 = 장점+대가 사이드그레이드(`fx`: time/score/perfect/comboMax/coin/lives). 칼 효과는 반드시 헬퍼로 읽기: 등급 `gradeFor(diff)`(`GRADES.find(gr => diff <= gr.max)` 직접 쓰면 사시미칼 무시), `perfectMax`/`gradeMax`/`comboCap`/`livesMax`/`stageTime`/`scoreMul`/`coinMul`. `stats.knives`(보유, 'basic' 항상)·`stats.knife`(장착)·`stats.bestKnife`. 게임 속 칼 = 원본 칼 이미지에 `look`(날/손잡이 덧칠, `bw` 날 폭) → `knifeSkin` 캐시. 상점 아이콘 `assets/knife/game/icon_<id>.png`(없으면 `drawKnifeIcon` 코드 그림).
- 한 번에 한 탭만 플레이(`claimTab`, Web Locks `PLAY_LOCK`): 탭마다 게임이 따로 돌며 저장값을 통째로 덮어쓰므로 두 탭이면 동전·구매가 사라짐. 먼저 연 탭이 잠금을 쥐고, 나중 탭은 `game.blocked`(업데이트 정지·입력 무시·`saveStats` 안 씀) + '다른 탭에서 플레이 중' [이 탭에서 하기](`stealTab`). 넘겨받기는 steal이 아니라 협조형: 먼저 줄을 서고 BroadcastChannel로 '놓아줘' → 플레이 중 탭이 먼저 `game.blocked`(저장 중단) 후 잠금을 놓음(`onTabMsg`) → 새 탭이 얻고 최신 저장값을 읽음. steal로 바로 빼앗으면 이전 탭은 거부 통지를 처리할 때까지 계속 저장할 수 있어 새 탭이 읽은 뒤의 구매가 덮어써짐. 응답 없는 탭이면 `TAKE_WAIT`(1.5초) 뒤에만 steal, BroadcastChannel 없으면 바로 steal. 줄에 다른 탭이 앞서 있으면 `tabYield`로 잠금을 얻자마자 누른 탭에 양보. 빼앗긴 탭은 줄 서서 대기(`loseTab`), 앞 탭이 닫히면 이어받음. 잠금을 얻을 때(`takeTab`) 저장값을 다시 읽음. 가져오기 전 내 옛 대기 요청을 `AbortController`로 취소해야 함(안 하면 그 요청이 다른 탭 앞에 남음). Web Locks 미지원 브라우저는 제한 없음, 대신 `storage` 이벤트로 다른 탭 저장값을 메모리에 반영(안 하면 순차 저장만으로도 다른 탭 구매가 덮어써짐. 동시 저장은 못 막음). 매 저장 전 다시 읽기(syncStats)는 쓰지 않음: 저장 실패 후 옛 저장본으로 되돌아가 방금 번 동전이 사라짐 → `saveStats`는 실패해도 메모리 유지, 성공 여부 반환(구매 안내). 진행 중 게임의 칼은 `startGame`에서 `game.runKnife`로 고정(`knifeDef()`는 타이틀·상점에서만 장착 칼). 테스트는 `lockHub()`(steal 거부 통지는 다음 작업 큐에서)·`busHub()`로 탭 여러 개를 흉내.
- 상점 입력은 `pointerdown`에서 대상만 기억(`shopPress`)하고 `pointerup` 때 같은 대상·12S 미만 이동이면 실행 → 끌어서 취소 가능. 테스트 하네스는 캔버스 리스너를 `__on['cv:<type>']`에 모음.
- 저장(`banddeng_v2` 키, `stats.v`=`STATS_V`): 버전이 다르면 `bestScore`만 초기화(v3에서 판당 최대 100→1000점이라 비교 불가). 나머지 기록은 유지.

## 함정
- 판정은 "폭"이 아니라 "면적" 기준. 비대칭 물체는 bbox 중앙이 50%가 아님 (의도된 난이도).
- 넘어진 반구는 "껍질 원래 모양 + 잘린 선 중심의 단면 타원"으로 그려야 한 덩어리로 보인다. 껍질을 눌러 단면 바깥에 따로 붙이면 한 점에서만 맞닿아 4등분처럼 보였음.
- 원기둥/각진 물체(당근·오이·바나나·가지·치즈·식빵)는 실제로 넘어가지 않으므로 tip 없음.
- 기울어진 반쪽 두 개 + 단면이 도마 폭에 들어가야 해서 가장 큰 수박 지름 = min(W×0.46, 도마높이×0.42). 키우면 조각끼리 겹침(수박 0°에서 간격 ~10px로 이미 빠듯). 벽 반발을 키우면 튕겨 돌아와 겹침.
- 바나나처럼 오목한 물체는 무게중심이 물체 밖일 수 있음. d 범위는 중심에서 main 꼭짓점 최대거리×1.08로 잡아 항상 전체를 덮음.
- `TIP_MAX`(≈65°): 90°면 단면이 정면 원판으로 보여 어색함.
- 캔버스 `ellipse/arc`는 음수 반지름이면 예외 → 화면이 멈춤. 반지름 계산 바꿀 때 주의.
- 강체 생성 시 각도 0 가정 → 패턴 원점(`po`, `rot`, `flip`)을 로컬로 옮기는 방식. 한 번만 자른다는 전제.
- Codex가 이미지 생성·복사를 다 마친 뒤 마지막 응답에서 정책 필터 오탐("Invalid prompt: ... flagged")으로 exit 1 날 수 있음 → `run.sh`는 규칙대로 게시 안 함(staging엔 남음). 같은 스펙으로 다시 돌리면 대개 통과(레몬 단면에서 겪음).
- `codex exec`에 프롬프트 인자를 주고 stdin을 안 닫으면 stdin을 기다리며 멈춘다 → `</dev/null` 필수 (Bash 도구 환경에서 재현).
- `set -o pipefail` + `codex ... | grep -q`는 grep이 먼저 끝나 SIGPIPE로 실패 판정 → 출력을 변수에 먼저 담고 grep.
- Codex 내장 `image_gen` 호출은 `codex exec --json` 이벤트에 안 찍힌다(0.169.0) → `run.sh`는 `~/.codex/generated_images`에 새로 생긴 파일과 결과를 `cmp`로 대조해 판정.
- macOS bash 3.2에서 `set -u` + 빈 배열 `"${A[@]}"`는 unbound 에러 → 옵션 플래그는 문자열 변수로.
- image_gen은 "5:3"이라고 해도 둥근 직사각형을 길게(2.3:1) 뽑는 경향 → "짧고 뭉툭한 덩어리" + 캔버스 px 단위 목표 크기를 명시하면 1.93:1까지 개선. 남은 차이는 bbox→폴리곤 bbox로 늘려 맞춤.
- 생성 이미지의 투명 픽셀 RGB에는 주황 glow가 남아 있음(알파 0이라 안 보임). 미리보기 툴이 알파를 무시하면 배경이 있는 것처럼 보이니 `check_image.mjs` 수치로 판단.
- 식빵 슬라이스 이미지는 폴리곤이 좌우 반전돼도 반전하지 않는다(하이라이트가 항상 왼쪽 위 = 게임 조명). 패턴 좌표계 자체가 `scale(k·flip, k)`로 반전돼 있으니 `TOP.sliceTop(c, p)`에서 `p.flip < 0`이면 `scale(-1,1)`로 되돌려 그려야 함(안 하면 반전 판에서 하이라이트가 오른쪽으로 감). 외곽선 좌우대칭 IoU 0.989라 가능. 비대칭 이미지 음식을 추가하면 이 방식은 못 씀.
- 헤드리스 Edge/Chrome `--screenshot`은 캔버스가 비어 찍힘 → `cv.toDataURL()`을 DOM에 넣고 `--dump-dom`으로 꺼내야 함. 게임 루프는 `requestAnimationFrame`을 먼저 막고 `update(1/60)`을 직접 돌려 시점 고정(`tools/lib/headless.sh`가 이 방식). 데이터 URL은 수 MB라 명령 인자로 넘기면 ARG_MAX에 걸림 → 파일로. `flash`(번쩍임)는 `frame()`에서만 줄어서 `U()`만 돌리면 화면이 밝게 남음 → 캡처 땐 `flash = null`.
- 웹 Artifact 버전은 `game.js`만 올리므로 이미지가 없어 식빵이 기본 도형으로 나온다(대체 경로). 이미지까지 보이려면 `assets/*/game/*`도 같은 경로로 함께 올려야 함.
- 오목한 도형(산형 식빵 봉우리)을 Sutherland–Hodgman으로 자르면 결과 다각형은 칼선 위 0면적 다리로 이어진 한 덩어리가 된다. 단면을 현 전체(첫 교차~끝 교차)로 그리면 봉우리 사이 빈 공간에 속살이 칠해짐 → 교차 구간별로 만들어야 함. `tests/cut.test.mjs`의 '긴 변 평행 얕게' 케이스가 이 회귀를 잡는다.
- `run.sh`의 무단 변경 감지는 git 상태 라벨이 아니라 파일 내용 해시(`snapshot`)로 비교한다. 파일 목록은 `git ls-files -z`로 받아야 함: 기본 출력은 한글 등 비ASCII 경로를 `"\355..."`로 인용해 그 이름으로는 파일을 못 찾아 MISSING만 찍히고 변경을 놓침.
- `run.sh` 기존 출력 백업은 실패하면 Codex 실행 전에 중단. 복구는 백업 유무가 아니라 `existed.txt`(원래 있던 출력 목록)로 "원래 없던 파일"을 판단 → 백업이 없다고 원본을 지우지 않음. 이미 M인 파일을 또 고치면 라벨이 안 바뀌기 때문. 요청한 `--out` 경로는 포함(Codex는 staging에만 써야 함), 제외는 `.imagegen/logs/`·`.imagegen/staging/`·`.DS_Store`뿐. 목록은 `git ls-files -z -co`(`--exclude-standard` 없이 → gitignore된 `dist/` 등도 감시). 복구(`restore_one`)는 상위 폴더가 지워졌으면 다시 만들고 복사 후 `cmp`로 확인, 원래 없던 출력 자리에 폴더 등이 남아 안 지워져도 `RESTORE_FAILED`(rm -rf는 안 함). 스냅샷은 해시 실패 시 비정상 종료하고, 실행 전 스냅샷 실패·빈 목록이면 생성 전에 중단, 실행 후 실패면 검증 실패. 실패하면 `RESTORE_FAILED`에 쌓아 "실행 전 상태 유지" 대신 실패 문구(`restored_msg`). `.imagegen/specs`·`refs`(생성 입력)도 감시 대상.
- probe가 보고하는 도구 이름은 실행마다 `image_gen.imagegen` / `image_gen__imagegen`처럼 달라질 수 있어 이름이 아니라 불리언 두 개만 검증한다.
- Codex는 스펙에 픽셀 크기가 있으면 복사본을 임의로 리사이즈한다(도마 1254→1024) → 원본 불일치로 `run.sh`가 실패 처리. 프롬프트에 "바이트 그대로 복사, 리사이즈·변환 금지"를 넣었고, 크기 조정은 Claude가 게임용 경량본 만들 때 한다.
- AI 반복 텍스처는 결 방향과 수직인 이음새가 잘 안 맞는다(도마 좌우 이음새가 내부의 3.5배). 게임용으로 만들 때 좌우 96px crossfade로 보정함.
- 3단계 움직임(`setupMove`)은 음식을 새로 만들 때마다 다시 걸어야 함: `nextRound`와 resize 핸들러(화면 회전 시 음식 재생성) 둘 다. 하나라도 빠지면 그 판은 멈춘 물체가 됨.
- 제한시간은 `update`의 3번째 인자 `wdt`(실제 경과, 상한 1초)로 깎는다. `dt`/`rdt`는 프레임당 0.05초 상한이라 20FPS 아래에선 시간이 늦게 감(10FPS면 10초가 20초). 탭이 숨겨졌다 돌아오면 `visibilitychange`에서 `last`를 다시 잡아 그 사이는 빼줌(=일시정지).
- 기록(`foodBest`, `bestDiff`)은 반올림 없이 원값 저장·비교. 반올림해 저장하면 더 나쁜 오차가 신기록 배너를 띄움.
- 키보드: Enter/Space/P/S/Esc는 `e.repeat`면 무시(꾹 누르면 시작→자르기→다음 판이 연달아 일어나 목숨이 깎임), 화살표·Q/E는 반복 허용. 타이틀/게임 오버 ↑↓·Tab 선택(`game.sel`, 첫 키는 선택 표시만) + Enter/Space, P=연습, 연습 중 Esc=타이틀. 포인터를 쓰면 `game.kbd` 꺼져 선택 테두리 숨김.
- `run.sh`는 실행 전후 작업 폴더 전체 해시를 비교하므로 **이미지 생성이 도는 동안 프로젝트 파일을 고치면(캡처 `.shots/` 포함) 그 생성이 실패 처리**된다. 생성 중 코드 작업은 스크래치패드 복사본에서 하고 끝난 뒤 옮길 것. 같은 이유로 생성 여러 개를 병렬로 돌리지 말고 순서대로.
- `run.sh` 참고 이미지(`--ref`)와 `-i` 인자는 배열(`REFS`, `IMG_ARGS`)로: 문자열로 이어 붙이면 경로 공백에서 쪼개짐. 빈 배열은 `${A[@]+"${A[@]}"}`로 펼침(bash 3.2 `set -u`). 백업 후부터 게시 완료까지 INT/TERM/HUP 트랩(`on_interrupt`)이 최종 경로를 전부 실행 전 상태로 되돌림.
- 도전 모드 타이머는 도마 위쪽 안(`board.y0+22S`)에 그림. HUD 2번째 줄은 콤보(배수 글자가 길어짐)·하트가 차지해 겹침.
- 칼을 내리는 중(`state 'chop'`)엔 resize 핸들러가 음식을 다시 만들지 않고 `remapChop`으로 음식·칼선(`knife.cut`)·캠 초점을 옛 도마→새 도마로 균일 배율 이동(면적 비율=판정 그대로, 좁아진 화면 밖으로 안 나감). 내리는 동안 칼 그림은 `knife.cut` 기준(`drawKnifeAll`), `chop()`이 진행 중 드래그·슬라이더·비틀기를 끊음 → 키로 자를 때 화면 칼과 판정 칼이 어긋나지 않음. `startGame`은 칼 상태(`phase`/`h`)와 캠을 초기화.
- 퍼펙트 캠: 탭 순간(`chop`) `cutBody`로 결과를 미리 계산(원본 안 바뀜)해 오차 ≤ `CAM_FULL`(0.05%p)이면 `startFullCam` → `stepCam` 단계 in(줌인·시간 0) → cut(0.18배속) → hit(`impact`가 `cam.hit=true`, 도장) → out(줌아웃). 시간 배율은 `frame`의 `timeScale(rdt)` 한 곳에서(캠 > hitstop > slowmo). full 캠 중엔 `impact`가 hitstop·slowmo를 0으로(캠이 대신), HUD·배지 숨김. 그 외 PERFECT는 착지 때 짧은 줌(`short`). 탭/Enter/Space/Esc = `skipCam`. 화면 변환은 `applyCam`(배경이 화면을 덮도록 이동 clamp), 레터박스·도장은 번쩍임(`flash`) 위에 그려야 물들지 않음. 테스트는 `update`만 돌리면 캠이 안 진행되니 `timeScale`을 같이 호출.
- 판정 오차는 항상 `targetDiff(leftPct, game.target)`로 계산 (`|leftPct−50|` 직접 쓰면 4단계 목표 비율에서 틀림). 시간 초과는 그 자리에서 자동으로 자르고(`game.timedOut`) 점수는 정상 계산, 목숨만 −1.
- 잘린 조각(`makeBody` 결과)에는 `def`가 없다. 조각 그리기에서 음식 정의 값이 필요하면 `makeSection`이 `sec`에 복사해 둬야 함(`band`, `lean` 등). `b.def.sec...`로 읽으면 결과 화면에서 터짐.
- 테스트의 가짜 Image는 `naturalWidth`와 `naturalHeight`를 둘 다 줘야 한다. `drawImage` 크기 계산에 높이를 쓰는 곳(배경 cover)이 NaN이 돼 하네스가 실패. `texReady`도 둘 다 확인함.
- 글꼴 시트(Google Fonts)를 일반 `<link rel=stylesheet>`로 두면 응답이 멈출 때 뒤의 `game.js` 실행까지 막혀 화면이 안 뜬다 → `media="print" onload="this.media='all'"`로 비동기. 그러면 `@font-face` 등록이 늦어 `preloadFunFont`가 재시도한다.
- `document.fonts.check()`는 그 글꼴이 아직 등록 안 됐어도 true를 준다(대체 글꼴로 그릴 수 있다는 뜻). 등록 여부(`document.fonts.forEach`로 family 확인)를 먼저 봐야 함. Jua는 한글이라 unicode-range 조각 87개로 나뉘어 텍스트 없이 load/check하면 공백 조각만 본다 → 게임에 쓰는 글자(`FUN_GLYPHS`)로 요청.
- `run.sh`는 Codex에게 `.imagegen/staging/<run>/`에만 쓰게 하고, 종료 코드·원본 일치·이미지 검증·무단 변경 검사를 다 통과해야 최종 경로로 게시(임시 이름 복사→rename). 실행 전에 기존 출력 원본을 `.imagegen/logs/<run>/orig/`에 보관해 실패/규칙 위반/게시 중 실패 시 전부 원래 바이트로 복구.

