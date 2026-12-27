// VP8(손실 WebP) 해독에 쓰는 규격 표. 값은 RFC 6386과 libwebp에서 가져왔어요.
// 해독 절차와 표는 termdom(bikeshaving/termdom, MIT, Copyright (c) 2026 Brian Kim)의 imagecodecs.ts를 바탕으로 했어요 (문서/2026-12-27_WebP_읽기.md).
const numbers = (text: string): number[] => text.split(' ').map(Number);
const b64 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'base64'));

/** RFC 6386의 dc_qlookup: 양자화 지수(0~127)마다 DC 계수 배율 */
export const VP8_DC_QUANT = new Uint16Array(
numbers(
"4 5 6 7 8 9 10 10 11 12 13 14 15 16 17 17 18 19 20 20 21 21 22 22 " +
"23 23 24 25 25 26 27 28 29 30 31 32 33 34 35 36 37 37 38 39 40 41 " +
"42 43 44 45 46 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 " +
"63 64 65 66 67 68 69 70 71 72 73 74 75 76 76 77 78 79 80 81 82 83 " +
"84 85 86 87 88 89 91 93 95 96 98 100 101 102 104 106 108 110 112 " +
"114 116 118 122 124 126 128 130 132 134 136 138 140 143 145 148 " +
"151 154 157",
),
);

/** RFC 6386의 ac_qlookup: 양자화 지수마다 AC 계수 배율 */
export const VP8_AC_QUANT = new Uint16Array(
numbers(
"4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 " +
"28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 " +
"50 51 52 53 54 55 56 57 58 60 62 64 66 68 70 72 74 76 78 80 82 84 " +
"86 88 90 92 94 96 98 100 102 104 106 108 110 112 114 116 119 122 " +
"125 128 131 134 137 140 143 146 149 152 155 158 161 164 167 170 " +
"173 177 181 185 189 193 197 201 205 209 213 217 221 225 229 234 " +
"239 245 249 254 259 264 269 274 279 284",
),
);

/** RFC 6386의 kf_bmode_prob: 4×4 조각 안쪽 예측 모드의 확률. 위·왼쪽 이웃 모드([위×10+왼쪽]×9)마다 9개 */
export const VP8_BMODE_PROBS = b64(
"53gwWXNxeJhwmLNAfqp2LkZfr0WPUFVSSJtnODoKq9q9EQ2YkEcKJqvVkCIachoRoyzD" +
"FQqteRhQwxo+LEBVqi43E4igIc5HPxQIcnLQDAniUSgLYLZUHRAkhrdZiWJlaqWUSLtk" +
"gp1vIEtQQmanY0o+KOqAKTUJsvGNGghraE8MG9n/VxEHSisakkmmMRedQSZpoDM0H3OA" +
"V0RHLHIzD7oXLykObra3FRHCQi0ZZsW9FxIWWFiTliouLcTNK2G3dVUmI7M9JzXIVxoV" +
"K+irOCIzaHJmHV1NazYgGjMBUSsfJxxVqzqlWmJAIhZ0zhciK6ZJRBlqFkCrJOFyIhMV" +
"ZoS8EEx8PhJOX1U5MjAzwWUjn9dvWS5vPJQfrNvkFRJvcHFNVbP/JnhyKCoBxPXRChlt" +
"ZFAIK5oBMxpHWCsdjKbVJSuaPT8em0MtRAHRjk5OEP+AIsWrKSgFZtO3BAHdMzIRqNHA" +
"FxlSfWIqWGhVda9SX1Q1WYBkcWUtS097LzOAUasBOREFR2Y5NSkxcxUCCmb/phcGJiEN" +
"eTlJGgFVKQpDik1uWi9yZR0QClWAZcQaORIKZmbVIhQrdRQPJKOARAEaih8kqxumJizl" +
"Q1c6qVJzGjuzPztatDumXUmaKCgVdI/RIievOS4WGIABNhElLw8QtyLfMS23LhEhtwZi" +
"DyC3QSBJcxyAF4DNKAMJczPAEgbfVyUJcztNQBUvaDcs2gk2NYLiQFpGzSgpFxo5Njlw" +
"uAUpJqbVHiIahZh0CiCGSyAMM8D/oCszJxM13RpyIEn/HwlB6gIPAXZJWB8jQ2ZVN7pV" +
"OBUXbzvNLSXANyZGfElmASJiZj1HJSI1H/PARTxHJkl3HN4lRC2AIgEvC/WrPhETRpJV" +
"Nz5GSw8JCUD/uHcQJSslmmSjVaABPwlciBxAIMlVVgYcBUD/GfgBOAgRhIn/N3SAOg8U" +
"Uoc5GnkopDIfiZqFGSPaM2csg4N7HwaeVihAh5TgLbeAFhoRg/CaDgHRUwwNNsD/RC8c" +
"LRAVW0DeBwHFOBUnmzyKF2bVVRpVVYCAIJKrEgsHP5CrBAT2IxsKkq6rDBqAvlAjY7RQ" +
"fjYtVX4vV7AzKRQgZUuAi3aSdIBVOCkPsOxVJQk+kiQTHqv/YRsURx4Rd3b/ERKKZSY8" +
"ijdGKxqOii09PtsBUbxAICkUdZeOFBWjcBMMPcOAMAQY",
);

