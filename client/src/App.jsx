import { useEffect, useState } from "react";

const API = "http://localhost:4000";
const DEFAULT_SETTINGS = {
  speed: 1.0,
  tone: "Friendly",
  voice: "Aria-Warm",
  language: "Auto-detect",
  replyLength: "Short",
  customInstructions: ""
};

export default function App() {
  const [status, setStatus] = useState("Idle"); // Idle | Listening | Thinking | Speaking
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState("");
  const [transcript, setTranscript] = useState([]);
  const [settings, setSettings] = useState(() => {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("aria_settings") || "{}") };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [history, setHistory] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("aria_calls") || "[]");
    } catch {
      return [];
    }
  });

  async function loadOrders() {
    try {
      const res = await fetch(`${API}/api/orders`);
      const data = await res.json();
      setOrders(data);
    } catch {
      setError("Backend (localhost:4000) reachable nahi hai.");
    }
  }

  useEffect(() => {
    loadOrders();
  }, []);

  useEffect(() => {
    localStorage.setItem("aria_settings", JSON.stringify(settings));
  }, [settings]);

  function startCall() {
    setError("");
    setStatus("Listening");
    setTranscript((t) => [...t, { time: new Date().toLocaleTimeString(), speaker: "System", text: "Call started (Aura Skincare)." }]);
  }

  function endCall() {
    setStatus("Idle");
    const record = {
      call_id: `CALL-${String(history.length + 1).padStart(4, "0")}`,
      customer_intent: "ORDER_INQUIRY",
      order_id: null,
      customer_verified: false,
      resolution_status: "PENDING",
      tools_used: [],
      handed_off_to_human: false,
      language: settings.language,
      customer_sentiment: "NEUTRAL",
      voice_settings: {
        speed: settings.speed,
        tone: settings.tone,
        reply_length: settings.replyLength
      },
      call_summary: "Draft call record saved from browser session."
    };
    const next = [record, ...history];
    setHistory(next);
    localStorage.setItem("aria_calls", JSON.stringify(next));
  }

  async function resetDemoData() {
    await fetch(`${API}/api/reset-demo`, { method: "POST" });
    loadOrders();
  }

  return (
    <div style={{ maxWidth: 960, margin: "24px auto", fontFamily: "sans-serif", padding: 16 }}>
      <h2>Aria — Aura Skincare Voice Agent</h2>
      <p>Status: <b>{status}</b></p>
      {error && <p style={{ color: "crimson" }}>{error}</p>}

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button onClick={startCall} disabled={status !== "Idle"}>Start Call</button>
        <button onClick={endCall} disabled={status === "Idle"}>End Call</button>
        <button onClick={resetDemoData}>Reset demo data</button>
      </div>

      <h3>Voice Control Panel</h3>
      <label>
        Speed ({settings.speed}x):{" "}
        <input
          type="range" min="0.7" max="1.3" step="0.1"
          value={settings.speed}
          onChange={(e) => setSettings({ ...settings, speed: Number(e.target.value) })}
        />
      </label>
      <br />
      <label>
        Tone:{" "}
        <select value={settings.tone} onChange={(e) => setSettings({ ...settings, tone: e.target.value })}>
          <option>Friendly</option>
          <option>Formal</option>
          <option>Empathetic</option>
        </select>
      </label>
      <br />
      <label>
        Voice (Applies from next call):{" "}
        <select value={settings.voice} onChange={(e) => setSettings({ ...settings, voice: e.target.value })}>
          <option>Aria-Warm</option>
          <option>Aria-Clear</option>
        </select>
      </label>
      <br />
      <label>
        Language:{" "}
        <select value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value })}>
          <option>Auto-detect</option>
          <option>English</option>
          <option>Hindi</option>
          <option>Hinglish</option>
        </select>
      </label>
      <br />
      <label>
        Reply length:{" "}
        <select value={settings.replyLength} onChange={(e) => setSettings({ ...settings, replyLength: e.target.value })}>
          <option>Short</option>
          <option>Detailed</option>
        </select>
      </label>
      <br />
      <input
        placeholder="Custom instructions (e.g. 10% off above ₹999)"
        value={settings.customInstructions}
        onChange={(e) => setSettings({ ...settings, customInstructions: e.target.value })}
        style={{ width: "100%", marginTop: 6 }}
      />
      <button style={{ marginTop: 8 }} onClick={() => setSettings(DEFAULT_SETTINGS)}>Reset to default</button>

      <h3>Sample Orders Helper</h3>
      <ul>
        {orders.map((o) => (
          <li key={o.id}>{o.id} — {o.customer} — last4: {o.phoneLast4} — <b>{o.status}</b></li>
        ))}
      </ul>

      <h3>Live Transcript</h3>
      <pre>{JSON.stringify(transcript, null, 2)}</pre>

      <h3>Call History</h3>
      <pre>{JSON.stringify(history, null, 2)}</pre>
    </div>
  );
}