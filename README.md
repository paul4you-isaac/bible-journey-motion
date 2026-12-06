# bible-journey-motion

성경 인물의 여정을 실측 고도 그래프와 3D 위성 지형 지도가 함께 움직이는 3분 모션 그래픽 영상으로 만드는 Claude Code 플러그인입니다.

## 무엇을 만드나

경로가 그려진 지도나 자료를 주고 "이 여정을 같은 방식으로 3분 영상으로 만들어 주세요"라고 하면, 아래 영상을 만듭니다.

- **분할 화면**: 왼쪽은 고도 단면 그래프, 오른쪽은 3D 위성 지형 위를 따라가는 카메라. 두 화면이 같은 위치를 함께 보여 줍니다.
- **통합 화면**: 3D 지도 아래에 고도 띠가 붙은 화면.
- 두 영상 각각 나레이션과 배경음악이 들어간 판과 들어가지 않은 판.

영상의 특징은 다음과 같습니다.

- 고도는 실측 지형 데이터에서 가져오고, 3D 지형은 높이를 몇 배 강조해 보여 줍니다.
- 걷는 속도는 경사에 따라 바뀝니다(토블러 보행 함수). 가파른 오르막에서는 느려지고, 카메라가 낮아지며 옆으로 돌아 오르막을 보여 줍니다.
- 며칠짜리 여정은 낮과 밤을 나눕니다. 해가 지면 화면이 어두워지고, 밤 동안 멈췄다가 새벽에 다시 걷습니다. 몇 주가 넘는 긴 여정은 낮과 밤을 나누지 않고, 이름 있는 곳에서 잠깐 멈춥니다.
- 끝 화면에는 성경 본문이 나옵니다.
- 나레이션은 ElevenLabs 한국어 TTS로 만들고, 줄마다 받아쓰기(Scribe v3)로 원고와 맞는지 확인합니다. 배경음악도 ElevenLabs(Music v2.5)로 생성합니다.

영상과 같은 화면을 브라우저에서 직접 다루는 **플레이어**도 만들 수 있습니다(1.1부터).

- 화면 아래 조작 바: 처음으로, 이전 구간, 재생·멈춤, 다음 구간, 진행 막대, 재생 속도, 소리, 자막, 분할·통합 전환, 전체 화면.
- 키보드: 스페이스(재생·멈춤), ←·→(이전·다음 구간), F(전체 화면).
- 구간은 지명(긴 여정) 또는 날(낮과 밤이 있는 여정)입니다.
- 지점마다 성경 본문이나 설명 글을 카드로 띄우고, 지명에 아이콘을 넣을 수 있습니다(`data/sources.json`).
- 휴대폰에서도 열립니다. 정적 파일 폴더 하나(`player/`)로 내보냅니다.

플레이어를 만드는 **제작 화면**도 들어 있습니다(1.2부터). 이 컴퓨터에서만 열리는 웹 화면입니다.

- 소스 추가: 지도 이미지, 성경 본문, 관련 텍스트, 지명 아이콘.
- 대본 수정: 줄마다 문장과 시작 시각을 고치고, 그 줄만 음성을 다시 만들고, 받아쓰기로 확인합니다.
- 성우 선택: 한국어 보이스와 내 보이스를 찾아 미리 듣고, 후보 샘플을 비교합니다.
- 내보내기: 음악, 믹스, 플레이어, 영상. 오른쪽 미리보기에서 바로 확인합니다.

```bash
node studio/server.mjs ~/journeys/ur-haran
```

예시 설정이 두 개 들어 있습니다.

| 예시 | 거리 | 일정 | 특징 |
| --- | --- | --- | --- |
| `examples/nazareth-bethlehem` | 약 199 km | 열흘 | 낮과 밤, 해수면 아래 요단 골짜기, 광야 오르막 |
| `examples/ur-haran` | 약 999 km | 약 36일 | 낮과 밤 없음, 유프라테스강·발리흐강을 따라가도록 OSM 강줄기에 맞춤 |

## 설치

Claude Code에서:

```
/plugin marketplace add paul4you-isaac/bible-journey-motion
/plugin install bible-journey-motion@bible-journey-motion
```

## 준비물

- Node 20 이상, ffmpeg
- numpy와 Pillow가 설치된 Python 3 (`pip3 install numpy pillow`)
- ElevenLabs API 키: `export ELEVENLABS_API_KEY=...` 또는 프로젝트 폴더의 `.env`. 음악 생성은 유료 요금제가 필요합니다.
- 인터넷 연결 (지형·위성 타일, 강줄기 데이터)

## 쓰는 법

Claude Code에 지도 자료와 함께 요청하면 스킬이 단계를 따라 진행합니다. 나레이션 원고와 성우는 만들기 전에 먼저 보여 주고 승인을 받습니다.

직접 해 보려면:

```bash
sh bin/new_journey.sh ~/journeys/ur-haran ur-haran
cd ~/journeys/ur-haran
python3 scripts/fetch_tiles.py data
python3 scripts/fetch_rivers.py data
python3 scripts/build_route.py data
node scripts/timeline.mjs
node scripts/capture.mjs split stills 240,2400,5300
```

플레이어는 이렇게 만듭니다.

```bash
python3 scripts/mix_audio.py
node scripts/build_player.mjs
node scripts/serve_player.mjs player
```

1.0으로 만든 프로젝트는 먼저 `sh bin/update_journey.sh <프로젝트 폴더>`로 올립니다. `journey.js`는 그대로 남습니다.

전체 절차는 [skills/bible-journey-motion/SKILL.md](skills/bible-journey-motion/SKILL.md)에 있습니다.

## 폴더 구성

```
bin/new_journey.sh        템플릿과 예시로 새 프로젝트 만들기
bin/update_journey.sh     기존 프로젝트를 새 템플릿으로 올리기 (journey.js는 유지)
studio/                   제작 화면 (로컬 서버와 웹 화면)
template/render/          렌더러와 플레이어 (three.js). 여정별 설정은 render/journey.js 하나
template/scripts/         타일 받기, 경로 만들기, 타임라인, 캡처, 믹스, 플레이어 내보내기, ElevenLabs 도우미
examples/<여정>/          journey.js, waypoints.json, area.json, snap.json, 나레이션, 음악 설정
skills/bible-journey-motion/SKILL.md
tests/                    시험 (node --test --test-concurrency=1 tests/, tests/browser/*.check.mjs)
```

영상은 브라우저에서 프레임을 하나씩 그려 캡처하므로, 같은 설정이면 언제나 같은 영상이 나옵니다.

## 데이터 출처와 이용 조건

- 고도: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium 형식). 원 데이터 출처는 해당 페이지의 attribution을 따릅니다.
- 위성 사진: Esri World Imagery (Esri, Maxar, Earthstar Geographics, and the GIS User Community). Esri의 이용 조건을 따라야 합니다.
- 강줄기: © OpenStreetMap contributors, ODbL. Overpass API로 받습니다.
- 성경 본문 예시: 개역개정.

플레이어를 공개 웹에 올리면 위성 사진 파일이 함께 올라가 누구나 내려받을 수 있게 됩니다. 올리기 전에 Esri World Imagery 이용 조건을 확인해야 합니다.

영상 화면에는 고도와 위성 사진 출처가 표시됩니다. 경로와 일정은 영상 구성을 위한 추정이며, 성경에 적힌 일정이 아닙니다.

## 라이선스

MIT
