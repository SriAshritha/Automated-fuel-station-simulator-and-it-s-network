import { Routes, Route, Link } from "react-router-dom";
import Entry from "./pages/Entry.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Pump from "./pages/Pump.jsx";
import Monitor from "./pages/Monitor.jsx";

export default function App() {
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", color: "#e6e6e6", background: "#111", minHeight: "100vh" }}>
      <nav style={{ display: "flex", gap: 16, padding: 16, borderBottom: "1px solid #333" }}>
        <strong style={{ marginRight: 24 }}>⛽ Smart Fuel Network</strong>
        <Link to="/entry" style={navLink}>Entry Camera</Link>
        <Link to="/dashboard" style={navLink}>Operator Dashboard</Link>
        <Link to="/pump/3" style={navLink}>Pump 3 Screen</Link>
        <Link to="/monitor" style={navLink}>Monitoring Centre</Link>
      </nav>
      <div style={{ padding: 24 }}>
        <Routes>
          <Route path="/" element={<Entry />} />
          <Route path="/entry" element={<Entry />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/pump/:pumpNumber" element={<Pump />} />
          <Route path="/monitor" element={<Monitor />} />
        </Routes>
      </div>
    </div>
  );
}

const navLink = { color: "#9ad1ff", textDecoration: "none" };
