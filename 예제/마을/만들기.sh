#!/bin/bash
# 받은 그림 다섯 장으로 장면 페이지(page/)의 그림과 물체 정보를 다시 만들고, 장면을 검사해요.
# 쓰는 법: 예제/마을 폴더에서  bash 만들기.sh
# 손으로 고친 것은 없어요. 모두 mareumo 명령이에요.
set -u
cd "$(dirname "$0")"
M="node ../../bin/mareumo.js"; T=256x128     # 바닥 한 칸. 휴대폰 화면에서 흐리지 않게 크게 잡았어요
rm -rf 검사 page/img page/props.json
mkdir -p page/img
show() { echo "$1: 종료 코드 $2 ($3)"; }

# 소품과 건물: 배경을 빼고 칸에 맞게 줄여요. 높이는 밑그림을 만들 때 정한 값을 적어요
$M look 받은-그림/house.png --tile $T --sprite page/img --footprint 2x3x1.5 --save page/props.json --out 검사/house > /dev/null; show "집" $? "0이어야 해요"
$M look 받은-그림/wall.png  --tile $T --sprite page/img --footprint 1x3x1.5 --save page/props.json --out 검사/wall  > /dev/null; show "벽" $? "0이어야 해요"
$M look 받은-그림/crate.png --tile $T --sprite page/img --footprint 1x1x1   --save page/props.json --out 검사/crate > /dev/null; show "상자" $? "0이어야 해요"

# 캐릭터: 세워 두는 그림이라 각도는 재지 않아요. 몸 상자는 장면의 walker.size와 같게 적어요.
# --feet는 먼저 --feet 없이 돌려서(종료 코드 2) 검사/hero/hero.look.png의 흰 십자가 두 발 사이에 있는 것을 눈으로 보고 적은 값이에요
$M look 받은-그림/hero.png --kind figure --tile $T --sprite page/img --footprint 0.5x0.5x1.25 --feet 518,911 --save page/props.json --out 검사/hero > /dev/null; show "캐릭터" $? "0이어야 해요"

# 바닥: 받은 네모 무늬는 양 끝이 안 이어지고 구석에 표시가 있어요. --patch로 표시를 덮고 --mend로 양 끝을 잇고, 무늬 한 장이 5×5칸을 덮는 큰 타일로 만들어요
$M floor 받은-그림/floor.png --from square --tile $T --cover 5 --mend --patch --out 검사/floor > /dev/null; show "바닥" $? "0이어야 해요"
cp 검사/floor/floor.tile.png page/img/floor.png

# 게임 모듈. 내용은 그대로고, 웹에서 스크립트로 읽히게 이름만 .js로 바꿔요
$M game --out page > /dev/null && mv page/mareumo-game.mjs page/mareumo-game.js

# 장면 검사
$M order page/scene.json --out 검사/order > /dev/null; show "순서" $? "0이어야 해요"
$M map   page/scene.json --out 검사/map   > /dev/null; show "지도" $? "0이어야 해요. 가려지는 자리는 게임이 흐리게 그려요"
