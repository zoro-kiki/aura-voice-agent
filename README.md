# Aura Skincare Voice Agent (Aria)
Browser-based support agent for Aura Skincare (English, Hindi, Hinglish) with Voice Control Panel and call history.

## Architecture
Browser Mic/Speaker <-> React UI (client) <-> Node/Express API + Guardrails (server) <-> Voice Provider

## Current Limitations

- Bolna AI is the primary voice conversation provider.
- Browser fallback voice controls are not yet connected
  to the live Bolna voice session.
- Bolna execution records can be fetched through the
  backend API, but frontend history synchronization
  needs further improvement.
- Live Bolna transcript and dashboard metric integration
  are not fully implemented.
- Order tools are implemented in the backend, but
  end-to-end Bolna tool execution needs further testing.
- Human handoff is simulated.
- Response latency has not been formally benchmarked.
- Render's free instance may experience cold-start delays.