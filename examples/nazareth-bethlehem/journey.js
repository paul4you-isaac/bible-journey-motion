// Joseph and Mary, Nazareth -> Bethlehem (Luke 2:4-5), by the Perea road. Ten days: walk by day, stop for each night.
export const J = {
  title: '나사렛에서 베들레헴까지',
  subtitle: '베레아 경유 보행로 · 눅 2:4–5',
  source: '고도 AWS Terrain Tiles 실측 · 위성 Esri World Imagery · 베레아 경유 보행로 약 198.9 km',
  credit: '위성 Esri World Imagery · 지형 AWS Terrain Tiles · 고도 3배 강조',
  verse: ['요셉도 다윗의 집 족속이므로 갈릴리 나사렛 동네에서', '유대를 향하여 베들레헴이라 하는 다윗의 동네로 올라가다'],
  verseRef: '누가복음 2:4',
  verseSize: 40,

  seconds: 180,
  total: 198.9,
  days: 10,
  nights: {                 // km where each day's walk ends; the last one is the arrival
    ends: [22, 43.6, 61.4, 80, 94.3, 116, 136, 155.6, 183.4, 198.9],
    ordinals: ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째', '아홉째', '열째'],
    restLabel: '쉬어 가는 밤',
    dusk: 1.2, night: 2.6, dawn: 1.2,   // seconds; the walkers stop for dusk + night + dawn
  },
  ex: 3,
  stopHold: 0,
  headWin: 9,
  followDist: 340, followPull: 70,   // camera distance, and how much closer it comes on a climb
  climbLook: 3, climbGrade: 0.045, climbAlt: [150, 650],
  gradeWin: 0.7,
  paceGain: 1,
  flatGrade: 0.02,
  chart: { kmMax: 200, kmStep: 50, eMin: -500, eMax: 1000, eStep: 250, stripStep: 500, seaKm: 108 },
  finalLabel: '베들레헴의 밤',
  captions: [
    [0, '요셉과 마리아, 나사렛을 떠나다'], [8, '언덕을 내려 이스르엘 골짜기로'], [40, '벳스안, 요단 골짜기 어귀'],
    [52, '요단을 건너 동편 길로'], [61, '펠라를 지나 베레아로'], [90, '데이르 알라(숙곳), 해수면 아래 길'],
    [140, '다시 요단을 건너 여리고로'], [158, '광야의 가파른 오르막'], [184, '베다니를 지나 베들레헴으로'], [195.5, '다윗의 동네 베들레헴'],
  ],
  geo: [
    ['갈릴리 바다', 32.765, 35.585, true], ['요단강', 32.02, 35.548, true], ['사해', 31.66, 35.50, true],
    ['이스르엘 골짜기', 32.585, 35.36, false], ['예루살렘', 31.778, 35.235, false], ['유대 광야', 31.70, 35.36, false],
    ['길르앗', 32.33, 35.72, false], ['사마리아', 32.28, 35.25, false],
  ],
};
