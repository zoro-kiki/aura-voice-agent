export const POLICIES = {
  shipping: "Free on ₹499+, else ₹50. 3-5 business days.",
  returns: "7 days from delivery, ONLY unopened, unused in original packaging.",
  damaged: "Report within 48 hours of delivery with photos for replacement.",
  cancellation: "ONLY while status is Processing.",
  cod: "Up to ₹2,500. Cash or UPI at door.",
  medical: "No medical advice. Suggest speaking to a doctor."
};

export const INITIAL_ORDERS = [
  { id: "ORD-101", customer: "Priya Sharma", phoneLast4: "4321", item: "Vitamin C Serum (30ml)", value: "₹699 Prepaid", status: "Out for Delivery", notes: "BlueDart BD-982103. Expected by 6 PM today." },
  { id: "ORD-102", customer: "Rahul Verma", phoneLast4: "8890", item: "Hydrating Sunscreen SPF 50", value: "₹499 Prepaid", status: "Delivered", notes: "Delhivery DL-441029. Delivered 14 days ago." },
  { id: "ORD-103", customer: "Ananya Patel", phoneLast4: "1177", item: "Green Tea Face Wash + Toner", value: "₹850 COD", status: "Processing", notes: "Ordered 3 hours ago." },
  { id: "ORD-104", customer: "Karan Mehta", phoneLast4: "5602", item: "Night Repair Cream", value: "₹1,250 Prepaid", status: "Delivered", notes: "BlueDart BD-982377. Delivered 3 days ago." },
  { id: "ORD-105", customer: "Sneha Iyer", phoneLast4: "7345", item: "Skincare Gift Box", value: "₹2,799 Prepaid", status: "Shipped", notes: "Delhivery DL-441506. Expected in 2 days." },
  { id: "ORD-106", customer: "Imran Khan", phoneLast4: "2468", item: "Rose Toner (glass bottle)", value: "₹450 COD", status: "Delivered", notes: "BlueDart BD-982410. Delivered yesterday." }
];