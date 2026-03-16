# ascii-image-svg

이 프로젝트는 이미지를 업로드하면 GitHub README 임베드 가능한 ASCII SVG를 생성하는 웹 기반 생성기입니다.

## Features

- 이미지 업로드 기반 ASCII 변환
- 방향/축/프레임/노이즈 강도/문자셋 설정
- 글로벌 회전은 토글/축/방향/속도로 분리 제어(행단위 축 모션과 독립)
- 순수 SVG 출력 (SMIL 사용)
- README 호환 GIF fallback 동시 출력
- raw.githubusercontent.com에서도 동작하도록 외부 의존성 없는 출력
- 회전 + noise/structure 교차 + 2.5D row 기반 모션
- 비율 유지 모드(`source` 기본)로 소스 가로세로 비율에 맞춰 행 수와 배치 오차를 줄임

## Quick start

```bash
npm install
npm run dev
```

개발 서버를 실행하면 `http://localhost:5173`에서 앱을 확인할 수 있습니다.

빌드는 TypeScript 컴파일 + Vite 번들링입니다.

```bash
npm run build
```

## Commit Convention

커밋은 `Conventional Commits` 형식을 사용합니다. 형식을 지키지 않으면 커밋이 차단됩니다.

형식:

```bash
<type>(<scope>): <short summary>
```

허용 타입:
`feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`, `build`, `ci`, `revert`, `style`

예시:
- `feat(canvas): add ascii canvas scaler`
- `fix(renderer): handle zero-size input`

또한 한 커밋은 하나의 논리적 목적(기능 추가, 버그 수정, 리팩터링, 문서 변경 등)으로 좁혀서 작성하고, 다른 성격의 변경은 분리해 커밋합니다.

훅 적용:

```bash
npm run hooks:install
```

## README 호환 출력 (SVG + GIF)

이 프로젝트는 기본적으로 애니메이션 SVG(SMIL)를 생성합니다.  
다만 `macOS Preview`, GitHub README 렌더러처럼 SMIL 애니메이션이 정지로 보이는 환경이 있으므로, 앱에서 GIF fallback을 함께 생성합니다.
`faces=6` animated cube는 `projective mesh(6x6) + frame snapshot` 방식으로 렌더링되어 wireframe/face 꼭지점 정합성을 유지합니다.
animated 모드는 frame-group `opacity` SMIL 애니메이션으로 재생되며, 기본 가시성 정책은 균형형(`far=0.22`, `near=0.90`)입니다. SMIL 전체 미지원 환경에서는 여전히 GIF fallback 사용을 권장합니다.
`Export rotation`을 OFF로 두면 의도적으로 정적 SVG가 출력되며, 이는 정상 동작입니다.

- `Download SVG`: 원본 애니메이션 SVG (`portrait-ascii.svg`)
- `Download GIF`: README 호환 GIF (`portrait-ascii.gif`)
- `README Markdown (GIF)`: 바로 복사 가능한 임베드 스니펫

기본 스니펫:

```md
![ASCII Cube](./portrait-ascii.gif)
```

## 얼굴 인식성 추천 설정

초상 권장 값은 다음 범위를 기본 추천값으로 사용하세요.

- noiseStrength: `0.2~0.3`
- contrast: `1.2~1.5`
- gamma: `0.9~1.0`
- edgeWeight: `0.4~0.6`
- blurRadius: `0.5~0.8`
- charDensityBias: `0~0.08`

`qualityPreset='face'`는 아래 값을 기본으로 적용합니다.

- noiseStrength: `0.28`
- gamma: `0.95`
- contrast: `1.25`
- edgeWeight: `0.5`
- blurRadius: `0.6`
- charDensityBias: `0.05`

`qualityPreset='minimalNoise'`는 구조 우선 설정입니다.

- noiseStrength: `0.16`
- gamma: `1.0`
- contrast: `1.15`
- edgeWeight: `0.42`
- blurRadius: `0.7`
- charDensityBias: `0.04`

`qualityPreset='ultraFine'`는 고정밀 인물 인식용 예시입니다.

- noiseStrength: `0.22`
- gamma: `0.95`
- contrast: `1.3`
- edgeWeight: `0.55`
- blurRadius: `0.55`
- charDensityBias: `0.06`
- charSetDensity: `fine`

## 문자 가짓수(디테일) 설정

기본 `charSet`은 `.:+*#@` 5개를 사용하지만, 인물 디테일을 더 잘 살리려면 `charSetDensity`를 확장하면 됩니다.

- `compact`: `.:+*#@` (기본/안정)
- `default`: `.:+*#@` (기존 기본 동작)
- `dense`: `.,:-~+*#%@` (눈·코·입 영역의 계조 증가)
- `fine`: ` .,:;-=+*#%@` (더 촘촘한 음영 단계)

`compact`/`default`는 기존 동작과 거의 동일하며, `dense`는 기본적으로 얼굴 인식성이 더 좋아지는 방향으로 권장됩니다.

저해상도(작은 cols/rows)에서는 디테일이 과도하게 깨지는 것을 막기 위해 내부에서 자동으로 문자 수를 축소합니다.
예: 작은 해상도에서는 `dense`가 내부적으로 `compact` 수준으로 떨어질 수 있고, `fine`은 최대 8단계까지 줄어듭니다.

## 비율 보정 모드

기본값은 `aspectPreserveMode=source`로, 원본 이미지를 기반으로 그리드 행 수를 계산하고 텍스트 셀 비율(`GRID_CHAR_ASPECT`)과 소스 비율을 맞춰 최종 레이아웃을 보정합니다.

- `source`(기본): 소스 `width/height`를 기준으로 `rows`를 계산하고 x축 보정 스케일 적용
- `frame`: 프레임 기반(기존 동작에 가까운 방식) 배치
- `off`: 현재 비율 보정 로직을 중단하고 소스 비율 계산은 유지

권장 트레이드오프
- `cols`를 올리면 `rows`도 함께 늘어나 가독성 대비 얼굴 윤곽 선명도가 올라가지만 글자 크기는 작아집니다.
- 기본값에서는 `cols=84`, `noiseStrength=0.28`, `aspectPreserveMode=source`로부터 얼굴 윤곽이 가장 먼저 드러나는 구성이 됩니다.

메타 표시에는 다음이 함께 노출됩니다.
- `sourceRatio`: 원본 가로세로 비율
- `gridRatio`: 문자 그리드 비율
- `font`, `xStart`, `yStart`: 렌더링 배치 기준값

## 글로벌 회전 제어

기본 UI는 글로벌 회전이 비활성(`off`) 상태이고, 행 단위(row) 모션(axis/direction)은 기존과 같이 유지됩니다.

- 글로벌 회전 `off`: 전체 회전 없음, 행 단위 회전/투영만 동작
- 글로벌 회전 `on` + `axis=z`: 0→360(또는 0→-360) 회전
- 글로벌 회전 `on` + `axis=x|y|xy|yx`: `translate`/`scale` 기반의 의사 3D 모션
- 방향과 속도는 `globalRotationDirection`, `globalRotationDurationSec`로 제어
