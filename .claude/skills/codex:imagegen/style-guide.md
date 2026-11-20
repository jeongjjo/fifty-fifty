# 반띵! 에셋 스타일 가이드 (Codex 프롬프트에 그대로 붙임)

모든 에셋은 이 블록을 스펙의 공통 부분으로 사용해 화풍·조명을 통일한다.
화풍을 바꾸기로 하면 여기만 고치고, 이미 만든 에셋은 다시 생성한다.

## 공통 스타일 블록 (복사용)

```
Style/medium: clean stylized 2D game illustration, soft painterly shading, subtle texture, crisp silhouette, no outline or very thin darker outline of the same hue
Lighting/mood: soft top light, light source upper-left, gentle ambient occlusion only inside the object; no cast shadow on the ground (the game draws its own shadow)
Color palette: saturated but natural food colors, matching the in-game flat colors as base tone
Constraints: single isolated object, centered, ~8% padding on every side, transparent background, no text, no logo, no watermark, no cutting board, no plate, no props, no hands
```

## 시점 규칙 (게임 판정과 일치시키기 위해 필수)

| 용도 | 시점 지정 문구 | 비고 |
|------|----------------|------|
| 물체 윗면(`top`) | `strict orthographic top-down view, camera directly above, no perspective, no visible sides` | 게임은 위에서 본 다각형(`FOODS`)으로 면적 판정 |
| 절단면(`section`) | `flat cross-section texture of the cut face, viewed straight on, fills the frame edge-to-edge` | 단면은 게임이 모양을 클리핑하므로 텍스처만 필요 |
| 파편/주스(`fx`) | `small top-down splash/particle sprite` | 선택 사항 |

- 절단 가능한 음식은 **윗면(`<food>_top.png`)과 절단면(`<food>_section.png`)을 따로** 생성한다.
- 윗면은 기본 방향을 고정: 긴 축이 **가로(좌→우)**, 꼭지/줄기는 **오른쪽 또는 위쪽**. 게임이 매 판 랜덤 회전·반전하므로 방향만 일관되면 된다.
- 절단면은 투명 배경이 아니라 **가장자리까지 꽉 찬 텍스처**(게임에서 단면 모양으로 클리핑). 이때는 `--transparent`를 쓰지 않는다.

## 파일 규칙

- 경로: `assets/foods/<food_en>_top.png`, `assets/foods/<food_en>_section.png`, UI는 `assets/ui/<name>.png`
- 영문 소문자 + `_` (예: `apple`, `watermelon`, `green_apple`)
- 기존 파일 덮어쓰지 않음 → `-v2` 붙여 새로 만든 뒤 고른다.

## 게임 매핑 메모 (game.js `FOODS`)

사과 apple · 오렌지 orange · 수박 watermelon · 바나나 banana · 당근 carrot · 치즈 cheese · 식빵 bread · 가지 eggplant ·
딸기 strawberry · 레몬 lemon · 아보카도 avocado · 오이 cucumber · 토마토 tomato

## 판정 영역 주의

AI 이미지 외곽선은 `FOODS` 다각형과 정확히 일치하지 않는다. 적용 단계에서:
1. `check_image.mjs`의 `contentBBox`로 실제 그려진 영역을 구하고 다각형 bbox에 맞춰 스케일/오프셋을 정한다.
2. 판정은 계속 다각형 기준. 차이가 눈에 띄면 다각형을 알파 윤곽에 맞춰 다시 따거나(권장), 이미지를 다시 생성한다.
