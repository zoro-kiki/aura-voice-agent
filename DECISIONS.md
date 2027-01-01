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
# DECISIONS.md

## Who Uses This

Aria is designed for two types of users:

- Aura Skincare customers who need help with order tracking, cancellation, returns, and brand policies through natural voice conversations.
- Support managers who need to review customer interactions, call records, resolution metrics, and agent configurations.

## Key Choices and Rejected Alternatives

### 1. Server-Side Business Rules

I implemented order verification and cancellation rules in the Node.js and Express backend instead of relying only on AI prompts. This ensures that the backend checks customer details and prevents cancellation of orders that are no longer in Processing.

### 2. Bolna AI with Browser Voice Fallback

I chose Bolna AI as the primary voice provider because its voice sounded more natural and supported multilingual conversations. I retained the Browser Web Speech API implementation as a fallback instead of building a complete custom real-time voice pipeline, which would have required more development time.

### 3. Option A — Manager Dashboard

I chose the Manager Dashboard instead of adding a second brand because reviewing customer interactions and unresolved requests provides direct value to support teams. The dashboard provides a foundation for monitoring call history, resolution rates, common customer intents, and follow-ups.

## One AI Bug I Caught

During voice testing, I noticed that the AI agent sometimes ended the conversation prematurely while collecting order verification details or waiting for cancellation confirmation.

I identified this through repeated test calls and conversation logs. I updated the agent instructions to distinguish cancellation confirmation from permission to end a call. This behavior still requires further testing.

## What Would Break with 50 Concurrent Calls?

The current backend uses in-memory order state and JSON-based call storage. Concurrent requests could cause inconsistent order updates, conflicting file writes, and lost records.

External voice API rate limits and hosting resource limits could also increase response latency.

For production, I would use a persistent database such as PostgreSQL, transactional order updates, asynchronous processing, and scalable backend infrastructure.

## Current Trade-offs

I prioritized a working natural voice experience, backend business rules, and a publicly accessible application within the assessment deadline.

Live Bolna voice control synchronization, frontend call history synchronization, and complete end-to-end tool validation remain areas for improvement.