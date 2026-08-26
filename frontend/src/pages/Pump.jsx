import { useState } from "react";
import { useParams } from "react-router-dom";

const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8001";

async function postJSON(path, body) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function Pump() {
  const { pumpNumber } = useParams();
  const [orderId, setOrderId] = useState("");
  const [plate, setPlate] = useState("AP12AB1234");
  const [amount, setAmount] = useState(500);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  function appendLog(line) {
    setLog((prev) => [...prev, line]);
  }

  async function pay(method) {
    if (!orderId) {
      appendLog("⚠️ Paste an Order ID from the Entry Camera screen first.");
      return null;
    }
    setBusy(true);
    const path = method === "FASTAG" ? "/payment/fastag" : "/payment/upi";
    const { ok, status, data } = await postJSON(path, {
      order_id: orderId,
      amount_inr: Number(amount),
    });
    setBusy(false);

    if (!ok) {
      // 409 here is the duplicate-payment guard doing its job, not a bug —
      // show the backend's explanation instead of a generic error.
      appendLog(`🚫 ${method} blocked (${status}): ${data.detail}`);
      return null;
    }
    appendLog(`💳 [${method}] ${data.message}`);
    return data;
  }

  async function runFullFlow() {
    setLog([]);
    const payment = await pay("FASTAG");
    if (!payment || payment.status !== "AUTHORIZED") return;
    await continueAfterPayment(payment);
  }

  async function retryWithUpi() {
    // Demonstrates the exact scenario: driver thinks FASTag failed, retries
    // with UPI for the SAME order. Expect this to be blocked if FASTag
    // actually already succeeded.
    await pay("UPI");
  }

  async function checkReconcile() {
    if (!orderId) return;
    setBusy(true);
    const res = await fetch(`${BASE_URL}/payment/reconcile/${orderId}`);
    const data = await res.json();
    setBusy(false);
    appendLog(
      `🔎 Reconcile: order is ${data.order_status}` +
        (data.active_payment_method
          ? `, already paid via ${data.active_payment_method} (txn ${data.active_transaction_id})`
          : ", no confirmed payment yet")
    );
  }

  async function continueAfterPayment(payment) {
    setBusy(true);
    try {
      const authRes = await fetch(`${BASE_URL}/pump/${pumpNumber}/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plate_number: plate, transaction_id: payment.transaction_id }),
      });
      const auth = await authRes.json();
      if (!authRes.ok) {
        appendLog(`🚫 Authorize failed: ${auth.detail}`);
        return;
      }
      appendLog(`🔓 Pump ${auth.pump_number} authorized — ${auth.timer_seconds}s timer started`);

      const startRes = await fetch(`${BASE_URL}/pump/${pumpNumber}/start`, { method: "POST" });
      const start = await startRes.json();
      appendLog(`⛽ Dispensing started — target ${start.target_litres}L`);

      const receiptRes = await fetch(`${BASE_URL}/receipt/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transaction_id: payment.transaction_id }),
      });
      const receipt = await receiptRes.json();
      appendLog(`🧾 Receipt ${receipt.receipt_id} generated (placeholder PDF: ${receipt.pdf_url})`);
    } catch (err) {
      appendLog(`❌ ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2>⛽ Pump {pumpNumber} Screen</h2>
      <p style={{ color: "#999" }}>
        Every payment here is tied to an <strong>Order ID</strong> (from the Entry Camera screen),
        not just plate + amount — that's what makes duplicate-payment detection possible across
        different methods.
      </p>

      <div style={{ display: "flex", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <label>
          Order ID:{" "}
          <input
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="paste from Entry screen"
            style={{ ...inputStyle, width: 260 }}
          />
        </label>
        <label>
          Plate: <input value={plate} onChange={(e) => setPlate(e.target.value)} style={inputStyle} />
        </label>
        <label>
          Amount (₹):{" "}
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{ ...inputStyle, width: 80 }}
          />
        </label>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button onClick={runFullFlow} disabled={busy} style={btnStyle("#2fa84f")}>
          Pay via FASTag → Dispense
        </button>
        <button onClick={retryWithUpi} disabled={busy} style={btnStyle("#2f6fed")}>
          Retry same order via UPI
        </button>
        <button onClick={checkReconcile} disabled={busy} style={btnStyle("#c9a227")}>
          Check reconcile status
        </button>
      </div>

      <div style={cardStyle}>
        <p style={{ margin: 0, fontSize: 12, color: "#666" }}>
          Try it: run the FASTag flow, then click "Retry same order via UPI" — it should be blocked
          with a 409, since the order is already paid. That's the fix working, not a bug.
        </p>
        {log.length === 0 && <p style={{ color: "#666" }}>No activity yet.</p>}
        {log.map((line, i) => (
          <p key={i} style={{ margin: "4px 0" }}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

const inputStyle = {
  background: "#1c1c1c",
  border: "1px solid #333",
  color: "#eee",
  borderRadius: 4,
  padding: "4px 8px",
};

const btnStyle = (bg) => ({
  padding: "8px 16px",
  background: bg,
  color: "white",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
});

const cardStyle = {
  background: "#1c1c1c",
  border: "1px solid #333",
  borderRadius: 8,
  padding: 16,
  maxWidth: 560,
  minHeight: 100,
};
