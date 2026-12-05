---
name: bible-journey-motion
description: 성경 인물의 여정(예 나사렛에서 베들레헴, 우르에서 하란, 출애굽, 바울의 전도 여행)을 실측 고도 그래프와 3D 위성 지형 지도가 함께 움직이는 3분 모션 그래픽 영상으로 만든다. 왼쪽 고도 단면과 오른쪽 3D 지도(분할 화면), 3D 지도 아래 고도 띠(통합 화면) 두 가지를 만들고, 고도 변화에 따라 걷는 속도와 카메라 각도가 바뀌며, 짧은 여정은 낮과 밤을 나눠 밤마다 멈춘다. 한국어 나레이션(ElevenLabs)과 배경음악을 넣는다. "여정 영상", "성경 지리 영상", "고도 지도 영상", "구글어스처럼 3D 지도로 이동", "왼쪽은 고도 오른쪽은 지도", "나사렛에서 베들레헴 같은 방식으로", 지도 이미지와 함께 "같은 방식으로 3분 버전" 같은 요청이면 이 스킬을 쓴다.
---

# 성경 여정 고도·3D 지도 모션 그래픽

지도 자료(경로가 그려진 지도 이미지나 자료 폴더)를 받아, 실측 고도와 위성 사진으로 만든 3D 지형 위를 걸어가는 3분 영상을 만든다. 결과물은 영상 4개다.

- `output/<이름>_분할.mp4`: 왼쪽 고도 단면, 오른쪽 3D 지도
- `output/<이름>_통합.mp4`: 3D 지도 아래 고도 띠
- 위 두 영상에 나레이션과 음악을 입힌 `_음성.mp4` 2개

플러그인 폴더는 `${CLAUDE_PLUGIN_ROOT}`다. 렌더러와 스크립트는 `template/`, 완성된 예시 설정은 `examples/`에 있다.

- `examples/nazareth-bethlehem`: 열흘, 약 199 km. 낮과 밤을 나누고 밤마다 멈춘다. 해수면 아래로 내려가는 길이다.
- `examples/ur-haran`: 약 36일, 약 999 km. 낮과 밤을 나누지 않고 이름 있는 곳에서 잠깐 멈춘다. 강을 따라가도록 경로를 OSM 강줄기에 맞춘다.

## 준비물

- Node 20 이상, ffmpeg, numpy와 Pillow가 있는 Python 3. 아래 명령의 `python3`는 numpy와 Pillow가 설치된 Python을 뜻한다.
- ElevenLabs API 키(`ELEVENLABS_API_KEY` 환경 변수나 프로젝트 폴더의 `.env`). 음악 생성은 유료 요금제가 필요하다.
- 인터넷 연결: 지형 타일(AWS Terrain Tiles), 위성 타일(Esri World Imagery), 강줄기(OSM Overpass)를 받는다.

## 사용자에게 물을 것과 스스로 정할 것

사용자만 아는 것은 묻는다: 자료 위치, 경로와 지명, 성경 본문, 영상 길이를 바꿀지, 낮과 밤을 나눌지(짧은 여정은 나누고, 몇 주가 넘는 긴 여정은 나누지 않는 것이 기본), 나레이션 성우.

나머지(색, 카메라, 구도, 음악 분위기, 자막 문구)는 스스로 정한다.

나레이션은 TTS를 만들기 전에 원고를 먼저 보여 주고 승인을 받는다. 성우도 한국어 성우 후보 3명을 들려주고 고르게 한다. 둘 다 사용자가 직접 확인하고 싶어 하는 부분이다.

## 1. 프로젝트 만들기

```bash
sh "${CLAUDE_PLUGIN_ROOT}/bin/new_journey.sh" <프로젝트-폴더> <가까운 예시>
```

두 예시 가운데 더 비슷한 쪽을 고른다. 이 스크립트는 새 폴더나 빈 폴더에만 프로젝트를 만든다. 템플릿과 예시 설정을 복사하고 `npm install`과 Playwright 브라우저 설치까지 한다. 이후 명령은 모두 프로젝트 폴더에서 실행한다. 실행 기록은 `logs/`에 `tee`로 남긴다.

## 2. 경로와 지역 정하기

`data/waypoints.json`에 경로를 적는다. 한 줄이 `[위도, 경도, 지명 또는 null, km 또는 null]`이다.

