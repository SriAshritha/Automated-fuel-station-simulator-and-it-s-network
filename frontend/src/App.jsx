import { Routes, Route, NavLink, useLocation, Navigate } from "react-router-dom";
import { useState, useEffect } from "react";
import Entry from "./pages/Entry.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Pump from "./pages/Pump.jsx";
import Monitor from "./pages/Monitor.jsx";
import Icon from "./components/Icon.jsx";
import { api } from "./services/api.js";

const NAV_ITEMS = [
  { to: "/entry", icon: "photo_camera", label: "Entry Gate" },
  { to: "/dashboard", icon: "dashboard", label: "Forecourt" },
  { to: "/pump", icon: "local_gas_station", label: "Pumps" },
  { to: "/monitor", icon: "monitoring", label: "Monitor" },
];

const STATION_NAME = import.meta.env.VITE_STATION_NAME || "Smart Fuel Station";
const STATION_ID = import.meta.env.VITE_STATION_ID || "STN-001";

export default function App() {
  const location = useLocation();
  const [health, setHealth] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
    const hInterval = setInterval(() => {
      api.health().then(setHealth).catch(() => setHealth(null));
    }, 10000);
    return () => clearInterval(hInterval);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const isPumpActive = location.pathname.startsWith("/pump");

  return (
    <div className="app-shell">
      {/* Navigation Rail */}
      <nav className="nav-rail" aria-label="Primary Navigation">
        <div className="nav-rail-brand" title="Smart Fuel Network">
          <Icon name="local_gas_station" size={26} />
        </div>

        {NAV_ITEMS.map((item) => {
          const isActive =
            item.to === "/pump"
              ? isPumpActive
              : location.pathname === item.to ||
                (item.to === "/entry" && location.pathname === "/");

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`nav-item${isActive ? " active" : ""}`}
            >
              <span className="nav-icon-wrap">
                <Icon name={item.icon} size={22} />
              </span>
              <span className="text-label">{item.label}</span>
            </NavLink>
          );
        })}

        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, paddingBottom: 16 }}>
          <div
            className={`chip ${health ? "success" : "error"}`}
            style={{ padding: "4px 8px", fontSize: "11px", gap: 4 }}
            title={health ? `Station: ${health.station_id} (Online)` : "Backend Offline"}
          >
            <span className="dot" />
            <span className="mono" style={{ fontSize: "10px" }}>
              {health ? "LIVE" : "OFFLINE"}
            </span>
          </div>
        </div>
      </nav>

      {/* Main Area */}
      <div className="app-main">
        <header className="app-bar">
          <div className="app-bar-brand">
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: "var(--radius-sm)",
                background: "var(--color-primary-container)",
                color: "var(--color-primary)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1px solid rgba(56, 189, 248, 0.3)",
              }}
            >
              <Icon name="bolt" size={20} />
            </span>
            <div>
              <p className="text-title-lg" style={{ lineHeight: "1.2", letterSpacing: "-0.3px" }}>
                Smart Fuel Network
              </p>
              <p className="text-label" style={{ fontSize: "11px", color: "var(--color-on-surface-muted)" }}>
                Forecourt Automation &amp; Dispensing Control
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
            <div className="app-bar-station">
              <Icon
                name="storefront"
                size={18}
                style={{ color: "var(--color-primary)" }}
              />
              <span className="text-body" style={{ color: "var(--color-on-surface)", fontWeight: 500 }}>
                {STATION_NAME}
              </span>
              <span className="chip neutral" style={{ padding: "2px 8px", fontSize: "11px" }}>
                <span className="dot" />
                {STATION_ID}
              </span>
            </div>

            <div
              className="chip neutral mono"
              style={{ padding: "6px 12px", fontSize: "12px", border: "1px solid var(--color-outline-variant)" }}
            >
              <Icon name="clock" size={14} style={{ color: "var(--color-on-surface-variant)" }} />
              <span>{currentTime.toLocaleTimeString()}</span>
            </div>
          </div>
        </header>

        <main className="page-content">
          <Routes>
            <Route path="/" element={<Navigate to="/entry" replace />} />
            <Route path="/entry" element={<Entry />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/pump" element={<Pump />} />
            <Route path="/pump/:pumpNumber" element={<Pump />} />
            <Route path="/monitor" element={<Monitor />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
