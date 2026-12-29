let running = false;
let busy = false;
let stream;
let recorder;
let chunks = [];
let audioContext;
let analyser;
let frameId;
let hasSpeech = false;
let lastVoiceAt = 0;
let history = [];
let toastTimer;

const $ = (id) => document.getElementById(id);
const transcript = $("transcript");
const visitorId = getVisitorId();

function getVisitorId() {
  try {
    let id = localStorage.getItem("mongle-visitor-id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("mongle-visitor-id", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function setState(text, mode = "") {
  $("stateText").textContent = text;
  $("callState").classList.toggle("active", Boolean(mode));
  $("callVisual").classList.remove("listening", "speaking", "thinking");
  if (mode) $("callVisual").classList.add(mode);
}

function showToast(text, delay = 4200) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), delay);
}

function addBubble(who, text) {
  if (!text?.trim()) return;
  const bubble = document.createElement("div");
  bubble.className = `bubble ${who === "나" ? "you" : ""}`.trim();
  const label = document.createElement("span");
  label.className = "speaker";
  label.textContent = who === "나" ? "YOU" : "MONGLE";
  const body = document.createElement("span");
  body.textContent = text.trim();
  bubble.append(label, body);
  transcript.append(bubble);
  transcript.scrollTop = transcript.scrollHeight;
}

function updateButton() {
  $("callButton").classList.toggle("end", running);
  $("buttonText").textContent = running ? "통화 종료" : "통화 시작";
}

async function startCall() {
  if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
    showToast("마이크를 쓰려면 HTTPS 주소로 접속해 주세요.");
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showToast("이 브라우저에서 마이크를 사용할 수 없어요.");
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    running = true;
    busy = false;
    history = [];
    transcript.replaceChildren();
    updateButton();
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    await audioContext.resume();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    audioContext.createMediaStreamSource(stream).connect(analyser);
    setState("듣고 있어요", "listening");
    $("stateHint").textContent = "말을 마치고 잠깐 쉬면 몽글이가 대답해요";
    listenForTurn();
  } catch (error) {
    stopCall();
    showToast(error.message?.includes("Permission") ? "브라우저에서 마이크 권한을 허용해 주세요." : "마이크를 시작할 수 없어요. 권한을 확인해 주세요.");
  }
}

function listenForTurn() {
  if (!running || busy) return;
  chunks = [];
  hasSpeech = false;
  const options = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? { mimeType: "audio/webm;codecs=opus" } : undefined;
  recorder = options ? new MediaRecorder(stream, options) : new MediaRecorder(stream);
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
    chunks = [];
    if (hasSpeech && blob.size > 700) sendTurn(blob).catch(handleTurnError);
    else if (running) listenForTurn();
  };
  recorder.start(180);
  monitorAudio();
}

function monitorAudio() {
  if (frameId) cancelAnimationFrame(frameId);
  const values = new Uint8Array(analyser.fftSize);
  const tick = (now) => {
    if (!running || busy) return;
    analyser.getByteTimeDomainData(values);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      const sample = (values[i] - 128) / 128;
      sum += sample * sample;
    }
    const level = Math.sqrt(sum / values.length);
    $("callVisual").style.setProperty("--voice-level", `${Math.min(level * 280, 1)}`);
    if (level > 0.026) {
      hasSpeech = true;
      lastVoiceAt = now;
      setState("듣고 있어요", "listening");
    } else if (hasSpeech && now - lastVoiceAt > 1250 && recorder?.state === "recording") {
      busy = true;
      recorder.stop();
      setState("몽글이가 생각 중이에요", "thinking");
      $("stateHint").textContent = "잠시만요, 답을 준비하고 있어요";
      return;
    }
    frameId = requestAnimationFrame(tick);
  };
  frameId = requestAnimationFrame(tick);
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function sendTurn(blob) {
  if (!running) return;
  setState("음성을 알아듣고 있어요", "thinking");
  const audio = await blobToBase64(blob);
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audio, history: history.slice(-12), visitor: visitorId })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "잠시 뒤 다시 이야기해 주세요.");
  if (!running) return;

  const userText = (data.transcript || "").trim();
  const answer = (data.reply || "").trim();
  if (!userText) {
    busy = false;
    setState("듣고 있어요", "listening");
    $("stateHint").textContent = "편하게 이어서 말해 주세요";
    listenForTurn();
    return;
  }
  addBubble("나", userText);
  history.push({ role: "user", content: userText });
  if (!answer) throw new Error("답을 만들지 못했어요. 다시 한번 말해 주세요.");

  addBubble("몽글", answer);
  history.push({ role: "assistant", content: answer });
  history = history.slice(-12);
  setState("몽글이가 말하는 중이에요", "speaking");
  $("stateHint").textContent = "천천히 들어 주세요";
  await speak(answer);

  if (running) {
    busy = false;
    setState("듣고 있어요", "listening");
    $("stateHint").textContent = "편하게 이어서 말해 주세요";
    listenForTurn();
  }
}

function speak(text) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ko-KR";
    utterance.rate = 1.02;
    utterance.pitch = 1.06;
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find((voice) => /^ko([-_]|$)/i.test(voice.lang)) || null;
    utterance.onend = resolve;
    utterance.onerror = resolve;
    window.speechSynthesis.speak(utterance);
    setTimeout(resolve, Math.max(8000, text.length * 450));
  });
}

function handleTurnError(error) {
  if (!running) return;
  busy = false;
  setState("연결을 확인해 주세요");
  $("stateHint").textContent = "잠시 후 다시 말해보세요";
  showToast(error.message || "대화 중 오류가 생겼어요.", 5200);
  setTimeout(() => {
    if (running && !busy) {
      setState("듣고 있어요", "listening");
      listenForTurn();
    }
  }, 1200);
}

function stopCall() {
  running = false;
  busy = false;
  if (frameId) cancelAnimationFrame(frameId);
  frameId = null;
  if (recorder?.state === "recording") {
    recorder.onstop = null;
    recorder.stop();
  }
  window.speechSynthesis?.cancel();
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  audioContext?.close().catch(() => {});
  audioContext = null;
  setState("준비됐어요");
  $("stateHint").textContent = "버튼을 누르고 편하게 말해보세요";
  updateButton();
}

$("callButton").addEventListener("click", () => running ? stopCall() : startCall());