- 첫 점과 끝 점, 지도에 나온 중간 지명에는 이름과 지도에 적힌 누적 km를 넣는다. km는 이름 있는 점 사이에서 선 길이에 비례해 나뉜다.
- 이름 없는 중간 점은 실제 길(골짜기, 강가, 고개)을 따라가도록 촘촘히 둔다. 짧은 여정은 5 km, 긴 여정은 30 km 간격 정도가 알맞다.
- 마지막 점의 km가 `journey.js`의 `total`과 같아야 한다.

`data/area.json`에 지역 범위와 확대 단계를 적는다. 경로 둘레에 여백을 두되 너무 넓으면 타일이 많아진다.

| 경로 길이 | demZoom | satZoom |
| --- | --- | --- |
| 약 200 km | 11 | 12 |
| 약 500 km | 9 | 10 |
| 약 1,000 km | 8 | 9 |

satZoom은 항상 demZoom + 1이다. 렌더러는 위성 사진이 지형 데이터의 정확히 2배 해상도라고 가정한다.

```bash
python3 scripts/fetch_tiles.py data
python3 scripts/build_route.py data
```

`build_route.py`는 각 지명의 고도를 출력한다. 알려진 고도(예 여리고 해수면 아래 약 250 m)와 크게 다르면 그 점의 좌표가 틀린 것이다.

경로가 강을 따라가는데 손으로 찍은 점이 강에서 벗어나면 고도 그래프에 가짜 언덕이 생긴다. 이때는 `data/snap.json`의 `legs`에 강을 따라가는 구간(시작 지명, 끝 지명, 강)을 적고 강줄기를 받아 맞춘다(ur-haran 예시 참고). 구간 밖의 경로는 바뀌지 않는다. `river`는 OSM의 `name:en`과 글자까지 똑같아야 한다. `fetch_rivers.py`가 찾지 못한 이름을 알려 준다.

```bash
python3 scripts/fetch_rivers.py data
python3 scripts/build_route.py data
```

## 3. journey.js 설정

`render/journey.js` 하나에 여정의 모든 글과 설정이 있다. 예시 파일의 주석을 따라 고친다.

- 글: `title`, `subtitle`, `source`, `credit`(고도 강조 배수와 맞출 것), `verse`(끝 화면 성경 본문, 줄 단위), `verseRef`, `captions`(km마다 바뀌는 자막), `geo`(지도 위 지명), `finalLabel`
- 낮과 밤: `nights: null`이면 한 번에 걷고 이름 있는 곳에서 `stopHold`초 멈춘다. `nights: { ends: [...] }`이면 하루가 끝나는 km마다 해 질 녘, 밤, 새벽이 지나가고, 그동안 멈춘다. `ordinals`가 있으면 "첫째 날"처럼 표시한다.
- 규모에 따라 함께 바꾸는 값. 아래 표에서 가까운 줄을 고르고 중간이면 사이 값을 쓴다.

| 값 | 약 200 km, 산지 | 약 1,000 km, 평야 | 뜻 |
| --- | --- | --- | --- |
| `ex` | 3 | 20 | 고도 강조 배수 |
| `headWin` | 9 | 60 | 카메라 방향을 정할 때 보는 앞뒤 km |
| `followDist`, `followPull` | 340, 70 | 260, 52 | 카메라 거리와 오르막에서 다가가는 정도 |
| `climbLook`, `climbGrade`, `climbAlt` | 3, 0.045, [150, 650] | 40, 0.0022, [50, 380] | 오르막 카메라: 앞을 보는 km, 최대가 되는 경사, 고도 범위 |
| `gradeWin` | 0.7 | 6 | 경사를 잴 때 보는 km |
| `paceGain` | 1 | 8 | 경사가 걷는 속도에 주는 영향을 키우는 배수. 평야는 키워야 화면에서 보인다 |
| `flatGrade` | 0.02 | 0.0006 | 이보다 완만하면 "평지"로 표시 |
| `chart` | km 0–200, 고도 −500–1,000 | km 0–1,000, 고도 0–800 | 고도 그래프 눈금. 해수면 아래로 가면 `seaKm`에 "해수면 0 m" 글자를 둘 km |

