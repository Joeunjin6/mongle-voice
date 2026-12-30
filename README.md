# 몽글 · 한국어 음성 대화

브라우저에서 말을 걸면 몽글이가 음성으로 답하는 작은 전화형 대화 앱입니다. 웹사이트와 AI 처리는 Cloudflare에 배포되어 있어, 방문자는 GPU 컴퓨터나 로컬 모델 서버를 준비하지 않고 링크에서 바로 사용할 수 있습니다.

**바로 사용하기:** [몽글 음성 대화 열기](https://mongle-voice-chat.ocal-oice-hat.workers.dev)

## 화면 미리보기

통화를 시작하기 전의 준비 화면입니다. `통화 시작`을 누르고 말하면, 잠깐 조용해진 뒤 음성이 전송됩니다.

![몽글 음성 대화 준비 화면](docs/screenshots/mongle-home.png)

## 주요 기능

- **말이 끝나면 자동으로 전송** — 브라우저가 발화 뒤 약 1.25초 동안 조용한 상태를 감지하면 녹음을 마치고 보냅니다.
- **한국어 음성 인식** — Cloudflare Workers AI의 `@cf/openai/whisper-large-v3-turbo`가 음성을 텍스트로 바꿉니다.
- **자연스러운 대화 응답** — `@cf/zai-org/glm-4.7-flash`가 최근 대화를 참고해 짧은 한국어 답변을 만듭니다.
- **기기 음성으로 답변 재생** — 브라우저의 `SpeechSynthesis`를 사용합니다. 음성 종류와 품질은 기기와 브라우저에서 제공하는 한국어 음성에 따라 달라집니다.
- **가볍고 간결한 화면** — 통화 상태, 대화 내용, 마이크 동작에 필요한 요소만 둔 핑크와 노란색 디자인입니다.
- **요청 제한** — Worker에서 IP와 방문자 식별값을 기준으로 분당 18회 요청 제한을 적용합니다.

## 사용 방법

1. [몽글 음성 대화](https://mongle-voice-chat.ocal-oice-hat.workers.dev)를 엽니다.
2. 마이크 권한을 허용하고 통화 시작 버튼을 누릅니다.
3. 편하게 말합니다. 말이 끝난 뒤 잠깐 멈추면 음성이 자동으로 전송됩니다.
4. 몽글이가 답변을 말한 뒤 대화를 이어갑니다.

마이크 접근은 HTTPS 또는 개발용 `localhost`에서 동작합니다. 기기에서 한국어 음성을 사용할 수 없으면 브라우저의 음성 합성 지원 상태를 확인해 주세요.

## 처리 구조

```mermaid
flowchart LR
    A[브라우저 마이크] -->|발화 녹음 · 무음 감지| B[Cloudflare Worker]
    B -->|음성 전사 요청| C[Workers AI Whisper STT]
    C -->|전사와 최근 대화| D[Workers AI GLM-4.7-Flash LLM]
    D -->|전사·답변 JSON| B
    B --> E[브라우저 화면]
    E -->|답변 텍스트| F[기기 한국어 음성 합성 TTS]
```

브라우저가 녹음한 음성을 `/api/chat`으로 보내면 Worker가 전사와 답변 생성을 차례로 요청합니다. 답변 음성은 서버에서 생성하지 않고 방문자의 브라우저가 재생합니다. 대화 기록은 탭이 열려 있는 동안 브라우저 메모리에만 유지됩니다. 음성은 전사와 답변을 위해 Cloudflare Workers AI로 전송되며, 이 앱은 별도 데이터베이스에 대화 기록을 저장하지 않습니다.

## 사용한 AI 모델과 음성 기술

몽글은 하나의 음성 대 음성 모델이 통화 전체를 처리하는 방식 대신 **STT → LLM → TTS**를 이어서 사용합니다. 음성 인식과 대화 답변 생성은 Cloudflare Workers AI에서 실행되고, 마지막 음성 읽기는 방문자 기기의 브라우저가 담당합니다.

| 단계 | 사용 기술 | 역할 |
| --- | --- | --- |
| STT · 음성 인식 | Cloudflare Workers AI `@cf/openai/whisper-large-v3-turbo` | 한국어 음성을 텍스트로 전사합니다. Worker가 `language: "ko"`, `task: "transcribe"`와 VAD 필터를 지정합니다. |
| LLM · 대화 생성 | Cloudflare Workers AI `@cf/zai-org/glm-4.7-flash` | 전사된 문장과 직전 대화 기록을 받아 몽글의 한국어 답변을 작성합니다. |
| TTS · 음성 재생 | 브라우저 `SpeechSynthesis` / `SpeechSynthesisUtterance` | 답변 텍스트를 기기에 등록된 한국어 음성으로 읽습니다. 별도의 Cloudflare TTS 모델은 사용하지 않습니다. |

### 모델별 동작 설정

- **Whisper Large v3 Turbo** — 음성의 `ko` 전사를 요청하고, 말이 없는 구간을 거르는 VAD 옵션을 켭니다.
- **GLM-4.7-Flash** — 시스템 지침과 최근 대화 최대 12개 메시지, 새 전사 결과를 함께 전달합니다. 한 메시지는 최대 1,200자로 제한합니다. 통화에서 바로 말하기 좋은 1~3문장 답변을 요청하고, 최대 출력은 180 토큰, temperature는 `0.78`로 설정했습니다. 빈 답변이 발생하던 502 문제를 막기 위해 `enable_thinking: false`도 지정합니다.
- **기기 음성 합성** — `ko-KR` 음성을 우선 선택하고 재생 속도 `1.02`, 음높이 `1.06`을 적용합니다. 실제 음색과 제공 여부는 운영체제와 브라우저에 설치된 음성에 따라 달라집니다.

따라서 방문자가 별도 모델이나 API 키를 설치할 필요가 없습니다. Whisper와 GLM 호출은 배포된 Cloudflare Worker가 처리하고, TTS는 브라우저 기본 기능을 사용합니다.

## 프로젝트 구성

```text
.
├── public/
│   ├── app.js          # 마이크 녹음, 무음 감지, 대화 화면과 음성 재생
│   ├── index.html      # 앱 화면 구조
│   └── styles.css      # 반응형 핑크·노란색 디자인
├── src/
│   └── worker.js       # /api/chat, Workers AI 호출, 입력 검사와 오류 처리
├── wrangler.jsonc      # Worker, 정적 파일, AI 및 요청 제한 설정
├── CHANGELOG.md        # 502 오류 원인, 수정 내용, 배포 확인 기록
└── package.json        # 개발·배포 명령
```

## 로컬에서 실행

필요한 것: Node.js와 Cloudflare 계정. 개발 서버에서도 Workers AI binding을 사용하므로 Wrangler에 Cloudflare 로그인이 필요합니다.

```bash
npm install
npx wrangler login
npm run dev
```

`npm run dev`는 Wrangler 개발 서버를 실행합니다. AI 모델은 로컬 GPU에서 실행되지 않고 Cloudflare Workers AI의 원격 binding을 사용합니다. 브라우저에서 Wrangler가 표시한 로컬 주소를 열고 마이크 권한을 허용하면 됩니다.

## Cloudflare에 배포

계정에 Workers AI를 사용할 수 있도록 설정한 다음 로그인하고 배포합니다.

```bash
npx wrangler login
npm run deploy
```

`wrangler.jsonc`에서 Worker 이름, 정적 파일 경로, AI binding과 분당 요청 제한을 관리합니다. 배포 주소를 바꾸려면 Cloudflare Worker의 이름과 설정을 함께 확인하세요. 사용량 한도와 과금 조건은 Cloudflare 계정의 요금제 및 Workers AI 설정을 따릅니다.

## API

| 경로 | 용도 |
| --- | --- |
| `GET /api/health` | Worker와 AI binding 준비 상태 확인 |
| `POST /api/chat` | 음성 데이터와 대화 기록을 보내 전사 및 답변 받기 |

정상 대화 응답에는 `transcript`와 `reply`가 포함됩니다. 처리에 실패하면 Worker가 한국어 오류 안내와 HTTP 상태 코드를 반환합니다.

## 502 오류 수정 기록

초기 음성 대화에서 전사는 성공했지만 GLM-4.7-Flash가 기본 추론 모드에서 화면에 표시할 답변 텍스트를 비워 보내는 경우가 있었습니다. Worker가 빈 응답을 감지해 502를 반환했습니다. 추론 모드를 끄고 출력 토큰을 제한했으며, 여러 응답 형식에서 답변을 읽도록 Worker를 보강했습니다. 배포된 `/api/chat`에 한국어 WAV 입력을 보내 HTTP 200과 전사·답변을 확인했습니다.

상세한 원인과 변경 사항은 [CHANGELOG.md](CHANGELOG.md)에 적었습니다.

## 기술 스택

- Cloudflare Workers와 Workers Static Assets
- Cloudflare Workers AI: Whisper Large v3 Turbo, GLM-4.7-Flash
- 브라우저 표준 API: `MediaRecorder`, `SpeechSynthesis`
- JavaScript, HTML, CSS, Wrangler
