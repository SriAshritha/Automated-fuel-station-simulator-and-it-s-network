# Smart Fuel Network — Simulated Smart Fueling Station

A fully-simulated, end-to-end smart fuel station demo. Every piece of physical
hardware (cameras, pumps, FASTag readers, gate motors, CCTV, SMS gateway) is
mocked. Everything else — ANPR, the queue/assignment engine, the payment and
pump state machines, real-time WebSocket updates, and PDF receipt generation —
is real, working code.

## Stack

| Layer          | Tech                                      |
|----------------|--------------------------------------------|
| Backend        | Python 3.11, FastAPI, WebSockets            |
| Database       | SQLite (dev) via SQLAlchemy — swap to Postgres for prod |
| Cache/Pub-Sub  | Redis                                       |
| Task queue     | Celery + Redis broker                       |
| Frontend       | React + Vite                                |
| Realtime       | Native browser WebSocket                    |
| Containerised  | Docker + Docker Compose                     |

## Project status: Week 1–2 — Project Skeleton

This is the **skeleton milestone**. What's included at this stage:

- FastAPI app boots with all routers wired in (ANPR, queue, payment, pump,
  receipt, monitor) — every route exists and returns a realistic **placeholder**
  response matching the final API contract.
- SQLAlchemy models for `Vehicle`, `Station`, `Pump`, `Transaction`.
- SQLite is seeded on startup with 20 mock vehicles (mimics VAHAN govt data)
  and one 10-pump station.
- Celery worker skeleton wired to the same Redis instance (tasks are stubs
  for now — real logic lands in Week 5-8).
- React + Vite frontend with routing for all 4 demo screens
  (`/entry`, `/dashboard`, `/pump/:id`, `/monitor`), each calling the
  placeholder API and rendering the response so the whole chain is provably
  wired end-to-end.
- `docker-compose up` brings up all 4 services (`api`, `worker`, `redis`,
  `frontend`) with one command.

Nothing here does real ANPR, real payment logic, or real state transitions
yet — that's Weeks 3 onward. The goal of this milestone is just: **every
contract is defined, every service boots, every screen can talk to the API.**

## Running it

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:5173
- Backend docs (Swagger UI): http://localhost:8001/docs
- Backend health check: http://localhost:8001/health

## API contract (placeholder responses in this milestone)

| Method | Path                          | Module | Purpose                                   |
|--------|-------------------------------|--------|--------------------------------------------|
| POST   | /anpr/detect                  | 1      | Upload image, get plate + confidence       |
| POST   | /anpr/classify-vehicle        | 1      | Classify vehicle type + fuel type          |
| GET    | /vehicles/{plate}              | 1/2   | Mock VAHAN lookup                          |
| POST   | /queue/assign                 | 2      | Assign a pump to a detected vehicle        |
| GET    | /pumps/status                 | 2      | Live state of all pumps + queues           |
| POST   | /payment/fastag                | 3     | Simulate FASTag debit                      |
| POST   | /payment/upi                   | 3     | Simulate UPI payment                       |
| POST   | /payment/refund                | 3     | Reverse a transaction                      |
| POST   | /pump/{id}/authorize           | 4     | Lock pump to a vehicle, start timer        |
| POST   | /pump/{id}/start               | 4     | Begin dispensing simulation                |
| POST   | /receipt/generate              | 5     | Build PDF + JSON receipt                    |
| GET    | /monitor/events                | 6     | Live event feed for monitoring centre      |
| POST   | /monitor/alert                 | 6     | Trigger a test alert                        |

See `/docs` (Swagger) once running for live, always-accurate request/response
schemas — the table above is the human-readable summary.

## Next milestones

- **Week 3-4:** Real ANPR (YOLOv8 + EasyOCR), vehicle classifier.
- **Week 5-6:** Real queue engine, Redis pub/sub, WebSocket broadcast.
- **Week 7-8:** Real payment + pump state machines, 60s timer, auto-refund.
- **Week 9-10:** Dashboard, monitoring centre, alert simulator, PDF receipts.
- **Week 11-12:** Station network app, fuel forecasting, map, polish.
- **Week 13:** End-to-end rehearsal, deploy to Render/Railway free tier.
