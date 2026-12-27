# mareumo

탑다운 쿼터뷰(마름모 타일) 2D 게임에 넣을 그림과 지도가 맞는지 재고, 틀린 곳과 고칠 방법을 알려 주는 명령줄 툴이에요. 사람은 PNG·WebP 그림을, 비서는 JSON과 종료 코드를 보면 돼요.

![방 하나를 order로 돌린 결과](예제/방_순서.png)

왼쪽이 올바른 순서, 가운데가 엔진 기본 정렬(빨강이 틀린 곳), 오른쪽이 아치문을 두 장으로 자른 뒤예요.

## 시작하기

Node 22.13 이상이 필요해요. (23은 23.2부터) 설치할 패키지는 없어요.

```sh
git clone <이 저장소> && cd mareumo
npm test
node bin/mareumo.js --help
node bin/mareumo.js order 예제/방.json --out 결과
```

## 명령

| 하고 싶은 일 | 명령 |
| :--- | :--- |
| 물체를 어떤 순서로 그릴지 풀기, 못 푸는 배치와 자를 곳 찾기 | `mareumo order 장면.json --out 폴더` |
| 못 가는 곳, 사람이 끼는 틈, 가려지는 자리 찾기 | `mareumo map 장면.json --out 폴더` |
| 받은 그림의 각도가 격자와 맞는지 재기 | `mareumo look 그림.png --tile 64x32 --out 폴더` |
| 각도가 틀린 그림 고치기 | `mareumo look 그림.png --fix 고친폴더` |
| 배경을 빼고 칸에 맞게 줄여 게임용 그림 만들기 | `mareumo look 그림.png --sprite 폴더 --footprint 2x3x1.5 --save props.json` |
| 사람, 나무, 통처럼 세워 두는 그림을 게임용 그림으로 만들기 (마름모 시점과 네모 타일 시점 모두) | `mareumo look 사람.png --kind figure [--view square] --sprite 폴더 --footprint 0.5x0.5x1.5 --save props.json` |
| AI에게 그림을 부탁할 때 줄 밑그림 만들기 | `mareumo guide --footprint 2x3x1.5 --walker 0.5x0.5x1.5 --out 폴더` |
| 바닥 타일의 틈과 튀는 이음새 찾기 | `mareumo floor 타일.png --tile 64x32 --out 폴더` |
| 네모 무늬로 꼭 맞는 마름모 타일 만들기 | `mareumo floor 무늬.png --from square --tile 64x32 --out 폴더` |
| 무늬의 이음새를 잇고, 한 장이 여러 칸을 덮는 큰 타일 만들기. 구석의 표시가 있으면 `--patch`로 덮어요 | `mareumo floor 무늬.png --from square --cover 4 --mend [--patch] --out 폴더` |
| Tiled 지도의 순서를 고쳐 새 지도로 저장하기 | `mareumo order 지도.tmj --out 폴더` |
| 게임에 넣을 파일 꺼내기 | `mareumo game --out 폴더` |

읽는 그림은 **PNG와 WebP**(정지 그림)예요. 표에 적은 `그림.png` 자리에 `.webp` 파일을 그대로 넣어도 돼요. 저장하는 결과 그림은 늘 PNG예요.

게임을 만드는 단계마다 무엇을 돌리는지는 [비서_안내.md](비서_안내.md)에 있어요.

모든 명령에 `--json`을 붙이면 글 대신 JSON을 찍어요. 명령마다 자세한 말은 `mareumo 명령 --help`에 있어요.

**종료 코드:** 합격 0, 불합격 1, 확인 필요 2, 입력 오류나 판정 못 함 3.

- 불합격은 정의상 틀렸거나 출처가 있는 수치를 넘었을 때만 나와요.
- 확인 필요는 사람이 한 번 봐야 하는 것이에요.
- 받은 파일은 덮어쓰지 않아요.
- 판정은 받은 그림에서 잰 값으로 내서, 바닥 한 칸의 크기(`--tile`)를 바꿔도 같게 나오도록 했어요. 받은 집, 벽, 상자 그림은 폭 16px부터 768px까지 39가지 크기에서 같았어요. 다른 그림에서는 확인하지 못했어요.

