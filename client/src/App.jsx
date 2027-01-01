import { useEffect, useMemo, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL || "http://localhost:4000";
const BOLNA_AGENT_ID =
  import.meta.env.VITE_BOLNA_AGENT_ID || "226dcc5c-8b0b-4ce5-8082-575fd51a12cd";
const BOLNA_STUDIO_URL = `https://platform.bolna.ai/agent/${BOLNA_AGENT_ID}`;
const BOLNA_EXECUTIONS_URL = `https://platform.bolna.ai/agent-executions/${BOLNA_AGENT_ID}`;

const DEFAULT_SETTINGS = {
  speed: 1,
  tone: "Friendly",
  voice: "Aria-Warm",
  language: "Auto-detect",
  replyLength: "Short",
  customInstructions: ""
};

function readStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

async function post(endpoint, body = {}) {
  const response = await fetch(`${API}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

export default function App() {
  const [status, setStatus] = useState("Idle");
  const [error, setError] = useState("");
  const [orders, setOrders] = useState([]);
  const [transcript, setTranscript] = useState([]);
  const [textInput, setTextInput] = useState("");
  const [handoffCard, setHandoffCard] = useState(null);
  const [selectedCall, setSelectedCall] = useState(null);
  const [voices, setVoices] = useState([]);
  const [bolnaExecutions, setBolnaExecutions] = useState([]);
  const [bolnaNote, setBolnaNote] = useState("");

  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorage("aria_settings", {})
  }));
  const [history, setHistory] = useState(() => readStorage("aria_calls", []));

  const settingsRef = useRef(settings);
  const activeRef = useRef(false);
  const speakingRef = useRef(false);
  const thinkingRef = useRef(false);
  const recognizerRef = useRef(null);
  const handlerRef = useRef(null);
  const endCallRef = useRef(null);
  const sessionRef = useRef(null);
  const speechTokenRef = useRef(0);
  const transcriptRef = useRef([]);
  const silenceTimerRef = useRef(null);
  const silenceCountRef = useRef(0);
  const micBlockedRef = useRef(false);
  const speechTimerRef = useRef(null);

  const recordRef = useRef({
    intent: "GENERAL_SUPPORT",
    orderId: null,
    verified: false,
    tools: [],
    resolution: "UNRESOLVED",
    handoff: null
  });

  useEffect(() => {
    settingsRef.current = settings;
    localStorage.setItem("aria_settings", JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    loadOrders();
    loadCalls();
    loadBolnaExecutions();

    if (!window.speechSynthesis) return;
    function updateVoices() {
      setVoices(window.speechSynthesis.getVoices());
    }
    updateVoices();
    window.speechSynthesis.addEventListener("voiceschanged", updateVoices);

    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", updateVoices);
      activeRef.current = false;
      speechTokenRef.current++;
      window.speechSynthesis.cancel();
      clearTimeout(silenceTimerRef.current);
      clearTimeout(speechTimerRef.current);
      try {
        recognizerRef.current?.abort();
      } catch {}
    };
  }, []);

  useEffect(() => {
    handlerRef.current = handleUserMessage;
    endCallRef.current = endCall;
  });

  async function loadOrders() {
    try {
      const response = await fetch(`${API}/api/orders`);
      if (!response.ok) throw new Error();
      setOrders(await response.json());
    } catch {
      setError("Backend reachable nahi hai. Server terminal check karo.");
    }
  }

  async function loadCalls() {
    try {
      const response = await fetch(`${API}/api/calls`);
      const data = await response.json();
      if (Array.isArray(data) && data.length) {
        setHistory(data);
        localStorage.setItem("aria_calls", JSON.stringify(data));
      }
    } catch {}
  }

  async function loadBolnaExecutions() {
    try {
      const response = await fetch(`${API}/api/bolna/executions`);
      const data = await response.json();
      if (response.ok && Array.isArray(data.executions)) {
        setBolnaExecutions(data.executions);
        setBolnaNote(data.configured ? "Synced from Bolna API" : "Add BOLNA_API_KEY in server/.env");
      } else {
        setBolnaNote(data.message || "Bolna executions unavailable");
      }
    } catch {
      setBolnaNote("Bolna sync pending");
    }
  }

  function appendLine(speaker, text, latencyMs = null) {
    const line = {
      time: new Date().toLocaleTimeString(),
      speaker,
      text,
      latencyMs
    };
    transcriptRef.current = [...transcriptRef.current, line];
    setTranscript([...transcriptRef.current]);
  }

  function stopMic() {
    try {
      recognizerRef.current?.abort();
    } catch {}
  }

  function clearSilenceTimer() {
    clearTimeout(silenceTimerRef.current);
  }

  function startSilenceTimer() {
    clearSilenceTimer();
    if (!activeRef.current || micBlockedRef.current) return;

    silenceTimerRef.current = setTimeout(() => {
      if (!activeRef.current || speakingRef.current || thinkingRef.current) return;

      if (silenceCountRef.current === 0) {
        silenceCountRef.current = 1;
        const message =
          settingsRef.current.language === "English"
            ? "Hello, are you still there?"
            : "Hello, kya aap abhi bhi line par hain?";
        appendLine("Aria", message, 0);
        speak(message);
      } else {
        const message =
          settingsRef.current.language === "English"
            ? "Thank you for calling Aura Skincare. Goodbye!"
            : "Aura Skincare ko call karne ke liye thank you. Apna khayal rakhiye!";
        appendLine("Aria", message, 0);
        speak(message, undefined, () => endCallRef.current?.());
      }
    }, 15000);
  }

  function startMic() {
    if (
      !activeRef.current ||
      speakingRef.current ||
      thinkingRef.current ||
      micBlockedRef.current
    ) {
      return;
    }
    try {
      recognizerRef.current?.start();
    } catch {}
  }

  function setupRecognizer() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      micBlockedRef.current = true;
      setError("Speech recognition unavailable. Chrome use karo ya text box se test karo.");
      return;
    }

    stopMic();
    const rec = new SR();
    rec.lang = settingsRef.current.language === "Hindi" ? "hi-IN" : "en-IN";
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (rec !== recognizerRef.current || speakingRef.current || thinkingRef.current || !activeRef.current) {
        return;
      }
      const spoken = event.results[event.results.length - 1][0].transcript.trim();
      if (!spoken) return;
      silenceCountRef.current = 0;
      clearSilenceTimer();
      handlerRef.current?.(spoken);
    };

    rec.onspeechstart = () => clearSilenceTimer();

    rec.onerror = (event) => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error)) {
        micBlockedRef.current = true;
        clearSilenceTimer();
        setError("Microphone blocked ya unavailable hai. Browser permissions check karo.");
      } else if (event.error === "network") {
        micBlockedRef.current = true;
        clearSilenceTimer();
        setError("Speech recognition service unavailable. Text input use karo.");
      }
    };

    rec.onend = () => {
      if (
        rec === recognizerRef.current &&
        activeRef.current &&
        !speakingRef.current &&
        !thinkingRef.current &&
        !micBlockedRef.current
      ) {
        setTimeout(startMic, 200);
      }
    };

    recognizerRef.current = rec;
  }

  function pickVoice(preset) {
    const list = window.speechSynthesis?.getVoices() || [];
    const language = settingsRef.current.language;

    function score(voice) {
      const name = voice.name.toLowerCase();
      const lang = voice.lang.toLowerCase();
      let points = 0;

      if (language === "Hindi") {
        if (lang.startsWith("hi")) points += 100;
      } else {
        if (lang === "en-in") points += 100;
        if (lang.startsWith("en")) points += 30;
      }
      if (/natural|neural|online/.test(name)) points += 35;
      if (name.includes("google")) points += 20;
      if (preset === "Aria-Warm") {
        if (/neerja|swara|priya|female/.test(name)) points += 25;
      } else if (/aria|jenny|zira|samantha/.test(name)) {
        points += 25;
      }
      return points;
    }

    const ranked = [...list].sort((a, b) => score(b) - score(a));
    if (preset === "Aria-Clear") {
      const first = ranked[0];
      return ranked.find((v) => v.name !== first?.name && v.lang === first?.lang) || first || null;
    }
    return ranked[0] || null;
  }

  function speak(text, preset = settingsRef.current.voice, onComplete) {
    clearSilenceTimer();
    clearTimeout(speechTimerRef.current);

    const token = ++speechTokenRef.current;
    speakingRef.current = true;
    stopMic();

    function finish() {
      if (token !== speechTokenRef.current) return;
      clearTimeout(speechTimerRef.current);
      speakingRef.current = false;

      if (onComplete) {
        onComplete();
        return;
      }
      if (activeRef.current) {
        setStatus("Listening");
        setTimeout(() => {
          if (token !== speechTokenRef.current) return;
          startMic();
          startSilenceTimer();
        }, 350);
      }
    }

    if (!window.speechSynthesis) {
      finish();
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).replace(/ORD-/gi, "O R D "));
    const voice = pickVoice(preset);

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = settingsRef.current.language === "Hindi" ? "hi-IN" : "en-IN";
    }

    utterance.rate = Number(settingsRef.current.speed) || 1;
    utterance.pitch = preset === "Aria-Clear" ? 1.05 : 0.98;
    utterance.onstart = () => activeRef.current && token === speechTokenRef.current && setStatus("Speaking");
    utterance.onend = finish;
    utterance.onerror = () => {
      if (token !== speechTokenRef.current) return;
      setError("Voice playback failed.");
      finish();
    };

    if (activeRef.current) setStatus("Speaking");
    speechTimerRef.current = setTimeout(() => {
      if (token !== speechTokenRef.current) return;
      window.speechSynthesis.cancel();
      finish();
    }, Math.max(15000, text.length * 150));

    window.speechSynthesis.speak(utterance);
  }

  async function handleUserMessage(message) {
    const clean = String(message).trim();
    if (!clean || thinkingRef.current || !activeRef.current) return;

    const currentSession = sessionRef.current;
    thinkingRef.current = true;
    speakingRef.current = false;
    speechTokenRef.current++;

    clearTimeout(speechTimerRef.current);
    clearSilenceTimer();
    window.speechSynthesis?.cancel();
    stopMic();
    silenceCountRef.current = 0;

    appendLine("Customer", clean);
    setStatus("Thinking");
    const start = performance.now();

    try {
      const data = await post("/api/chat", {
        message: clean,
        sessionId: currentSession,
        settings: settingsRef.current
      });

      if (!activeRef.current || sessionRef.current !== currentSession) return;

      const record = recordRef.current;
      if (data.intent && data.intent !== "GENERAL_SUPPORT") record.intent = data.intent;
      record.orderId = data.orderId || record.orderId;
      record.verified = data.customerVerified ?? record.verified;
      record.tools = [...new Set([...record.tools, ...(data.toolsUsed || [])])];
      if (data.resolutionStatus) record.resolution = data.resolutionStatus;

      if (data.handedOff) {
        record.handoff = data.ticket;
        record.resolution = "HANDED_OFF";
        setHandoffCard(data.ticket);
      }

      const latencyMs = Math.round(performance.now() - start);
      appendLine("Aria", data.reply, latencyMs);
      thinkingRef.current = false;

      if (data.endCall) {
        speak(data.reply, undefined, () => endCallRef.current?.());
      } else {
        speak(data.reply);
      }

      if (data.toolsUsed?.includes("cancel_order")) loadOrders();
    } catch (err) {
      if (sessionRef.current !== currentSession) return;
      setError(err.message || "Chat request failed.");
      thinkingRef.current = false;
      if (activeRef.current) {
        setStatus("Listening");
        startMic();
        startSilenceTimer();
      }
    } finally {
      if (sessionRef.current === currentSession) thinkingRef.current = false;
    }
  }

  function startCall() {
    if (activeRef.current) return;
    setError("");
    setHandoffCard(null);
    setTranscript([]);
    transcriptRef.current = [];
    sessionRef.current = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    recordRef.current = {
      intent: "GENERAL_SUPPORT",
      orderId: null,
      verified: false,
      tools: [],
      resolution: "UNRESOLVED",
      handoff: null
    };

    activeRef.current = true;
    thinkingRef.current = false;
    speakingRef.current = false;
    micBlockedRef.current = false;
    silenceCountRef.current = 0;

    setupRecognizer();
    const greeting =
      settingsRef.current.language === "English"
        ? "Hi! I'm Aria, Aura Skincare's virtual assistant. How can I help you today?"
        : "Namaste! Main Aria hoon, Aura Skincare ki virtual assistant. Bataiye, main aapki kaise help kar sakti hoon?";
    appendLine("Aria", greeting, 0);
    speak(greeting);
  }

  function speakNow() {
    if (!activeRef.current || thinkingRef.current) return;
    speechTokenRef.current++;
    clearTimeout(speechTimerRef.current);
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setStatus("Listening");
    startMic();
    startSilenceTimer();
  }

  async function endCall() {
    if (!activeRef.current) return;
    activeRef.current = false;
    speakingRef.current = false;
    thinkingRef.current = false;
    speechTokenRef.current++;

    clearSilenceTimer();
    clearTimeout(speechTimerRef.current);
    window.speechSynthesis?.cancel();
    stopMic();

    const endedSession = sessionRef.current;
    sessionRef.current = null;
    setStatus("Idle");

    const info = recordRef.current;
    const nextNumber =
      Math.max(0, ...history.map((call) => Number(String(call.call_id).replace("CALL-", "")) || 0)) + 1;

    const record = {
      call_id: `CALL-${String(nextNumber).padStart(4, "0")}`,
      customer_intent: info.intent,
      order_id: info.orderId,
      customer_verified: info.verified,
      resolution_status: info.resolution,
      tools_used: info.tools,
      handed_off_to_human: Boolean(info.handoff),
      language: settingsRef.current.language,
      customer_sentiment: "UNKNOWN",
      voice_settings: {
        speed: settingsRef.current.speed,
        tone: settingsRef.current.tone,
        reply_length: settingsRef.current.replyLength
      },
      call_summary:
        info.handoff?.summary ||
        `${info.intent}. Order: ${info.orderId || "N/A"}. Result: ${info.resolution}.`,
      transcript: [...transcriptRef.current]
    };

    setHistory((previous) => {
      const next = [record, ...previous];
      localStorage.setItem("aria_calls", JSON.stringify(next));
      return next;
    });
    setSelectedCall(record);

    try {
      await post("/api/calls", record);
      await post("/api/session/end", { sessionId: endedSession });
    } catch {
      setError("Call locally saved, but backend sync failed.");
    }
  }

  async function resetDemoData() {
    try {
      if (activeRef.current) await endCall();
      await post("/api/reset-demo");
      setHandoffCard(null);
      await loadOrders();
      setError("");
    } catch {
      setError("Demo reset failed.");
    }
  }

  function updateSetting(key, value) {
    setSettings((previous) => ({ ...previous, [key]: value }));
  }

  const metrics = useMemo(() => {
    const total = history.length;
    const resolved = history.filter((c) => c.resolution_status === "RESOLVED").length;
    const followUps = history.filter((c) => c.resolution_status !== "RESOLVED").length;
    const counts = {};
    history.forEach((call) => {
      const intent = call.customer_intent;
      counts[intent] = (counts[intent] || 0) + 1;
    });
    return {
      total,
      resolvedPct: total ? Math.round((resolved / total) * 100) : 0,
      followUps,
      topIntent: Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A"
    };
  }, [history]);

  const panel = {
    background: "#ffffff",
    border: "1px solid #cbd9d0",
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    boxShadow: "0 6px 20px rgba(15, 42, 30, 0.05)"
  };

  const button = {
    padding: "10px 16px",
    borderRadius: 10,
    border: "1px solid #9db6a7",
    background: "#ffffff",
    color: "#0f2e21",
    fontWeight: 600,
    cursor: "pointer"
  };

  const field = {
    padding: 10,
    border: "1px solid #b7c9be",
    borderRadius: 9,
    background: "#f9fcfa",
    color: "#0f2e21",
    width: "100%",
    boxSizing: "border-box",
    marginTop: 6,
    marginBottom: 14
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(180deg, #e7f1eb 0%, #f5f8f6 45%, #eef3f0 100%)",
        color: "#0f2e21",
        fontFamily: "Inter, Arial, sans-serif",
        padding: 24
      }}
    >
      <main style={{ maxWidth: 1220, margin: "auto" }}>
        <header
          style={{
            ...panel,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 16,
            background: "#0f2e21",
            color: "#f4faf6",
            borderColor: "#0f2e21"
          }}
        >
          <div>
            <small style={{ letterSpacing: 3, color: "#9fd6b7" }}>AURA SKINCARE</small>
            <h1 style={{ margin: "6px 0", color: "#ffffff" }}>Aria — AI Voice Agent</h1>
            <p style={{ margin: 0, color: "#d5e7dc" }}>
              Customer Support & Manager Dashboard • Agent: <code>{BOLNA_AGENT_ID.slice(0, 8)}…</code>
            </p>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <span
              style={{
                padding: "6px 12px",
                borderRadius: 999,
                background: status === "Idle" ? "#214837" : "#1e9e63",
                color: "#ffffff",
                fontWeight: 600
              }}
            >
              {status}
            </span>
            <a
              href={BOLNA_STUDIO_URL}
              target="_blank"
              rel="noreferrer"
              style={{ ...button, background: "#1e9e63", color: "#ffffff", border: "none", textDecoration: "none" }}
            >
              Bolna Studio / Web Call
            </a>
            <a
              href={BOLNA_EXECUTIONS_URL}
              target="_blank"
              rel="noreferrer"
              style={{ ...button, background: "#214837", color: "#ffffff", borderColor: "#46755f", textDecoration: "none" }}
            >
              Bolna Call History
            </a>
          </div>
        </header>

        {error && (
          <div style={{ ...panel, background: "#fef2f2", borderColor: "#fecaca", color: "#991b1b" }}>
            {error}
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: 12,
            marginBottom: 8
          }}
        >
          {[
            ["Calls handled", metrics.total],
            ["Resolved", `${metrics.resolvedPct}%`],
            ["Follow-ups", metrics.followUps],
            ["Top reason", metrics.topIntent]
          ].map(([label, value]) => (
            <div key={label} style={panel}>
              <small style={{ color: "#4d6b5c", fontWeight: 600 }}>{label}</small>
              <h2 style={{ margin: "6px 0 0", color: "#0f2e21", overflowWrap: "anywhere" }}>{value}</h2>
            </div>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 18 }}>
          <section>
            <div style={panel}>
              <h2 style={{ marginTop: 0 }}>Live Call (Browser Fallback)</h2>
              <div style={{ textAlign: "center", padding: 18 }}>
                <div
                  style={{
                    width: 92,
                    height: 92,
                    borderRadius: "50%",
                    background: status === "Speaking" ? "#1e9e63" : "#dff0e6",
                    color: status === "Speaking" ? "#ffffff" : "#0f2e21",
                    display: "grid",
                    placeItems: "center",
                    margin: "auto",
                    fontSize: 34,
                    fontWeight: 700
                  }}
                >
                  {status === "Speaking" ? "♫" : "A"}
                </div>
                <h3 style={{ margin: "12px 0 4px" }}>Aria</h3>
                <p style={{ margin: 0, color: "#4d6b5c" }}>{status}</p>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button
                  style={{ ...button, background: "#166534", color: "#ffffff", borderColor: "#166534" }}
                  onClick={startCall}
                  disabled={status !== "Idle"}
                >
                  Start Call
                </button>
                <button style={button} onClick={speakNow} disabled={status === "Idle" || status === "Thinking"}>
                  Speak Now
                </button>
                <button
                  style={{ ...button, color: "#991b1b", borderColor: "#fca5a5" }}
                  onClick={endCall}
                  disabled={status === "Idle"}
                >
                  End Call
                </button>
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!textInput.trim()) return;
                  handleUserMessage(textInput);
                  setTextInput("");
                }}
                style={{ display: "flex", gap: 8, marginTop: 18 }}
              >
                <input
                  style={{ ...field, margin: 0 }}
                  value={textInput}
                  onChange={(event) => setTextInput(event.target.value)}
                  placeholder="Test: Cancel ORD-103"
                  disabled={status === "Idle"}
                />
                <button style={button} type="submit" disabled={status === "Idle" || status === "Thinking"}>
                  Send
                </button>
              </form>
            </div>

            {handoffCard && (
              <div style={{ ...panel, background: "#fffbeb", borderColor: "#f59e0b" }}>
                <h3 style={{ marginTop: 0, color: "#92400e" }}>Simulated Human Handoff</h3>
                <p>Customer: <strong>{handoffCard.customer}</strong></p>
                <p>Order: <strong>{handoffCard.orderId || "N/A"}</strong></p>
                <p>Reason: {handoffCard.reason}</p>
                <p style={{ marginBottom: 0 }}>{handoffCard.summary}</p>
              </div>
            )}

            <div style={panel}>
              <h3 style={{ marginTop: 0 }}>Live Transcript</h3>
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                {transcript.length === 0 && <p style={{ color: "#4d6b5c" }}>Start a call to begin.</p>}
                {transcript.map((line, index) => (
                  <div
                    key={index}
                    style={{
                      background: line.speaker === "Aria" ? "#e6f4ec" : "#f1f5f9",
                      border: "1px solid #d7e5dc",
                      padding: 12,
                      borderRadius: 12,
                      marginBottom: 10,
                      marginLeft: line.speaker === "Customer" ? 32 : 0
                    }}
                  >
                    <strong>{line.speaker}</strong>
                    <small style={{ marginLeft: 8, color: "#4d6b5c" }}>{line.time}</small>
                    <p style={{ margin: "6px 0" }}>{line.text}</p>
                    {line.latencyMs !== null && (
                      <small style={{ color: "#4d6b5c" }}>Backend latency: {line.latencyMs} ms</small>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section>
            <div style={panel}>
              <h2 style={{ marginTop: 0 }}>Voice Control Panel</h2>
              <label>Speed — {settings.speed.toFixed(1)}x</label>
              <input
                style={{ width: "100%", margin: "10px 0 14px" }}
                type="range"
                min="0.7"
                max="1.3"
                step="0.1"
                value={settings.speed}
                onChange={(event) => updateSetting("speed", Number(event.target.value))}
              />

              <label>Tone</label>
              <select style={field} value={settings.tone} onChange={(e) => updateSetting("tone", e.target.value)}>
                <option>Friendly</option>
                <option>Formal</option>
                <option>Empathetic</option>
              </select>

              <label>Voice</label>
              <select style={field} value={settings.voice} onChange={(e) => updateSetting("voice", e.target.value)}>
                <option>Aria-Warm</option>
                <option>Aria-Clear</option>
              </select>

              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <button
                  style={button}
                  disabled={status !== "Idle"}
                  onClick={() => speak("Namaste! Main Aria hoon. Aaj main aapki kaise help kar sakti hoon?", "Aria-Warm")}
                >
                  Preview Warm
                </button>
                <button
                  style={button}
                  disabled={status !== "Idle"}
                  onClick={() => speak("Hello! I'm Aria. How can I help you today?", "Aria-Clear")}
                >
                  Preview Clear
                </button>
              </div>

              <small style={{ color: "#4d6b5c", display: "block", marginBottom: 12 }}>
                Browser voices available: {voices.length}
              </small>

              <label>Language — applies from next call</label>
              <select
                style={field}
                value={settings.language}
                onChange={(e) => updateSetting("language", e.target.value)}
              >
                <option>Auto-detect</option>
                <option>English</option>
                <option>Hindi</option>
                <option>Hinglish</option>
              </select>

              <label>Reply length</label>
              <select
                style={field}
                value={settings.replyLength}
                onChange={(e) => updateSetting("replyLength", e.target.value)}
              >
                <option>Short</option>
                <option>Detailed</option>
              </select>

              <label>Custom instructions</label>
              <textarea
                style={field}
                rows={3}
                placeholder="10% off above ₹999"
                value={settings.customInstructions}
                onChange={(e) => updateSetting("customInstructions", e.target.value)}
              />

              <button style={button} onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
                Reset to default
              </button>
            </div>

            <div style={panel}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h3 style={{ margin: 0 }}>Bolna Cloud Executions</h3>
                <button style={button} onClick={loadBolnaExecutions}>Sync</button>
              </div>
              <small style={{ color: "#4d6b5c", display: "block", margin: "6px 0 10px" }}>
                {bolnaNote || "Ready"}
              </small>
              {bolnaExecutions.length === 0 ? (
                <p style={{ margin: 0, color: "#4d6b5c", fontSize: 14 }}>
                  Executions yahan sync hongi jab server mein <code>BOLNA_API_KEY</code> set ho.
                </p>
              ) : (
                bolnaExecutions.slice(0, 5).map((item, idx) => (
                  <div key={item.id || idx} style={{ borderTop: "1px solid #e1e9e3", padding: "8px 0", fontSize: 13 }}>
                    <strong>{item.id || `Exec #${idx + 1}`}</strong> • {item.status || "Completed"}
                  </div>
                ))
              )}
            </div>

            <div style={panel}>
              <h3 style={{ margin: 0 }}>Sample Orders Helper</h3>
              <small style={{ color: "#4d6b5c" }}>Mock data for evaluation only</small>
              {orders.map((order) => (
                <div key={order.id} style={{ borderBottom: "1px solid #e1e9e3", padding: "10px 0" }}>
                  <strong>{order.id}</strong> — {order.customer}
                  <div>
                    <small style={{ color: "#4d6b5c" }}>Phone last 4: {order.phoneLast4}</small> •{" "}
                    <span>Status: <b>{order.status}</b></span>
                  </div>
                </div>
              ))}
              <button style={{ ...button, marginTop: 12 }} onClick={resetDemoData}>
                Reset demo data
              </button>
            </div>
          </section>
        </div>

        <section style={panel}>
          <h2 style={{ marginTop: 0 }}>Call History</h2>
          {!history.length && <p style={{ color: "#4d6b5c" }}>No calls recorded yet.</p>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
            <div>
              {history.map((call) => (
                <div
                  key={call.call_id}
                  onClick={() => setSelectedCall(call)}
                  style={{
                    padding: 12,
                    cursor: "pointer",
                    border: "1px solid #c9d9cf",
                    borderRadius: 10,
                    marginBottom: 8,
                    background: selectedCall?.call_id === call.call_id ? "#dff0e6" : "#ffffff"
                  }}
                >
                  <strong>{call.call_id}</strong>
                  <p style={{ margin: "4px 0" }}>{call.customer_intent}</p>
                  <small style={{ color: "#4d6b5c" }}>{call.resolution_status}</small>
                </div>
              ))}
            </div>
            <div>
              {selectedCall ? (
                <pre
                  style={{
                    fontSize: 12,
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                    background: "#0f2e21",
                    color: "#e6f4ec",
                    padding: 14,
                    borderRadius: 10,
                    margin: 0
                  }}
                >
                  {JSON.stringify(selectedCall, null, 2)}
                </pre>
              ) : (
                <p style={{ color: "#4d6b5c" }}>Select a call to view its record.</p>
              )}
            </div>
          </div>
        </section>

        <footer style={{ textAlign: "center", color: "#4d6b5c" }}>
          <small>Aria • Aura Skincare • Datastraw AI + Tech Intern Assessment</small>
        </footer>
      </main>
    </div>
  );
}