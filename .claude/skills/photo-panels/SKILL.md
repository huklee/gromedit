---
name: photo-panels
description: 여행 영상에서 사진 여러 장을 액자처럼 한 화면에 나란히 놓고 하나씩 밝히는 편집 방식. 여행 vlog(~/Work/trip-photo-organizer)를 만들거나 고칠 때 쓸 사진이 많거나, 영상 없이 사진만 있거나, 비슷한 순간의 사진이 2장 이상이면 사용한다. "사진 여러 장", "프레임처럼", "액자", "31번처럼", "사진이 빈약하다" 같은 요청에도 사용한다.
---

# 사진 여러 장을 한 화면에 (photo panels)

기준 예시: 31번. 먼저 저장소의 `CLAUDE.md`와 `profile/vlog.md`를 읽는다. 사용자가 따로 말한 것이 이 문서보다 먼저다.

## 원칙
- **사진 한 장은 한 번만.** 같은 사진을 확대해 가며 여러 컷으로 돌려쓰지 않는다. 첫 제목 화면에 쓴 사진도 본편에 다시 쓰지 않는다.
- 길이는 사진 수에 맞춘다. 35장이면 1분 30초쯤. 길이를 채우려고 반복하지 않는다.
- 거의 똑같은 사진은 하나만 고른다.

## 사진 나누기
찍은 시각 순서로 늘어놓고 장면마다 하나를 고른다.

| 사진 | 화면 |
|---|---|
| 같은 자리에서 찍은 비슷한 세로 사진 3장 (셀카, 포즈) | 3칸 |
| 짝이 되는 세로 사진 2장 (음식 둘, 둘이 번갈아 찍은 것) | 2칸 |
| 큰 풍경 1장 | 화면 꽉 차게 자르고 천천히 확대(`push` .07) |
| 가로 사진, 짝이 없는 사진 | 꽉 차게, 또는 `pic` 한 장 |

여러 칸 화면만 이어지면 단조롭다. 사이에 꽉 찬 풍경이나 영상 컷을 넣는다. 영상이 있는 여행이면 영상이 중심이고, 여러 칸은 사진이 몰린 순간에 쓴다.

## 만들기
`samples.py`의 `panels(이름, [(사진 경로, 가운데 x, 가운데 y, 폭)])`가 단계별 그림을 만든다. 처음에는 모두 어둡고 왼쪽부터 하나씩 밝아진다. x, y, 폭은 사진 크기에 대한 비율(0~1)이다. 3칸은 폭 .8, 2칸은 1에서 시작해 얼굴과 음식이 잘리지 않게 맞춘다.
이름은 반드시 `날짜_`로 시작한다(`2025-04-06_g33`). 편집기가 앞 글자를 날짜로 읽는다. 사진은 `out/photos/`나 원본 폴더에 있는 것을 쓰고, 원본은 읽기만 한다.

저장소 폴더에서, 이미 있는 프로젝트에 넣는 예:

```python
import json, samples as s
from gromedit import library, project

def group(name, shots, steps, **first):
    """steps: [(초, 자막, {추가 필드})], 사진마다 하나. first는 첫 컷에만 넣는 필드(bgm 등)."""
    out, paths = [], s.panels(name, shots)
    for n, (p, (sec, line, more)) in enumerate(zip(paths, steps, strict=True)):
        x = {"src": str(p), "in": 0, "out": sec, "gain": 0, "music": .7, "narr": [[0, sec, line]], **(first if n == 0 else {}), **more}
        x["sfx"] = [[0, "shutter"], *more.get("sfx", [])]
        if n == len(paths) - 1:
            x["push"] = .03  # 마지막 단계만 확대한다. 앞 단계에 넣으면 넘어갈 때 화면이 튄다
        out.append(x)
    library.build()  # 새 그림에 id를 준다
    ids = {v: k for k, v in json.loads(project.LIB.read_text())["files"].items()}
    return [{**x, "src": ids[x["src"]]} for x in out]
```

`d = project.load("번호")`로 읽고, 돌려받은 컷에 `tag`와 `hud`를 넣어 `d["clips"]`의 맞는 자리에 끼운 다음 `project.save(d, "한 줄 설명")`. 저장 전에 `rev`와 `log`로 사용자가 그사이 고친 것이 없는지 본다. 새 영상은 같은 컷 목록으로 `project.create`를 쓴다(이때는 `src` 대신 `path`).

## 시간과 자막
- 앞 단계는 1초씩, 다 밝아진 마지막 단계만 1.5초. 사용자가 정한 고정 기준이고, 한 장만 나오는 사진도 1.5초다. 렌더 전에 저장소에서 `.venv/bin/python tools/photos.py <번호>`를 실행해 맞춘다(`photo-timing` 스킬). 1초 단계의 자막은 10자 안팎으로 짧게.
- 자막도 차례로 이어지게 쓴다: "같이 한 장" → "두 번째. 눈 감음" → "세 번째. 이게 뜬 눈이래". 웃긴 말은 마지막 단계에 `pop`과 효과음으로 넣는다.
- 2칸에서는 "왼쪽은 간장게장", "오른쪽은 양념게장"처럼 가리켜도 좋다.

## 확인
1. `.venv/bin/python -m gromedit.project render <번호>` 뒤 `tools/qc.py a`, `tools/music.py`, 말소리가 있으면 `tools/sync.py`.
2. 컷마다 한 장씩 뽑아 직접 본다: 얼굴이나 음식이 잘렸는지, 자막이 얼굴을 가리는지, 같은 사진이 두 번 나오는지.
3. 가족, 병원, 영수증, 화면 캡처처럼 여행과 상관없는 사진이 섞이지 않았는지 본다. 유튜브에는 말하기 전까지 올리지 않는다.
