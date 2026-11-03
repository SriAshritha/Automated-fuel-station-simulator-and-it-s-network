import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../services/api.js";
import Icon from "../components/Icon.jsx";

const FAST_PRESETS = [
  { plate: "AP12AB1234", model: "Honda City", fuel: "PETROL", type: "CAR" },
  { plate: "AP09CD5678", model: "Hyundai Creta", fuel: "DIESEL", type: "CAR" },
  { plate: "TS13YZ0123", model: "VW Virtus", fuel: "POWER_PETROL", type: "CAR" },
  { plate: "KA05GH3456", model: "Maruti Baleno", fuel: "PETROL", type: "CAR" },
  { plate: "TN22IJ7890", model: "Tata 407", fuel: "DIESEL", type: "TRUCK" },
];

const SECURITY_TEST_PRESETS = [
  {
    plate: "TS07EF9012",
    model: "Royal Enfield 350",
    fuel: "PETROL",
    label: "Unlicensed Test",
    note: "Simulates entry denial due to expired registration",
  },
  {
    plate: "MH20EE7602",
    model: "Skoda Slavia",
    fuel: "POWER_PETROL",
    label: "Blacklist Test",
    note: "Simulates entry denial due to stolen FIR record",
  },
];

const ALL_VEHICLES = [
  { plate: "AP12AB1234", owner: "K. Ramesh", type: "CAR", fuel: "PETROL", model: "Honda City", cap: 40, licensed: true, blacklisted: false },
  { plate: "AP09CD5678", owner: "S. Lakshmi", type: "CAR", fuel: "DIESEL", model: "Hyundai Creta", cap: 50, licensed: true, blacklisted: false },
  { plate: "TS07EF9012", owner: "M. Venkatesh", type: "BIKE", fuel: "PETROL", model: "Royal Enfield Classic 350", cap: 13, licensed: false, blacklisted: false },
  { plate: "KA05GH3456", owner: "A. Priya", type: "CAR", fuel: "PETROL", model: "Maruti Suzuki Baleno", cap: 37, licensed: true, blacklisted: false },
  { plate: "TN22IJ7890", owner: "R. Suresh", type: "TRUCK", fuel: "DIESEL", model: "Tata 407", cap: 100, licensed: true, blacklisted: false },
  { plate: "MH20EE7602", owner: "P. Anitha", type: "CAR", fuel: "POWER_PETROL", model: "Skoda Slavia", cap: 45, licensed: true, blacklisted: true },
  { plate: "TS09MN6789", owner: "G. Kiran", type: "BIKE", fuel: "PETROL", model: "TVS Apache RTR 160", cap: 12, licensed: true, blacklisted: false },
  { plate: "KA03OP0123", owner: "N. Deepa", type: "CAR", fuel: "DIESEL", model: "Toyota Innova Crysta", cap: 55, licensed: true, blacklisted: false },
  { plate: "AP26QR4567", owner: "V. Ravindra", type: "TRUCK", fuel: "DIESEL", model: "Ashok Leyland Dost", cap: 90, licensed: true, blacklisted: false },
  { plate: "TN09ST8901", owner: "J. Meena", type: "CAR", fuel: "PETROL", model: "Tata Nexon", cap: 44, licensed: true, blacklisted: false },
  { plate: "KL07UV2345", owner: "T. Bindu", type: "BIKE", fuel: "PETROL", model: "Honda Activa 6G", cap: 6, licensed: true, blacklisted: false },
  { plate: "AP31WX6789", owner: "D. Chandra", type: "CAR", fuel: "PETROL", model: "Kia Seltos", cap: 50, licensed: true, blacklisted: false },
  { plate: "TS13YZ0123", owner: "L. Harika", type: "CAR", fuel: "POWER_PETROL", model: "Volkswagen Virtus", cap: 45, licensed: true, blacklisted: false },
  { plate: "KA41AB4567", owner: "B. Naveen", type: "TRUCK", fuel: "DIESEL", model: "Mahindra Bolero Pickup", cap: 60, licensed: true, blacklisted: false },
  { plate: "AP05CD8901", owner: "C. Sujatha", type: "CAR", fuel: "DIESEL", model: "Mahindra XUV700", cap: 60, licensed: true, blacklisted: false },
  { plate: "TN37EF2345", owner: "F. Arun", type: "BIKE", fuel: "PETROL", model: "Bajaj Pulsar NS200", cap: 12, licensed: true, blacklisted: false },
  { plate: "TS29GH6789", owner: "H. Swathi", type: "CAR", fuel: "PETROL", model: "Hyundai i20", cap: 37, licensed: true, blacklisted: false },
  { plate: "KA10IJ0123", owner: "I. Manoj", type: "CAR", fuel: "PETROL", model: "Maruti Suzuki Swift", cap: 37, licensed: true, blacklisted: false },
  { plate: "AP39KL4567", owner: "E. Padma", type: "TRUCK", fuel: "DIESEL", model: "Eicher Pro 2049", cap: 120, licensed: true, blacklisted: false },
  { plate: "TN18MN8901", owner: "O. Vijay", type: "CAR", fuel: "DIESEL", model: "Ford EcoSport", cap: 52, licensed: true, blacklisted: false },
];

