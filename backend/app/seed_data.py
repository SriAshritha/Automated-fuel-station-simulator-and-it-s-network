"""
Seeds the database with demo data across every table, so all six phases
(ANPR/vehicles, queue, payment, pump, receipt, monitoring) have something
realistic to develop and test against — not just vehicles + an empty
station like the Week 1-2 skeleton.

Schema creation/upgrades are now Alembic's job (see migrations/), NOT
this module's — docker-compose.yml's api command runs
`alembic upgrade head` before this. This module ONLY inserts rows, and
only into tables that are currently empty, so it's safe to run every
container start without duplicating data or wiping anything.
"""
import json
import os
import uuid
from datetime import datetime, timedelta, timezone

from app.config import settings
from app.database import SessionLocal
from app.models import (
    Alert,
    AlertSeverity,
    FuelOrder,
    FuelPrice,
    FuelType,
    OrderStatus,
    Operator,
    OperatorRole,
    Pump,
    PumpState,
    QueueEntry,
    QueueStatus,
    Receipt,
    Station,
    StationTelemetryEvent,
    Transaction,
    TransactionState,
    Vehicle,
    VehicleType,
)

MOCK_DATA_PATH = os.path.join(os.path.dirname(__file__), "..", "mock_data", "vehicles.json")


def seed_vehicles(db) -> None:
    with open(MOCK_DATA_PATH) as f:
        vehicles = json.load(f)

    for v in vehicles:
        existing = db.query(Vehicle).filter(Vehicle.plate_number == v["plate_number"]).first()
        if existing:
            existing.owner_name = v["owner_name"]
            existing.vehicle_type = VehicleType(v["vehicle_type"])
            existing.fuel_type = FuelType(v["fuel_type"])
            existing.model_name = v["model_name"]
            existing.tank_capacity_l = v["tank_capacity_l"]
            existing.licensed = v.get("licensed", True)
            existing.blacklisted = v.get("blacklisted", False)
            existing.blacklist_reason = v.get("blacklist_reason")
        else:
            db.add(
                Vehicle(
                    plate_number=v["plate_number"],
                    owner_name=v["owner_name"],
                    vehicle_type=VehicleType(v["vehicle_type"]),
                    fuel_type=FuelType(v["fuel_type"]),
                    model_name=v["model_name"],
                    tank_capacity_l=v["tank_capacity_l"],
                    licensed=v.get("licensed", True),
                    blacklisted=v.get("blacklisted", False),
                    blacklist_reason=v.get("blacklist_reason"),
                )
            )
    db.commit()


def seed_station(db) -> None:
    if db.query(Station).count() > 0:
        return

    station = Station(
        code=settings.station_id,
        name=settings.station_name,
        latitude=16.5062,   # Vijayawada, AP — placeholder coordinates
        longitude=80.6480,
    )
    db.add(station)
    db.flush()  # get station.id before committing

    # Fuel-type split across pumps: roughly 60% petrol, 30% diesel, 10% power petrol
    fuel_cycle = (
        [FuelType.PETROL] * 6
        + [FuelType.DIESEL] * 3
        + [FuelType.POWER_PETROL] * 1
    )
    for i in range(settings.num_pumps):
        pump_number = i + 1
        db.add(
            Pump(
                station_id=station.id,
                pump_number=pump_number,
                fuel_type=fuel_cycle[i % len(fuel_cycle)],
                state=PumpState.IDLE,
                # Matches the MQTT topic root stn/{station.code}/pump/{pump_number}/...
                mqtt_client_id=f"pump-ctrl-{settings.station_id}-{pump_number:02d}",
            )
        )
    db.commit()


def seed_fuel_prices(db) -> None:
    """One current-price row per fuel type, matching config.py's
    settings.fuel_prices — see FuelPrice's docstring for why this is now
    a table instead of only a hardcoded settings value."""
    if db.query(FuelPrice).count() > 0:
        return

    station = db.query(Station).filter(Station.code == settings.station_id).first()
    if not station:
        return

    for fuel_type, price in settings.fuel_prices.items():
        db.add(FuelPrice(station_id=station.id, fuel_type=FuelType(fuel_type), price_inr_per_l=price))
    db.commit()


