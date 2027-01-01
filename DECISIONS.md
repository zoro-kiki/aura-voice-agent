# DECISIONS.md

## Who Uses This
Aura Skincare customers call Aria in the browser for order status, cancellation, and policy questions; support managers use the Control Panel, Call History, and Manager Dashboard.

## Key Choices & Rejected Alternatives
1. **Server-enforced order & cancellation rules** instead of prompt-only guardrails — prevents cancelling Shipped/Delivered orders or leaking unverified details.
2. **Browser Web Speech API fallback + Node/Express API** instead of full custom WebRTC/Bolna SDK wiring — guaranteed working demo within deadline without exhausting credits.
3. **Option A (Manager Dashboard)** instead of Option D (second brand) — reuses `CALL-XXXX` records cleanly with lower scope risk.

## AI Bug Caught
In testing, `"yes volume"` from the mic missed a strict `^` confirmation regex and left `ORD-103` uncancelled; fixed with a word-boundary match and explicit `cancel_order` tracking.

## What Breaks at 50 Concurrent Calls
In-memory `orders` state, single-file `calls.json` writes, and unpooled external voice/TTS rate limits would cause race conditions and timeouts.