실제 AI 그림 다섯 장으로 처음부터 끝까지 만든 장면이 [예제/마을](예제/마을/README.md)에 있어요.

## 장면 파일

위치와 크기의 단위는 픽셀이 아니라 **바닥 칸**이에요.

```json
{
  "tile": [64, 32],
  "map": { "size": [20, 20] },
  "walker": { "size": [0.5, 0.5, 1.5] },
  "start": [2.5, 2.5],
  "targets": [{ "id": "보물", "at": [15.5, 4.5] }],
  "hiders": "fade",
  "floor": { "file": "풀.png", "cover": 4 },
  "props": "props.json",
  "objects": [
    { "id": "집", "prop": "house", "at": [3, 2, 0] },
    { "id": "담", "at": [0, 6, 0], "boxes": [{ "from": [0, 0, 0], "size": [5, 0.3, 1] }] }
  ]
}
```

- `boxes`는 물체가 차지하는 자리예요. ㄱ자 벽처럼 꺾인 물체는 상자를 여러 개 적어요.
- `sprite`는 `{ "file": "집.png", "anchor": [96, 140] }`이에요. `anchor`는 상자 전체의 앞 꼭짓점(화면에서 가장 아래에 닿는 점)이 그림의 몇 번째 픽셀인지예요. `look`이 재 줘요.
- `solid: false`면 지나갈 수 있어요. 높이가 0인 물체(러그, 핏자국)는 안 적어도 안 막아요.
- `map`, `start`, `targets`는 `map` 명령에만 필요해요.
- `hiders`가 `"fade"`면 게임이 주인공을 가리는 물체를 흐리게 그린다는 뜻이에요. `map`이 가려지는 자리를 확인 필요로 세지 않아요. 흐리게 그리는 것은 게임이 해야 해요.
- `floor`는 게임이 바닥을 깔 때 읽는 항목이에요. `cover`는 타일 한 장이 덮는 칸 수(`floor --cover`로 만든 값)예요. 검사에는 쓰지 않아요.

Tiled 지도는 물체나 타일의 속성에 `footprint` "2x3x1.5"와 `anchor` "96,140"을 적으면 읽어요.

## 게임에 넣기

`game/mareumo-game.mjs` 파일 하나만 복사하면 돼요. 화면은 그리지 않고 숫자만 돌려줘서 Phaser 같은 엔진에 붙일 수 있어요.

```js
import { World, walkDirection, floorSpots } from './mareumo-game.mjs';

// 검사한 JSON을 그대로 읽어요. 그림의 투명도를 함께 주면 가림과 고르기를 상자가 아니라 그림의 점으로 재요
const world = World.from(장면, 물체정보, { images: { '집.png': { width, height, alpha } } });
for (const { x, y } of floorSpots(world.grid, 장면.map.size, 장면.floor.cover)) 바닥에그리기(x, y);  // 타일 그림의 왼쪽 위
world.put({ id: 'hero', at: [2.25, 2.25, 0], anchor: [24, 60],
  boxes: [{ from: [0, 0, 0], size: [0.5, 0.5, 1.5] }] });

// 매 화면마다
const [dx, dy] = walkDirection('diamond', keyX, keyY);  // 방향키 → 바닥 방향
world.walk('hero', dx * speed * dt, dy * speed * dt);   // 벽에 막히고 미끄러져요
for (const id of world.ids()) sprites[id].setAlpha(1);  // 지난 화면에서 흐리게 한 것을 먼저 되돌려요
world.order().order.forEach((id, i) => {
  const { x, y } = world.drawAt(id);                    // 그림의 왼쪽 위
  sprites[id].setOrigin(0, 0).setPosition(x, y).setDepth(i);
});
for (const { id } of world.hiders('hero').by) sprites[id].setAlpha(0.4);  // 주인공을 가리는 것
```

