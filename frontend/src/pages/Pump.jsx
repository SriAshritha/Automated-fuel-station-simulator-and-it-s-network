import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { api } from "../services/api.js";
import Icon from "../components/Icon.jsx";

const FUEL_PRICES = {
  PETROL: 106.5,
  DIESEL: 94.0,
  POWER_PETROL: 112.0,
};

const STATE_META = {
  IDLE: { chip: "neutral", icon: "power_settings_new", label: "Idle" },
  WAITING: { chip: "warning", icon: "hourglass_top", label: "Waiting" },
  AUTHORIZED: { chip: "primary", icon: "lock_open", label: "Authorized" },
  DISPENSING: { chip: "success", icon: "local_gas_station", label: "Dispensing" },
  COMPLETE: { chip: "tertiary", icon: "task_alt", label: "Complete" },
};

function metaFor(state) {
  return STATE_META[state] || { chip: "neutral", icon: "help", label: state || "Unknown" };
}

export default function Pump() {
  const { pumpNumber: routePumpNumber } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  // All 10 pumps state
  const [allPumps, setAllPumps] = useState([]);
  const [selectedPumpNumber, setSelectedPumpNumber] = useState(
    routePumpNumber ? parseInt(routePumpNumber) : 1
  );

  // Form & Workflow state
  const [orderId, setOrderId] = useState("");
  const [plate, setPlate] = useState("AP12AB1234");
  const [amount, setAmount] = useState(500);
  const [fuelReq, setFuelReq] = useState("PETROL");
  const [idempotencyKey, setIdempotencyKey] = useState("");

  // Flow status & results
  const [activeTxn, setActiveTxn] = useState(null);
  const [reconcileData, setReconcileData] = useState(null);
  const [receiptData, setReceiptData] = useState(null);
  const [amountValidated, setAmountValidated] = useState(null);

  // Live dispensing telemetry
  const [isDispensing, setIsDispensing] = useState(false);
  const [dispenseProgress, setDispenseProgress] = useState({
    litres: 0,
    targetLitres: 0,
    flowRate: 0,
    durationMs: 0,
  });

  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState(null);
  const [successBanner, setSuccessBanner] = useState(null);

  const wsRef = useRef(null);

  // Read location state if coming from Entry page
  useEffect(() => {
    if (location.state) {
      if (location.state.pumpNumber) {
        setSelectedPumpNumber(location.state.pumpNumber);
      }
      if (location.state.orderId) {
        setOrderId(location.state.orderId);
        appendLog(`📥 Auto-loaded Order ID from Entry Gate: ${location.state.orderId}`);
      }
      if (location.state.plateNumber) {
        setPlate(location.state.plateNumber);
      }
      if (location.state.fuelType) {
        setFuelReq(location.state.fuelType);
      }
    }
  }, [location.state]);

  // Sync route param with selected pump
  useEffect(() => {
    if (routePumpNumber) {
      const num = parseInt(routePumpNumber);
      if (num >= 1 && num <= 10 && num !== selectedPumpNumber) {
        setSelectedPumpNumber(num);
      }
    }
  }, [routePumpNumber]);

  // Fetch all pumps periodically
  async function fetchPumps() {
    try {
      const data = await api.pumpsStatus();
      setAllPumps(data.pumps || []);
    } catch (err) {
      console.warn("Failed to fetch pumps:", err);
    }
  }

  useEffect(() => {
    fetchPumps();
    const interval = setInterval(fetchPumps, 3000);
    return () => clearInterval(interval);
  }, []);

  // Update selected pump fuel type when pump selection changes
  const currentPump = allPumps.find((p) => p.pump_number === selectedPumpNumber) || {
    pump_number: selectedPumpNumber,
    fuel_type: fuelReq,
    state: "IDLE",
    current_vehicle_plate: null,
  };

  useEffect(() => {
    if (currentPump && currentPump.fuel_type) {
      setFuelReq(currentPump.fuel_type);
    }
    if (currentPump && currentPump.current_vehicle_plate) {
      setPlate(currentPump.current_vehicle_plate);
    }
  }, [selectedPumpNumber, currentPump.fuel_type]);

  // Switch pump handler
  function handleSelectPump(num) {
    setSelectedPumpNumber(num);
    navigate(`/pump/${num}`, { replace: true });
    setErrorBanner(null);
    setSuccessBanner(null);
  }

  async function handleResetCurrentPump() {
    try {
      await api.resetPump(selectedPumpNumber);
      appendLog(`Pump #${selectedPumpNumber} reset to IDLE`, "success");
      setSuccessBanner(`Pump #${selectedPumpNumber} has been reset to IDLE.`);
      fetchPumps();
    } catch (err) {
      setErrorBanner(`Failed to reset pump: ${err.message}`);
    }
  }

  async function handleResetAllPumps() {
    try {
      await api.resetAllPumps();
      appendLog(`All forecourt pumps reset to IDLE`, "success");
      setSuccessBanner(`All forecourt pumps reset to IDLE.`);
      fetchPumps();
    } catch (err) {
      setErrorBanner(`Failed to reset all pumps: ${err.message}`);
    }
  }

  function appendLog(message, type = "info") {
    const timestamp = new Date().toLocaleTimeString();
    setLog((prev) => [{ text: message, type, time: timestamp }, ...prev]);
  }

  // Connect WebSocket for live order telemetry stream
  function setupWebSocket(oid) {
    if (!oid) return;
    if (wsRef.current) {
      wsRef.current.close();
    }

    try {
      const wsUrl = api.getOrderStreamUrl(oid);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        appendLog(`📡 Live telemetry stream connected for Order ${oid}`, "info");
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.state === "DISPENSING") {
            setIsDispensing(true);
            setDispenseProgress((prev) => ({
              ...prev,
              litres: data.litres_dispensed || prev.litres,
              targetLitres: data.target_litres || prev.targetLitres,
            }));
          } else if (data.state === "COMPLETE") {
            setIsDispensing(false);
            setDispenseProgress((prev) => ({
              ...prev,
              litres: data.litres_final || prev.litres,
            }));
            appendLog(`✅ Dispensing completed! Final volume: ${data.litres_final || ""} L`, "success");
            fetchPumps();
          }
        } catch (e) {
          console.error("WS error parsing:", e);
        }
      };

      ws.onerror = (e) => {
        console.warn("WebSocket error:", e);
      };

      ws.onclose = () => {
        // Closed cleanly
      };
    } catch (e) {
      console.warn("WebSocket setup failed:", e);
    }
  }

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  // Step 1: Validate Amount against vehicle tank capacity (POST /orders/{id}/amount)
  async function handleValidateAmount() {
    if (!orderId) {
      setErrorBanner("Please specify an Order ID first.");
      return;
    }
    setBusy(true);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const res = await api.setOrderAmount(orderId, amount, fuelReq);
      setAmountValidated(res);
      setSuccessBanner(
        `Amount ₹${res.amount_inr} validated: approx ${res.estimated_litres}L (Remaining tank headroom: ${res.remaining_capacity_l}L)`
      );
      appendLog(
        `📏 Capacity check passed: ₹${res.amount_inr} → ${res.estimated_litres}L of ${res.fuel_req}`,
        "success"
      );
    } catch (err) {
      setErrorBanner(err.message);
      appendLog(`❌ Amount validation failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  // Step 2: Payment Execution (FASTag or UPI)
  async function handlePay(method) {
    if (!orderId) {
      setErrorBanner("Order ID is required to process payment.");
      return null;
    }

    setBusy(true);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const payFn = method === "FASTAG" ? api.payFastag : api.payUpi;
      const data = await payFn(orderId, amount, idempotencyKey || null);

      setActiveTxn(data);
      setSuccessBanner(`[${method}] ${data.message} — Txn: ${data.transaction_id}`);
      appendLog(`💳 [${method}] ${data.message} (Status: ${data.status})`, "success");
      fetchPumps();
      return data;
    } catch (err) {
      setErrorBanner(`Payment Blocked / Failed: ${err.message}`);
      appendLog(`🚫 Payment blocked (${method}): ${err.message}`, "warning");
      return null;
    } finally {
      setBusy(false);
    }
  }

  // Step 3: Reconcile Ledger
  async function handleReconcile() {
    if (!orderId) {
      setErrorBanner("Enter Order ID to reconcile.");
      return;
    }
    setBusy(true);
    setErrorBanner(null);

    try {
      const data = await api.reconcile(orderId);
      setReconcileData(data);
      appendLog(
        `🔎 Reconcile ledger: Status is "${data.order_status}"` +
          (data.active_payment_method
            ? `, confirmed paid via ${data.active_payment_method} (Txn: ${data.active_transaction_id})`
            : ", no active confirmed payment found"),
        "info"
      );
    } catch (err) {
      setErrorBanner(err.message);
      appendLog(`❌ Reconcile error: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  // Step 4: Authorize Pump
  async function handleAuthorize(txnIdToUse) {
    const txnId = txnIdToUse || (activeTxn ? activeTxn.transaction_id : null);
    if (!txnId) {
      setErrorBanner("A confirmed transaction ID is required to authorize the pump.");
      return null;
    }

    setBusy(true);
    setErrorBanner(null);

    try {
      const res = await api.authorizePump(selectedPumpNumber, plate, txnId);
      setSuccessBanner(
        `Pump #${res.pump_number} AUTHORIZED. ${res.timer_seconds}s nozzle unlock timer started.`
      );
      appendLog(`🔓 Pump #${res.pump_number} authorized for plate ${plate} (${res.timer_seconds}s timer)`, "success");
      fetchPumps();
      return res;
    } catch (err) {
      setErrorBanner(err.message);
      appendLog(`🚫 Authorize failed: ${err.message}`, "error");
      return null;
    } finally {
      setBusy(false);
    }
  }

  // Step 5: Start Dispensing
  async function handleStartDispense() {
    setBusy(true);
    setErrorBanner(null);

    try {
      setupWebSocket(orderId);

      const res = await api.startPump(selectedPumpNumber);
      setIsDispensing(true);
      setDispenseProgress({
        litres: 0,
        targetLitres: res.target_litres,
        flowRate: 0.5,
        durationMs: 0,
      });

      setSuccessBanner(
        `Dispensing started on Pump #${res.pump_number}! Target volume: ${res.target_litres}L`
      );
      appendLog(`⛽ Pump #${res.pump_number} dispensing initiated — Target: ${res.target_litres}L`, "success");
      fetchPumps();
    } catch (err) {
      setErrorBanner(err.message);
      appendLog(`❌ Start dispensing failed: ${err.message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  // Step 6: Generate Receipt
  async function handleGenerateReceipt(txnIdToUse) {
    const txnId = txnIdToUse || (activeTxn ? activeTxn.transaction_id : null);
    if (!txnId) {
      setErrorBanner("A confirmed transaction ID is required to generate receipt.");
      return null;
    }

    setBusy(true);
    setErrorBanner(null);

    try {
      const res = await api.generateReceipt(txnId);
      setReceiptData(res);
      setSuccessBanner(`Receipt #${res.receipt_id} generated successfully!`);
      appendLog(
        `🧾 Receipt generated: #${res.receipt_id} — ${res.litres.toFixed(2)}L (${res.fuel_type}) ₹${res.amount_inr}`,
        "success"
      );
      fetchPumps();
      return res;
    } catch (err) {
      setErrorBanner(err.message);
      appendLog(`❌ Receipt generation failed: ${err.message}`, "error");
      return null;
    } finally {
      setBusy(false);
    }
  }

  // End-to-end One-Click Automated Flow
  async function handleFullAutomation() {
    setLog([]);
    setErrorBanner(null);
    setSuccessBanner(null);
    setReceiptData(null);

    appendLog(`🚀 Starting end-to-end refueling automation on Pump #${selectedPumpNumber}...`, "info");

    // 1. Amount validation
    try {
      appendLog("1️⃣ Validating fuel amount against tank capacity...", "info");
      await api.setOrderAmount(orderId, amount, fuelReq);
    } catch (err) {
      // If order not found or already validated, continue
      appendLog(`ℹ️ Capacity validation notice: ${err.message}`, "info");
    }

    // 2. Pay via FASTag
    appendLog("2️⃣ Processing automated FASTag payment...", "info");
    const payment = await handlePay("FASTAG");
    if (!payment || payment.status !== "AUTHORIZED") {
      appendLog("🛑 Automated flow halted: payment was not authorized.", "error");
      return;
    }

    // 3. Authorize pump
    appendLog("3️⃣ Authorizing pump controller over MQTT...", "info");
    const auth = await handleAuthorize(payment.transaction_id);
    if (!auth) {
      appendLog("🛑 Automated flow halted: pump authorization failed.", "error");
      return;
    }

    // 4. Start Dispense
    appendLog("4️⃣ Triggering physical dispenser flow...", "info");
    await handleStartDispense();
  }

  // Calculate estimated litres
  const pricePerLitre = FUEL_PRICES[fuelReq] || 106.5;
  const estimatedLitres = (amount / pricePerLitre).toFixed(2);

  const currentMeta = metaFor(currentPump.state);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-5)" }}>
      {/* Page Header */}
      <div className="page-header" style={{ marginBottom: "var(--space-2)" }}>
        <div className="page-header-icon">
          <Icon name="local_gas_station" size={26} />
        </div>
        <div>
          <h1 className="text-display">Pumps &amp; Dispensing Control</h1>
          <p className="text-body">
            Manage real-time dispensing, authorized orders, and transactions across all forecourt pumps.
          </p>
        </div>
      </div>

      {/* =========================================================================
          KEY REQUIREMENT: ALL PUMPS VISIBLE IN ONE TAB
          This unified tab strip renders all 10 pumps side-by-side with live status
          ========================================================================= */}
      <div className="surface-card" style={{ padding: "var(--space-4)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
            <Icon name="layers" size={18} style={{ color: "var(--color-primary)" }} />
            <span className="text-title" style={{ fontSize: "14px", letterSpacing: "0.5px" }}>
              ALL FORECOURT PUMPS (1 – 10)
            </span>
          </div>
          <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
            <button
              onClick={handleResetCurrentPump}
              className="btn outlined small"
              title={`Reset Pump #${selectedPumpNumber} to IDLE`}
            >
              <Icon name="refresh" size={13} />
              <span>Reset Pump #{selectedPumpNumber}</span>
            </button>
            <button
              onClick={handleResetAllPumps}
              className="btn outlined small"
              title="Reset all 10 pumps to IDLE"
            >
              <span>Reset All to IDLE</span>
            </button>
            <button
              onClick={fetchPumps}
              className="btn tonal small"
              title="Refresh pump telemetry"
            >
              <Icon name="refresh" size={14} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* The 10-Pump Horizontal Interactive Tab Bar */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))",
            gap: "var(--space-2)",
          }}
        >
          {Array.from({ length: 10 }, (_, i) => i + 1).map((pNum) => {
            const pumpData = allPumps.find((p) => p.pump_number === pNum) || {
              pump_number: pNum,
              fuel_type: pNum <= 6 ? "PETROL" : pNum <= 9 ? "DIESEL" : "POWER_PETROL",
              state: "IDLE",
            };
            const pMeta = metaFor(pumpData.state);
            const isSelected = selectedPumpNumber === pNum;

            return (
              <button
                key={pNum}
                onClick={() => handleSelectPump(pNum)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "10px 8px",
                  borderRadius: "var(--radius-md)",
                  border: isSelected
                    ? "2px solid var(--color-primary)"
                    : "1px solid var(--color-outline-variant)",
                  background: isSelected
                    ? "var(--color-surface-container-high)"
                    : "var(--color-surface-container-low)",
                  boxShadow: isSelected ? "var(--shadow-glow-primary)" : "none",
                  cursor: "pointer",
                  transition: "all var(--motion-standard)",
                  position: "relative",
                  textAlign: "center",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                  <Icon
                    name="local_gas_station"
                    size={15}
                    style={{
                      color:
                        pumpData.fuel_type === "PETROL"
                          ? "var(--color-success)"
                          : pumpData.fuel_type === "DIESEL"
                          ? "var(--color-warning)"
                          : "var(--color-tertiary)",
                    }}
                  />
                  <span
                    className="mono"
                    style={{
                      fontWeight: 700,
                      fontSize: "14px",
                      color: isSelected ? "var(--color-primary)" : "var(--color-on-surface)",
                    }}
                  >
                    #{pNum}
                  </span>
                </div>

                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 600,
                    textTransform: "uppercase",
                    color: "var(--color-on-surface-muted)",
                    marginBottom: 6,
                  }}
                >
                  {pumpData.fuel_type === "POWER_PETROL" ? "PWR PETROL" : pumpData.fuel_type}
                </span>

                <span
                  className={`chip ${pMeta.chip}`}
                  style={{
                    fontSize: "10px",
                    padding: "2px 6px",
                    gap: 4,
                    height: 20,
                  }}
                >
                  <span
                    className={`dot ${pumpData.state === "DISPENSING" ? "pulse-dispensing" : ""}`}
                    style={{ width: 6, height: 6 }}
                  />
                  {pMeta.label}
                </span>

                {pumpData.current_vehicle_plate && (
                  <span
                    className="mono"
                    style={{
                      fontSize: "9px",
                      marginTop: 4,
                      color: "var(--color-on-surface-variant)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      maxWidth: "100%",
                    }}
                  >
                    {pumpData.current_vehicle_plate}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Status Notifications */}
      {errorBanner && (
        <div className="banner error">
          <Icon name="error" size={20} />
          <div style={{ flex: 1 }}>{errorBanner}</div>
          <button onClick={() => setErrorBanner(null)} className="btn-icon">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {successBanner && (
        <div className="banner success">
          <Icon name="check_circle" size={20} />
          <div style={{ flex: 1 }}>{successBanner}</div>
          <button onClick={() => setSuccessBanner(null)} className="btn-icon">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {/* Active Pump Control Panel */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "var(--space-5)" }}>
        {/* Left Column: Input and Operations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          {/* Selected Pump Identity Card */}
          <div
            className="surface-card"
            style={{
              borderLeft: `4px solid var(--color-${currentMeta.chip === "neutral" ? "outline" : currentMeta.chip})`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "var(--space-3)" }}>
              <div>
                <span className="text-label">ACTIVE CONTROLLER</span>
                <h2 className="text-display" style={{ fontSize: "22px" }}>
                  Pump #{selectedPumpNumber} Terminal
                </h2>
              </div>
              <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
                <span className={`chip ${currentMeta.chip}`}>
                  <span className={`dot ${currentPump.state === "DISPENSING" ? "pulse-dispensing" : ""}`} />
                  {currentMeta.label}
                </span>
                <span className="chip neutral">
                  {currentPump.fuel_type} @ ₹{pricePerLitre}/L
                </span>
              </div>
            </div>

            {currentPump.current_vehicle_plate && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-2)",
                  background: "var(--color-surface-container)",
                  padding: "8px 12px",
                  borderRadius: "var(--radius-sm)",
                  marginTop: "var(--space-2)",
                }}
              >
                <Icon name="directions_car" size={18} style={{ color: "var(--color-primary)" }} />
                <span className="text-label">Engaged Vehicle:</span>
                <span className="mono" style={{ fontWeight: 600, color: "var(--color-on-surface)" }}>
                  {currentPump.current_vehicle_plate}
                </span>
              </div>
            )}
          </div>

          {/* Form Card */}
          <div className="surface-card elevated">
            <h3 className="text-title" style={{ marginBottom: "var(--space-4)", display: "flex", alignItems: "center", gap: 8 }}>
              <Icon name="settings" size={18} style={{ color: "var(--color-primary)" }} />
              Order Configuration
            </h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
              <div className="field">
                <label className="text-label" htmlFor="order-id">
                  ORDER ID <span style={{ color: "var(--color-primary)" }}>*</span>
                </label>
                <input
                  id="order-id"
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value.trim())}
                  placeholder="Paste order ID from Entry Gate or existing order"
                  className="mono"
                />
                <span className="hint">
                  Anchors duplicate-payment prevention across FASTag and UPI.
                </span>
              </div>

              <div className="field-row">
                <div className="field" style={{ flex: "1 1 180px" }}>
                  <label className="text-label" htmlFor="plate">
                    VEHICLE LICENSE PLATE
                  </label>
                  <input
                    id="plate"
                    value={plate}
                    onChange={(e) => setPlate(e.target.value.toUpperCase().trim())}
                    className="mono"
                  />
                </div>

                <div className="field" style={{ flex: "1 1 140px" }}>
                  <label className="text-label" htmlFor="amount">
                    AMOUNT (₹ INR)
                  </label>
                  <input
                    id="amount"
                    type="number"
                    min="50"
                    step="50"
                    value={amount}
                    onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                    className="mono"
                  />
                </div>
              </div>

              {/* Quick Amount Buttons */}
              <div>
                <span className="text-label" style={{ display: "block", marginBottom: 6 }}>
                  QUICK PRESETS
                </span>
                <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                  {[300, 500, 1000, 1500, 2000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      className={`btn tonal small ${amount === val ? "active" : ""}`}
                      onClick={() => setAmount(val)}
                      style={{
                        borderColor: amount === val ? "var(--color-primary)" : "transparent",
                      }}
                    >
                      ₹{val}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn outlined small"
                    onClick={handleValidateAmount}
                    disabled={busy || !orderId}
                    title="Validate volume against vehicle tank capacity"
                  >
                    <Icon name="check" size={14} />
                    Check Capacity
                  </button>
                </div>
              </div>

              {/* Conversion Preview */}
              <div
                style={{
                  background: "var(--color-surface-container)",
                  borderRadius: "var(--radius-sm)",
                  padding: "10px 14px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div>
                  <span className="text-label">ESTIMATED VOLUME</span>
                  <p className="text-title mono" style={{ color: "var(--color-primary)", marginTop: 2 }}>
                    ≈ {estimatedLitres} Litres
                  </p>
                </div>
                <div style={{ textAlign: "right" }}>
                  <span className="text-label">UNIT RATE</span>
                  <p className="text-body mono" style={{ marginTop: 2 }}>
                    ₹{pricePerLitre}/L ({fuelReq})
                  </p>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ marginTop: "var(--space-5)", display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
              {/* Primary Automation Button */}
              <button
                onClick={handleFullAutomation}
                disabled={busy || !orderId}
                className="btn success"
                style={{ width: "100%", height: "46px", fontSize: "15px" }}
              >
                <Icon name="bolt" size={20} />
                <span>1-Click Full Automation (FASTag → Dispense)</span>
              </button>

              <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                <button
                  onClick={() => handlePay("FASTAG")}
                  disabled={busy || !orderId}
                  className="btn filled"
                  style={{ flex: "1 1 140px" }}
                >
                  <Icon name="credit_card" size={18} />
                  <span>Pay FASTag</span>
                </button>

                <button
                  onClick={() => handlePay("UPI")}
                  disabled={busy || !orderId}
                  className="btn tonal"
                  style={{ flex: "1 1 140px" }}
                >
                  <Icon name="qr_code_2" size={18} />
                  <span>Retry via UPI</span>
                </button>

                <button
                  onClick={handleReconcile}
                  disabled={busy || !orderId}
                  className="btn outlined"
                  style={{ flex: "1 1 140px" }}
                  title="Check true DB state to resolve duplicate payment ambiguity"
                >
                  <Icon name="search" size={18} />
                  <span>Reconcile Ledger</span>
                </button>
              </div>

              {/* Dispense & Receipt Manual Steps */}
              <div style={{ display: "flex", gap: "var(--space-2)", marginTop: "var(--space-2)", flexWrap: "wrap" }}>
                <button
                  onClick={() => handleAuthorize()}
                  disabled={busy}
                  className="btn tonal small"
                  style={{ flex: "1 1 120px" }}
                >
                  <Icon name="lock_open" size={16} />
                  <span>Authorize Pump</span>
                </button>

                <button
                  onClick={handleStartDispense}
                  disabled={busy}
                  className="btn tonal small"
                  style={{ flex: "1 1 120px" }}
                >
                  <Icon name="local_gas_station" size={16} />
                  <span>Start Dispense</span>
                </button>

                <button
                  onClick={() => handleGenerateReceipt()}
                  disabled={busy}
                  className="btn tonal small"
                  style={{ flex: "1 1 120px" }}
                >
                  <Icon name="receipt_long" size={16} />
                  <span>Get Receipt</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Dispenser Telemetry & Audit Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          {/* Live Dispensing Visualizer */}
          <div className="surface-card elevated">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
              <h3 className="text-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Icon name="activity" size={18} style={{ color: "var(--color-primary)" }} />
                Dispenser Telemetry
              </h3>
              {isDispensing && (
                <span className="chip success" style={{ animation: "pulse-green 1.5s infinite" }}>
                  <span className="dot" /> DISPENSING LIVE
                </span>
              )}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
              {/* Progress and Litres Gauge */}
              <div
                style={{
                  background: "var(--color-surface-container)",
                  borderRadius: "var(--radius-md)",
                  padding: "var(--space-4)",
                  textAlign: "center",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-around", marginBottom: "var(--space-3)" }}>
                  <div>
                    <span className="text-label">DISPENSED</span>
                    <p className="mono" style={{ fontSize: "28px", fontWeight: 700, color: "var(--color-primary)" }}>
                      {dispenseProgress.litres.toFixed(2)} <span style={{ fontSize: "14px" }}>L</span>
                    </p>
                  </div>
                  <div style={{ borderLeft: "1px solid var(--color-outline-variant)", paddingLeft: "var(--space-4)" }}>
                    <span className="text-label">TARGET VOLUME</span>
                    <p className="mono" style={{ fontSize: "28px", fontWeight: 700, color: "var(--color-on-surface-variant)" }}>
                      {dispenseProgress.targetLitres > 0
                        ? dispenseProgress.targetLitres.toFixed(2)
                        : estimatedLitres}{" "}
                      <span style={{ fontSize: "14px" }}>L</span>
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="progress-bar animated" style={{ height: "12px" }}>
                  <div
                    className="fill"
                    style={{
                      width: `${Math.min(
                        100,
                        dispenseProgress.targetLitres > 0
                          ? (dispenseProgress.litres / dispenseProgress.targetLitres) * 100
                          : 0
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {/* Receipt Preview if available */}
              {receiptData && (
                <div
                  style={{
                    background: "var(--color-surface-container-high)",
                    border: "1px solid var(--color-primary)",
                    borderRadius: "var(--radius-md)",
                    padding: "var(--space-3) var(--space-4)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <p className="text-title" style={{ fontSize: "14px", color: "var(--color-primary)" }}>
                        🧾 Receipt Generated
                      </p>
                      <p className="mono text-label" style={{ marginTop: 2 }}>
                        {receiptData.receipt_id}
                      </p>
                    </div>
                    <a
                      href={api.getReceiptPdfUrl(receiptData.receipt_id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn filled small"
                    >
                      <Icon name="download" size={14} />
                      PDF Receipt
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Activity Log Card */}
          <div className="surface-card elevated" style={{ flex: 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
              <h3 className="text-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Icon name="receipt_long" size={18} style={{ color: "var(--color-on-surface-variant)" }} />
                Real-Time Execution Log
              </h3>
              {log.length > 0 && (
                <button onClick={() => setLog([])} className="btn text small" style={{ fontSize: "12px" }}>
                  Clear Log
                </button>
              )}
            </div>

            {log.length === 0 ? (
              <div className="empty-state" style={{ padding: "var(--space-5) 0" }}>
                <Icon name="notifications" size={32} />
                <p className="text-body">No commands or actions triggered yet.</p>
                <p className="hint">Run a payment or dispense sequence to see the audit trail.</p>
              </div>
            ) : (
              <div className="log-list" style={{ maxHeight: "320px", overflowY: "auto" }}>
                {log.map((item, idx) => (
                  <div
                    key={idx}
                    className={`log-line ${item.type}`}
                    style={{
                      borderLeft: `3px solid var(--color-${
                        item.type === "error"
                          ? "error"
                          : item.type === "success"
                          ? "success"
                          : item.type === "warning"
                          ? "warning"
                          : "primary"
                      })`,
                    }}
                  >
                    <span className="mono text-label" style={{ minWidth: 64 }}>
                      {item.time}
                    </span>
                    <span style={{ flex: 1, wordBreak: "break-word" }}>{item.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
