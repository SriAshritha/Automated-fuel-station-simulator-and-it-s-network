# Implementation notes — protocol/contract pass

Implements `smart-fuel-network-system-design.md` against the codebase. All
of the following was run end-to-end against a live Mosquitto broker, a live
gRPC server, and the FastAPI app in this session — not just written and
assumed to work.

## What changed, by phase

**Phase 1 — ANPR (`app/routers/anpr.py`)**
Image-only upload enforced (400 on non-image). HTTPS enforced via an
`X-Forwarded-Proto` check (`enforce_https` dependency) — a Python process
doesn't terminate TLS itself, so this checks the proxy's signal rather than
faking termination in-process; see `docker-compose.yml`'s comment on where
the real proxy belongs. Response contract now matches the design doc exactly
(`request_id`, `confidence`, `vehicle_type_hint`, `processing_ms`,
`model_version`); `is_mock_fallback` dropped from the public shape.

**Phase 2 — Vehicle Registry (`app/grpc_vehicle/`)**
Real gRPC service: `.proto` contract, compiled stubs, a standalone server
(own process — `python -m app.grpc_vehicle.server`, or the `vehicle-grpc`
container) with a TTL cache in front of the DB, and a reusable client with a
persistent channel. `GET /anpr/vehicles/{plate}` now proxies through this
gRPC call (falls back to a direct DB read if the gRPC service is
unreachable). `Vehicle` gained `licensed`/`blacklisted`/`blacklist_reason`
columns — didn't exist before. Two demo records in `mock_data/vehicles.json`
were flagged (one unlicensed, one blacklisted) to exercise both paths.

**Phase 3 — Pump assignment (`app/routers/queue.py`)**
`/queue/assign` now calls the gRPC lookup and rejects blacklisted (403) or
unlicensed (403) vehicles before assigning a pump — this didn't exist
before. On success, publishes an MQTT `WAKE` command (QoS 1) to
`stn/{station}/pump/{n}/cmd/wake`, in addition to the HTTP response.

**Phase 4 — Amount entry (`app/routers/orders.py`, new)**
Didn't exist as its own step before — `amount_inr` was smuggled into the
first payment call with no validation. Now `POST /orders/{id}/amount`
validates the requested amount against the vehicle's real tank capacity
(via the gRPC lookup) and rejects with a 422 and the computed max amount if
it's too much. Also adds `WS /orders/{id}/stream` for live pump-state push
instead of polling.

**Phase 5 — Payment**
Unchanged logic (the existing idempotency/race-protection design was
already sound) — not part of this pass.

**Phase 6 — Dispense (`app/routers/pump.py`)**
`/pump/{n}/start` now publishes an MQTT `DISPENSE` command (QoS 1) with a
volume computed from the order's actual paid amount, replacing the old
hardcoded `target_litres=15.0`. A background task simulates the pump's
500ms flow-telemetry stream (QoS 0, matches the design doc's rationale for
why loss-tolerant QoS is fine here) and finishes with a QoS-1 `complete`
event that's what actually sets `Transaction.litres` — verified against the
DB after a live run: paid ₹1000 at ₹106.5/L → 9.39L target → 9.39L final,
end to end. Ticks are persisted to the new append-only
`station_telemetry_events` table.

Found and fixed one real bug during testing: the MQTT client's
`client_id` was a fixed string, so two processes (e.g. the API server plus
anything else connecting) would fight over the same broker session and get
disconnected. Fixed with a per-process random suffix — this generalizes to
running the API as N replicas, which a fixed client_id would have broken.

**Phase 7 — Receipt (`app/routers/receipt.py`)**
`/receipt/generate` now actually renders a PDF (ReportLab) and persists a
new `Receipt` row pointing at it. New `GET /receipt/{id}/pdf` streams it
back with `Content-Length`/`ETag`/`Accept-Ranges` — verified with a live
download (200, correct headers, valid 1-page PDF). The old `pdf_url`
pointed at a path nothing served; that gap is closed.

## What wasn't changed
Real YOLOv8/EasyOCR detection (still Week 3-4 scope, unrelated to the
protocol work), payment logic (already solid), and the queue-assignment
algorithm itself (still first-idle-pump — Week 5-6 scope for a real
shortest-queue implementation).

## Running it
`docker-compose up` brings up Redis, Mosquitto, the gRPC vehicle-registry
service, and the API together — see `docker-compose.yml` for how they're
wired (`GRPC_VEHICLE_HOST`, `MQTT_BROKER_HOST`, etc.). For local dev without
Docker: run `mosquitto`, then `python -m app.grpc_vehicle.server`, then
`uvicorn app.main:app --reload` from `backend/`, each pointed at
`localhost` via the same env vars.