## 못 하는 것

- 네모 타일 시점의 그림 각도는 못 재요. 순서와 지도 검사는 돼요. 각도를 재지 않는 `--kind figure`(사람, 나무, 통처럼 세워 두는 그림)는 네모 타일 시점에서도 돼요. 이때 높이 한 칸은 투영으로 구하고(`W × √(1 − (H÷W)²)`px), 바닥이 정사각형이거나 세로가 더 길면(H ≥ W) 높이를 구할 수 없어 `H`px로 봐요 (다르면 `zPx`를 적은 장면을 `--scene`으로 주세요).
- 한 장에 조각을 여럿 담은 아틀라스(스프라이트 시트)는 한 물체로 재지 않아요. `--kind figure`는 남긴 물체와 견줘 25%(임시) 이상인 떨어진 조각이 둘 이상이면 판정 못 함이라고 하고, 조각을 하나씩 잘라 넣으라고 알려 줘요. 조각이 둘뿐인 아틀라스는 이 검사에 걸리지 않아요.
- 나무, 통, 사람처럼 바닥이 둥근 그림은 각도를 잴 수 없어요. `--kind figure`로 게임용 그림은 만들지만, 발이 닿은 자리는 어림이라 `--feet`로 적어 주기 전에는 "확인 필요"예요. 그림이 한 방향뿐이면 다른 방향은 만들어 주지 않아요.
- `floor --mend`는 풀, 흙, 돌처럼 고른 무늬를 위한 것이에요. 벽돌처럼 줄이 있는 무늬는 줄이 겹쳐 보일 수 있어요. 한쪽이 밝고 한쪽이 어두운 무늬는 합격이 나와도 격자가 보일 수 있으니 `floor.png`를 열어 봐 주세요.
- `floor`의 얼룩 찾기는 출처가 없는 임시 기준이라 알림만 해요. 구석의 표시(워터마크)가 있어도 그것만으로는 확인 필요가 아니에요. `--patch`는 일부러 그린 꽃이나 돌도 덮을 수 있어요.
- `--feet`는 그림이 있는 네모 밖이거나 가장 높은 점보다 위일 때만 잡아요. 네모 안의 틀린 자리는 `<이름>.look.png`의 흰 십자가로 눈으로 봐야 해요.
- `World.from`에 넘긴 투명도 배열을 나중에 그 자리에서 고치면 반영되지 않아요. `put`으로 다시 넣어 주세요.
- AI가 팔과 몸 사이 같은 틈을 배경보다 어두운 색으로 칠하면 배경으로 읽지 못해 색이 남아요 (받은 캐릭터 그림에서 봤어요).
- 계단과 여러 층을 걸어 오르는 지도는 검사하지 않아요. 바닥 그림자도 만들지 않아요.
- Tiled의 엇갈린 지도, 육각 지도, 무한 지도와, 돌리거나 뒤집거나 크기를 바꾼 물체는 읽지 않아요. 무엇을 안 읽었는지 적어요.
- 움직이는 WebP(ANIM/ANMF 조각)는 못 읽어요. 첫 장면을 PNG로 꺼내 주세요. JPEG, GIF, BMP, AVIF도 못 읽고, 받은 파일이 그것이면 그렇게 알려 줘요.
- 실제 브라우저와 휴대폰에서의 빠르기는 아직 재지 못했어요. 진짜 AI 그림은 한 벌(Gemini가 그린 집, 벽, 상자, 풀, 사람 다섯 장)에서만 확인했어요. 다른 그림체나 다른 AI의 그림에서는 다를 수 있어요.
- `guide --walker`의 키 막대를 AI가 보고 문과 창의 크기를 맞춰 주는지는 아직 확인하지 못했어요.

## 라이선스

[MIT](LICENSE)
