<div align="center">
  <img src="docs/logo.png" width="140" alt="gromedit 로고: 슬레이트 모자를 쓴 점토 비글">
  <h1>gromedit</h1>
  <p><strong>여행 폴더를 넣으면, vlog가 나와요.</strong><br>첫 편집은 Claude가 하고, 웃음 포인트는 폰에서 직접 다듬어요.</p>
  <p>
    <img src="https://img.shields.io/badge/platform-macOS-lightgrey?style=flat" alt="플랫폼: macOS">
    <img src="https://img.shields.io/badge/Node.js-no%20dependencies-5FA04E?style=flat&logo=nodedotjs&logoColor=white" alt="Node.js, 추가 패키지 없음">
    <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=flat&logo=python&logoColor=white" alt="Python 3.12">
  </p>
  <p><a href="README.md">English</a> · <b>한국어</b></p>
  <p>
    <a href="#기능">기능</a> ·
    <a href="#시작하기">시작하기</a> ·
    <a href="#사용법">사용법</a> ·
    <a href="#작동-방식">작동 방식</a> ·
    <a href="docs/reference.md">자세한 설명 (영어)</a>
  </p>
</div>

여행 가서 찍은 영상 수백 개, 아직 폴더에 그대로 있죠?

그 폴더를 gromedit에 맡겨 보세요. [Claude Code](https://claude.com/claude-code)가 영상을 살펴보고 장면을 골라, 자막과 음악까지 넣은 첫 편집본을 만들어요. 그다음은 웹 편집기에서 직접 고치거나, 바꾸고 싶은 점을 말만 하면 돼요.

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="비포 애프터: 자막을 더 웃기게 해 달라고 적으면 A small boat 같은 밋밋한 자막이 Parking was easy로 바뀌는 모습"><br>
  <sub>이 부탁을 받고 Claude가 실제로 쓴 자막이에요. 여행은 지어낸 것이고, 기다리는 시간은 잘라냈어요.</sub>
</p>

> [!NOTE]
> Mac 한 대에서 돌리는 개인 프로젝트예요.

## 말만 하세요

편집을 몰라도 괜찮아요. 영상을 열고 **AI에게 부탁하기**를 누른 다음, 친구에게 말하듯 적으면 돼요.

> *자막을 더 웃기게 해줘*<br>
> *첫 장면을 더 재밌게 해줘*<br>
> *30초 세로 쇼츠도 만들어줘*

Claude가 지금 열어 둔 그 편집을 이어서 고치고, 끝나면 빨간 점으로 알려 줘요. 마음에 안 들면 되돌리거나 이전 버전으로 돌아가면 돼요.

## 기능

- **편집 없이 받는 첫 편집본**: 여행, 스타일, 길이만 고르면 나머지는 Claude가 해요.
- **폰에서도 되는 진짜 편집기**: 소파에서도 책상에서도 자르고, 순서를 바꾸고, 자막과 음악을 넣어요.
- **하루가 그려지는 지도**: 실제 지도 위에 들른 곳을 따라 이동 경로가 그려지고, 장소마다 사진을 말풍선으로 띄울 수도 있어요.
- **잊고 있던 여행 찾기**: 시킬 때만 Claude가 구글 포토에서 한 해의 여행을 찾아요.
- **끝나고 사진 정리까지**: 구글 포토의 여행 사진을 날짜별로 보며 남길 것을 골라요. 확정하면 나머지를 구글 포토 휴지통으로 보내요.
- **한 컷 바꾸면 한 컷만 다시**: 나머지 컷은 만들어 둔 것을 그대로 써요.
- **유튜브까지 한 번에**: Claude가 로그인된 브라우저로 완성 영상을 올리고 링크를 저장해요.
- **원본은 그대로**: 여행 폴더는 읽기만 하고 절대 바꾸지 않아요.
- **영어와 한국어**: 화면도, Claude에게 보내는 요청도 고른 언어로 나와요.

## 화면

**여행 고르고, 스타일 고르고, 만들기**

<img src="docs/screenshots/create.webp" width="100%" alt="여행, 스타일, 요청 칸이 있는 만들기 화면">

**원하면 컷 하나하나 직접**

<img src="docs/screenshots/editor.webp" width="100%" alt="컴퓨터의 편집 화면: 소스, 미리보기, 컷 설정, 타임라인">

**마무리는 폰에서, 아니면 Claude에게**

<img src="docs/screenshots/phone.webp" width="100%" alt="폰 화면 세 개: 영상 목록, 편집기, Claude에게 부탁하기">

## 시작하기

### 필요한 것

- macOS, 버전 26에서 확인했어요 (렌더링에 VideoToolbox, `sips`, 시스템 글꼴을 써요)
- [Node.js](https://nodejs.org), 버전 26에서 확인했어요
- [uv](https://docs.astral.sh/uv/), Python 3.12를 설치해 줘요
- [Claude Code](https://claude.com/claude-code), 첫 편집과 큰 수정에 써요

FFmpeg은 Python 패키지에 들어 있어요.

### 설치

```bash
git clone https://github.com/huklee/gromedit.git
cd gromedit

# Python 환경
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt

# 자막 글꼴과 말하는 구간을 찾는 모델
mkdir -p out/fonts out/models
curl -L -o out/fonts/Jua-Regular.ttf https://github.com/google/fonts/raw/main/ofl/jua/Jua-Regular.ttf
curl -L -o out/fonts/BlackHanSans-Regular.ttf https://github.com/google/fonts/raw/main/ofl/blackhansans/BlackHanSans-Regular.ttf
curl -L -o out/models/silero_vad.onnx https://github.com/snakers4/silero-vad/raw/master/src/silero_vad/data/silero_vad.onnx

# 효과음과 배경음악
.venv/bin/python -m gromedit.sfx
.venv/bin/python -m gromedit.bgm   # 34곡, 오래 걸릴 수 있어요
```

공유마당 28곡은 사이트가 자동 다운로드를 막아서 `gromedit/bgm.py`가 링크만 보여 줘요. 쓰려면 화면에 나온 경로에 직접 받아 두고 `.venv/bin/python -m gromedit.bgm`을 다시 실행하세요.

### 실행

```bash
.venv/bin/python -m gromedit.scan "/여행/폴더/경로"   # 여행 읽기
.venv/bin/python -m gromedit.library                  # 편집기용 미리보기 만들기
npm start                                             # http://127.0.0.1:58462 열기
```

서버는 이 Mac에서만 접속할 수 있고 로그인이 없어요. 폰에서 쓰려면 [Tailscale Serve](https://tailscale.com/kb/1312/serve) 같은 사설망으로 연결하세요.

## 사용법

1. **여행 추가**: 폴더에 `.venv/bin/python -m gromedit.scan`을 실행하거나, 만들기 화면에서 사진과 영상을 올려요.
2. **영상 요청**: 스타일, 길이, 편 수를 골라요. 요청을 Claude Code 스레드로 보내거나, 복사해서 직접 붙여 넣어요.
3. **편집**: 영상을 열어 컷, 자막, 음악을 바꾸거나 Claude에게 부탁해요.
4. **내보내기**: 편집기에서 내보내거나 `.venv/bin/python -m gromedit.project render <번호>`를 실행해요.

화면에서 요청을 바로 보내려면 로컬 릴레이가 필요해요([설명](docs/reference.md#sending-requests-to-claude)). 복사해서 쓰면 없어도 돼요.

<details>
<summary><strong>선택: 자막용 받아쓰기</strong></summary>

<br>

Whisper 모델(574MB)을 받은 뒤 받아쓰기를 실행해요. 끝나면 모델은 지워도 돼요.

```bash
curl -L -o out/models/turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
.venv/bin/python -m gromedit.transcribe [여행 이름 앞부분]
```

</details>

## 작동 방식

| 단계 | 하는 일 | 파일 |
|---|---|---|
| 스캔 | 원본에서 찍은 시각, 크기, 작은 화면을 읽어요 | `gromedit/scan.py` |
| 추출 | 540p 미리보기, 필름 띠, 소리 크기를 파일마다 한 번만 만들어요 | `gromedit/library.py` |
| 편집 | 영상 전체를 `projects/<번호>.json` 하나에 담고 이전 버전도 남겨요 | `gromedit/project.py`, `web/` |
| 렌더 | 컷마다 인코딩해 남겨 두고 이어 붙여 MP4로 만들어요 | `gromedit/render.py` |

웹 화면은 빌드 과정이 없는 JavaScript이고, `server/index.mjs`는 Node.js 기본 기능만 써요.

### 내 자료

`projects/`, `out/`, `web/data/`에는 편집 내용, 복사한 영상, 완성 영상이 들어 있어요. Git에는 올라가지 않으니 **`projects/`는 따로 백업하세요.**

영상은 이 Mac에서 처리해요. Claude가 편집할 때 읽는 화면, 받아쓴 말, 메모는 Anthropic으로 전송돼요.

## 문서

- [자세한 설명](docs/reference.md): 명령, 자료 파일, 대기열, 영상 지우기와 되살리기 (영어)
- `profile/vlog.md`: 나만의 편집 기준. 직접 만들어 두면 Claude가 모든 요청에서 이 기준을 따라요. Git에는 올라가지 않아요
- [유튜브에 올리기](profile/youtube.md), [여행 찾기](profile/find-trips.md): Claude가 따르는 순서

## 개발

### 폴더 구조

```
gromedit/   Python: 여행 스캔, 편집 저장, 렌더, 음악과 효과음
server/     Node.js 서버: 하는 일마다 파일 하나, 주소는 api.mjs
web/        화면, js/ css/ assets/
profile/    Claude가 따르는 편집 기준
tests/      자동 테스트
tools/      완성 영상 검사, 속도 측정
docs/       자세한 설명
```

### 테스트

```bash
npm test
```

테스트 하나가 `gromedit/library.py`가 만드는 폴더를 쓰니, 먼저 `.venv/bin/python -m gromedit.library`를 한 번 실행하세요. 속도 측정은 [벤치마크](docs/reference.md#benchmarks)에 있어요.

## 출처

- 음악: Kevin MacLeod ([incompetech.com](https://incompetech.com)), 공유마당, Internet Archive의 음악가들. 출처는 `gromedit/bgm.py`에 있어요. **영상을 공개할 때는 쓴 곡마다 출처를 적으세요.**
- 스크린샷은 예시로 만든 여행이고, 사진은 [Lorem Picsum](https://picsum.photos)에서 받은 [Unsplash](https://unsplash.com) 사진이에요
- 지도 자료 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 기여자, ODbL
- [FFmpeg](https://ffmpeg.org), [whisper.cpp](https://github.com/ggerganov/whisper.cpp), [Silero VAD](https://github.com/snakers4/silero-vad), 주아체와 검은고딕 글꼴

## 라이선스

[MIT](LICENSE)예요. 함께 들어 있는 제목 글꼴(`web/assets/title.woff`, 검은고딕)은 [SIL Open Font License 1.1](https://openfontlicense.org)을 따르고, 음악, 사진, 지도 데이터는 각자의 라이선스를 따라요.
