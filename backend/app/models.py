import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class FuelType(str, enum.Enum):
    PETROL = "PETROL"
    DIESEL = "DIESEL"
    POWER_PETROL = "POWER_PETROL"


class VehicleType(str, enum.Enum):
    CAR = "CAR"
    BIKE = "BIKE"
    TRUCK = "TRUCK"


class PumpState(str, enum.Enum):
    IDLE = "IDLE"
    WAITING = "WAITING"
    AUTHORIZED = "AUTHORIZED"
    DISPENSING = "DISPENSING"
    COMPLETE = "COMPLETE"


class TransactionState(str, enum.Enum):
    PENDING = "PENDING"
    AUTHORIZED = "AUTHORIZED"
    DISPENSING = "DISPENSING"
    COMPLETED = "COMPLETED"
    REFUNDED = "REFUNDED"
    FAILED = "FAILED"


class OrderStatus(str, enum.Enum):
    """
    One FuelOrder = one fueling attempt for one vehicle at one pump.
    This is the anchor every payment attempt (FASTag, UPI, retries) must
    reference — it's what makes "same fill-up, different payment method"
    distinguishable from "same vehicle, separate visit."
    """

    AWAITING_PAYMENT = "AWAITING_PAYMENT"
    PAID = "PAID"
    DISPENSING = "DISPENSING"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class AlertSeverity(str, enum.Enum):
    INFO = "INFO"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


class OperatorRole(str, enum.Enum):
    ADMIN = "ADMIN"
    STATION_MANAGER = "STATION_MANAGER"
    VIEWER = "VIEWER"


class QueueStatus(str, enum.Enum):
    """Lifecycle of a vehicle waiting for a pump to free up (Week 5-6
    real queue engine). Distinct from OrderStatus: a QueueEntry exists
    BEFORE a pump/FuelOrder exists — it's "car has arrived, no pump free
    yet." Once a pump is assigned, the entry is marked ASSIGNED and a
    FuelOrder row is what takes over from there.
    """

    WAITING = "WAITING"
    ASSIGNED = "ASSIGNED"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


class Vehicle(Base):
    """Mimics the subset of VAHAN govt data we mock-look-up by plate.

    `licensed` / `blacklisted` back the gRPC VehicleRegistry contract's
    licensed/blacklisted fields (see grpc_vehicle/vehicle.proto) — these
    didn't exist in the Week 1-2 skeleton and are what the design doc's
    phase-2 "IP: plate -> OP: fuel type, capacity, licensed/not" contract
    actually needs to answer.
    """

    __tablename__ = "vehicles"

    id = Column(String, primary_key=True, default=_uuid)
    plate_number = Column(String, unique=True, index=True, nullable=False)
    owner_name = Column(String, nullable=False)
    vehicle_type = Column(Enum(VehicleType), nullable=False)
    fuel_type = Column(Enum(FuelType), nullable=False)
    model_name = Column(String, nullable=False)
    tank_capacity_l = Column(Float, nullable=False)
    licensed = Column(Boolean, nullable=False, default=True)
    blacklisted = Column(Boolean, nullable=False, default=False)
    blacklist_reason = Column(String, nullable=True)
    blacklist_until = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=_now, onupdate=_now)
    created_at = Column(DateTime, default=_now)


