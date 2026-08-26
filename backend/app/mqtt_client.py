"""
MQTT wrapper for the two hardware-facing phases (pump wake, dispense +
telemetry). Connects over `mqtts://` (TLS) in any environment where
`settings.mqtt_tls` is set — see docker-compose.yml for the broker-side
cert config; plaintext `mqtt://` is only used for local dev against the
bundled Mosquitto container.

Topic layout (station code, not internal UUID, so topics stay stable
across a DB restore): `stn/{station_code}/pump/{pump_number}/...`

QoS choices are deliberate, not defaults:
  - cmd/wake, cmd/dispense, telemetry/complete -> QoS 1 (must arrive)
  - telemetry/flow                              -> QoS 0 (loss-tolerant,
    each 500ms tick supersedes the last one; see design doc section 8)

If no broker is reachable (e.g. running the API standalone without
docker-compose), publishes are logged and swallowed rather than raising —
the rest of the system still needs to function during local dev without
a broker.
"""
import json
import logging
import threading
import time
import uuid
from typing import Optional

import paho.mqtt.client as mqtt

from app.config import settings

logger = logging.getLogger("mqtt")

QOS_AT_MOST_ONCE = 0
QOS_AT_LEAST_ONCE = 1


class MQTTPublisher:
    def __init__(self):
        self._client: Optional[mqtt.Client] = None
        self._connected = False
        self._lock = threading.Lock()
        self._connect()

    def _connect(self) -> None:
        try:
            # Unique per PROCESS, not just per station — this API tier is
            # meant to run as multiple horizontally-scaled replicas (see
            # design doc section 4's scalability note), and MQTT brokers
            # enforce a single live connection per client_id: two
            # processes sharing one ID cause the broker to boot one of
            # them the instant the second connects. A random suffix is
            # what makes this safe to run N-wide.
            client_id = f"sfn-api-{settings.station_id}-{uuid.uuid4().hex[:8]}"
            client = mqtt.Client(
                client_id=client_id,
                protocol=mqtt.MQTTv5,
            )
            if settings.mqtt_tls:
                client.tls_set()  # uses system CA store; broker cert must chain to it
            client.on_connect = self._on_connect
            client.on_disconnect = self._on_disconnect
            client.connect_async(settings.mqtt_broker_host, settings.mqtt_broker_port, keepalive=30)
            client.loop_start()
            self._client = client
        except Exception:
            logger.warning("MQTT broker unreachable at startup — publishes will be logged only", exc_info=True)
            self._client = None

    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        self._connected = reason_code == 0 or str(reason_code) == "Success"
        logger.info("MQTT connected: %s", reason_code)

    def _on_disconnect(self, client, userdata, reason_code, properties=None, *args):
        self._connected = False
        logger.warning("MQTT disconnected: %s", reason_code)

    def publish(self, topic: str, payload: dict, qos: int, retain: bool = False) -> bool:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        if not self._client or not self._connected:
            logger.info("[MQTT SIMULATED — no broker] %s (qos=%s) %s", topic, qos, body.decode())
            return False
        result = self._client.publish(topic, body, qos=qos, retain=retain)
        result.wait_for_publish(timeout=2.0)
        logger.info("MQTT publish -> %s (qos=%s, %d bytes)", topic, qos, len(body))
        return result.is_published()


_publisher: Optional[MQTTPublisher] = None


def get_publisher() -> MQTTPublisher:
    global _publisher
    if _publisher is None:
        _publisher = MQTTPublisher()
    return _publisher


def _pump_topic_root(station_code: str, pump_number: int) -> str:
    return f"stn/{station_code}/pump/{pump_number}"


def publish_wake(station_code: str, pump_number: int, order_id: str, fuel_type: str, max_cap_l: float, ttl_s: int = 180) -> None:
    topic = f"{_pump_topic_root(station_code, pump_number)}/cmd/wake"
    payload = {
        "action": "WAKE",
        "order_id": order_id,
        "fuel_type": fuel_type,
        "max_cap_l": max_cap_l,
        "ttl_s": ttl_s,
    }
    get_publisher().publish(topic, payload, qos=QOS_AT_LEAST_ONCE)


def publish_dispense(station_code: str, pump_number: int, order_id: str, volume_target_l: float, max_flow_lps: float = 0.5) -> None:
    topic = f"{_pump_topic_root(station_code, pump_number)}/cmd/dispense"
    payload = {
        "action": "DISPENSE",
        "order_id": order_id,
        "volume_target_l": round(volume_target_l, 3),
        "max_flow_lps": max_flow_lps,
    }
    get_publisher().publish(topic, payload, qos=QOS_AT_LEAST_ONCE)


def publish_flow_tick(station_code: str, pump_number: int, litres_dispensed: float, flow_rate_lps: float) -> None:
    topic = f"{_pump_topic_root(station_code, pump_number)}/telemetry/flow"
    payload = {
        "litres_dispensed": round(litres_dispensed, 3),
        "flow_rate_lps": round(flow_rate_lps, 3),
    }
    # QoS 0, deliberately — see module docstring.
    get_publisher().publish(topic, payload, qos=QOS_AT_MOST_ONCE)


def publish_dispense_complete(station_code: str, pump_number: int, order_id: str, litres_final: float, duration_ms: int) -> None:
    topic = f"{_pump_topic_root(station_code, pump_number)}/telemetry/complete"
    payload = {
        "order_id": order_id,
        "litres_final": round(litres_final, 3),
        "duration_ms": duration_ms,
    }
    get_publisher().publish(topic, payload, qos=QOS_AT_LEAST_ONCE)


def publish_status(station_code: str, pump_number: int, state: str, reason: str = "") -> None:
    topic = f"{_pump_topic_root(station_code, pump_number)}/status"
    payload = {"state": state}
    if reason:
        payload["reason"] = reason
    get_publisher().publish(topic, payload, qos=QOS_AT_LEAST_ONCE)
