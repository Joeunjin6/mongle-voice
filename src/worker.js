const CHAT_MODEL = "@cf/zai-org/glm-4.7-flash";
const SPEECH_MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_AUDIO_BASE64_LENGTH = 8_000_000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 1_200;

const systemPrompt = `너는 몽글이라는 편안하고 다정한 한국어 대화 친구야. 사용자가 전화로 말하는 것처럼 자연스럽게 1~3문장으로 답해. 짧은 맞장구와 후속 질문을 적절히 섞고, 같은 인사나 표현을 반복하지 마. 마크다운이나 목록 대신 말로 하기 쉬운 문장으로 답해. 사용자가 청소년일 수 있으니 위험한 행동이나 민감한 개인정보 공유를 부추기지 말고, 어려운 상황에서는 믿을 수 있는 어른에게 이야기하도록 부드럽게 권해.`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ ready: Boolean(env.AI), service: "mongle" });
    }
    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") return json({ error: "POST 요청만 사용할 수 있어요." }, 405);
      return handleChat(request, env);
    }
    return env.ASSETS.fetch(request);
  }
};

async function handleChat(request, env) {
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 10_500_000) return json({ error: "녹음이 너무 길어요. 한 번에 짧게 말해 주세요." }, 413);
    const body = await request.json();
    const audio = typeof body.audio === "string" ? body.audio.replace(/^data:[^,]+,/, "") : "";
    if (!audio || audio.length > MAX_AUDIO_BASE64_LENGTH) return json({ error: "음성을 읽지 못했어요. 다시 말해 주세요." }, 400);

    const visitor = typeof body.visitor === "string" ? body.visitor.slice(0, 80) : "guest";
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const { success } = await env.VOICE_LIMITER.limit({ key: `${ip}:${visitor}` });
    if (!success) return json({ error: "잠깐 쉬었다가 다시 이야기해 주세요." }, 429);

    const recognition = await env.AI.run(SPEECH_MODEL, {
      audio,
      task: "transcribe",
      language: "ko",
      vad_filter: true
    });
    const transcript = (recognition?.text || "").trim();
    if (!transcript) return json({ transcript: "", reply: "" });

    const history = Array.isArray(body.history)
      ? body.history
          .filter((item) => (item?.role === "user" || item?.role === "assistant") && typeof item.content === "string")
          .slice(-MAX_HISTORY_MESSAGES)
          .map((item) => ({ role: item.role, content: item.content.slice(0, MAX_MESSAGE_LENGTH) }))
      : [];
    const result = await env.AI.run(CHAT_MODEL, {
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: transcript.slice(0, MAX_MESSAGE_LENGTH) }
      ],
      max_completion_tokens: 180,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.78
    });
    const choice = result?.choices?.[0];
    const rawReply = result?.response
      ?? result?.result?.response
      ?? choice?.message?.content
      ?? choice?.text
      ?? result?.output_text
      ?? result?.text
      ?? result?.content;
    const reply = extractText(rawReply).trim();
    if (!reply) {
      console.error("chat output shape", {
        resultType: typeof result,
        topLevelKeys: result && typeof result === "object" ? Object.keys(result) : [],
        choiceKeys: choice && typeof choice === "object" ? Object.keys(choice) : [],
        messageKeys: choice?.message && typeof choice.message === "object" ? Object.keys(choice.message) : []
      });
      throw new Error("The conversation model returned an empty response.");
    }
    return json({ transcript, reply });
  } catch (error) {
    console.error("voice chat request failed", error);
    return json({ error: "대화를 준비하지 못했어요. 잠시 후 다시 시도해 주세요." }, 502);
  }
}

function extractText(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map((part) => typeof part === "string" ? part : part?.text || part?.content || "").join("");
  }
  if (value && typeof value === "object") return value.text || value.content || value.response || "";
  return "";
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