걷는 속도는 토블러 보행 함수로 경사에서 구하고, 영상 시간은 걷는 데 드는 힘에 비례해 나눈다. 그래서 가파른 오르막에서는 느려진다.

## 4. 정지 화면으로 점검

```bash
node scripts/timeline.mjs
node scripts/capture.mjs split stills 240,1200,2400,3600,4800,5300
node scripts/capture.mjs integrated stills 2400,5300
```

`timeline.mjs`는 걷기, 멈춤, 밤 구간을 출력하고 `data/timeline.json`을 쓴다. 프레임 번호는 초 × 30이다. 정지 화면을 직접 보고 확인한다.

- 위성 사진과 지형이 어긋나지 않는지(강이 골짜기 바닥에 있는지)
- 경로선이 실제 길을 따라가는지
- 그래프의 지명 글자가 겹치지 않는지
- 오르막에서 카메라가 낮아지는지
- 끝 화면(프레임 5300 근처)의 본문이 화면 안에 들어오는지. 넘치면 `verseSize`를 줄인다

`node scripts/inspect.mjs`는 5초마다 km, 오르막 카메라 값, 밤 정도를 출력한다.

## 5. 나레이션 원고 (승인 받기)

장면이 바뀌는 km를 정하고, 그 km에 닿는 시각을 구한다.

```bash
node scripts/timeline.mjs 15 120 300
```

`나레이션_원고.md`에 표(시각, 장면, 나레이션)로 원고를 쓴다(`examples/*/narration.md` 참고). 지켜야 할 것은 다음과 같다.

- 숫자는 한글로 쓴다(삼백오십 미터, 천 킬로미터). TTS가 정확히 읽는다.
- 한 줄은 다음 줄 시작보다 0.5초 이상 먼저 끝나야 한다. 한국어 성우는 대략 1초에 6자 안팎을 읽는다. 마지막 지명에 도착한 뒤에는 화면이 물러나기 전까지 약 1.2초 머문다.
- 고도와 거리는 영상에 나오는 실측값과 맞춘다. 성경에 없는 일정(며칠째, 어디서 묵었는지)은 원고 아래 "근거"에 추정이라고 밝힌다.
- 이름 있는 곳에서 멈추는 순간이나 밤에 한 줄씩 둔다.

원고를 보여 주고 승인을 받은 뒤에 다음 단계로 간다. 승인된 문장과 시작 초를 `audio/narration/lines.json`에 `[[초, "문장"], ...]`으로 적는다.

## 6. 성우와 TTS

성우를 아직 정하지 않았으면 `python3 scripts/voice.py voices`로 한국어 보이스 목록과 미리 듣기 링크를 본다. 후보 3명을 골라 원고의 첫 문장으로 샘플을 만들어 사용자에게 보내고 고르게 한다. 설정은 stability 0.5, similarity 0.8, style 0.2, speed 1.0에서 시작한다.

```bash
python3 scripts/voice.py sample "원고 첫 문장" <ID1> <ID2> <ID3>
```

샘플은 `audio/voices/<ID>.mp3`에 저장된다.

```bash
python3 scripts/voice.py lines audio/narration/lines.json --voice <ID>
for f in audio/narration/n??.mp3; do echo "$f: $(python3 scripts/voice.py stt $f)"; done
```

`lines`는 줄마다 길이와 다음 줄까지의 여유를 출력하고, 여유가 0.5초보다 짧으면 `! OVERLAP`을 표시한다. 겹치면 문장을 줄이거나 시작 초를 옮긴다.

받아쓰기가 원고와 다르면(예 "채 오르지"가 "차에 오르지"로 들림) 그 줄만 `voice.py tts`로 다시 만든다. 쉼표를 넣고, speed를 0.88–0.92로 낮추고, stability를 0.6, style을 0.1로 하고, `--seed`를 바꿔 몇 번 만든 뒤 받아쓰기가 맞는 것을 고른다. 사용자가 특정 낱말이 또렷해야 한다고 하면 같은 방법을 쓴다.

## 7. 배경음악