export default function Entry() {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [securityBlock, setSecurityBlock] = useState(null);
  const [copied, setCopied] = useState(false);
  const [manualPlate, setManualPlate] = useState("");
  const [showCatalog, setShowCatalog] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState("");
  const [resettingPumps, setResettingPumps] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(null);

  function handleFileChange(selectedFile) {
    if (!selectedFile) return;
    setFile(selectedFile);
    setError(null);
    setSecurityBlock(null);
    setResult(null);

    const reader = new FileReader();
    reader.onload = (e) => setFilePreview(e.target.result);
    reader.readAsDataURL(selectedFile);
  }

  function createSampleImageBlob() {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 100;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, 300, 100);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 28px monospace";
    ctx.fillText("SFN-ENTRY", 50, 60);

    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        resolve(new File([blob], "camera_capture.jpg", { type: "image/jpeg" }));
      }, "image/jpeg");
    });
  }

  async function processEntryFlow(imageFile, overridePlate = null) {
    setDetecting(true);
    setError(null);
    setSecurityBlock(null);
    setResult(null);

    try {
      // 1. Detect Plate via ANPR Camera API
      const detection = await api.detect(imageFile);
      const targetPlate = (overridePlate || detection.plate_number).toUpperCase().trim();

      // 2. Lookup Vehicle in National Registry (VAHAN via gRPC proxy)
      const vehicle = await api.lookupVehicle(targetPlate);

      // 3. Security & Compliance checks
      if (vehicle.blacklisted) {
        setSecurityBlock({
          type: "BLACKLISTED",
          plate: targetPlate,
          model: vehicle.model_name,
          reason: vehicle.blacklist_reason || "Reported stolen — FIR on record",
        });
        return;
      }

      if (!vehicle.licensed) {
        setSecurityBlock({
          type: "UNLICENSED",
          plate: targetPlate,
          model: vehicle.model_name,
          reason: "Vehicle registration/fitness expired or unverified in VAHAN",
        });
        return;
      }

      // 4. Assign Pump via Forecourt Queue Engine
      const assignment = await api.assignQueue(vehicle.plate_number, vehicle.fuel_type);

      setResult({
        detection: { ...detection, plate_number: targetPlate },
        vehicle,
        assignment,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setDetecting(false);
    }
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) return;
    await processEntryFlow(file);
  }

  async function handleQuickSample(sample) {
    const sampleImage = await createSampleImageBlob();
    setFile(sampleImage);
    setFilePreview(null);
    await processEntryFlow(sampleImage, sample.plate);
  }

  async function handleManualSubmit(e) {
    e.preventDefault();
    if (!manualPlate) return;
    const sampleImage = await createSampleImageBlob();
    await processEntryFlow(sampleImage, manualPlate.toUpperCase().trim());
  }

  async function handleResetAllPumps() {
    setResettingPumps(true);
    setResetSuccess(null);
    try {
      const res = await api.resetAllPumps();
      setResetSuccess(res.message || "All forecourt pumps reset to IDLE.");
      setError(null);
      setTimeout(() => setResetSuccess(null), 4000);
    } catch (err) {
      setError(`Failed to reset pumps: ${err.message}`);
    } finally {
      setResettingPumps(false);
    }
  }

  function handleCopyOrderId() {
    if (!result?.assignment?.order_id) return;
    navigator.clipboard.writeText(result.assignment.order_id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function handleProceedToPump() {
    if (!result) return;
    navigate(`/pump/${result.assignment.pump_number}`, {
      state: {
        orderId: result.assignment.order_id,
        pumpNumber: result.assignment.pump_number,
        plateNumber: result.vehicle.plate_number,
        fuelType: result.vehicle.fuel_type,
      },
    });
  }

  const filteredVehicles = ALL_VEHICLES.filter((v) => {
    if (!catalogFilter) return true;
    const q = catalogFilter.toLowerCase();
    return (
      v.plate.toLowerCase().includes(q) ||
      v.model.toLowerCase().includes(q) ||
      v.owner.toLowerCase().includes(q) ||
      v.fuel.toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-5)" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "var(--space-3)" }}>
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div className="page-header-icon">
            <Icon name="photo_camera" size={26} />
          </div>
          <div>
            <h1 className="text-display">Gate Entry &amp; ANPR Camera</h1>
            <p className="text-body">
              Automatic Number Plate Recognition (ANPR), real-time VAHAN national registry verification, and forecourt pump routing.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <button
            onClick={handleResetAllPumps}
            disabled={resettingPumps}
            className="btn outlined small"
            title="Reset all forecourt pumps to IDLE state"
          >
            <Icon name="refresh" size={14} className={resettingPumps ? "spin" : ""} />
            <span>{resettingPumps ? "Resetting..." : "Reset All Pumps to IDLE"}</span>
          </button>
        </div>
      </div>

      {resetSuccess && (
        <div className="banner success">
          <Icon name="check_circle" size={18} />
          <span>{resetSuccess}</span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "var(--space-5)" }}>
        {/* Left Column: Image Upload & Presets */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          <div className="surface-card elevated">
            <h2 className="text-title-lg" style={{ marginBottom: "var(--space-3)" }}>
              Vehicle Gate Camera
            </h2>
            <p className="hint" style={{ marginBottom: "var(--space-4)" }}>
              Capture or upload an arrival photo. ANPR detects the registration plate, verifies VAHAN records, and assigns an optimal pump.
            </p>

            <form onSubmit={handleUpload}>
              {/* Drag and Drop / Upload Area */}
              <label
                htmlFor="entry-file"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "var(--space-6) var(--space-4)",
                  border: "2px dashed var(--color-outline)",
                  borderRadius: "var(--radius-lg)",
                  background: "var(--color-surface-container-low)",
                  cursor: "pointer",
                  transition: "all var(--motion-standard)",
                  textAlign: "center",
                  minHeight: "180px",
                }}
              >
                {filePreview ? (
                  <div style={{ position: "relative", width: "100%", maxHeight: "200px" }}>
                    <img
                      src={filePreview}
                      alt="Captured vehicle"
                      style={{
                        maxHeight: "180px",
                        maxWidth: "100%",
                        borderRadius: "var(--radius-md)",
                        objectFit: "contain",
                      }}
                    />
                    <span className="chip primary" style={{ marginTop: 8 }}>
                      Change Selected Photo
                    </span>
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: "var(--radius-full)",
                        background: "var(--color-primary-container)",
                        color: "var(--color-primary)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        marginBottom: "var(--space-3)",
                      }}
                    >
                      <Icon name="upload" size={26} />
                    </div>
                    <p className="text-title" style={{ marginBottom: 4 }}>
                      {file ? file.name : "Select or Drop Vehicle Photo"}
                    </p>
                    <p className="text-label" style={{ color: "var(--color-on-surface-muted)" }}>
                      JPG, PNG, or WebP (Simulates High-Speed ANPR Camera)
                    </p>
                  </>
                )}
              </label>

              <input
                id="entry-file"
                type="file"
                accept="image/*"
                onChange={(e) => handleFileChange(e.target.files[0])}
                style={{ display: "none" }}
              />

              <div style={{ marginTop: "var(--space-4)", display: "flex", gap: "var(--space-3)" }}>
                <button
                  type="submit"
                  disabled={!file || detecting}
                  className="btn filled"
                  style={{ flex: 1 }}
                >
                  <Icon
                    name={detecting ? "loader" : "directions_car"}
                    size={18}
                    className={detecting ? "spin" : ""}
                  />
                  <span>{detecting ? "Running ANPR & Queue..." : "Process Camera Capture"}</span>
                </button>
                {file && !detecting && (
                  <button
                    type="button"
                    className="btn outlined"
                    onClick={() => {
                      setFile(null);
                      setFilePreview(null);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>

            {/* Quick Demo Test Plates (Valid) */}
            <div style={{ marginTop: "var(--space-5)", borderTop: "1px solid var(--color-outline-variant)", paddingTop: "var(--space-4)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-2)" }}>
                <span className="text-label">VERIFIED VEHICLE PRESETS (CLICK TO SIMULATE)</span>
              </div>
              <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                {FAST_PRESETS.map((sample) => (
                  <button
                    key={sample.plate}
                    type="button"
                    disabled={detecting}
                    onClick={() => handleQuickSample(sample)}
                    className="btn tonal small"
                    style={{ flex: "1 1 140px", justifyContent: "space-between" }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1 }}>
                      <span className="mono" style={{ fontWeight: 600 }}>{sample.plate}</span>
                      <span style={{ fontSize: "10px", color: "var(--color-on-surface-variant)" }}>{sample.model}</span>
                    </div>
                    <span className="chip primary" style={{ fontSize: "9px", padding: "1px 6px", height: "18px" }}>
                      {sample.fuel === "POWER_PETROL" ? "PWR" : sample.fuel}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Compliance / Exception Presets */}
            <div style={{ marginTop: "var(--space-4)" }}>
              <span className="text-label" style={{ display: "block", marginBottom: "var(--space-2)" }}>
                SECURITY &amp; COMPLIANCE TEST CASES
              </span>
              <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                {SECURITY_TEST_PRESETS.map((sample) => (
                  <button
                    key={sample.plate}
                    type="button"
                    disabled={detecting}
                    onClick={() => handleQuickSample(sample)}
                    className="btn outlined small"
                    style={{ flex: "1 1 180px", justifyContent: "space-between", borderColor: "rgba(239, 68, 68, 0.4)" }}
                    title={sample.note}
                  >
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1 }}>
                      <span className="mono" style={{ fontWeight: 600, color: "var(--color-error)" }}>{sample.plate}</span>
                      <span style={{ fontSize: "10px", color: "var(--color-on-surface-variant)" }}>{sample.label}</span>
                    </div>
                    <Icon name="shield" size={14} style={{ color: "var(--color-error)" }} />
                  </button>
                ))}
              </div>
            </div>

            {/* Manual Plate Lookup Option */}
            <form onSubmit={handleManualSubmit} style={{ marginTop: "var(--space-4)" }}>
              <span className="text-label" style={{ display: "block", marginBottom: "var(--space-2)" }}>
                MANUAL PLATE LOOKUP (ANY VEHICLE NUMBER)
              </span>
              <div style={{ display: "flex", gap: "var(--space-2)" }}>
                <input
                  type="text"
                  placeholder="e.g. AP12AB1234, DL01AB1234, or any plate"
                  value={manualPlate}
                  onChange={(e) => setManualPlate(e.target.value)}
                  className="mono"
                  style={{ flex: 1, textTransform: "uppercase" }}
                />
                <button type="submit" disabled={!manualPlate || detecting} className="btn tonal">
                  Lookup &amp; Assign
                </button>
              </div>
            </form>

            {/* Toggle Full Fleet Catalog */}
            <div style={{ marginTop: "var(--space-4)", borderTop: "1px solid var(--color-outline-variant)", paddingTop: "var(--space-3)" }}>
              <button
                type="button"
                onClick={() => setShowCatalog(!showCatalog)}
                className="btn text small"
                style={{ width: "100%", justifyContent: "space-between" }}
              >
                <span>Browse All 20 Database Fleet Vehicles (vehicles.json)</span>
                <Icon name={showCatalog ? "keyboard_arrow_up" : "keyboard_arrow_down"} size={16} />
              </button>

              {showCatalog && (
                <div style={{ marginTop: "var(--space-3)", display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
                  <input
                    type="text"
                    placeholder="Search by plate, model, owner, or fuel..."
                    value={catalogFilter}
                    onChange={(e) => setCatalogFilter(e.target.value)}
                    style={{ fontSize: "12px", height: "34px" }}
                  />
                  <div style={{ maxHeight: "220px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {filteredVehicles.map((v) => (
                      <div
                        key={v.plate}
                        onClick={() => handleQuickSample(v)}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "6px 10px",
                          borderRadius: "var(--radius-xs)",
                          background: "var(--color-surface-container)",
                          cursor: "pointer",
                          fontSize: "12px",
                          border: "1px solid var(--color-outline-variant)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="mono" style={{ fontWeight: 700, color: "var(--color-primary)" }}>{v.plate}</span>
                          <span>{v.model}</span>
                          <span className="text-label" style={{ fontSize: "10px" }}>({v.owner})</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span className="chip neutral" style={{ fontSize: "10px", padding: "1px 6px" }}>{v.fuel}</span>
                          {!v.licensed && <span className="chip error" style={{ fontSize: "9px" }}>Unlicensed</span>}
                          {v.blacklisted && <span className="chip error" style={{ fontSize: "9px" }}>Stolen</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Processing Results & Assigned Pump */}
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-4)" }}>
          {/* Security Refusal Banner */}
          {securityBlock && (
            <div className="banner error" style={{ flexDirection: "column", alignItems: "flex-start", gap: 8, padding: "var(--space-4)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Icon name="report" size={24} style={{ color: "var(--color-error)" }} />
                <h3 className="text-title" style={{ color: "var(--color-error)" }}>
                  Gate Entry Refused: {securityBlock.type === "BLACKLISTED" ? "Blacklisted Vehicle Alert" : "Unlicensed Vehicle"}
                </h3>
              </div>
              <p className="text-body" style={{ color: "var(--color-on-surface)" }}>
                Vehicle <strong className="mono">{securityBlock.plate}</strong> ({securityBlock.model}) cannot be assigned a pump.
              </p>
              <div
                style={{
                  background: "rgba(239, 68, 68, 0.15)",
                  padding: "8px 12px",
                  borderRadius: "var(--radius-sm)",
                  fontSize: "12px",
                  width: "100%",
                }}
              >
                <strong>VAHAN Regulatory Reason:</strong> {securityBlock.reason}
              </div>
              <p className="text-label" style={{ color: "var(--color-on-surface-muted)" }}>
                Station barrier gate remains closed. Operator security dispatch notified.
              </p>
            </div>
          )}

          {/* System Error Message */}
          {error && (
            <div className="banner error" style={{ flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Icon name="error" size={20} />
                <strong>Entry Request Issue:</strong> {error}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={handleResetAllPumps}
                  className="btn filled small"
                  style={{ background: "var(--color-error)" }}
                >
                  <Icon name="refresh" size={14} />
                  <span>Reset Forecourt Pumps to IDLE</span>
                </button>
              </div>
            </div>
          )}

          {/* Detecting Skeleton */}
          {detecting && (
            <div className="surface-card elevated" style={{ textAlign: "center", padding: "var(--space-7)" }}>
              <Icon name="loader" size={40} className="spin" style={{ color: "var(--color-primary)", marginBottom: 16 }} />
              <h3 className="text-title-lg">Analyzing Gate Camera Feed...</h3>
              <p className="text-body" style={{ marginTop: 8 }}>
                Running optical character recognition, querying national VAHAN registry via gRPC, and allocating optimal pump.
              </p>
            </div>
          )}

          {/* Successful Entry Timeline */}
          {result && (
            <div className="surface-card elevated">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-4)" }}>
                <h3 className="text-title-lg" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Icon name="check_circle" size={22} style={{ color: "var(--color-success)" }} />
                  Gate Entry Authorized
                </h3>
                <span className="chip success">
                  <span className="dot" /> Barrier Open
                </span>
              </div>

              <div className="timeline">
                {/* Step 1: Plate Detection */}
                <div className="timeline-step">
                  <div className="timeline-marker">
                    <Icon name="photo_camera" size={16} />
                  </div>
                  <div className="timeline-body">
                    <p className="text-title">ANPR Plate Identified</p>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <span
                        className="mono"
                        style={{
                          fontSize: "18px",
                          fontWeight: 700,
                          letterSpacing: "1px",
                          color: "var(--color-primary)",
                          background: "var(--color-surface-container)",
                          padding: "4px 10px",
                          borderRadius: "var(--radius-sm)",
                          border: "1px solid var(--color-outline)",
                        }}
                      >
                        {result.detection.plate_number}
                      </span>
                      <span className="chip neutral" style={{ fontSize: "11px" }}>
                        {(result.detection.confidence * 100).toFixed(0)}% Confidence
                      </span>
                      <span className="chip neutral mono" style={{ fontSize: "11px" }}>
                        {result.detection.processing_ms}ms
                      </span>
                    </div>
                  </div>
                </div>

                {/* Step 2: Vehicle Matched */}
                <div className="timeline-step">
                  <div className="timeline-marker">
                    <Icon name="directions_car" size={16} />
                  </div>
                  <div className="timeline-body">
                    <p className="text-title">Registry Verification (VAHAN National Database)</p>
                    <p className="text-body" style={{ color: "var(--color-on-surface)", marginTop: 2 }}>
                      <strong>{result.vehicle.model_name}</strong> · Registered to {result.vehicle.owner_name}
                    </p>
                    <div style={{ display: "flex", gap: "var(--space-2)", marginTop: 6, flexWrap: "wrap" }}>
                      <span className="chip primary" style={{ fontSize: "11px" }}>
                        Fuel: {result.vehicle.fuel_type}
                      </span>
                      <span className="chip neutral" style={{ fontSize: "11px" }}>
                        Tank Capacity: {result.vehicle.tank_capacity_l} Litres
                      </span>
                      <span className="chip success" style={{ fontSize: "11px" }}>
                        <span className="dot" /> Licensed &amp; Verified
                      </span>
                    </div>
                  </div>
                </div>

                {/* Step 3: Assigned Pump */}
                <div className="timeline-step">
                  <div className="timeline-marker" style={{ background: "var(--color-primary)", color: "#000" }}>
                    <Icon name="local_gas_station" size={16} />
                  </div>
                  <div className="timeline-body">
                    <p className="text-title">Forecourt Pump Allocated</p>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        marginTop: 6,
                        background: "var(--color-surface-container-high)",
                        padding: "12px 16px",
                        borderRadius: "var(--radius-md)",
                        border: "1px solid var(--color-primary)",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "26px",
                          fontWeight: 800,
                          color: "var(--color-primary)",
                          paddingRight: 12,
                          borderRight: "1px solid var(--color-outline)",
                        }}
                      >
                        #{result.assignment.pump_number}
                      </div>
                      <div style={{ flex: 1 }}>
                        <p className="text-title" style={{ fontSize: "15px" }}>
                          Pump #{result.assignment.pump_number} ({result.assignment.fuel_type})
                        </p>
                        <p className="text-label" style={{ color: "var(--color-on-surface-variant)" }}>
                          Estimated Queue Wait: ~{result.assignment.estimated_wait_seconds}s
                        </p>
                      </div>
                    </div>

                    {/* Order ID Box */}
                    <div
                      style={{
                        marginTop: 12,
                        background: "var(--color-surface-container)",
                        borderRadius: "var(--radius-sm)",
                        padding: "10px 14px",
                        border: "1px solid var(--color-outline-variant)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="text-label">SESSION FUEL ORDER ID</span>
                        <button
                          type="button"
                          onClick={handleCopyOrderId}
                          className="btn text small"
                          style={{ padding: "0 6px", height: "24px", fontSize: "11px" }}
                        >
                          <Icon name={copied ? "check" : "copy"} size={13} />
                          <span>{copied ? "Copied!" : "Copy"}</span>
                        </button>
                      </div>
                      <p className="mono" style={{ fontSize: "13px", color: "var(--color-on-surface)", marginTop: 4, wordBreak: "break-all" }}>
                        {result.assignment.order_id}
                      </p>
                    </div>

                    {/* Direct Navigate to Pump Button */}
                    <button
                      onClick={handleProceedToPump}
                      className="btn filled"
                      style={{ width: "100%", marginTop: "var(--space-4)", height: "46px", fontSize: "15px" }}
                    >
                      <span>Proceed to Pump #{result.assignment.pump_number} Terminal</span>
                      <Icon name="arrow_right" size={18} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Audio Prompt Announcement Simulation */}
              <div className="banner info" style={{ marginTop: "var(--space-3)" }}>
                <Icon name="volume_up" size={18} />
                <span>
                  Automated audio broadcast: "Welcome, {result.vehicle.owner_name}. Please proceed directly to Pump #{result.assignment.pump_number}."
                </span>
              </div>
            </div>
          )}

          {/* Idle Placeholder */}
          {!result && !detecting && !error && !securityBlock && (
            <div className="surface-card elevated empty-state" style={{ padding: "var(--space-7) var(--space-4)" }}>
              <Icon name="camera" size={48} style={{ opacity: 0.4 }} />
              <p className="text-title" style={{ marginTop: 12 }}>
                Waiting for Approaching Vehicle
              </p>
              <p className="text-body" style={{ maxWidth: 360, marginTop: 4 }}>
                Upload an image or click any of the verified presets on the left to simulate a vehicle arrival.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
