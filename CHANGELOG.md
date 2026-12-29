# 변경 기록

## 2026-12-29 — 음성 대화 502 오류 수정

### 현상

통화 중 사용자가 말을 마치면 `/api/chat` 요청이 `502`를 반환했습니다. 브라우저에는 `Failed to load resource: the server responded with a status of 502`가 표시됐습니다.

### 원인

음성 인식은 Cloudflare Workers AI의 Whisper에서 정상 완료됐습니다. 그 다음 GLM-4.7-Flash가 기본 추론 모드로 실행되면서 짧은 대화 응답에 필요한 사용자 표시용 텍스트를 반환하지 않는 경우가 있었습니다. Worker는 응답의 `message.content` 또는 `response`만 읽었기 때문에 결과를 빈 답변으로 판단하고 502를 보냈습니다.

### 수정

- GLM 요청에 `chat_template_kwargs: { enable_thinking: false }`를 지정해 짧은 음성 대화에 불필요한 추론 생성을 끄도록 변경했습니다.
- 출력 토큰 제한을 `max_completion_tokens: 180`으로 지정했습니다.
- Worker의 응답 추출 로직을 `response`, Chat Completions의 `choices[0].message.content`, 텍스트 응답 필드 등 여러 응답 형태를 처리하도록 보강했습니다.
- Worker가 AI 예외를 로그에 남기고 브라우저에는 한국어 오류 안내를 반환하도록 유지했습니다.

### 확인

Cloudflare에 배포한 뒤 한국어 음성 WAV 입력을 `/api/chat`에 보내 확인했습니다. 요청이 `200`으로 끝났고, Whisper 전사 텍스트와 GLM 대화 답변을 모두 받았습니다.

배포 주소: <https://mongle-voice-chat.ocal-oice-hat.workers.dev>

배포 버전: `06185222-fed3-4b1c-9527-7f7d692a3265`

### 현재 음성 처리 흐름

1. 브라우저가 사용자의 발화를 녹음하고 약 1.25초의 조용한 구간 뒤 업로드합니다.
2. Worker가 Cloudflare Workers AI Whisper로 한국어를 전사합니다.
3. Worker가 대화 기록과 전사 결과를 GLM-4.7-Flash에 전달합니다.
4. 브라우저가 답변 텍스트를 표시하고 기기의 한국어 음성으로 읽습니다.

모델 서버나 GPU를 사용자의 컴퓨터에서 실행할 필요는 없습니다. 음성 데이터는 Cloudflare AI에서 처리되며, 애플리케이션은 대화 내용을 서버에 저장하지 않습니다.