`audio/music/spec.json`에 곡 길이, 빠르기, 조성, 악기와 분위기(`global_styles`, 4개 이상), 피할 것(`negative_styles`), 장면별 섹션(`start`, `energy` 0–1, `style`)을 적는다. 섹션 하나는 3–120초여야 한다. 섹션 시작은 영상의 큰 전환(출발, 중간 도시, 오르막, 도착)에 맞춘다. 실제 작곡가나 곡 이름은 쓰지 않는다. 음악 모델은 `music_v2_5`이고, 섹션마다 곡 전체 분위기와 그 섹션의 분위기를 함께 보낸다. 노래가 섞이지 않도록 "instrumental"과 "vocals" 금지가 자동으로 들어간다.

```bash
python3 scripts/voice.py music audio/music/spec.json audio/music/music.mp3
python3 scripts/voice.py stt audio/music/music.mp3
```

길이가 영상과 같은지, 받아쓰기에 낱말이 나오지 않는지(노래가 섞이지 않았는지) 확인한다. `[배경 음악]` 같은 대괄호 표시만 나오면 정상이다.

## 8. 믹스

```bash
python3 scripts/mix_audio.py
```

나레이션이 나오는 동안 음악이 낮아지고, 끝에서 5초 동안 사라지며, 전체 음량은 −15 LUFS로 맞춘다. 밤이 있는 여정은 밤마다 음악이 7 dB 낮아진다. 이때 `audio/sfx/night.mp3`(풀벌레, 바람 같은 밤 소리)가 있으면 밤에만 들린다. 이 파일은 `voice.py`로 만들지 않으므로, 원하면 ElevenLabs 효과음 기능 등으로 따로 만든다.

믹스 전체를 받아쓰기해서 원고와 맞는지 확인한다.

## 9. 렌더와 합치기

렌더는 영상 하나에 5–7분 걸리므로 백그라운드로 돌린다.

```bash
node scripts/capture.mjs split output/<이름>_분할.mp4 && node scripts/capture.mjs integrated output/<이름>_통합.mp4
for m in 분할 통합; do ffmpeg -y -v error -i output/<이름>_$m.mp4 -i audio/mix.m4a -map 0:v -map 1:a -c:v copy -c:a copy -shortest output/<이름>_${m}_음성.mp4; done
```

다 되면 15초마다 한 장씩 뽑은 밀착 인화(contact sheet)와 끝 화면 한 장을 직접 보고, 길이(180초), 해상도(1920×1080), 오디오 트랙이 있는지 확인한다.

```bash
ffmpeg -y -v error -i output/<이름>_분할_음성.mp4 -vf "select='not(mod(n\,450))',scale=480:-1,tile=4x3" -frames:v 1 sheet.jpg
```

## 10. 올리기 (요청이 있을 때만)

드라이브나 유튜브 업로드는 이 플러그인에 들어 있지 않다. 사용자가 요청하면 그 사용자의 도구로 올린다. 해 본 결과 알게 된 점은 다음과 같다.

- 구글 드라이브 커넥터는 큰 파일을 올리지 못한다. 드라이브 데스크톱 동기화 폴더에 복사한다. 경로에 `*`를 쓰면 따옴표 안에서 펼쳐지지 않으니 실제 계정 폴더 이름을 쓴다.
- 드라이브 앱이 만든 폴더는 커넥터가 공유 설정을 바꾸지 못할 수 있다. 커넥터로 폴더를 만들어 "링크가 있는 사용자, 뷰어"로 공유한 뒤, 동기화 폴더에서 파일을 그 안으로 옮기면 파일이 공유를 물려받는다.
- 유튜브 설명에는 지형·위성 출처와 "AI로 제작"(TTS, 생성 음악)을 적는다.

## 막혔을 때

- 렌더가 시작되지 않고 브라우저를 찾지 못하면 `npx playwright install chromium`을 실행한다. 다른 브라우저를 쓰려면 `CHROME_PATH`에 실행 파일 경로를 넣는다.
- 지형 위에 위성 사진이 한 칸씩 밀려 보이면 `area.json`의 satZoom이 demZoom + 1인지 확인하고 `fetch_tiles.py`를 다시 실행한다.
- 걷는 속도가 처음부터 끝까지 똑같아 보이면 평야이기 때문이다. `paceGain`을 키운다. 실제 고도는 바뀌지 않고 영상 속 걸음만 바뀐다.
- 오르막 카메라가 너무 자주 움직이면 `climbGrade`를 키우고, 전혀 움직이지 않으면 줄인다.