class Station(Base):
    __tablename__ = "stations"
    __table_args__ = (
        # Stock can never go negative — matters once /pump/{id}/start
        # actually decrements it on dispense instead of just simulating
        # flow. SQLite enforces CHECK from 3.37+; Postgres always has.
        CheckConstraint("petrol_stock_l >= 0", name="ck_petrol_stock_non_negative"),
        CheckConstraint("diesel_stock_l >= 0", name="ck_diesel_stock_non_negative"),
        CheckConstraint("power_petrol_stock_l >= 0", name="ck_power_petrol_stock_non_negative"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    code = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    petrol_stock_l = Column(Float, default=5000.0)
    diesel_stock_l = Column(Float, default=5000.0)
    power_petrol_stock_l = Column(Float, default=2000.0)
    created_at = Column(DateTime, default=_now)

    pumps = relationship("Pump", back_populates="station")
    fuel_prices = relationship("FuelPrice", back_populates="station")
    alerts = relationship("Alert", back_populates="station")


class Pump(Base):
    __tablename__ = "pumps"
    __table_args__ = (
        # A station can't have two pumps sharing a number — nothing
        # stopped this before, and pump_number is what MQTT topics and
        # the kiosk UI both key off.
        UniqueConstraint("station_id", "pump_number", name="uq_pump_number_per_station"),
        Index("ix_pumps_station_id", "station_id"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    station_id = Column(String, ForeignKey("stations.id"), nullable=False)
    pump_number = Column(Integer, nullable=False)
    fuel_type = Column(Enum(FuelType), nullable=False)
    state = Column(Enum(PumpState), default=PumpState.IDLE)
    current_vehicle_plate = Column(String, nullable=True)
    # MQTT client identity this pump's controller connects to the broker
    # as. Used to build its command/status/telemetry topic namespace:
    # stn/{station.code}/pump/{pump_number}/...
    mqtt_client_id = Column(String, nullable=True)
    last_heartbeat_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=_now, onupdate=_now)

    station = relationship("Station", back_populates="pumps")


class FuelOrder(Base):
    """
    A single fueling attempt: created the moment a pump is assigned, and the
    unit every payment attempt must be tied to. amount_inr is filled in by
    whichever payment request reaches us first (the driver picks the amount
    on the pump screen, not at entry), then locked for the life of the order.
    """

    __tablename__ = "fuel_orders"
    __table_args__ = (Index("ix_fuel_orders_pump_id", "pump_id"),)

    id = Column(String, primary_key=True, default=_uuid)
    plate_number = Column(String, nullable=False, index=True)
    pump_id = Column(String, ForeignKey("pumps.id"), nullable=True)
    fuel_type = Column(Enum(FuelType), nullable=False)
    amount_inr = Column(Float, nullable=True)
    status = Column(Enum(OrderStatus), default=OrderStatus.AWAITING_PAYMENT)
    created_at = Column(DateTime, default=_now)
    updated_at = Column(DateTime, default=_now, onupdate=_now)

    transactions = relationship("Transaction", back_populates="order")


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        # The core duplicate-payment guard. SQL treats NULL != NULL for
        # uniqueness purposes, so this only ever collides when two rows for
        # the SAME order both try to set is_active_payment=True — i.e. two
        # confirmed successful payments for one fueling attempt. Every other
        # row (FAILED, REFUNDED, superseded) has is_active_payment=NULL and
        # never collides with anything. This holds under real concurrent
        # writers in Postgres too, not just SQLite — it's a DB-level
        # guarantee, not just an application-level check.
        UniqueConstraint("order_id", "is_active_payment", name="uq_one_active_payment_per_order"),
        Index("ix_transactions_order_id", "order_id"),
        Index("ix_transactions_pump_id", "pump_id"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    idempotency_key = Column(String, unique=True, index=True, nullable=True)
    order_id = Column(String, ForeignKey("fuel_orders.id"), nullable=True)
    plate_number = Column(String, nullable=False)
    pump_id = Column(String, ForeignKey("pumps.id"), nullable=True)
    fuel_type = Column(Enum(FuelType), nullable=False)
    amount_inr = Column(Float, nullable=False)
    litres = Column(Float, nullable=True)
    payment_method = Column(String, nullable=True)  # FASTAG | UPI
    state = Column(Enum(TransactionState), default=TransactionState.PENDING)
    # True only for the one transaction that currently "counts" as this
    # order's payment. NULL for failed attempts, refunded attempts, and
    # attempts that lost a payment race. See UniqueConstraint above.
    is_active_payment = Column(Boolean, nullable=True)
    created_at = Column(DateTime, default=_now)
    updated_at = Column(DateTime, default=_now, onupdate=_now)

    order = relationship("FuelOrder", back_populates="transactions")


class Receipt(Base):
    """
    Persists what /receipt/generate used to only hand back once and forget.
    `pdf_object_key` points at where the generated PDF actually lives (local
    disk in this simulation, standing in for object storage) so GET
    /v1/receipts/{id}/pdf has something real to stream — the Week 1-2
    version returned a pdf_url that pointed at nothing.
    """

    __tablename__ = "receipts"

    id = Column(String, primary_key=True, default=_uuid)
    transaction_id = Column(String, ForeignKey("transactions.id"), nullable=False)
    pdf_object_key = Column(String, nullable=False)
    generated_at = Column(DateTime, default=_now)


class StationTelemetryEvent(Base):
    """
    Append-only log for the phase-6 500ms MQTT flow-telemetry stream.
    Deliberately append-only rather than one hot row-per-pump that gets
    updated in place: at fleet scale, high-frequency in-place updates to a
    single row per pump create write contention, whereas appending scales
    with write throughput and gives a full audit trail for free.
    """

    __tablename__ = "station_telemetry_events"
    __table_args__ = (
        Index("ix_telemetry_pump_id", "pump_id"),
        Index("ix_telemetry_order_id", "order_id"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    pump_id = Column(String, ForeignKey("pumps.id"), nullable=False)
    order_id = Column(String, ForeignKey("fuel_orders.id"), nullable=True)
    event_type = Column(String, nullable=False)  # FLOW_TICK | DISPENSE_COMPLETE
    litres_dispensed = Column(Float, nullable=True)
    flow_rate_lps = Column(Float, nullable=True)
    ts = Column(DateTime, default=_now, index=True)


class Alert(Base):
    """
    Persisted replacement for app/event_log.py's in-memory list, which
    explicitly resets on every restart (see its docstring). Any router
    that needs to raise an operator-visible event — payment.py on a
    duplicate/race, pump.py on a fault, queue.py on low stock — writes
    here instead. `resolved` lets the monitoring dashboard distinguish
    "still needs attention" from history once Week 9-10 wires this to
    Redis pub/sub for live push.
    """

    __tablename__ = "alerts"
    __table_args__ = (
        Index("ix_alerts_station_id", "station_id"),
        Index("ix_alerts_pump_id", "pump_id"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    station_id = Column(String, ForeignKey("stations.id"), nullable=True)
    pump_id = Column(String, ForeignKey("pumps.id"), nullable=True)
    event_type = Column(String, nullable=False)  # e.g. PUMP_FAULT | LOW_STOCK | PAYMENT_FAILURE | SYSTEM
    severity = Column(Enum(AlertSeverity), default=AlertSeverity.INFO, nullable=False)
    message = Column(String, nullable=False)
    resolved = Column(Boolean, default=False, nullable=False)
    resolved_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, index=True)

    station = relationship("Station", back_populates="alerts")


class FuelPrice(Base):
    """
    Persisted replacement for config.py's hardcoded `settings.fuel_prices`
    dict. Needed as a real table for two reasons: (1) Week 11-12's station
    network means different stations can price differently, and (2) price
    history (rather than a single mutable value) is what the forecasting
    feature needs to reason about trends. `effective_from` + no update-
    in-place means "current price" = latest row per (station, fuel_type),
    same append-only pattern as station_telemetry_events.
    """

    __tablename__ = "fuel_prices"
    __table_args__ = (
        Index("ix_fuel_prices_station_fuel", "station_id", "fuel_type", "effective_from"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    station_id = Column(String, ForeignKey("stations.id"), nullable=False)
    fuel_type = Column(Enum(FuelType), nullable=False)
    price_inr_per_l = Column(Float, nullable=False)
    effective_from = Column(DateTime, default=_now, nullable=False)

    station = relationship("Station", back_populates="fuel_prices")


class Operator(Base):
    """
    Login identity for the monitoring dashboard / kiosk admin screens.
    Doesn't exist yet in any router (Week 9-10 scope) — added now so
    auth doesn't require an awkward later migration bolted onto a live
    alerts/monitoring table. `station_id` NULL means an org-wide admin
    (can see all stations); set means scoped to one station.
    """

    __tablename__ = "operators"

    id = Column(String, primary_key=True, default=_uuid)
    username = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    role = Column(Enum(OperatorRole), default=OperatorRole.VIEWER, nullable=False)
    station_id = Column(String, ForeignKey("stations.id"), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=_now)


class QueueEntry(Base):
    """
    A vehicle waiting for a pump, persisted rather than only living in
    the current in-memory "assign first idle pump" logic (queue.py).
    Needed once Week 5-6 implements a real shortest-queue/fuel-type-aware
    assignment algorithm — that logic needs something durable to query
    ("who's been waiting longest for DIESEL at this station") instead of
    deciding everything at the instant of the HTTP call.
    """

    __tablename__ = "queue_entries"
    __table_args__ = (
        Index("ix_queue_station_status", "station_id", "status"),
    )

    id = Column(String, primary_key=True, default=_uuid)
    station_id = Column(String, ForeignKey("stations.id"), nullable=False)
    plate_number = Column(String, nullable=False, index=True)
    fuel_type = Column(Enum(FuelType), nullable=False)
    status = Column(Enum(QueueStatus), default=QueueStatus.WAITING, nullable=False)
    assigned_pump_id = Column(String, ForeignKey("pumps.id"), nullable=True)
    assigned_order_id = Column(String, ForeignKey("fuel_orders.id"), nullable=True)
    created_at = Column(DateTime, default=_now)
    updated_at = Column(DateTime, default=_now, onupdate=_now)