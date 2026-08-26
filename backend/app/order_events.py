"""
Bridges pump-state changes to WebSocket-connected kiosk UIs.

In production this is fed by the API's MQTT subscription to
`stn/+/pump/+/status` and `.../telemetry/#` (see design doc section 6);
here it's fed directly by the routers that already know the state changed
(queue.py, pump.py), since a single-process demo doesn't need a second
network hop through the broker to get from "pump.py changed a row" to
"tell the browser." The WebSocket contract (`/v1/orders/{id}/stream`) is
what matters and is identical either way.
"""
import asyncio
from collections import defaultdict

_subscribers: dict[str, list[asyncio.Queue]] = defaultdict(list)


def subscribe(order_id: str) -> asyncio.Queue:
    queue: asyncio.Queue = asyncio.Queue(maxsize=64)
    _subscribers[order_id].append(queue)
    return queue


def unsubscribe(order_id: str, queue: asyncio.Queue) -> None:
    if queue in _subscribers.get(order_id, []):
        _subscribers[order_id].remove(queue)
    if not _subscribers.get(order_id):
        _subscribers.pop(order_id, None)


def publish(order_id: str, event: dict) -> None:
    for queue in list(_subscribers.get(order_id, [])):
        if queue.full():
            continue
        queue.put_nowait(event)
