import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../services/api.js";
import Icon from "../components/Icon.jsx";

const STATE_META = {
  IDLE: { chip: "neutral", icon: "power_settings_new", label: "Idle" },
  WAITING: { chip: "warning", icon: "hourglass_top", label: "Waiting" },
  AUTHORIZED: { chip: "primary", icon: "lock_open", label: "Authorized" },
  DISPENSING: { chip: "success", icon: "local_gas_station", label: "Dispensing" },
  COMPLETE: { chip: "tertiary", icon: "task_alt", label: "Complete" },
};

const FUEL_COLORS = {
  PETROL: { text: "var(--color-success)", bg: "var(--color-success-container)", border: "rgba(16, 185, 129, 0.3)" },
  DIESEL: { text: "var(--color-warning)", bg: "var(--color-warning-container)", border: "rgba(245, 158, 11, 0.3)" },
  POWER_PETROL: { text: "var(--color-tertiary)", bg: "var(--color-tertiary-container)", border: "rgba(168, 85, 247, 0.3)" },
};

function metaFor(state) {
  return STATE_META[state] || { chip: "neutral", icon: "help", label: state || "Unknown" };
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [pumps, setPumps] = useState([]);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [filterState, setFilterState] = useState("ALL");
  const [filterFuel, setFilterFuel] = useState("ALL");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [resettingAll, setResettingAll] = useState(false);
  const [resetMsg, setResetMsg] = useState(null);

  async function refresh() {
    try {
      const data = await api.pumpsStatus();
      setPumps(data.pumps || []);
      setError(null);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleResetAll() {
    setResettingAll(true);
    setResetMsg(null);
    try {
      const res = await api.resetAllPumps();
      setResetMsg(res.message || "All pumps reset to IDLE.");
      await refresh();
      setTimeout(() => setResetMsg(null), 3500);
    } catch (err) {
      setError(`Failed to reset pumps: ${err.message}`);
    } finally {
      setResettingAll(false);
    }
  }

  async function handleResetSingle(e, pumpNumber) {
    e.stopPropagation();
    try {
      await api.resetPump(pumpNumber);
      await refresh();
    } catch (err) {
      setError(`Failed to reset pump #${pumpNumber}: ${err.message}`);
    }
  }

  useEffect(() => {
    refresh();
    if (!autoRefresh) return;
    const interval = setInterval(refresh, 3000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  // Aggregate stats
  const counts = pumps.reduce((acc, p) => {
    acc[p.state] = (acc[p.state] || 0) + 1;
    return acc;
  }, {});

  const fuelCounts = pumps.reduce((acc, p) => {
    acc[p.fuel_type] = (acc[p.fuel_type] || 0) + 1;
    return acc;
  }, {});

  const filteredPumps = pumps.filter((p) => {
    if (filterState !== "ALL" && p.state !== filterState) return false;
    if (filterFuel !== "ALL" && p.fuel_type !== filterFuel) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-5)" }}>
      {/* Page Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "var(--space-3)" }}>
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div className="page-header-icon">
            <Icon name="dashboard" size={26} />
          </div>
          <div>
            <h1 className="text-display">Forecourt Overview</h1>
            <p className="text-body">
              Live monitoring and fleet telemetry of all forecourt dispensing units.
              {lastUpdated && ` · Updated at ${lastUpdated.toLocaleTimeString()}`}
            </p>
          </div>
        </div>

        {/* Top Controls */}
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <button
            onClick={handleResetAll}
            disabled={resettingAll}
            className="btn outlined small"
            title="Reset all 10 pumps to IDLE state"
          >
            <Icon name="refresh" size={14} className={resettingAll ? "spin" : ""} />
            <span>{resettingAll ? "Resetting..." : "Reset All to IDLE"}</span>
          </button>
          <button
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`btn small ${autoRefresh ? "tonal" : "outlined"}`}
          >
            <Icon name={autoRefresh ? "timer" : "refresh"} size={14} className={autoRefresh ? "spin" : ""} />
            <span>{autoRefresh ? "Auto-refresh: ON" : "Auto-refresh: OFF"}</span>
          </button>
          <button onClick={refresh} className="btn filled small">
            <Icon name="refresh" size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {resetMsg && (
        <div className="banner success">
          <Icon name="check_circle" size={18} />
          <span>{resetMsg}</span>
        </div>
      )}

      {/* KPI Stats Bar */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--space-4)" }}>
        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-primary-container)", color: "var(--color-primary)" }}>
            <Icon name="local_gas_station" size={24} />
          </div>
          <div>
            <span className="text-label">TOTAL PUMPS</span>
            <p className="stat-card-val">{pumps.length || 10}</p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-success-container)", color: "var(--color-success)" }}>
            <Icon name="zap" size={24} />
          </div>
          <div>
            <span className="text-label">DISPENSING ACTIVE</span>
            <p className="stat-card-val" style={{ color: "var(--color-success)" }}>
              {counts["DISPENSING"] || 0}
            </p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-warning-container)", color: "var(--color-warning)" }}>
            <Icon name="hourglass_top" size={24} />
          </div>
          <div>
            <span className="text-label">WAITING / ASSIGNED</span>
            <p className="stat-card-val" style={{ color: "var(--color-warning)" }}>
              {(counts["WAITING"] || 0) + (counts["AUTHORIZED"] || 0)}
            </p>
          </div>
        </div>

        <div className="surface-card stat-card">
          <div className="stat-card-icon" style={{ background: "var(--color-surface-container-high)", color: "var(--color-on-surface-variant)" }}>
            <Icon name="check_circle" size={24} />
          </div>
          <div>
            <span className="text-label">IDLE &amp; READY</span>
            <p className="stat-card-val">{counts["IDLE"] || 0}</p>
          </div>
        </div>
      </div>

      {/* Filter and View Controls */}
      <div className="surface-card" style={{ padding: "var(--space-3) var(--space-4)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "var(--space-3)" }}>
          {/* Status Filters */}
          <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
            <span className="text-label" style={{ marginRight: 4 }}>STATUS:</span>
            <button
              onClick={() => setFilterState("ALL")}
              className={`chip ${filterState === "ALL" ? "primary" : "neutral"}`}
              style={{ cursor: "pointer", border: filterState === "ALL" ? "1px solid var(--color-primary)" : "none" }}
            >
              All ({pumps.length})
            </button>
            {Object.entries(STATE_META).map(([st, meta]) => (
              <button
                key={st}
                onClick={() => setFilterState(filterState === st ? "ALL" : st)}
                className={`chip ${filterState === st ? meta.chip : "neutral"}`}
                style={{
                  cursor: "pointer",
                  border: filterState === st ? `1px solid var(--color-${meta.chip})` : "none",
                }}
              >
                <span className="dot" />
                {meta.label} ({counts[st] || 0})
              </button>
            ))}
          </div>

          {/* Fuel Type Filters */}
          <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
            <span className="text-label" style={{ marginRight: 4 }}>FUEL:</span>
            <button
              onClick={() => setFilterFuel("ALL")}
              className={`chip ${filterFuel === "ALL" ? "primary" : "neutral"}`}
              style={{ cursor: "pointer" }}
            >
              All
            </button>
            {["PETROL", "DIESEL", "POWER_PETROL"].map((f) => (
              <button
                key={f}
                onClick={() => setFilterFuel(filterFuel === f ? "ALL" : f)}
                className={`chip ${filterFuel === f ? "primary" : "neutral"}`}
                style={{ cursor: "pointer" }}
              >
                {f === "POWER_PETROL" ? "Power Petrol" : f} ({fuelCounts[f] || 0})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="banner error">
          <Icon name="error" size={20} />
          <span>{error}</span>
        </div>
      )}

      {/* Empty State */}
      {!error && filteredPumps.length === 0 && (
        <div className="empty-state surface-card">
          <Icon name="local_gas_station" size={40} />
          <p className="text-title" style={{ marginTop: 8 }}>No pumps match the selected filters.</p>
          <button onClick={() => { setFilterState("ALL"); setFilterFuel("ALL"); }} className="btn tonal small">
            Reset Filters
          </button>
        </div>
      )}

      {/* All Pumps Grid */}
      <div className="pump-grid">
        {filteredPumps.map((p) => {
          const meta = metaFor(p.state);
          const fuelStyle = FUEL_COLORS[p.fuel_type] || FUEL_COLORS.PETROL;

          return (
            <div
              key={p.pump_number}
              className="pump-tile"
              style={{
                borderLeftColor: `var(--color-${meta.chip === "neutral" ? "outline" : meta.chip})`,
              }}
            >
              {/* Header: Pump Number & Status */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span className="pump-number">#{p.pump_number}</span>
                </div>
                <span className={`chip ${meta.chip}`} style={{ padding: "2px 8px", fontSize: "11px" }}>
                  <span className={`dot ${p.state === "DISPENSING" ? "pulse-dispensing" : ""}`} />
                  {meta.label}
                </span>
              </div>

              {/* Fuel Type Pill */}
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    padding: "2px 8px",
                    borderRadius: "var(--radius-xs)",
                    background: fuelStyle.bg,
                    color: fuelStyle.text,
                    border: `1px solid ${fuelStyle.border}`,
                    textTransform: "uppercase",
                  }}
                >
                  {p.fuel_type === "POWER_PETROL" ? "PWR Petrol" : p.fuel_type}
                </span>
              </div>

              {/* Vehicle Assignment Plate */}
              <div style={{ minHeight: "26px", display: "flex", alignItems: "center" }}>
                {p.current_vehicle_plate ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Icon name="directions_car" size={14} style={{ color: "var(--color-primary)" }} />
                    <span className="pump-plate mono" style={{ color: "var(--color-on-surface)", fontWeight: 600 }}>
                      {p.current_vehicle_plate}
                    </span>
                  </div>
                ) : (
                  <span className="text-label" style={{ fontSize: "11px", color: "var(--color-on-surface-muted)" }}>
                    No vehicle engaged
                  </span>
                )}
              </div>

              {/* Direct Action Link to Pump Terminal & Quick Reset */}
              <div style={{ display: "flex", gap: "var(--space-2)", marginTop: "auto" }}>
                <button
                  onClick={() => navigate(`/pump/${p.pump_number}`)}
                  className="btn tonal small"
                  style={{ flex: 1, justifyContent: "space-between" }}
                >
                  <span>Control Pump</span>
                  <Icon name="chevron_right" size={14} />
                </button>
                {p.state !== "IDLE" && (
                  <button
                    onClick={(e) => handleResetSingle(e, p.pump_number)}
                    className="btn outlined small"
                    title={`Reset Pump #${p.pump_number} to IDLE`}
                    style={{ padding: "0 8px", borderColor: "var(--color-outline-variant)" }}
                  >
                    <Icon name="refresh" size={13} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