/** RFC 6386의 default_coeff_probs: 계수 토큰 확률. [블록 종류(4)][띠(8)][문맥(3)][토큰(11)] = 1056개. 파일에서 바뀐 것만 덮어써요 */
export const VP8_COEFF_PROBS = b64(
"gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA/Yj+/+TbgICAgIC9gfL/49X/" +
"24CAgGp+4/zW0f//gICAAWL4/+zi//+AgIC1he7+3er/moCAgE6GyvfGtP/bgICAAbn5" +
"//P/gICAgIC4lvf/7OCAgICAgE1u2P/s5oCAgICAAWX7//H/gICAgICqi/H87NH//4CA" +
"gCV0xPPk////gICAAcz+//X/gICAgIDPoPr/7oCAgICAgGZn5//Tq4CAgICAAZj8//D/" +
"gICAgICxh/P/6uGAgICAgFCB0//C4ICAgICAAQH/gICAgICAgID2Af+AgICAgICAgP+A" +
"gICAgICAgICAxiPt38G7oqCRmz6DLcbdrLDcnfzdAUQvktCVp92i/9+AAZXx/93g//+A" +
"gIC4jer93tz/x4CAgFFjtfKwvvnK//+AAYHo/dbF8sT//4BjedL6ycb/yoCAgBdbo/Kq" +
"u/fS//+AAcj2/+r/gICAgIBtsvH/5/X//4CAgCyCyf3NwP//gICAAYTv+9vR/6WAgIBe" +
"iOH72r7//4CAgBZkrvW6of/HgICAAbb5/+jrgICAgIB8j/H/4+qAgICAgCNNtfvB0//N" +
"gICAAZ33/+zn//+AgIB5jev/4eP//4CAgC1jvPvD2f/ggICAAQH7/9X/gICAgIDLAfj/" +
"/4CAgICAgIkBsf/g/4CAgICA/Qn4+8/Q/8CAgICvDeDzwbn5xv//gEkRq92hs+yn/+qA" +
"AV/3/dS3//+AgIDvWvT609H//4CAgJtNw/i8w///gICAARjv+9rb/82AgIDJM9v/xLqA" +
"gICAgEUuvu/J2v/kgICAAb/7//+AgICAgIDfpfn/1f+AgICAgI18+P//gICAgICAARD4" +
"//+AgICAgIC+JOb/7P+AgICAgJUB/4CAgICAgICAAeL/gICAgICAgID3wP+AgICAgICA" +
"gPCA/4CAgICAgICAAYb8//+AgICAgIDVPvr//4CAgICAgDdd/4CAgICAgICAgICAgICA" +
"gICAgICAgICAgICAgICAgICAgICAgICAgICAyhjV67q/3KDwr/9+Jrboqbjkrv+7gD0u" +
"ituXsvCq/9iAAXDm+se/95///4CmbeT809f/roCAgCdNouistPWy//+AATTc9sbH+dz/" +
"/4B8Sr/zt8H63f//gBhHgtuaqvO2//+AAbbh+dvw/+CAgICVluL82M3/q4CAgBxsqvK3" +
"wv7f//+AAVHm/MzL/8CAgIB7ZtH3vMT/6YCAgBRfmfOkrf/LgICAAd74/9jVgICAgICo" +
"r/b8683//4CAgC901//T1P//gICAAXns/dTW//+AgICNVNX8ycr/24CAgCpQoPCiuf/N" +
"gICAAQH/gICAgICAgID0Af+AgICAgICAgO4B/4CAgICAgICA",
);

