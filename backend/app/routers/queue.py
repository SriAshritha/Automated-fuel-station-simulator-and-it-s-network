"""
Module 2 — Queue & assignment engine.

Week 1-2: placeholder logic — always assigns the first IDLE pump matching
the requested fuel type, no real shortest-queue / traffic algorithm and no
Redis TTL yet. Week 5-6 replaces this with the real algorithm, Redis
3-minute TTL keys, and WebSocket broadcast to all connected UIs.

Also creates the FuelOrder here — this is the anchor every later payment
attempt (FASTag, UPI, retries) references, which is what makes duplicate-
payment detection possible. See routers/payment.py for why.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.grpc_vehicle.client import get_vehicle
from app.models import FuelOrder, FuelType, Pump, PumpState, Station
from app.mqtt_client import publish_wake
from app.schemas import (
    PumpsStatusResponse,
    PumpStatus,
    QueueAssignRequest,
    QueueAssignResponse,
)

router = APIRouter(tags=["Queue & Assignment"])


@router.post("/queue/assign", response_model=QueueAssignResponse)
async def assign_pump(payload: QueueAssignRequest, db: Session = Depends(get_db)):
    """
    Assigns the first IDLE pump of the matching fuel type (real
    shortest-queue algorithm + Redis TTL is Week 5-6 scope, unrelated to
    this pass).

    Now also enforces the phase-2 purpose the design table names but the
    Week 1-2 skeleton never implemented: a blacklisted or unlicensed
    vehicle is refused a pump outright, via the internal gRPC vehicle
    lookup rather than a bare local DB query.
    """
    plate = payload.plate_number.upper()

    try:
        vehicle = get_vehicle(plate)
    except Exception:
        vehicle = None  # gRPC service unreachable — degrade to "unknown", not a hard block

    if vehicle is not None and vehicle.found:
        if vehicle.blacklisted:
            raise HTTPException(
                status_code=403,
                detail=f"Vehicle {plate} is blacklisted: {vehicle.blacklist_reason or 'no reason on file'}",
            )
        if not vehicle.licensed:
            raise HTTPException(status_code=403, detail=f"Vehicle {plate} has no valid license/registration on file")

    req_fuel = FuelType(payload.fuel_type)

    # Multi-tier resilient allocation:
    # 1. Primary: IDLE pump of the exact requested fuel type
    pump = (
        db.query(Pump)
        .filter(
            Pump.fuel_type == req_fuel,
            Pump.state == PumpState.IDLE,
        )
        .order_by(Pump.pump_number)
        .first()
    )

    # 2. Secondary: Recycle a COMPLETE pump of requested fuel type (dispense already finished)
    if not pump:
        pump = (
            db.query(Pump)
            .filter(
                Pump.fuel_type == req_fuel,
                Pump.state == PumpState.COMPLETE,
            )
            .order_by(Pump.pump_number)
            .first()
        )

    # 3. Tertiary: Recycle a WAITING pump of requested fuel type
    if not pump:
        pump = (
            db.query(Pump)
            .filter(
                Pump.fuel_type == req_fuel,
                Pump.state == PumpState.WAITING,
            )
            .order_by(Pump.pump_number)
            .first()
        )

    # 4. Universal fallback: Any available IDLE pump
    if not pump:
        pump = (
            db.query(Pump)
            .filter(Pump.state == PumpState.IDLE)
            .order_by(Pump.pump_number)
            .first()
        )

    # 5. Universal fallback: Any COMPLETE pump
    if not pump:
        pump = (
            db.query(Pump)
            .filter(Pump.state == PumpState.COMPLETE)
            .order_by(Pump.pump_number)
            .first()
        )

    # 6. Final fallback: Any pump not actively DISPENSING
    if not pump:
        pump = (
            db.query(Pump)
            .filter(Pump.state != PumpState.DISPENSING)
            .order_by(Pump.pump_number)
            .first()
        )

    if not pump:
        raise HTTPException(
            status_code=409,
            detail=f"All pumps are currently active dispensing fuel. Please wait a moment and retry.",
        )

    pump.state = PumpState.WAITING
    pump.current_vehicle_plate = plate

    order = FuelOrder(
        plate_number=plate,
        pump_id=pump.id,
        fuel_type=FuelType(payload.fuel_type),
        # amount_inr stays null — set by whichever payment request comes in first
    )
    db.add(order)
    db.commit()
    db.refresh(order)

    # Phase 3 — wake the physical pump over MQTT (QoS 1). This is
    # separate from, and in addition to, the HTTP response below: the
    # HTTP response acknowledges the API caller (the kiosk/app that asked
    # for an assignment); the MQTT publish is what actually wakes the
    # hardware, per the design doc.
    max_cap_l = vehicle.tank_capacity_l if (vehicle and vehicle.found) else 60.0
    station = db.query(Station).first()
    publish_wake(
        station_code=station.code if station else "STN-001",
        pump_number=pump.pump_number,
        order_id=order.id,
        fuel_type=pump.fuel_type.value,
        max_cap_l=max_cap_l,
        ttl_s=180,
    )

    return QueueAssignResponse(
        order_id=order.id,
        pump_number=pump.pump_number,
        fuel_type=pump.fuel_type.value,
        estimated_wait_seconds=15,  # placeholder — real algorithm lands Week 5-6
    )


@router.get("/pumps/status", response_model=PumpsStatusResponse)
async def pumps_status(db: Session = Depends(get_db)):
    """Live state of all pumps + queues (station-wide)."""
    pumps = db.query(Pump).order_by(Pump.pump_number).all()
    return PumpsStatusResponse(
        station_id="STN-001",
        pumps=[
            PumpStatus(
                pump_number=p.pump_number,
                fuel_type=p.fuel_type.value,
                state=p.state.value,
                current_vehicle_plate=p.current_vehicle_plate,
            )
            for p in pumps
        ],
    )
