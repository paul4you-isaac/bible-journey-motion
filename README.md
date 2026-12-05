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

전체 절차는 [skills/bible-journey-motion/SKILL.md](skills/bible-journey-motion/SKILL.md)에 있습니다.

## 폴더 구성

```
bin/new_journey.sh        템플릿과 예시로 새 프로젝트 만들기
template/render/          렌더러 (three.js). 여정별 설정은 render/journey.js 하나
template/scripts/         타일 받기, 경로 만들기, 타임라인, 캡처, 믹스, ElevenLabs 도우미
examples/<여정>/          journey.js, waypoints.json, area.json, snap.json, 나레이션, 음악 설정
skills/bible-journey-motion/SKILL.md
```

영상은 브라우저에서 프레임을 하나씩 그려 캡처하므로, 같은 설정이면 언제나 같은 영상이 나옵니다.

## 데이터 출처와 이용 조건

- 고도: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium 형식). 원 데이터 출처는 해당 페이지의 attribution을 따릅니다.
- 위성 사진: Esri World Imagery (Esri, Maxar, Earthstar Geographics, and the GIS User Community). Esri의 이용 조건을 따라야 합니다.
- 강줄기: © OpenStreetMap contributors, ODbL. Overpass API로 받습니다.
- 성경 본문 예시: 개역개정.

영상 화면에는 고도와 위성 사진 출처가 표시됩니다. 경로와 일정은 영상 구성을 위한 추정이며, 성경에 적힌 일정이 아닙니다.

## 라이선스

MIT
