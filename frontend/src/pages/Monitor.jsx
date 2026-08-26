import { useEffect, useState } from "react";
import { api } from "../services/api.js";

export default function Monitor() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);

  async function refresh() {
    try {
      const data = await api.monitorEvents();
      setEvents(data.events.slice().reverse());
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
    // Week 1-2: polling. Week 9-10 replaces this with Redis pub/sub + WebSocket
    // streaming, plus a random alert simulator every 30-60s.
    const interval = setInterval(refresh, 4000);
    return () => clearInterval(interval);
  }, []);

  async function fireTestAlert() {
    await api.triggerAlert("LOW_STOCK", 1);
    refresh();
  }

  return (
    <div>
      <h2>📡 Monitoring Centre</h2>
      <p style={{ color: "#999" }}>
        Week 1-2 skeleton: polls an in-memory event log. Real version streams
        live via WebSocket in Week 9-10.
      </p>

      <button onClick={fireTestAlert} style={btnStyle}>
        Trigger test alert (Pump 1 — low stock)
      </button>

      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      <div style={{ marginTop: 16, maxWidth: 600 }}>
        {events.map((e) => (
          <div key={e.event_id} style={cardStyle}>
            <div style={{ fontSize: 12, color: "#999" }}>
              {new Date(e.timestamp).toLocaleTimeString()} · {e.event_type}
            </div>
            <div>{e.message}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const btnStyle = {
  padding: "8px 16px",
  background: "#c9a227",
  color: "#111",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
  fontWeight: "bold",
};

const cardStyle = {
  background: "#1c1c1c",
  border: "1px solid #333",
  borderRadius: 8,
  padding: 12,
  marginBottom: 8,
};