/** RFC 6386의 coeff_update_probs: 위 확률을 파일에서 바꿀지 정하는 확률 1056개 */
export const VP8_COEFF_UPDATE_PROBS = b64(
"////////////////////////////////////////////sPb////////////f8fz/////" +
"//////n9/f////////////T8///////////q/v7///////////3///////////////b+" +
"///////////v/f7///////////7//v////////////j+///////////7//7/////////" +
"//////////////////3+///////////7/v7///////////7//v////////////79//7/" +
"///////6//7//v////////7/////////////////////////////////////////////" +
"////////////2f/////////////h/PH9///+/////+r68fr9//3+//////7/////////" +
"///f/v7//////////+79/v7///////////j+///////////5/v//////////////////" +
"//////////3////////////3/v////////////////////////////3+///////////8" +
"//////////////////////////////7+///////////9////////////////////////" +
"//////79///////////6//////////////7/////////////////////////////////" +
"////////////////////////uvv6///////////q+/T+//////////v78/3+//7/////" +
"//3+///////////s/f7///////////v9/f7+//////////7+///////////+/v7/////" +
"//////////////////////7////////////+/v////////////7/////////////////" +
"///////////+////////////////////////////////////////////////////////" +
"////////////////////////////////////////////////////////////////////" +
"////////////////////////////////////+P/////////////6/vz+//////////j+" +
"+f3///////////39///////////2/f3///////////z++/7+//////////78////////" +
"///4/v3///////////3//v7///////////v+///////////1+/7///////////39/v//" +
"//////////v9///////////8/f7////////////+//////////////z////////////5" +
"//7//////////////v/////////////9///////////6////////////////////////" +
"///////////////////+////////////////////////////",
);

/** 계수 번호를 4×4 안의 자리로 옮기는 지그재그 순서 */
export const VP8_ZIGZAG = new Uint8Array(numbers('0 1 4 8 5 2 3 6 9 12 13 10 7 11 14 15'));
/** 계수마다 어느 확률 띠를 쓰는지. 17번째는 마지막 다음 자리(늘 0) */
export const VP8_BANDS = new Uint8Array(numbers('0 1 2 3 6 4 5 6 6 6 6 6 6 6 6 7 0'));
/** 4×4 조각 예측 모드 나무: DC, TM, VE, HE, LD, RD, VR, VL, HD, HU */
export const VP8_BMODE_TREE = [-0, 2, -1, 4, -2, 6, 8, 12, -3, 10, -5, -6, -4, 14, -7, 16, -8, -9];
/** 16×16 예측 모드 나무: DC, V, H, TM, B_PRED(4) */
export const VP8_YMODE_TREE = [-4, 2, 4, 6, -0, -1, -2, -3];
export const VP8_YMODE_PROBS = [145, 156, 163, 128];
export const VP8_UVMODE_TREE = [-0, 2, -1, 4, -2, -3];
export const VP8_UVMODE_PROBS = [142, 114, 183];
/** 16×16 모드를 이웃 문맥에 쓰는 4×4 모드 번호로 바꾼 값 */
export const VP8_YMODE_AS_BMODE = [0, 2, 3, 1];
export const VP8_SEGMENT_TREE = [2, 4, -0, -1, -2, -3];
/** 큰 계수(3 이상)의 값을 읽는 확률. 갈래(category)마다 하나씩 */
export const VP8_CATEGORY_PROBS = [
  [173, 148, 140],
  [176, 155, 140, 135],
  [180, 157, 141, 134, 130],
  [254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129],
];
