const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8001";

async function request(path, options = {}) {
  const headers = { ...options.headers };
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const contentType = res.headers.get("content-type") || "";
  let data;
  if (contentType.includes("application/json")) {
    data = await res.json().catch(() => ({}));
  } else {
    data = await res.text().catch(() => "");
  }

  if (!res.ok) {
    const errorMsg =
      (typeof data === "object" && data !== null && data.detail) ||
      (typeof data === "string" && data) ||
      `Request to ${path} failed (${res.status})`;
    const error = new Error(errorMsg);
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
}

// For multipart form uploads (ANPR detect)
async function uploadFile(path, file, fieldName = "image") {
  const form = new FormData();
  form.append(fieldName, file);
  return request(path, {
    method: "POST",
    body: form,
  });
}

export const api = {
  // Health
  health: () => request("/health"),

  // ANPR
  detect: (imageFile) => uploadFile("/anpr/detect", imageFile),
  classifyVehicle: (imageFile) => uploadFile("/anpr/classify-vehicle", imageFile),
  lookupVehicle: (plate) => request(`/anpr/vehicles/${encodeURIComponent(plate)}`),

  // Queue & Assignment
  assignQueue: (plate_number, fuel_type) =>
    request("/queue/assign", {
      method: "POST",
      body: JSON.stringify({ plate_number, fuel_type }),
    }),
  pumpsStatus: () => request("/pumps/status"),

  // Orders
  setOrderAmount: (orderId, amount_inr, fuel_req) =>
    request(`/orders/${orderId}/amount`, {
      method: "POST",
      body: JSON.stringify({ amount_inr: Number(amount_inr), fuel_req }),
    }),

  // Payment
  payFastag: (order_id, amount_inr, idempotency_key = null) =>
    request("/payment/fastag", {
      method: "POST",
      body: JSON.stringify({
        order_id,
        amount_inr: Number(amount_inr),
        idempotency_key,
      }),
    }),
  payUpi: (order_id, amount_inr, idempotency_key = null) =>
    request("/payment/upi", {
      method: "POST",
      body: JSON.stringify({
        order_id,
        amount_inr: Number(amount_inr),
        idempotency_key,
      }),
    }),
  reconcile: (orderId) => request(`/payment/reconcile/${orderId}`),
  refund: (transaction_id) =>
    request("/payment/refund", {
      method: "POST",
      body: JSON.stringify({ transaction_id }),
    }),

  // Pump control
  authorizePump: (pumpNumber, plate_number, transaction_id) =>
    request(`/pump/${pumpNumber}/authorize`, {
      method: "POST",
      body: JSON.stringify({ plate_number, transaction_id }),
    }),
  startPump: (pumpNumber) =>
    request(`/pump/${pumpNumber}/start`, {
      method: "POST",
    }),
  resetPump: (pumpNumber) =>
    request(`/pump/${pumpNumber}/reset`, {
      method: "POST",
    }),
  resetAllPumps: () =>
    request("/pump/reset-all", {
      method: "POST",
    }),

  // Receipt
  generateReceipt: (transaction_id) =>
    request("/receipt/generate", {
      method: "POST",
      body: JSON.stringify({ transaction_id }),
    }),
  getReceiptPdfUrl: (receiptId) => `${BASE_URL}/receipt/${receiptId}/pdf`,

  // Monitoring
  monitorEvents: () => request("/monitor/events"),
  triggerAlert: (alert_type, pump_number, message = null) =>
    request("/monitor/alert", {
      method: "POST",
      body: JSON.stringify({ alert_type, pump_number, message }),
    }),

  // WebSocket helpers
  orderStreamUrl: (orderId) => {
    const wsBase = BASE_URL.replace(/^http/, "ws");
    return `${wsBase}/orders/${orderId}/stream`;
  },
  getOrderStreamUrl: (orderId) => {
    const wsBase = BASE_URL.replace(/^http/, "ws");
    return `${wsBase}/orders/${orderId}/stream`;
  },

  // Constants
  BASE_URL,
};