def seed_operators(db) -> None:
    """Demo logins for the monitoring dashboard (Week 9-10 scope) —
    plain-text-looking hash here is a seed placeholder, NOT how real
    passwords should ever be stored; swap for a real hash (e.g. bcrypt)
    before any actual login endpoint is built."""
    if db.query(Operator).count() > 0:
        return

    station = db.query(Station).filter(Station.code == settings.station_id).first()
    db.add_all(
        [
            Operator(
                username="admin",
                password_hash="seed-placeholder-not-a-real-hash",
                role=OperatorRole.ADMIN,
                station_id=None,  # org-wide
            ),
            Operator(
                username="station_manager",
                password_hash="seed-placeholder-not-a-real-hash",
                role=OperatorRole.STATION_MANAGER,
                station_id=station.id if station else None,
            ),
        ]
    )
    db.commit()


def seed_orders_transactions_receipts(db) -> None:
    """
    A handful of FuelOrders in different terminal states, each with a
    matching Transaction (including one FAILED and one REFUNDED, so
    those code paths have real rows to exercise), and one Receipt for
    the completed order — so payment.py, receipt.py, and the future
    monitoring dashboard all have non-empty data to work against
    immediately instead of everything being created fresh per manual
    test run.
    """
    if db.query(FuelOrder).count() > 0:
        return

    station = db.query(Station).filter(Station.code == settings.station_id).first()
    pumps = db.query(Pump).filter(Pump.station_id == station.id).all() if station else []
    if not pumps:
        return

    now = datetime.now(timezone.utc)

    # 1. A completed order: paid, dispensed, receipted.
    completed_order = FuelOrder(
        plate_number="AP12AB1234",
        pump_id=pumps[0].id,
        fuel_type=pumps[0].fuel_type,
        amount_inr=1000.0,
        status=OrderStatus.COMPLETED,
        created_at=now - timedelta(hours=2),
    )
    db.add(completed_order)
    db.flush()

    completed_txn = Transaction(
        order_id=completed_order.id,
        plate_number=completed_order.plate_number,
        pump_id=pumps[0].id,
        fuel_type=completed_order.fuel_type,
        amount_inr=1000.0,
        litres=9.39,
        payment_method="UPI",
        state=TransactionState.COMPLETED,
        is_active_payment=True,
        created_at=now - timedelta(hours=2),
    )
    db.add(completed_txn)
    db.flush()

    db.add(
        Receipt(
            transaction_id=completed_txn.id,
            pdf_object_key=f"receipts/{completed_txn.id}.pdf",
            generated_at=now - timedelta(hours=2) + timedelta(minutes=5),
        )
    )

    db.add(
        StationTelemetryEvent(
            pump_id=pumps[0].id,
            order_id=completed_order.id,
            event_type="DISPENSE_COMPLETE",
            litres_dispensed=9.39,
            flow_rate_lps=0.5,
            ts=now - timedelta(hours=2) + timedelta(minutes=4),
        )
    )

    # 2. An order where UPI failed, then FASTag succeeded — exercises the
    # "two payment attempts, one order" path the UniqueConstraint guards.
    retried_order = FuelOrder(
        plate_number="AP09CD5678",
        pump_id=pumps[1].id if len(pumps) > 1 else pumps[0].id,
        fuel_type=pumps[1].fuel_type if len(pumps) > 1 else pumps[0].fuel_type,
        amount_inr=500.0,
        status=OrderStatus.PAID,
        created_at=now - timedelta(minutes=30),
    )
    db.add(retried_order)
    db.flush()

    db.add(
        Transaction(
            order_id=retried_order.id,
            plate_number=retried_order.plate_number,
            pump_id=retried_order.pump_id,
            fuel_type=retried_order.fuel_type,
            amount_inr=500.0,
            payment_method="UPI",
            state=TransactionState.FAILED,
            is_active_payment=None,  # failed attempts never hold the "active" slot
            created_at=now - timedelta(minutes=30),
        )
    )
    db.add(
        Transaction(
            order_id=retried_order.id,
            plate_number=retried_order.plate_number,
            pump_id=retried_order.pump_id,
            fuel_type=retried_order.fuel_type,
            amount_inr=500.0,
            payment_method="FASTAG",
            state=TransactionState.AUTHORIZED,
            is_active_payment=True,
            created_at=now - timedelta(minutes=29),
        )
    )

    # 3. A refunded order — exercises the REFUNDED transaction state.
    refunded_order = FuelOrder(
        plate_number="TS07EF9012",
        pump_id=pumps[2].id if len(pumps) > 2 else pumps[0].id,
        fuel_type=pumps[2].fuel_type if len(pumps) > 2 else pumps[0].fuel_type,
        amount_inr=300.0,
        status=OrderStatus.CANCELLED,
        created_at=now - timedelta(hours=5),
    )
    db.add(refunded_order)
    db.flush()

    db.add(
        Transaction(
            order_id=refunded_order.id,
            plate_number=refunded_order.plate_number,
            pump_id=refunded_order.pump_id,
            fuel_type=refunded_order.fuel_type,
            amount_inr=300.0,
            payment_method="UPI",
            state=TransactionState.REFUNDED,
            is_active_payment=None,  # refunded — no longer the active payment
            created_at=now - timedelta(hours=5),
        )
    )

    # 4. A vehicle still waiting in the (future real) queue — no pump/order yet.
    if station:
        db.add(
            QueueEntry(
                station_id=station.id,
                plate_number="KA05GH3456",
                fuel_type=FuelType.PETROL,
                status=QueueStatus.WAITING,
                created_at=now - timedelta(minutes=2),
            )
        )

    db.commit()


