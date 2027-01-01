
import { useEffect, useMemo, useRef, useState } from "react";

const API =
  import.meta.env.VITE_API_URL ||
  "http://localhost:4000";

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
    return JSON.parse(
      localStorage.getItem(key)
    ) || fallback;
  } catch {
    return fallback;
  }
}

async function post(endpoint, body = {}) {
  const response = await fetch(`${API}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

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

  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_SETTINGS,
    ...readStorage("aria_settings", {})
  }));

  const [history, setHistory] = useState(() =>
    readStorage("aria_calls", [])
  );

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

    localStorage.setItem(
      "aria_settings",
      JSON.stringify(settings)
    );
  }, [settings]);

  useEffect(() => {
    loadOrders();
    loadCalls();

    if (!window.speechSynthesis) return;

    function updateVoices() {
      setVoices(
        window.speechSynthesis.getVoices()
      );
    }

    updateVoices();

    window.speechSynthesis.addEventListener(
      "voiceschanged",
      updateVoices
    );

    return () => {
      window.speechSynthesis.removeEventListener(
        "voiceschanged",
        updateVoices
      );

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
      setError(
        "Backend reachable nahi hai. Server terminal check karo."
      );
    }
  }

  async function loadCalls() {
    try {
      const response = await fetch(`${API}/api/calls`);
      const data = await response.json();

      if (Array.isArray(data) && data.length) {
        setHistory(data);

        localStorage.setItem(
          "aria_calls",
          JSON.stringify(data)
        );
      }
    } catch {}
  }

  function appendLine(speaker, text, latencyMs = null) {
    const line = {
      time: new Date().toLocaleTimeString(),
      speaker,
      text,
      latencyMs
    };

    transcriptRef.current = [
      ...transcriptRef.current,
      line
    ];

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

    if (!activeRef.current || micBlockedRef.current) {
      return;
    }

    silenceTimerRef.current = setTimeout(() => {
      if (
        !activeRef.current ||
        speakingRef.current ||
        thinkingRef.current
      ) {
        return;
      }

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

        speak(message, undefined, () => {
          endCallRef.current?.();
        });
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
    const SR =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SR) {
      micBlockedRef.current = true;

      setError(
        "Speech recognition unavailable. Chrome use karo ya text box se test karo."
      );

      return;
    }

    stopMic();

    const rec = new SR();

    rec.lang =
      settingsRef.current.language === "Hindi"
        ? "hi-IN"
        : "en-IN";

    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (
        rec !== recognizerRef.current ||
        speakingRef.current ||
        thinkingRef.current ||
        !activeRef.current
      ) {
        return;
      }

      const spoken =
        event.results[event.results.length - 1][0]
          .transcript.trim();

      if (!spoken) return;

      silenceCountRef.current = 0;
      clearSilenceTimer();

      handlerRef.current?.(spoken);
    };

    rec.onspeechstart = () => {
      clearSilenceTimer();
    };

    rec.onerror = (event) => {
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed" ||
        event.error === "audio-capture"
      ) {
        micBlockedRef.current = true;
        clearSilenceTimer();

        setError(
          "Microphone blocked ya unavailable hai. Browser permissions check karo."
        );
      } else if (event.error === "network") {
        micBlockedRef.current = true;
        clearSilenceTimer();

        setError(
          "Speech recognition service unavailable. Text input use karo."
        );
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
    const list =
      window.speechSynthesis?.getVoices() || [];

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

      if (/natural|neural|online/.test(name)) {
        points += 35;
      }

      if (name.includes("google")) points += 20;

      if (preset === "Aria-Warm") {
        if (/neerja|swara|priya|female/.test(name)) {
          points += 25;
        }
      } else {
        if (/aria|jenny|zira|samantha/.test(name)) {
          points += 25;
        }
      }

      return points;
    }

    const ranked = [...list].sort(
      (a, b) => score(b) - score(a)
    );

    if (preset === "Aria-Clear") {
      const first = ranked[0];

      return (
        ranked.find(
          (v) =>
            v.name !== first?.name &&
            v.lang === first?.lang
        ) || first || null
      );
    }

    return ranked[0] || null;
  }

  function speak(
    text,
    preset = settingsRef.current.voice,
    onComplete
  ) {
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

    const utterance = new SpeechSynthesisUtterance(
      String(text).replace(/ORD-/gi, "O R D ")
    );

    const voice = pickVoice(preset);

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang =
        settingsRef.current.language === "Hindi"
          ? "hi-IN"
          : "en-IN";
    }

    utterance.rate = Number(
      settingsRef.current.speed
    ) || 1;

    utterance.pitch =
      preset === "Aria-Clear" ? 1.05 : 0.98;

    utterance.onstart = () => {
      if (
        activeRef.current &&
        token === speechTokenRef.current
      ) {
        setStatus("Speaking");
      }
    };

    utterance.onend = finish;

    utterance.onerror = () => {
      if (token !== speechTokenRef.current) return;

      setError("Voice playback failed.");
      finish();
    };

    if (activeRef.current) {
      setStatus("Speaking");
    }

    speechTimerRef.current = setTimeout(() => {
      if (token !== speechTokenRef.current) return;

      window.speechSynthesis.cancel();
      finish();
    }, Math.max(15000, text.length * 150));

    window.speechSynthesis.speak(utterance);
  }

  async function handleUserMessage(message) {
    const clean = String(message).trim();

    if (
      !clean ||
      thinkingRef.current ||
      !activeRef.current
    ) {
      return;
    }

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

      if (
        !activeRef.current ||
        sessionRef.current !== currentSession
      ) {
        return;
      }

      const record = recordRef.current;

      if (
        data.intent &&
        data.intent !== "GENERAL_SUPPORT"
      ) {
        record.intent = data.intent;
      }

      record.orderId =
        data.orderId || record.orderId;

      record.verified =
        data.customerVerified ?? record.verified;

      record.tools = [
        ...new Set([
          ...record.tools,
          ...(data.toolsUsed || [])
        ])
      ];

      if (data.resolutionStatus) {
        record.resolution = data.resolutionStatus;
      }

      if (data.handedOff) {
        record.handoff = data.ticket;
        record.resolution = "HANDED_OFF";

        setHandoffCard(data.ticket);
      }

      const latencyMs = Math.round(
        performance.now() - start
      );

      appendLine("Aria", data.reply, latencyMs);

      thinkingRef.current = false;

      if (data.endCall) {
  speak(data.reply, undefined, () => {
    endCallRef.current?.();
  });
} else {
  speak(data.reply);
}

      if (data.toolsUsed?.includes("cancel_order")) {
        loadOrders();
      }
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
      if (sessionRef.current === currentSession) {
        thinkingRef.current = false;
      }
    }
  }

  function startCall() {
    if (activeRef.current) return;

    setError("");
    setHandoffCard(null);
    setTranscript([]);

    transcriptRef.current = [];

    sessionRef.current =
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now()}-${Math.random()}`;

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
    if (
      !activeRef.current ||
      thinkingRef.current
    ) {
      return;
    }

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
      Math.max(
        0,
        ...history.map(
          (call) =>
            Number(
              String(call.call_id).replace("CALL-", "")
            ) || 0
        )
      ) + 1;

    const record = {
      call_id:
        `CALL-${String(nextNumber).padStart(4, "0")}`,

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

      localStorage.setItem(
        "aria_calls",
        JSON.stringify(next)
      );

      return next;
    });

    setSelectedCall(record);

    try {
      await post("/api/calls", record);

      await post("/api/session/end", {
        sessionId: endedSession
      });
    } catch {
      setError(
        "Call locally saved, but backend sync failed."
      );
    }
  }

  async function resetDemoData() {
    try {
      if (activeRef.current) {
        await endCall();
      }

      await post("/api/reset-demo");

      setHandoffCard(null);

      await loadOrders();

      setError("");
    } catch {
      setError("Demo reset failed.");
    }
  }

  function updateSetting(key, value) {
    setSettings((previous) => ({
      ...previous,
      [key]: value
    }));
  }

  const metrics = useMemo(() => {
    const total = history.length;

    const resolved = history.filter(
      (c) => c.resolution_status === "RESOLVED"
    ).length;

    const followUps = history.filter(
      (c) =>
        c.resolution_status !== "RESOLVED"
    ).length;

    const counts = {};

    history.forEach((call) => {
      const intent = call.customer_intent;

      counts[intent] = (counts[intent] || 0) + 1;
    });

    return {
      total,
      resolvedPct: total
        ? Math.round((resolved / total) * 100)
        : 0,
      followUps,
      topIntent:
        Object.entries(counts)
          .sort((a, b) => b[1] - a[1])[0]?.[0] ||
        "N/A"
    };
  }, [history]);

  const panel = {
    background: "#ffffff",
    border: "1px solid #e2e8e4",
    borderRadius: 14,
    padding: 18,
    marginBottom: 16
  };

  const button = {
    padding: "10px 16px",
    borderRadius: 8,
    border: "1px solid #b9c9c0",
    background: "#ffffff",
    color: "#163c2c",
    cursor: "pointer"
  };

  const field = {
    padding: 9,
    border: "1px solid #ccd8d0",
    borderRadius: 7,
    background: "#ffffff",
    color: "#18251e",
    width: "100%",
    boxSizing: "border-box",
    marginTop: 6,
    marginBottom: 14
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f3f7f4",
        color: "#18382b",
        fontFamily: "Arial, sans-serif",
        padding: 24
      }}
    >
      <main style={{ maxWidth: 1200, margin: "auto" }}>
        <header style={{ marginBottom: 24 }}>
          <small style={{ letterSpacing: 3 }}>
            AURA SKINCARE
          </small>

          <h1>Aria — AI Voice Agent</h1>

          <p>
            Customer Support & Manager Dashboard
          </p>

          <p>
            Status: <strong>{status}</strong>
          </p>

          {error && (
            <p style={{ color: "#b42318" }}>
              {error}
            </p>
          )}
        </header>

        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 12
          }}
        >
          {[
            ["Calls handled", metrics.total],
            ["Resolved", `${metrics.resolvedPct}%`],
            ["Follow-ups", metrics.followUps],
            ["Top reason", metrics.topIntent]
          ].map(([label, value]) => (
            <div key={label} style={panel}>
              <small>{label}</small>

              <h2 style={{ overflowWrap: "anywhere" }}>
                {value}
              </h2>
            </div>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 18
          }}
        >
          <section>
            <div style={panel}>
              <h2>Live Call</h2>

              <div
                style={{
                  textAlign: "center",
                  padding: 20
                }}
              >
                <div
                  style={{
                    width: 95,
                    height: 95,
                    borderRadius: "50%",
                    background:
                      status === "Speaking"
                        ? "#bce9d0"
                        : "#e2eee6",
                    display: "grid",
                    placeItems: "center",
                    margin: "auto",
                    fontSize: 36
                  }}
                >
                  {status === "Speaking" ? "♫" : "A"}
                </div>

                <h3>Aria</h3>
                <p>{status}</p>
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 8
                }}
              >
                <button
                  style={{
                    ...button,
                    background: "#206343",
                    color: "white"
                  }}
                  onClick={startCall}
                  disabled={status !== "Idle"}
                >
                  Start Call
                </button>

                <button
                  style={button}
                  onClick={speakNow}
                  disabled={
                    status === "Idle" ||
                    status === "Thinking"
                  }
                >
                  Speak Now
                </button>

                <button
                  style={{
                    ...button,
                    color: "#b42318"
                  }}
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
                style={{
                  display: "flex",
                  gap: 8,
                  marginTop: 20
                }}
              >
                <input
                  style={{ ...field, margin: 0 }}
                  value={textInput}
                  onChange={(event) =>
                    setTextInput(event.target.value)
                  }
                  placeholder="Test: Cancel ORD-103"
                  disabled={status === "Idle"}
                />

                <button
                  style={button}
                  type="submit"
                  disabled={
                    status === "Idle" ||
                    status === "Thinking"
                  }
                >
                  Send
                </button>
              </form>
            </div>

            {handoffCard && (
              <div
                style={{
                  ...panel,
                  background: "#fff5df"
                }}
              >
                <h3>Simulated Human Handoff</h3>

                <p>
                  Customer: {handoffCard.customer}
                </p>

                <p>
                  Order: {handoffCard.orderId || "N/A"}
                </p>

                <p>Reason: {handoffCard.reason}</p>
                <p>{handoffCard.summary}</p>
              </div>
            )}

            <div style={panel}>
              <h3>Live Transcript</h3>

              <div
                style={{
                  maxHeight: 430,
                  overflowY: "auto"
                }}
              >
                {transcript.length === 0 && (
                  <p>Start a call to begin.</p>
                )}

                {transcript.map((line, index) => (
                  <div
                    key={index}
                    style={{
                      background:
                        line.speaker === "Aria"
                          ? "#e9f4ed"
                          : "#f0f1f3",
                      padding: 12,
                      borderRadius: 10,
                      marginBottom: 10,
                      marginLeft:
                        line.speaker === "Customer"
                          ? 35
                          : 0
                    }}
                  >
                    <strong>{line.speaker}</strong>

                    <small
                      style={{
                        marginLeft: 8,
                        color: "#617269"
                      }}
                    >
                      {line.time}
                    </small>

                    <p>{line.text}</p>

                    {line.latencyMs !== null && (
                      <small>
                        Backend latency: {line.latencyMs} ms
                      </small>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section>
            <div style={panel}>
              <h2>Voice Control Panel</h2>

              <label>
                Speed — {settings.speed.toFixed(1)}x
              </label>

              <input
                style={{ width: "100%", margin: "12px 0" }}
                type="range"
                min="0.7"
                max="1.3"
                step="0.1"
                value={settings.speed}
                onChange={(event) =>
                  updateSetting(
                    "speed",
                    Number(event.target.value)
                  )
                }
              />

              <label>Tone</label>

              <select
                style={field}
                value={settings.tone}
                onChange={(event) =>
                  updateSetting("tone", event.target.value)
                }
              >
                <option>Friendly</option>
                <option>Formal</option>
                <option>Empathetic</option>
              </select>

              <label>Voice</label>

              <select
                style={field}
                value={settings.voice}
                onChange={(event) =>
                  updateSetting("voice", event.target.value)
                }
              >
                <option>Aria-Warm</option>
                <option>Aria-Clear</option>
              </select>

              <div
                style={{
                  display: "flex",
                  gap: 8,
                  marginBottom: 15
                }}
              >
                <button
                  style={button}
                  disabled={status !== "Idle"}
                  onClick={() =>
                    speak(
                      "Namaste! Main Aria hoon. Aaj main aapki kaise help kar sakti hoon?",
                      "Aria-Warm"
                    )
                  }
                >
                  Preview Warm
                </button>

                <button
                  style={button}
                  disabled={status !== "Idle"}
                  onClick={() =>
                    speak(
                      "Hello! I'm Aria. How can I help you today?",
                      "Aria-Clear"
                    )
                  }
                >
                  Preview Clear
                </button>
              </div>

              <small>
                Browser voices available: {voices.length}
              </small>

              <p>Language — applies from next call</p>

              <select
                style={field}
                value={settings.language}
                onChange={(event) =>
                  updateSetting(
                    "language",
                    event.target.value
                  )
                }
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
                onChange={(event) =>
                  updateSetting(
                    "replyLength",
                    event.target.value
                  )
                }
              >
                <option>Short</option>
                <option>Detailed</option>
              </select>

              <label>Custom instructions</label>

              <textarea
                style={field}
                rows={4}
                placeholder="10% off above ₹999"
                value={settings.customInstructions}
                onChange={(event) =>
                  updateSetting(
                    "customInstructions",
                    event.target.value
                  )
                }
              />

              <button
                style={button}
                onClick={() =>
                  setSettings({ ...DEFAULT_SETTINGS })
                }
              >
                Reset to default
              </button>
            </div>

            <div style={panel}>
              <h3>Sample Orders Helper</h3>

              <small>Mock data for evaluation only</small>

              {orders.map((order) => (
                <div
                  key={order.id}
                  style={{
                    borderBottom: "1px solid #e1e9e3",
                    padding: "12px 0"
                  }}
                >
                  <strong>{order.id}</strong>

                  <p>{order.customer}</p>

                  <small>
                    Phone last 4: {order.phoneLast4}
                  </small>

                  <p>
                    Status: <b>{order.status}</b>
                  </p>
                </div>
              ))}

              <button
                style={{ ...button, marginTop: 12 }}
                onClick={resetDemoData}
              >
                Reset demo data
              </button>
            </div>
          </section>
        </div>

        <section style={panel}>
          <h2>Call History</h2>

          {!history.length && (
            <p>No calls recorded yet.</p>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(280px, 1fr))",
              gap: 16
            }}
          >
            <div>
              {history.map((call) => (
                <div
                  key={call.call_id}
                  onClick={() => setSelectedCall(call)}
                  style={{
                    padding: 12,
                    cursor: "pointer",
                    border: "1px solid #d9e4dd",
                    borderRadius: 8,
                    marginBottom: 8,
                    background:
                      selectedCall?.call_id === call.call_id
                        ? "#e0f0e5"
                        : "#ffffff"
                  }}
                >
                  <strong>{call.call_id}</strong>

                  <p>{call.customer_intent}</p>

                  <small>{call.resolution_status}</small>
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
                    background: "#f2f5f3",
                    padding: 14,
                    borderRadius: 8
                  }}
                >
                  {JSON.stringify(selectedCall, null, 2)}
                </pre>
              ) : (
                <p>Select a call to view its record.</p>
              )}
            </div>
          </div>
        </section>

        <footer style={{ textAlign: "center" }}>
          <small>
            Aria • Aura Skincare • Datastraw AI + Tech Intern Assessment
          </small>
        </footer>
      </main>
    </div>
  );
}
