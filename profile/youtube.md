# 유튜브에 올리는 방법

제목, 설명, 음악 표기 기준은 `vlog.md`의 "유튜브에 올릴 때"를 따른다. 공개 범위는 요청에 적힌 대로 하고, 없으면 비공개. 로그인된 브라우저(Aside)로 유튜브 스튜디오에서 올린다. 채널 번호는 `projects/youtube-channel.txt`에 있다(아래 `<채널>`).

1. **준비**: `projects/<번호>.json`의 `rev`와 `web/data/samples/<번호>.done.json`의 `rev`가 다르면 먼저 `.venv/bin/python -m gromedit.project render <번호>`. 쓴 음악은 `web/data/samples/index.json`의 `music`, 저작자는 `gromedit/bgm.py`에서 찾는다. 사용자가 직접 올린 곡(`web/data/library.json`의 `music`에서 `mine`)은 저작자와 이용 조건을 지어내지 말고, 모르면 완료 요약에 적어 알린다. 공유마당 곡은 이용 조건(CC BY, 기증저작물)도 확인해 적는다. 지도가 나오면 "지도: © OpenStreetMap contributors".
2. **중복 확인**: `https://studio.youtube.com/channel/<채널>/videos/upload` 목록의 맨 위에 방금 올린 같은 제목이 있으면 다시 올리지 않는다. 그 링크를 등록하고 끝낸다.
3. **세션**: `nohup .venv/bin/python -m gromedit.ytup open > /tmp/ytup.log 2>&1 &`, 5초 뒤 `echo 'console.log(pwd)' | .venv/bin/python -m gromedit.ytup run pwd`. 나온 폴더에 `artifacts/`를 만들고 `<번호>.mp4`와 썸네일(제목이 보이는 1.5초 화면, 1280x720 JPG)을 복사한다(`cp -c`). 브라우저는 이 폴더의 파일만 올릴 수 있다.
4. **올리기** (`.venv/bin/python -m gromedit.ytup run <이름> < 파일.js`로 하나씩, 페이지는 이어진다)
   - `await openTab('https://studio.youtube.com/channel/<채널>/videos/upload?d=ud')`, `page.locator('input[type=file]').first().setInputFiles('./artifacts/<번호>.mp4')`, `ytcp-uploads-dialog #title-textarea #textbox`가 나올 때까지 기다린다.
   - `const dlg = page.locator('ytcp-uploads-dialog')`. 제목 `#title-textarea #textbox`, 설명 `#description-textarea #textbox`에 `fill`. 제목 "Details"를 한 번 눌러 해시태그 목록을 닫는다.
   - 아동용 아님: `tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]`. 썸네일: `ytcp-thumbnail-uploader input[type=file], #file-loader`.
   - `.progress-label`에서 "Uploading"이 사라질 때까지 기다린다.
   - `#step-badge-3`을 누르고 공개 범위를 고른다: `tp-yt-paper-radio-button[name="PRIVATE"]`, `UNLISTED`(일부 공개), `PUBLIC`(공개). `aria-checked`가 `true`인지 **화면으로도 확인한 뒤** `#done-button`. 링크는 `a[href*="youtu.be"]`.
5. **링크 등록**: 저장되면 바로 `.venv/bin/python -m gromedit.project youtube <번호> <링크>`. 처리와 검사를 기다리기 전에 한다.
6. **확인**: 목록 맨 위 줄에서 제목, 공개 범위, 처리와 저작권 검사 결과를 본다(보통 1~2분).
7. **정리**: 연 탭을 닫고 `.venv/bin/python -m gromedit.ytup close`. `artifacts/`에 복사한 파일을 지운다.

로그인이 풀렸거나 화면이 달라서 못 올리면 멈추고 까닭을 알린다. 이미 있는 영상은 지우거나 공개 범위를 바꾸지 않는다.
