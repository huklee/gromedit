# gromedit

여행 사진과 영상을 Claude에게 맡겨 vlog로 만들고, 폰과 컴퓨터에서 이어서 고치는 편집실.

여행 폴더를 읽기 전용으로 스캔하고, 폰과 컴퓨터의 웹 편집기에서 영상을 편집한다. 새 영상의 첫 편집본과 큰 수정은 Claude Code가 이 저장소에서 하고, 같은 편집 파일을 이어서 고친다.

- 편집 상태: `projects/<번호>.json` 하나(이전 버전은 `projects/history/`). 웹 편집기와 `project.py`가 함께 쓴다. 개인 자료라 git에서 제외하므로 따로 백업해야 한다.
- 한 번만 추출: `library.py`가 소스마다 540p 미리보기, 필름 띠, 소리 크기를 `web/data/media/`에 만들고 `web/data/library.json`에 메모와 말한 내용까지 모은다. 새 소스가 생기면 다시 돌린다(있는 것은 건너뜀).
- 렌더: `project.py render <번호>`. 컷마다 `out/cache/`에 남겨서(최대 2.5GB) 바뀐 컷만 새로 만든다.
- 웹: `web/index.html`+`app.js`(내 영상, 만들기, 용량), `web/editor.html`+`editor.js`(편집기), `player.js`(미리보기. 편집 화면을 열면 모든 컷의 쓰는 구간(`/piece/`)과 음악, 효과음을 나오는 순서대로 받고, 끊기지 않을 만큼 받으면 재생 버튼이 켜짐. 폰은 360p이고 만든 조각은 `out/pieces/`에 1GB까지 남김), `ops.js`(편집 동작), `prompt.js`(Claude에게 보낼 글)
- 부탁 상태와 요약: `projects/asks/<번호>.json`. Claude가 `project.py done <번호> <키> "<요약>"`으로 끝을 알리면 편집기와 목록에 빨간 점이 뜨고(편집 화면을 열면 사라짐), 수정 기록에 요약이 남는다.
- 내 영상에서 누르면, 유튜브 링크가 있는 영상(오른쪽 위에 아이콘)은 유튜브로, 없는 영상은 편집 화면으로 간다. 카드의 ⋯에는 편집, 유튜브에 올리기, 지우기가 있다. 올리기는 Claude가 로그인된 브라우저로 하고(`profile/youtube.md`, `ytup.py`) 링크를 `project.py youtube <번호> <링크>`로 `projects/<번호>.json`에 넣는다.
- 영상 지우기: 내 영상에서 꾹 누르거나 '선택'으로 여러 개를 골라 지운다(두 번 확인). 편집 파일, 이전 버전, 부탁 기록, 완성 영상이 맥 휴지통의 `여행 편집실 <번호> <이름>` 폴더로 간다. 되살리려면 그 안의 `projects`와 `web` 내용을 같은 자리에 되돌려 넣고 `project.py index`를 실행한다. 원본과 내려받은 파일은 지우지 않는다.
- AI 대기열(오른쪽 위): 위에는 모든 영상의 작업 중, 대기 중 부탁을 순서대로, 아래 '완료'에는 지금까지 Claude가 한 작업 전부(끝난 부탁과, 부탁 없이 스레드에서 고친 기록)를 날짜별로, 걸린 시간과 함께 보여준다(시간은 보낸 때나 앞 부탁이 끝난 때부터. 부탁 없이 고친 기록에는 없다). 완료를 누르면 그 영상의 편집 화면이 열린다. 맨 아래 입력칸에서는 아무 부탁이나 바로 보낸다(`projects/asks/free.json`, `project.py done free <키> "<요약>" [<고친 번호>]`). 새 영상 요청은 `projects/asks/new.json`(`project.py done new <키> "<요약>" <만든 번호 ...>`).
- 속도 측정: `.venv/bin/python checks/bench.py` (약 9분). `out/bench/baseline.json`과 비교해 보여준다. 기준을 새로 잡을 때만 `--save baseline`. 일부만: `--only encode,film,web,start,feature,memory`, 실제 영상 두 편은 `--only whole --repeat 1`
- Claude에게 보내기: 만들기와 편집기의 요청을 slk-bridge 릴레이(127.0.0.1:47833/relay)로 스레드에 바로 보낸다. 스레드 아이디는 웹의 설정에서 넣고 `projects/relay-thread.txt`에 저장된다.
- 테스트: `node --test checks/*.test.mjs`

- 새 여행 추가: `.venv/bin/python scan.py "<폴더>"` (페이지를 새로고침하면 나타남)
- 웹에서 사진과 영상을 올려 새 영상 만들기: 만들기의 '사진·영상 올리기'. `out/uploads/<여행 이름>/`에 원본 그대로 저장하고(HEIC만 JPG로 바꿈) 그 폴더로 요청을 만든다. 자동으로 지우지 않는다.
- 만들기의 스타일 예시(`web/data/plans/`, 썸네일과 15초 안팎 영상): `.venv/bin/python plans.py [스타일]`. 전에 만든 영상의 컷을 골라 만들고, 예시를 바꿀 때만 다시 돌린다.
- 여행 찾기 탭: 해를 골라 누를 때만 Claude가 구글 포토에서 그 해의 여행 후보를 찾아 `projects/trips/<연도>.json`에 정리한다(방법은 `profile/find-trips.md`, 명령은 `trips.py`). 연도별 사진 수는 gphotos-sidecar가 받아 둔 `library.json`(찍은 시각 목록)에서 센다. 후보의 '영상 만들기'는 그 기간의 사진과 영상을 구글 포토에서 `out/trips/`로 받아 만들라는 요청을 보낸다.
- 페이지 서버: `node serve.mjs` (127.0.0.1:58462, tailscale serve 8462)
- 컷 형식은 `render.py` 맨 위 설명
- `samples.py`(첫 편집본 정의)는 실제 대화가 들어 있어 git에서 제외한다. 새로 받은 저장소에서는 이 파일이 있어야 `mapcard.py`, `checks/dry.py`, `checks/music.py`가 돈다. 따로 백업한다.
- 샘플 16~24(아내 시점 자막을 단 빠른 편집 4분대. 21~23은 16~20에 안 쓴 장면으로 만듦, 24는 19와 23을 합침). 01~15는 영상만 지웠고 정의는 남아 있어 번호를 주면 다시 만들어진다: `.venv/bin/python music.py` 후 `.venv/bin/python samples.py [번호]` (편집실에서 확인)
- 말 자막용 받아쓰기: `mkdir -p out/models && curl -L -o out/models/turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin` (574MB, 끝나면 지워도 됨) 후 `.venv/bin/python transcribe.py [slug 앞부분]`
- 테스트: `.venv/bin/python test_scan.py`
- 환경 다시 만들기: `uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python imageio-ffmpeg pillow numpy fonttools onnxruntime pywhispercpp`

클립 메모와 별점은 `web/data/<여행>/notes.json`에 있다. 스캔 결과, 결과물은 개인 자료라 git에서 제외한다.

## 편집 기준
모든 영상은 [profile/vlog.md](profile/vlog.md)를 따른다(콘셉트, 구성, 자막 규칙, 만드는 순서, 필요한 파일).
