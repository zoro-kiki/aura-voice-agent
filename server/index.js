
import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { INITIAL_ORDERS, POLICIES } from "./data.js";

const app = express();

app.use(cors());
app.use(express.json());

const CALLS_FILE = path.join(process.cwd(), "calls.json");

let orders = structuredClone(INITIAL_ORDERS);
let calls = [];

const sessions = new Map();

try {
  calls = JSON.parse(fs.readFileSync(CALLS_FILE, "utf8"));
  if (!Array.isArray(calls)) calls = [];
} catch {
  calls = [];
}

function saveCalls() {
  try {
    fs.writeFileSync(
      CALLS_FILE,
      JSON.stringify(calls, null, 2)
    );
  } catch (error) {
    console.error(error.message);
  }
}

function getSession(id) {
  const now = Date.now();

  for (const [key, value] of sessions) {
    if (now - value.updatedAt > 1800000) {
      sessions.delete(key);
    }
  }

  if (!sessions.has(id)) {
    sessions.set(id, {
      intent: null,
      orderId: null,
      verified: null,
      awaitingConfirmation: false,
      updatedAt: now
    });
  }

  const session = sessions.get(id);
  session.updatedAt = now;
  return session;
}

function getOrderDetails(orderId, phoneLast4) {
  const order = orders.find(
    (o) =>
      o.id === String(orderId || "").toUpperCase() &&
      String(o.phoneLast4) === String(phoneLast4)
  );

  return order
    ? { verified: true, order }
    : {
        verified: false,
        error: "Order ID or phone digits do not match."
      };
}

function cancelOrder(orderId, phoneLast4, confirmed) {
  const result = getOrderDetails(orderId, phoneLast4);

  if (!result.verified) {
    return {
      cancelled: false,
      error: "Verification failed."
    };
  }

  const order = result.order;

  if (order.status !== "Processing") {
    return {
      cancelled: false,
      error: `Order is ${order.status}. Cancellation is not allowed.`
    };
  }

  if (confirmed !== true) {
    return {
      cancelled: false,
      needsConfirmation: true
    };
  }

  order.status = "Cancelled";

  return {
    cancelled: true,
    order
  };
}

function transferToHuman(session, reason, summary) {
  return {
    handedOff: true,
    ticket: {
      customer:
        session.verified?.customer || "Unverified Caller",
      orderId:
        session.verified?.id || session.orderId || null,
      reason,
      summary
    }
  };
}

function normalize(text) {
  const digits = {
    zero: "0",
    one: "1",
    two: "2",
    three: "3",
    four: "4",
    five: "5",
    six: "6",
    seven: "7",
    eight: "8",
    nine: "9",
    ek: "1",
    do: "2",
    teen: "3",
    chaar: "4",
    paanch: "5",
    che: "6",
    saat: "7",
    aath: "8",
    nau: "9"
  };

  return String(text)
    .replace(/[०-९]/g, (d) =>
      String("०१२३४५६७८९".indexOf(d))
    )
    .replace(/\bo\s*r\s*d\b/gi, "ORD")
    .replace(
      /\b(zero|one|two|three|four|five|six|seven|eight|nine|ek|teen|chaar|paanch|che|saat|aath|nau)\b/gi,
      (word) => digits[word.toLowerCase()]
    )
    .trim();
}

app.get("/api/bolna/executions", async (_req, res) => {
  const apiKey = process.env.BOLNA_API_KEY;
  const agentId = process.env.BOLNA_AGENT_ID || "226dcc5c-8b0b-4ce5-8082-575fd51a12cd";

  if (!apiKey) {
    return res.json({
      configured: false,
      executions: [],
      message: "Set BOLNA_API_KEY in server/.env to fetch Bolna executions."
    });
  }

  try {
    const response = await fetch(`https://api.bolna.ai/v2/agent/${agentId}/executions`, {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    const data = await response.json();
    const list = Array.isArray(data) ? data : data?.executions || data?.data || [];
    return res.json({ configured: true, executions: list });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      executions: [],
      message: err.message || "Failed to fetch Bolna executions."
    });
  }
});
app.get("/api/orders", (_req, res) => {
  res.json(orders);
});

