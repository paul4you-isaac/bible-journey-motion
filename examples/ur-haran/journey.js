// Abram, Ur -> Haran (Gen 11:31). Long journey: no day/night, short holds at the named stops.
export const J = {
  title: '아브람의 우르–하란 여정',
  subtitle: '유프라테스강을 따라 하란으로 · 창 11:31',
  titleCard: ['아브람의 우르 – 하란 여정', '유프라테스강을 따라 하란으로', '창세기 11장 27-32절'],   // opening title scene (leave out for none)
  source: '고도 AWS Terrain Tiles 실측 · 위성 Esri World Imagery · 추정 경로 약 999 km',
  credit: '위성 Esri World Imagery · 지형 AWS Terrain Tiles · 고도 20배 강조',
  verse: ['데라가 그 아들 아브람과 하란의 아들인 그의 손자 롯과', '그의 며느리 아브람의 아내 사래를 데리고 갈대아 우르를 떠나',
    '가나안 땅으로 가고자 하더니 하란에 이르러 거기 거류하였으며'],
  verseRef: '창세기 11:31',
  verseSize: 36,

  seconds: 180,             // video length
  total: 999,               // route length in km (same as the last stop's km in waypoints.json)
  days: 36,                 // estimated walking days shown on the badge
  nights: null,             // long journey: no day/night
  ex: 20,                   // vertical exaggeration of the 3D terrain (flat land needs more)
  stopHold: 2.6,            // seconds the walkers pause at each named stop
  headWin: 60,              // km window for the follow-camera heading (about 6% of the route)
  followDist: 260, followPull: 52,   // follow camera distance in DEM pixels, and how much closer it comes on a climb
  climbLook: 40, climbGrade: 0.0022, climbAlt: [50, 380],   // climb camera: lookahead km, grade for full effect, altitude ramp
  gradeWin: 6,              // km window for slope
  paceGain: 8,              // flat plain: slope effect on pacing amplified so it reads on screen
  flatGrade: 0.0006,        // below this the readout says 평지
  chart: { kmMax: 1000, kmStep: 200, eMin: 0, eMax: 800, eStep: 200, stripStep: 400, seaKm: null },
  finalLabel: '하란에 거류하다',
  captions: [               // [km, text]: shown from that km on
    [0, '데라가 아브람과 롯과 사래를 데리고 우르를 떠나다'],
    [40, '유프라테스강을 따라 북서쪽으로'],
    [205, '바빌론, 메소포타미아 평야의 중심'],
    [290, '강을 거슬러 오르는 긴 평야 길'],
    [480, '시리아 사막과 유프라테스강 사이'],
    [730, '데이르에조르 일대, 하부르강 어귀'],
    [870, '라카 일대에서 발리흐강을 따라 북쪽으로'],
    [985, '하란에 이르러 거기 거류하다'],
  ],
  geo: [                    // [name, lat, lon, isWater]: map labels
    ['유프라테스강', 33.95, 42.30, true], ['티그리스강', 33.55, 44.15, true], ['하부르강', 35.55, 40.62, true],
    ['발리흐강', 36.30, 39.20, true], ['시리아 사막', 33.40, 40.40, false], ['메소포타미아 평야', 32.30, 45.30, false],
    ['타우루스 산지', 37.40, 40.40, false], ['자그로스 산맥', 33.80, 46.40, false],
  ],
};
