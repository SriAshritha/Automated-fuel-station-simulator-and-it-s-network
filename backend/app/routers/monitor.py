"""
Module 6 — Monitoring centre.

Week 1-2: in-memory placeholder event log (resets on restart), no
WebSocket streaming yet. Week 9-10 wires this to Redis pub/sub so the
React monitoring dashboard gets pump/payment events live, plus a random
alert simulator (pump fault, low stock, payment failure every 30-60s).

The event store itself lives in app.event_log so other routers (payment.py,
for duplicate/race alerts) can write to the same feed.
"""
from fastapi import APIRouter

from app.event_log import get_events, log_event
from app.schemas import MonitorAlertRequest, MonitorEvent, MonitorEventsResponse

router = APIRouter(prefix="/monitor", tags=["Monitoring"])

log_event("SYSTEM", "Monitoring centre online — placeholder event feed (Week 1-2).")


@router.get("/events", response_model=MonitorEventsResponse)
async def get_events_route():
    return MonitorEventsResponse(events=get_events())


@router.post("/alert", response_model=MonitorEvent)
async def trigger_alert(payload: MonitorAlertRequest):
    message = payload.message or {
        "PUMP_FAULT": f"Pump {payload.pump_number} — fault detected",
        "LOW_STOCK": f"Pump {payload.pump_number} — low fuel stock",
        "PAYMENT_FAILURE": "Payment failure detected",
    }.get(payload.alert_type, "Alert triggered")

    return log_event(payload.alert_type, message)
