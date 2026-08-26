"""
Seeds SQLite with:
  - 20 mock vehicles (stand-in for VAHAN govt lookup data)
  - 1 demo station with N pumps (fuel type split roughly matching a real forecourt)

Runs automatically on API startup if the tables are empty, so a fresh
`docker compose up` always has a working demo dataset.
"""
import json
import os

from sqlalchemy import inspect

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.models import FuelType, Pump, PumpState, Station, Vehicle, VehicleType

MOCK_DATA_PATH = os.path.join(os.path.dirname(__file__), "..", "mock_data", "vehicles.json")


def seed_vehicles(db) -> None:
    if db.query(Vehicle).count() > 0:
        return

    with open(MOCK_DATA_PATH) as f:
        vehicles = json.load(f)

    for v in vehicles:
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


def _is_schema_stale() -> bool:
    inspector = inspect(engine)
    existing_tables = inspector.get_table_names()

    for table_name, table in Base.metadata.tables.items():
        if table_name not in existing_tables:
            continue

        existing_cols = {col["name"] for col in inspector.get_columns(table_name)}
        expected_cols = {col.name for col in table.columns}
        if not expected_cols.issubset(existing_cols):
            return True

    return False


def run_seed() -> None:
    if _is_schema_stale():
        print("Detected stale database schema, recreating SQLite tables...")
        Base.metadata.drop_all(bind=engine)

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_vehicles(db)
        seed_station(db)
    finally:
        db.close()


if __name__ == "__main__":
    run_seed()
    print("Seed complete.")