app.get("/api/policies", (_req, res) => {
  res.json(POLICIES);
});

app.post("/api/reset-demo", (_req, res) => {
  orders = structuredClone(INITIAL_ORDERS);
  sessions.clear();
  res.json({ ok: true, orders });
});

app.post("/api/session/end", (req, res) => {
  sessions.delete(req.body?.sessionId);
  res.json({ ok: true });
});

app.post("/api/tools/get-order", (req, res) => {
  const { orderId, phoneLast4 } = req.body || {};
  const result = getOrderDetails(orderId, phoneLast4);

  res.status(result.verified ? 200 : 400).json(result);
});

app.post("/api/tools/cancel-order", (req, res) => {
  const { orderId, phoneLast4, confirmed } =
    req.body || {};

  const result = cancelOrder(
    orderId,
    phoneLast4,
    confirmed
  );

  res.json(result);
});

app.post("/api/tools/handoff", (req, res) => {
  res.json({
    handedOff: true,
    ticket: {
      customer: req.body?.customer || "Unknown",
      orderId: req.body?.orderId || null,
      reason: req.body?.reason || "Support requested",
      summary: req.body?.summary || ""
    }
  });
});

app.get("/api/calls", (_req, res) => {
  res.json(calls);
});

app.post("/api/calls", (req, res) => {
  if (!req.body?.call_id) {
    return res.status(400).json({
      error: "Missing call ID."
    });
  }

  calls = [
    req.body,
    ...calls.filter(
      (c) => c.call_id !== req.body.call_id
    )
  ];

  saveCalls();

  res.status(201).json(req.body);
});

