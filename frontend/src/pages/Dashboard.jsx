import { useEffect, useState } from "react";
import { api } from "../services/api.js";

const STATE_COLORS = {
  IDLE: "#3a3a3a",
  WAITING: "#c9a227",
  AUTHORIZED: "#2f6fed",
  DISPENSING: "#2fa84f",
  COMPLETE: "#8a2fed",
};

export default function Dashboard() {
  const [pumps, setPumps] = useState([]);
  const [error, setError] = useState(null);

  async function refresh() {
    try {
      const data = await api.pumpsStatus();
      setPumps(data.pumps);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
    // Week 1-2: simple polling. Week 5-6 replaces this with a live WebSocket
    // subscription so every dashboard updates in real time simultaneously.
    const interval = setInterval(refresh, 3000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div>
      <h2>🖥️ Station Operator Dashboard</h2>
      <p style={{ color: "#999" }}>
        Polling <code>/pumps/status</code> every 3s (Week 1-2 placeholder —
        real-time WebSocket push lands Week 5-6).
      </p>

      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12, maxWidth: 700 }}>
        {pumps.map((p) => (
          <div
            key={p.pump_number}
            style={{
              background: "#1c1c1c",
              border: `2px solid ${STATE_COLORS[p.state] || "#333"}`,
              borderRadius: 8,
              padding: 12,
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 20, fontWeight: "bold" }}>Pump {p.pump_number}</div>
            <div style={{ fontSize: 12, color: "#999" }}>{p.fuel_type}</div>
            <div style={{ marginTop: 8, color: STATE_COLORS[p.state] || "#ccc" }}>{p.state}</div>
            {p.current_vehicle_plate && (
              <div style={{ fontSize: 12, marginTop: 4 }}>{p.current_vehicle_plate}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
