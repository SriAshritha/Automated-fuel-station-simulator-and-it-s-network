"""
Shared event log — Week 1-2 placeholder is an in-memory list (resets on
restart). Week 9-10 replaces this with Redis pub/sub so events also stream
to connected WebSocket clients in real time. Kept as its own module (rather
than living inside routers/monitor.py) so other routers — like payment.py,
which needs to raise an operator-visible alert when it auto-refunds a
losing payment in a race, or blocks a duplicate charge — can log to it
without a circular import.
"""
import uuid
from datetime import datetime, timezone

from app.schemas import MonitorEvent

_events: list[MonitorEvent] = []


def log_event(event_type: str, message: str) -> MonitorEvent:
    event = MonitorEvent(
        event_id=str(uuid.uuid4()),
        event_type=event_type,
        message=message,
        timestamp=datetime.now(timezone.utc),
    )
    _events.append(event)
    return event


def get_events() -> list[MonitorEvent]:
    return _events