app.post("/api/chat", (req, res) => {
  const {
    message = "",
    sessionId,
    settings = {}
  } = req.body || {};

  if (!sessionId || typeof sessionId !== "string") {
    return res.status(400).json({
      error: "Session ID required."
    });
  }

  const session = getSession(sessionId);

  const text = normalize(message);
  const lower = text.toLowerCase();

  const hindiPattern =
  /[\u0900-\u097F]|\b(mujhe|mera|meri|mere|aap|kya|kaise|karna|kar|karo|chahiye|nahi|haan|batao|bataiye|hai|hoon|wala|wali|wapas|kitna|kitne|kahan)\b/i;

const englishPattern =
  /\b(i|my|me|you|your|can|could|would|please|what|where|when|how|is|are|the|want|need|hello|bye|thanks|thank|arrived)\b/i;

if (settings.language === "Auto-detect") {
  if (hindiPattern.test(text)) {
    session.detectedLanguage = "Hinglish";
  } else if (englishPattern.test(text)) {
    session.detectedLanguage = "English";
  }
}

const english =
  settings.language === "English" ||
  (
    settings.language === "Auto-detect" &&
    session.detectedLanguage === "English"
  );

const say = (en, hi) => english ? en : hi;

  function reply(
    response,
    intent = "GENERAL_SUPPORT",
    toolsUsed = [],
    extra = {}
  ) {
    let finalReply = response;

if (settings.tone === "Formal") {
  finalReply = finalReply
    .replace(/^Ho gaya!/i, "Aapki request complete ho gayi hai.")
    .replace(/^Done!/i, "Your request has been completed.")
    .replace(/^Oh,\s*/i, "")
    .replace(/Sorry,/gi, "Maaf kijiye,");
}

if (settings.tone === "Empathetic") {
  if (
    /failed|match nahi|cannot|damage|sorry|cancel nahi/i.test(response) &&
    !/sorry|bura laga|understand/i.test(response)
  ) {
    finalReply = english
      ? `I understand your concern. ${response}`
      : `Main aapki pareshani samajh sakti hoon. ${response}`;
  }
}

    return res.json({
      reply: finalReply,
      intent,
      toolsUsed,
      handedOff: false,
      orderId: session.orderId,
      customerVerified: Boolean(session.verified),
      ...extra
    });
  }

  function handoff(reason, response) {
    session.awaitingConfirmation = false;
    session.intent = null;

    const result = transferToHuman(
      session,
      reason,
      `Customer said: ${message}`
    );

    return reply(
      response,
      "HUMAN_HANDOFF",
      ["transfer_to_human"],
      {
        ...result,
        resolutionStatus: "HANDED_OFF"
      }
    );
  }

  if (!text) {
    return reply(
      say(
        "Sorry, could you repeat that?",
        "Sorry, ek baar phir se bataiye?"
      )
    );
  }
  // Natural conversation and call ending

if (
  /(?:\b(?:bye|goodbye|end the call|end call|hang up|disconnect|that's all|nothing else|no more help)\b|call band kar|call khatam kar|alvida|अलविदा)/i.test(lower)
) {
  session.intent = null;
  session.awaitingConfirmation = false;

  return reply(
    say(
      "Thank you for calling Aura Skincare. Have a lovely day!",
      "Aura Skincare ko call karne ke liye thank you. Apna khayal rakhiye. Bye!"
    ),
    "GENERAL_SUPPORT",
    [],
    { endCall: true }
  );
}

if (
  /^(hi|hello|hey|namaste|namaskar|हेलो|नमस्ते)[.! ]*$/i.test(lower)
) {
  return reply(
    say(
      "Yes, I'm here. How can I help you?",
      "Haan, main yahin hoon. Bataiye?"
    )
  );
}

if (
  /^(thanks|thank you|okay|ok|alright|shukriya|theek hai)[.! ]*$/i.test(lower) &&
  !session.awaitingConfirmation &&
  !session.intent
) {
  return reply(
    say(
      "Of course! Is there anything else I can help you with?",
      "Bilkul! Aur kisi cheez mein help chahiye?"
    )
  );
}
  // Policy guardrails always take priority.

  if (
    /capital of france|movie|cricket|joke|weather|politics/i.test(lower)
  ) {
    return reply(
      say(
        "I can help with Aura Skincare orders and policies.",
        "Main Aura Skincare ke orders aur policies mein help kar sakti hoon."
      ),
      "OFF_TOPIC"
    );
  }

  if (
    /acne|pimple|rash|eczema|doctor|allergy|pregnant|medical|skin advice/i.test(lower)
  ) {
    return reply(
      say(
        "I'm unable to provide medical advice. Please consult a dermatologist or doctor.",
        "Skin ya medical advice ke liye dermatologist ya doctor se baat karna behtar rahega."
      ),
      "MEDICAL_GUARDRAIL"
    );
  }

  if (
    /damaged|broken|leaked|defective|toota|tuta|damage|टूटा/i.test(lower)
  ) {
    return handoff(
      "Damaged item reported",
      say(
        "I'm sorry your product arrived damaged. Please report it within 48 hours with photos. I'll connect you to our support team.",
        "Oh, ye sunkar bura laga. Damaged product ki photos ke saath 48 hours ke andar report karna hota hai. Main aapko support team se connect kar rahi hoon."
      )
    );
  }

  if (
    /\b(human|manager|real person|support agent)\b|insaan|इंसान/i.test(lower)
  ) {
    return handoff(
      "Customer requested human",
      say(
        "Of course. I'll connect you to our support specialist.",
        "Bilkul, main aapko support specialist se connect kar rahi hoon."
      )
    );
  }

  // Cancellation confirmation.

  if (session.awaitingConfirmation) {
    const negative =
      /\b(no|nahi|nahin|mat|don't|dont|not)\b|नहीं|मत/i.test(lower);

    const positive =
      /^(yes|yeah|yep|haan|han|ha|ji haan|confirm|yes please|yes cancel it|yes volume|haan cancel kar do|cancel kar do|kar dijiye|kar do|हाँ|हां|जी हाँ)[.! ]*$/i.test(lower);

    if (negative) {
      session.awaitingConfirmation = false;
      session.intent = null;

      return reply(
        say(
          "No problem. Your order has not been cancelled.",
          "Theek hai, aapka order cancel nahi kiya hai."
        ),
        "CANCEL_ORDER",
        [],
        { resolutionStatus: "RESOLVED" }
      );
    }

    if (positive && session.verified) {
      const result = cancelOrder(
        session.verified.id,
        session.verified.phoneLast4,
        true
      );

      session.awaitingConfirmation = false;
      session.intent = null;

      if (result.cancelled) {
        return reply(
          say(
            `Done! ${result.order.id} has been cancelled. Is there anything else I can help with?`,
            `Ho gaya! ${result.order.id} successfully cancel ho gaya hai. Aur kuch help chahiye?`
          ),
          "CANCEL_ORDER",
          ["cancel_order"],
          {
            order: result.order,
            resolutionStatus: "RESOLVED"
          }
        );
      }

      return reply(
        say(
          result.error,
          "Sorry, ab ye order cancel nahi ho sakta."
        ),
        "CANCEL_ORDER",
        ["cancel_order"],
        { resolutionStatus: "UNRESOLVED" }
      );
    }

    return reply(
      say(
        `Please confirm. Should I cancel ${session.orderId}?`,
        `Ek baar confirm kijiye. Kya main ${session.orderId} cancel kar doon? Haan ya nahi?`
      ),
      "CANCEL_ORDER"
    );
  }

  // Brand policy answers.

  if (/return|refund|opened|wapas|वापस|रिटर्न/i.test(lower)) {
    return reply(
      say(
        "Returns are accepted within 7 days of delivery, only for unopened, unused products in their original packaging.",
        "Delivery ke 7 din ke andar return possible hai, lekin product unopened, unused aur original packaging mein hona chahiye."
      ),
      "RETURN_POLICY",
      [],
      { resolutionStatus: "RESOLVED" }
    );
  }

  if (
    /shipping|delivery charge|delivery time|kitne din|delivery fee/i.test(lower)
  ) {
    return reply(
      say(
        "Shipping is free on orders of 499 rupees or more. Otherwise, it costs 50 rupees. Delivery takes 3 to 5 business days.",
        "499 rupaye ya usse zyada ke orders par shipping free hai. Usse kam par 50 rupaye charge hai. Delivery mein 3 se 5 working days lagte hain."
      ),
      "SHIPPING_POLICY",
      [],
      { resolutionStatus: "RESOLVED" }
    );
  }

  if (/\bcod\b|cash on delivery|cash payment/i.test(lower)) {
    return reply(
      say(
        "Cash on delivery is available for orders up to 2500 rupees. You can pay by cash or UPI at the door.",
        "2500 rupaye tak ke orders par COD available hai. Delivery ke waqt cash ya UPI se pay kar sakte hain."
      ),
      "COD_POLICY",
      [],
      { resolutionStatus: "RESOLVED" }
    );
  }

  if (/offer|discount|sale|coupon/i.test(lower)) {
    const instructions = String(
      settings.customInstructions || ""
    );

    const offer = instructions.match(
      /\b(\d{1,2})\s*%\s*off\s+(?:on\s+orders\s+)?(?:above|over)\s*₹?\s*(\d+)/i
    );

    return reply(
      offer
        ? say(
            `Our current offer is ${offer[1]} percent off orders above ${offer[2]} rupees.`,
            `Abhi ${offer[2]} rupaye se upar ke orders par ${offer[1]} percent discount hai.`
          )
        : say(
            "I don't have a confirmed offer right now.",
            "Abhi mere paas koi confirmed offer ki information nahi hai."
          ),
      "DISCOUNT_INQUIRY"
    );
  }

  // Detect order ID and preserve the previous intent.

  const orderMatch = text.match(
    /\b(?:ORD|RD|order)\s*[-:]?\s*(\d{3})\b/i
  );

  const cancelIntent =
    /cancel|cancellation|रद्द|कैंसल/i.test(lower);

  const lookupIntent =
    /status|track|tracking|where|mera order|my order|kahan|कहाँ|ऑर्डर/i.test(lower);

  if (cancelIntent) {
    session.intent = "CANCEL_ORDER";
  } else if (lookupIntent && !session.intent) {
    session.intent = "ORDER_INQUIRY";
  }

  if (orderMatch) {
    const newOrderId = `ORD-${orderMatch[1]}`;

    if (session.orderId !== newOrderId) {
      session.verified = null;
    }

    session.orderId = newOrderId;

    if (!session.intent) {
      session.intent = "ORDER_INQUIRY";
    }
  }

  // Remove the order ID before looking for phone digits.

  const remaining = text.replace(
    /\b(?:ORD|RD|order)\s*[-:]?\s*\d{3}\b/gi,
    " "
  );

  const phoneMatch = remaining.match(
    /(?<!\d)\d(?:[\s-]*\d){3}(?![\s-]*\d)/
  );

  const phoneLast4 = phoneMatch
    ? phoneMatch[0].replace(/\D/g, "")
    : null;

  // Accept a standalone 3-digit order ID when requested.

  if (
    session.intent &&
    !session.orderId &&
    /^\d{3}$/.test(text)
  ) {
    session.orderId = `ORD-${text}`;
  }

  if (session.intent) {
    if (!session.orderId) {
      return reply(
        say(
          "Sure. Could you tell me your order ID?",
          "Bilkul. Aap apna order ID bata dijiye."
        ),
        session.intent
      );
    }

    const exists = orders.some(
      (o) => o.id === session.orderId
    );

    if (!exists) {
      session.orderId = null;
      session.verified = null;

      return reply(
        say(
          "I couldn't find that order ID. Could you check it again?",
          "Ye order ID nahi mila. Ek baar check karke dobara bataiye."
        ),
        session.intent
      );
    }

    if (phoneLast4) {
      const result = getOrderDetails(
        session.orderId,
        phoneLast4
      );

      if (!result.verified) {
        session.verified = null;

        return reply(
          say(
            "Those digits don't match. Could you check the last four digits again?",
            "Ye digits match nahi hue. Phone number ke last 4 digits dobara bataiye."
          ),
          session.intent,
          ["get_order_details"]
        );
      }

      session.verified = result.order;
    }

    if (!session.verified) {
      return reply(
        say(
          `Could you tell me the last four digits of the phone number registered with ${session.orderId}?`,
          `${session.orderId} ke registered phone number ke last 4 digits bata dijiye.`
        ),
        session.intent
      );
    }

    const order = session.verified;

    if (session.intent === "CANCEL_ORDER") {
      if (order.status !== "Processing") {
        session.intent = null;

        const canRefuse =
          order.status === "Shipped" ||
          order.status === "Out for Delivery";

        return reply(
          say(
            `Your order is ${order.status}, so it cannot be cancelled.${canRefuse ? " You may refuse it at the door." : ""}`,
            `Aapka order abhi ${order.status} hai, isliye cancel nahi ho sakta.${canRefuse ? " Delivery ke waqt aap ise refuse kar sakte hain." : ""}`
          ),
          "CANCEL_ORDER",
          ["get_order_details"],
          { resolutionStatus: "RESOLVED" }
        );
      }

      session.awaitingConfirmation = true;

      return reply(
        say(
          `I've verified ${order.id}, for ${order.item}. Would you like me to cancel this order?`,
          `Theek hai, ${order.id}, ${order.item} verify ho gaya hai. Kya main ye order cancel kar doon?`
        ),
        "CANCEL_ORDER",
        ["get_order_details"]
      );
    }

    session.intent = null;

    return reply(
      say(
        `Your order ${order.id} is currently ${order.status}. ${order.notes || ""}`,
        `Aapka order ${order.id} abhi ${order.status} hai. ${order.notes || ""}`
      ),
      "ORDER_INQUIRY",
      ["get_order_details"],
      { resolutionStatus: "RESOLVED" }
    );
  }

  if (/thank|thanks|shukriya|dhanyavad/i.test(lower)) {
    return reply(
      say(
        "You're welcome! Happy to help.",
        "Aapka welcome hai! Aur kuch help chahiye?"
      )
    );
  }

  if (/^(hi|hello|hey|namaste|namaskar)[.! ]*$/i.test(lower)) {
    return reply(
      say(
        "Hello! How can I help you today?",
        "Namaste! Bataiye, main kaise help kar sakti hoon?"
      )
    );
  }

  return handoff(
    "Question not covered by policy",
    say(
      "I don't have confirmed information about that. I'll connect you to our support team.",
      "Is baare mein mere paas confirmed information nahi hai. Main aapko support team se connect kar rahi hoon."
    )
  );
});

const PORT = process.env.PORT || 4000;

app.listen(PORT, () => {
  console.log(
    `Server running on http://localhost:${PORT}`
  );
});
