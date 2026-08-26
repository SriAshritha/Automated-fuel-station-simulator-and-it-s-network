const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8001";

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `Request to ${path} failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  health: () => request("/health"),
  pumpsStatus: () => request("/pumps/status"),
  lookupVehicle: (plate) => request(`/anpr/vehicles/${plate}`),
  assignQueue: (plate_number, fuel_type) =>
    request("/queue/assign", {
      method: "POST",
      body: JSON.stringify({ plate_number, fuel_type }),
    }),
  monitorEvents: () => request("/monitor/events"),
  triggerAlert: (alert_type, pump_number) =>
    request("/monitor/alert", {
      method: "POST",
      body: JSON.stringify({ alert_type, pump_number }),
    }),
};
