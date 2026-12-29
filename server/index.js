import express from "express";
import cors from "cors";
import { INITIAL_ORDERS, POLICIES } from "./data.js";

const app = express();
app.use(cors());
app.use(express.json());

let orders = structuredClone(INITIAL_ORDERS);
const calls = [];

app.get("/api/orders", (_req, res) => res.json(orders));

app.post("/api/reset-demo", (_req, res) => {
  orders = structuredClone(INITIAL_ORDERS);
  res.json({ ok: true, orders });
});

app.post("/api/tools/get-order", (req, res) => {
  const { orderId, phoneLast4 } = req.body || {};
  const order = orders.find((o) => o.id === String(orderId || "").trim().toUpperCase());
  if (!order || order.phoneLast4 !== String(phoneLast4 || "").trim()) {
    return res.status(400).json({ verified: false, error: "Order ID or last 4 phone digits do not match." });
  }
  return res.json({ verified: true, order });
});

app.post("/api/tools/cancel-order", (req, res) => {
  const { orderId, phoneLast4, confirmed } = req.body || {};
  const order = orders.find((o) => o.id === String(orderId || "").trim().toUpperCase());
  if (!order || order.phoneLast4 !== String(phoneLast4 || "").trim()) {
    return res.status(400).json({ cancelled: false, error: "Verification failed." });
  }
  if (order.status !== "Processing") {
    return res.status(409).json({ cancelled: false, error: `Cannot cancel because order is ${order.status}.` });
  }
  if (!confirmed) {
    return res.json({ cancelled: false, needsConfirmation: true, orderId: order.id });
  }
  order.status = "Cancelled";
  return res.json({ cancelled: true, order });
});

app.post("/api/tools/handoff", (req, res) => {
  const { customer, orderId, reason, summary } = req.body || {};
  res.json({ handedOff: true, ticket: { customer: customer || "Unknown", orderId: orderId || null, reason, summary } });
});

app.get("/api/calls", (_req, res) => res.json(calls));
app.post("/api/calls", (req, res) => {
  calls.unshift(req.body);
  res.status(201).json(req.body);
});

app.get("/api/policies", (_req, res) => res.json(POLICIES));

app.listen(4000, () => console.log("Server running on http://localhost:4000"));