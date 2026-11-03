import { useEffect, useState } from "react";
import { api } from "../services/api.js";
import Icon from "../components/Icon.jsx";

const EVENT_META = {
  SYSTEM: { severity: "info", icon: "info", label: "System Operational" },
  LOW_STOCK: { severity: "warning", icon: "propane_tank", label: "Fuel Stock Warning" },
  PUMP_FAULT: { severity: "error", icon: "report", label: "Pump Hardware Fault" },
  PAYMENT_FAILURE: { severity: "error", icon: "credit_card_off", label: "Payment Gateway Error" },
  PAYMENT_BLOCKED_DUPLICATE: { severity: "warning", icon: "block", label: "Duplicate Payment Blocked" },
  PAYMENT_RACE_AUTO_REFUNDED: { severity: "warning", icon: "sync_problem", label: "Race Condition Auto-Refunded" },
  REFUND_ISSUED: { severity: "success", icon: "replay", label: "Refund Processed" },
};

function metaFor(eventType) {
  return (
    EVENT_META[eventType] || {
      severity: "info",
      icon: "notifications",
      label: eventType || "Notice",
    }
  );
}

export default function Monitor() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);
  const [filterSeverity, setFilterSeverity] = useState("ALL");
  const [filterType, setFilterType] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Alert Trigger Simulator state
  const [selectedAlertType, setSelectedAlertType] = useState("LOW_STOCK");
  const [selectedPumpNumber, setSelectedPumpNumber] = useState(1);
  const [customAlertMsg, setCustomAlertMsg] = useState("");
  const [triggering, setTriggering] = useState(false);
  const [triggerSuccess, setTriggerSuccess] = useState(null);

  async function refresh() {
    try {
      const data = await api.monitorEvents();
      setEvents((data.events || []).slice().reverse());
      setError(null);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
    if (!autoRefresh) return;
    const interval = setInterval(refresh, 3500);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  async function handleFireAlert(e) {
    e.preventDefault();
    setTriggering(true);
    setTriggerSuccess(null);

    try {
      const res = await api.triggerAlert(
        selectedAlertType,
        Number(selectedPumpNumber),
        customAlertMsg.trim() || null
      );
      setTriggerSuccess(`Alert dispatched: [${res.event_type}] ${res.message}`);
      setCustomAlertMsg("");
      await refresh();
      setTimeout(() => setTriggerSuccess(null), 4000);
    } catch (err) {
      setError(`Failed to trigger alert: ${err.message}`);
    } finally {
      setTriggering(false);
    }
  }

  // Filter events
  const filteredEvents = events.filter((ev) => {
    const meta = metaFor(ev.event_type);
    if (filterSeverity !== "ALL" && meta.severity !== filterSeverity) return false;
    if (filterType !== "ALL" && ev.event_type !== filterType) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const matchMsg = ev.message && ev.message.toLowerCase().includes(query);
      const matchType = ev.event_type && ev.event_type.toLowerCase().includes(query);
      if (!matchMsg && !matchType) return false;
    }
    return true;
  });

  // Calculate metrics
  const errorCount = events.filter((e) => metaFor(e.event_type).severity === "error").length;
  const warningCount = events.filter((e) => metaFor(e.event_type).severity === "warning").length;
  const duplicateBlocks = events.filter((e) => e.event_type === "PAYMENT_BLOCKED_DUPLICATE").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-5)" }}>
      {/* Page Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "var(--space-3)" }}>
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div className="page-header-icon">
            <Icon name="monitoring" size={26} />
          </div>
          <div>
            <h1 className="text-display">Monitoring &amp; Telemetry Centre</h1>
            <p className="text-body">
              Forecourt telemetry stream, automated safety alerts, and transaction audit trails.
              {lastUpdated && ` · Updated at ${lastUpdated.toLocaleTimeString()}`}
            </p>
          </div>
        </div>

        {/* Polling & Refresh Controls */}
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <button
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`btn small ${autoRefresh ? "tonal" : "outlined"}`}
          >
            <Icon name={autoRefresh ? "timer" : "refresh"} size={14} className={autoRefresh ? "spin" : ""} />
            <span>{autoRefresh ? "Live Feed: ON" : "Live Feed: PAUSED"}</span>
          </button>
          <button onClick={refresh} className="btn filled small">
            <Icon name="refresh" size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--space-4)" }}>
        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-primary-container)", color: "var(--color-primary)" }}>
            <Icon name="activity" size={24} />
          </div>
          <div>
            <span className="text-label">TOTAL LOGGED EVENTS</span>
            <p className="stat-card-val">{events.length}</p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-error-container)", color: "var(--color-error)" }}>
            <Icon name="report" size={24} />
          </div>
          <div>
            <span className="text-label">CRITICAL / FAULTS</span>
            <p className="stat-card-val" style={{ color: "var(--color-error)" }}>
              {errorCount}
            </p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-warning-container)", color: "var(--color-warning)" }}>
            <Icon name="warning" size={24} />
          </div>
          <div>
            <span className="text-label">WARNINGS</span>
            <p className="stat-card-val" style={{ color: "var(--color-warning)" }}>
              {warningCount}
            </p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-tertiary-container)", color: "var(--color-tertiary)" }}>
            <Icon name="shield" size={24} />
          </div>
          <div>
            <span className="text-label">DUPLICATES PREVENTED</span>
            <p className="stat-card-val" style={{ color: "var(--color-tertiary)" }}>
              {duplicateBlocks}
            </p>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "var(--space-5)" }}>
        {/* Left Column: Interactive Alert Trigger Simulator */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          <div className="surface-card elevated">
            <h2 className="text-title-lg" style={{ marginBottom: "var(--space-3)", display: "flex", alignItems: "center", gap: 8 }}>
              <Icon name="bolt" size={20} style={{ color: "var(--color-warning)" }} />
              Forecourt Alert Dispatcher
            </h2>
            <p className="hint" style={{ marginBottom: "var(--space-4)" }}>
              Inject physical fault signals, stock anomalies, or payment timeouts to test automated safety containment.
            </p>

            <form onSubmit={handleFireAlert} style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
              <div className="field">
                <label className="text-label" htmlFor="alert-type">
                  INCIDENT / EVENT TYPE
                </label>
                <select
                  id="alert-type"
                  value={selectedAlertType}
                  onChange={(e) => setSelectedAlertType(e.target.value)}
                  style={{
                    height: 42,
                    borderRadius: "var(--radius-sm)",
                    background: "var(--color-surface-container)",
                    color: "var(--color-on-surface)",
                    border: "1px solid var(--color-outline)",
                    padding: "0 12px",
                    fontSize: "14px",
                  }}
                >
                  <option value="LOW_STOCK">LOW_STOCK — Fuel Tank Below Safety Threshold</option>
                  <option value="PUMP_FAULT">PUMP_FAULT — Hardware Nozzle Flow Stoppage</option>
                  <option value="PAYMENT_FAILURE">PAYMENT_FAILURE — Bank Gateway Timeout</option>
                </select>
              </div>

              <div className="field">
                <label className="text-label" htmlFor="alert-pump">
                  TARGET FORECOURT PUMP
                </label>
                <select
                  id="alert-pump"
                  value={selectedPumpNumber}
                  onChange={(e) => setSelectedPumpNumber(Number(e.target.value))}
                  style={{
                    height: 42,
                    borderRadius: "var(--radius-sm)",
                    background: "var(--color-surface-container)",
                    color: "var(--color-on-surface)",
                    border: "1px solid var(--color-outline)",
                    padding: "0 12px",
                    fontSize: "14px",
                  }}
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((num) => (
                    <option key={num} value={num}>
                      Pump #{num} {num <= 6 ? "(Petrol)" : num <= 9 ? "(Diesel)" : "(Power Petrol)"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="text-label" htmlFor="alert-msg">
                  CUSTOM DIAGNOSTIC MESSAGE (OPTIONAL)
                </label>
                <input
                  id="alert-msg"
                  placeholder="e.g. Tank sensor reported &lt; 500L reserve"
                  value={customAlertMsg}
                  onChange={(e) => setCustomAlertMsg(e.target.value)}
                />
              </div>

              <button
                type="submit"
                disabled={triggering}
                className="btn warning"
                style={{ height: "44px", marginTop: "var(--space-2)" }}
              >
                <Icon name={triggering ? "loader" : "bolt"} size={18} className={triggering ? "spin" : ""} />
                <span>{triggering ? "Broadcasting Alert..." : "Dispatch Real-Time Alert"}</span>
              </button>
            </form>

            {triggerSuccess && (
              <div className="banner success" style={{ marginTop: "var(--space-4)" }}>
                <Icon name="check_circle" size={18} />
                <span>{triggerSuccess}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Event Audit Stream */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          {/* Filtering Card */}
          <div className="surface-card">
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
              {/* Search Bar */}
              <div className="field">
                <input
                  type="text"
                  placeholder="Search events by text or pump..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Severity Filter Chips */}
              <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
                <span className="text-label">SEVERITY:</span>
                {["ALL", "error", "warning", "info", "success"].map((sev) => (
                  <button
                    key={sev}
                    onClick={() => setFilterSeverity(sev)}
                    className={`chip ${filterSeverity === sev ? "primary" : "neutral"}`}
                    style={{
                      cursor: "pointer",
                      textTransform: "capitalize",
                      border: filterSeverity === sev ? "1px solid var(--color-primary)" : "none",
                    }}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Event Stream List */}
          <div className="surface-card elevated">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
              <h3 className="text-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Icon name="activity" size={18} style={{ color: "var(--color-primary)" }} />
                Real-Time Event Stream ({filteredEvents.length})
              </h3>
            </div>

            {error && (
              <div className="banner error" style={{ marginBottom: "var(--space-3)" }}>
                <Icon name="error" size={18} />
                <span>{error}</span>
              </div>
            )}

            {filteredEvents.length === 0 ? (
              <div className="empty-state" style={{ padding: "var(--space-7) 0" }}>
                <Icon name="monitoring" size={36} />
                <p className="text-body" style={{ marginTop: 8 }}>
                  No telemetry events match your criteria.
                </p>
              </div>
            ) : (
              <div className="event-list" style={{ maxHeight: "560px", overflowY: "auto" }}>
                {filteredEvents.map((e) => {
                  const meta = metaFor(e.event_type);
                  const dateObj = new Date(e.timestamp);

                  return (
                    <div
                      key={e.event_id}
                      className={`event-item ${meta.severity}`}
                      style={{
                        transition: "transform var(--motion-standard)",
                      }}
                    >
                      <Icon
                        name={meta.icon}
                        size={22}
                        style={{
                          color: `var(--color-${meta.severity === "info" ? "primary" : meta.severity})`,
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                          <span
                            className="chip neutral"
                            style={{
                              fontSize: "10px",
                              padding: "1px 6px",
                              height: "18px",
                              fontWeight: 600,
                            }}
                          >
                            {e.event_type}
                          </span>
                          <span className="mono text-label" style={{ fontSize: "11px" }}>
                            {dateObj.toLocaleTimeString()} · {dateObj.toLocaleDateString()}
                          </span>
                        </div>
                        <p className="text-body" style={{ color: "var(--color-on-surface)", lineHeight: "1.4" }}>
                          {e.message}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