def seed_alerts(db) -> None:
    """A couple of demo alerts so the monitoring dashboard has non-empty
    data — replaces relying solely on event_log.py's in-memory list."""
    if db.query(Alert).count() > 0:
        return

    station = db.query(Station).filter(Station.code == settings.station_id).first()
    pumps = db.query(Pump).filter(Pump.station_id == station.id).all() if station else []

    db.add(
        Alert(
            station_id=station.id if station else None,
            event_type="SYSTEM",
            severity=AlertSeverity.INFO,
            message="Monitoring centre online — seed data loaded.",
            resolved=True,
            resolved_at=datetime.now(timezone.utc),
        )
    )
    if pumps:
        db.add(
            Alert(
                station_id=station.id,
                pump_id=pumps[-1].id,
                event_type="LOW_STOCK",
                severity=AlertSeverity.WARNING,
                message=f"Pump {pumps[-1].pump_number} — low fuel stock (demo alert).",
                resolved=False,
            )
        )
    db.commit()


def reset_stuck_pumps(db) -> None:
    """
    Recovers forecourt pumps that were left in WAITING or COMPLETE state
    from previous testing sessions so pumps are immediately available.
    """
    pumps = db.query(Pump).all()
    for p in pumps:
        if p.state in (PumpState.COMPLETE, PumpState.WAITING):
            p.state = PumpState.IDLE
            p.current_vehicle_plate = None
    db.commit()


def run_seed() -> None:
    """
    Schema creation/upgrades happen via `alembic upgrade head` (see
    docker-compose.yml) — this function only inserts rows, and only into
    empty tables, so it's idempotent across repeated container restarts.
    """
    db = SessionLocal()
    try:
        seed_vehicles(db)
        seed_station(db)
        seed_fuel_prices(db)
        seed_operators(db)
        seed_orders_transactions_receipts(db)
        seed_alerts(db)
        reset_stuck_pumps(db)
    finally:
        db.close()


if __name__ == "__main__":
    run_seed()
    print("Seed complete.")