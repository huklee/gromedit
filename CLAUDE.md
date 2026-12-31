여행 영상을 만들거나 고칠 때는 먼저 `profile/vlog.md`를 읽고 그 기준을 따른다.
편집 내용은 `projects/<번호>.json`에만 있다. `gromedit/project.py`(show, load, save, render)로 읽고 고치고, 소스 정보는 `web/data/library.json`을 쓴다. 이미 있는 것을 원본에서 다시 추출하지 않는다.
음악은 `web/data/library.json`의 `music`에서 고른다. `mine`이 있는 곡은 사용자가 "음악" 화면에서 직접 올린 곡이니 후보에 꼭 넣는다. 나머지 곡의 분위기는 `kind`에 있다.
명령은 저장소 폴더에서 `.venv/bin/python -m gromedit.<이름>`으로 실행한다(예: `-m gromedit.project show 35`). `gromedit/`의 파일을 경로로 직접 실행하면 오류가 난다.
