import { useState } from "react";
import { api } from "../services/api.js";

export default function Entry() {
  const [file, setFile] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) return;
    setDetecting(true);
    setError(null);
    setResult(null);

    try {
      const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8001";
      const form = new FormData();
      form.append("image", file);

      const detectRes = await fetch(`${BASE_URL}/anpr/detect`, { method: "POST", body: form });
      if (!detectRes.ok) throw new Error("ANPR detect failed");
      const detection = await detectRes.json();

      const vehicle = await api.lookupVehicle(detection.plate_number);
      const assignment = await api.assignQueue(vehicle.plate_number, vehicle.fuel_type);

      setResult({ detection, vehicle, assignment });
    } catch (err) {
      setError(err.message);
    } finally {
      setDetecting(false);
    }
  }

  return (
    <div>
      <h2>📷 Entry Camera Simulator</h2>
      <p style={{ color: "#999" }}>
        Week 1-2 skeleton: ANPR returns a placeholder plate, then the real
        seeded vehicle + queue-assignment pipeline runs against it. Upload
        any image to see the full chain fire.
      </p>

      <form onSubmit={handleUpload} style={{ margin: "16px 0" }}>
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files[0])} />
        <button type="submit" disabled={!file || detecting} style={btnStyle}>
          {detecting ? "Detecting…" : "Simulate Vehicle Entry"}
        </button>
      </form>

      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      {result && (
        <div style={cardStyle}>
          <p>
            <strong>Plate detected:</strong> {result.detection.plate_number} (
            {(result.detection.confidence * 100).toFixed(0)}% confidence
            {result.detection.is_mock_fallback ? " — mock fallback" : ""})
          </p>
          <p>
            <strong>Vehicle:</strong> {result.vehicle.model_name} — {result.vehicle.fuel_type}, tank{" "}
            {result.vehicle.tank_capacity_l}L
          </p>
          <p>
            <strong>Assigned pump:</strong> #{result.assignment.pump_number} ({result.assignment.fuel_type})
          </p>
          <p>
            <strong>Order ID:</strong>{" "}
            <code style={{ background: "#111", padding: "2px 6px", borderRadius: 4 }}>
              {result.assignment.order_id}
            </code>
            <br />
            <span style={{ fontSize: 12, color: "#888" }}>
              Copy this into the Pump {result.assignment.pump_number} screen to pay — every payment
              attempt (FASTag, UPI, retries) is tied to this order, which is what lets the backend
              tell "duplicate payment for this fill-up" apart from "same car, different visit."
            </span>
          </p>
          <p style={{ color: "#9ad1ff" }}>
            🔊 "Welcome. Please proceed to pump {result.assignment.pump_number}."
          </p>
        </div>
      )}
    </div>
  );
}

const btnStyle = {
  marginLeft: 12,
  padding: "8px 16px",
  background: "#2f6fed",
  color: "white",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
};

const cardStyle = {
  background: "#1c1c1c",
  border: "1px solid #333",
  borderRadius: 8,
  padding: 16,
  maxWidth: 480,
};
