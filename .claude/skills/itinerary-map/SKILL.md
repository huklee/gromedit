---
name: itinerary-map
description: 여행 영상의 일정 화면을 실제 지도 위에 이동 경로가 그려지는 카드로 만드는 기본 방식. 여행 vlog를 새로 만들 때 항상 쓰고, "itinerary", "일정", "동선", "지도", "경로", "DAY 카드" 요청이나 노선도 모양 일정 카드(samples.py의 card)를 바꿀 때도 쓴다.
---

# 일정은 지도로 (itinerary map)

모든 여행 영상의 일정 화면은 `gromedit/mapcard.py`의 지도 카드로 만든다. 노선도 카드(`samples.py`의 `card`)는 새로 쓰지 않는다. 예외는 위치를 한 곳도 확인할 수 없을 때뿐이고, 그때는 사용자에게 알린다. 이미 만든 영상은 사용자가 말할 때만 바꾼다.

## 1. 위치 찾기
- 원본의 GPS를 먼저 쓴다. 구글 포토에서 `=w…`로 받은 사진에는 GPS가 없다. 그때는 `gromedit/ytup.py`로 연 브라우저에서 `https://photos.google.com/photo/<id>`를 열고 `i`를 눌러 정보 창의 `a[href*="maps?q=loc:"]` 좌표를 읽는다. 보기만 하고, 들를 곳마다 한 장이면 된다. 사진 id는 `projects/trips/<연도>.items.json`.
- 실내 사진은 앞 장소의 좌표가 남아 있을 수 있다. 시각과 간판이 좌표와 안 맞으면 쓰지 않는다.
- 이름은 GPS, 간판, 대화로 확인된 것만. 모르면 "첫날 저녁", "기차 타러"처럼 쓴다.
- **집과 숙소는 찍지 않는다.** 병원, 회사도 뺀다.

## 2. 지도 자료
`out/maps/<장소>.json`이 있고 들를 곳을 모두 덮으면 그대로 쓴다. 없으면 영역(남, 서, 북, 동)만 보내 한 번 받는다. 화면보다 넉넉하게 잡는다.

```bash
B=51.465,-0.19,51.555,0.10
printf '[out:json][timeout:100];(way[highway~"^(motorway|trunk|primary|secondary)$"](%s);way[natural~"^(water|coastline)$"](%s);relation[natural=water](%s);way[leisure=park](%s);relation[leisure=park](%s););out geom;' $B $B $B $B $B > /tmp/q.txt
curl -sS -A 'mapcard/1' --data-urlencode "data@/tmp/q.txt" https://overpass-api.de/api/interpreter -o out/maps/<장소>.json
```

- 폭 3km 아래의 동네 지도는 `tertiary|residential|pedestrian`도 넣고, 기차 이동은 `way[railway=rail]`을 넣고 카드에 `train=True`.
- 산이 많은 곳은 `way[natural=wood]`와 `relation[natural=wood]`도 넣는다.
- 바다가 없는 도시는 `cards.py`의 `BOX`에 장소를 더한다(서, 남, 동, 북, 자료보다 넓게).

## 3. 카드 만들기
저장소 폴더의 `cards.py`(실제 동선이라 Git에 올리지 않는다, 없으면 `BOX, CARDS = {}, {}`로 만든다)의 `CARDS["<번호>"]`에 하루 한 장씩 넣고 `.venv/bin/python -m gromedit.mapcard <번호>`를 실행한다. `out/samples/cardmap<번호>-<day>.mp4`가 생긴다. 값의 뜻은 `mapcard` 함수 설명에 있다.

- 보통 하루 한 장. 1박 2일처럼 짧고 들를 곳이 5곳 안쪽이면 한 장으로 합친다(`day="1박 2일"`).
- 들를 곳은 3~6곳, 실제로 간 순서. 붙어 있는 곳은 하나로 묶고 번호를 "4·5"로 쓴다.
- 길이는 2.5~5초. 마지막 핀이 찍히고 0.7초쯤 남긴다.
- 멀리 떨어진 곳이 섞이면 `views`를 여러 개 넣어 확대하고 옮겨 간다. 밥집은 `food`에 넣어 노란 핀으로 한다.
- 지도 오른쪽 아래의 OpenStreetMap 표시는 지우지 않고, 유튜브 설명에도 `지도: © OpenStreetMap contributors (ODbL)`를 넣는다.

## 4. 영상에 넣기
- 첫 장은 제목 바로 다음, 나머지는 그날의 첫 컷 앞. `tag`와 `hud`는 비운다.
- `library.build()`로 id를 받고 `project.load`/`save`로 넣는다. `sfx`는 `[[0, "whoosh"], [핀 시각, "tick"], …]`.
- 길이가 바뀌면 유튜브 문구의 챕터 시각과 컷 목록도 고친다.

장소가 바뀔 때마다 지도에서 줌인하고 장소 사진을 말풍선으로 띄우는 카드는 [spot-photos](../spot-photos/SKILL.md)를 따른다.

## 확인
마지막 장면을 한 장 뽑아 본다: 글자표끼리나 제목 상자와 겹치지 않는지, 핀이 모두 화면 안에 있는지, 강과 바다가 제대로 칠해졌는지, 순서가 맞는지. 겹치면 글자표 방향(`l r t b`)이나 `views`를 바꾼다.
