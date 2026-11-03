"""
Module 4 — Pump simulator.

authorize() validates the transaction is a confirmed, still-active payment
(not failed, not refunded, not the losing side of a payment race) before
letting fuel flow, and advances the linked FuelOrder to DISPENSING, which
is what makes payment.py's "order already fueled, reject any further
payment attempts" check meaningful.

start() is now phase 6 of the design doc for real: it publishes the
DISPENSE command over MQTT (QoS 1) with a volume computed from the
order's actual paid amount — not the old hardcoded `target_litres=15.0`
placeholder — then simulates the pump's 500ms flow-telemetry stream
(QoS 0) in the background, finishing with a QoS-1 "complete" event that's
what actually sets the transaction's final litres and closes out the
order. Telemetry ticks are also persisted to `station_telemetry_events`
(append-only — see models.py) and mirrored to the order's WebSocket
stream so the kiosk UI doesn't need to poll or subscribe to MQTT itself.
"""
import asyncio
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, get_db
from app.models import (
    FuelOrder,
    OrderStatus,
    Pump,
    PumpState,
    Station,
    StationTelemetryEvent,
    Transaction,
    TransactionState,
)
from app.mqtt_client import publish_dispense, publish_dispense_complete, publish_flow_tick, publish_status
from app.order_events import publish as publish_order_event
from app.schemas import PumpAuthorizeRequest, PumpAuthorizeResponse, PumpStartResponse

router = APIRouter(prefix="/pump", tags=["Pump Simulator"])

_TICK_INTERVAL_S = 0.5  # matches the 500ms cadence in the design doc
_SIM_FLOW_RATE_LPS = 0.5  # demo flow rate — real hardware reports its own


def _get_pump_or_404(db: Session, pump_number: int) -> Pump:
    pump = db.query(Pump).filter(Pump.pump_number == pump_number).first()
    if not pump:
        raise HTTPException(status_code=404, detail=f"No pump #{pump_number}")
    return pump


@router.post("/reset-all")
async def reset_all_pumps(db: Session = Depends(get_db)):
    """Reset all forecourt pumps back to IDLE state and clear active vehicle plates."""
    pumps = db.query(Pump).all()
    station = db.query(Station).first()
    station_code = station.code if station else "STN-001"
    for p in pumps:
        p.state = PumpState.IDLE
        p.current_vehicle_plate = None
        publish_status(station_code, p.pump_number, "IDLE")
    db.commit()
    return {"message": f"All {len(pumps)} pumps reset to IDLE", "pumps_reset": len(pumps)}


@router.post("/{pump_number}/reset")
async def reset_pump(pump_number: int, db: Session = Depends(get_db)):
    """Reset a specific pump back to IDLE state and clear active vehicle plate."""
    pump = _get_pump_or_404(db, pump_number)
    pump.state = PumpState.IDLE
    pump.current_vehicle_plate = None
    db.commit()

    station = db.query(Station).first()
    publish_status(station.code if station else "STN-001", pump.pump_number, "IDLE")
    return {"pump_number": pump.pump_number, "state": "IDLE", "message": f"Pump #{pump_number} reset to IDLE"}


@router.post("/{pump_number}/authorize", response_model=PumpAuthorizeResponse)
async def authorize_pump(
    pump_number: int, payload: PumpAuthorizeRequest, db: Session = Depends(get_db)
):
    pump = _get_pump_or_404(db, pump_number)

    txn = db.query(Transaction).filter(Transaction.id == payload.transaction_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if txn.state != TransactionState.AUTHORIZED or not txn.is_active_payment:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Transaction {txn.id} is not an active confirmed payment "
                f"(state={txn.state.value}) — cannot authorize pump on it."
            ),
        )

    pump.state = PumpState.AUTHORIZED
    pump.current_vehicle_plate = payload.plate_number.upper()

    if txn.order_id:
        order = db.query(FuelOrder).filter(FuelOrder.id == txn.order_id).first()
        if order:
            order.pump_id = pump.id

    db.commit()

    station = db.query(Station).first()
    publish_status(station.code if station else "STN-001", pump.pump_number, "AUTHORIZED")
    if txn.order_id:
        publish_order_event(txn.order_id, {"state": "AUTHORIZED", "pump_number": pump.pump_number})

    return PumpAuthorizeResponse(pump_number=pump.pump_number, state="AUTHORIZED")


def _target_litres_for(order: Optional[FuelOrder], txn: Transaction) -> float:
    """
    Derive dispensed volume from what was actually paid, replacing the old
    hardcoded 15.0L placeholder. Falls back to the transaction's own
    amount_inr if the order lookup fails for any reason.
    """
    amount_inr = order.amount_inr if (order and order.amount_inr) else txn.amount_inr
    fuel_type = order.fuel_type.value if order else txn.fuel_type.value
    price_per_l = settings.fuel_prices.get(fuel_type, settings.price_petrol_inr_per_l)
    return round(amount_inr / price_per_l, 2)


async def _simulate_dispense(
    pump_id: str,
    pump_number: int,
    station_code: str,
    order_id: Optional[str],
    txn_id: str,
    target_litres: float,
):
    """
    Background task: publishes 500ms QoS-0 flow ticks until target_litres
    is reached, then a QoS-1 completion event. Runs against its own DB
    session since it outlives the request that spawned it.
    """
    dispensed = 0.0
    started = time.monotonic()

    while dispensed < target_litres:
        await asyncio.sleep(_TICK_INTERVAL_S)
        dispensed = min(target_litres, dispensed + _SIM_FLOW_RATE_LPS * _TICK_INTERVAL_S)

        publish_flow_tick(station_code, pump_number, dispensed, _SIM_FLOW_RATE_LPS)
        if order_id:
            publish_order_event(
                order_id,
                {"state": "DISPENSING", "litres_dispensed": round(dispensed, 2), "target_litres": target_litres},
            )

        db = SessionLocal()
        try:
            db.add(
                StationTelemetryEvent(
                    pump_id=pump_id,
                    order_id=order_id,
                    event_type="FLOW_TICK",
                    litres_dispensed=dispensed,
                    flow_rate_lps=_SIM_FLOW_RATE_LPS,
                )
            )
            db.commit()
        finally:
            db.close()

    duration_ms = int((time.monotonic() - started) * 1000)
    publish_dispense_complete(station_code, pump_number, order_id or "", dispensed, duration_ms)

    db = SessionLocal()
    try:
        txn = db.query(Transaction).filter(Transaction.id == txn_id).first()
        pump = db.query(Pump).filter(Pump.id == pump_id).first()
        if txn:
            txn.litres = dispensed
        if pump:
            pump.state = PumpState.COMPLETE
        db.add(
            StationTelemetryEvent(
                pump_id=pump_id,
                order_id=order_id,
                event_type="DISPENSE_COMPLETE",
                litres_dispensed=dispensed,
                flow_rate_lps=0.0,
            )
        )
        db.commit()
    finally:
        db.close()

    if order_id:
        publish_order_event(order_id, {"state": "COMPLETE", "litres_final": dispensed})


@router.post("/{pump_number}/start", response_model=PumpStartResponse)
async def start_pump(pump_number: int, db: Session = Depends(get_db)):
    pump = _get_pump_or_404(db, pump_number)
    if pump.state != PumpState.AUTHORIZED:
        raise HTTPException(
            status_code=409,
            detail=f"Pump #{pump_number} must be AUTHORIZED before dispensing (currently {pump.state.value})",
        )

    order = (
        db.query(FuelOrder)
        .filter(FuelOrder.pump_id == pump.id, FuelOrder.status == OrderStatus.PAID)
        .order_by(FuelOrder.updated_at.desc())
        .first()
    )
    if not order:
        raise HTTPException(status_code=409, detail="No PAID order found for this pump")

    # Transaction.pump_id is never set by payment.py (a transaction is
    # anchored to an order, not a pump — see payment.py's docstring on
    # why FuelOrder is the anchor) — so the active payment for this
    # dispense has to be looked up via the order, not a pump_id column.
    txn = (
        db.query(Transaction)
        .filter(Transaction.order_id == order.id, Transaction.is_active_payment.is_(True))
        .order_by(Transaction.updated_at.desc())
        .first()
    )
    if not txn:
        raise HTTPException(status_code=409, detail="No active paid transaction found for this pump's order")

    if order:
        order.status = OrderStatus.DISPENSING

    pump.state = PumpState.DISPENSING
    db.commit()

    station = db.query(Station).first()
    station_code = station.code if station else "STN-001"
    target_litres = _target_litres_for(order, txn)

    # Phase 6 — dispense command over MQTT (QoS 1), replacing the old
    # in-process-only state flip.
    publish_dispense(station_code, pump.pump_number, order.id if order else "", target_litres)

    asyncio.create_task(
        _simulate_dispense(pump.id, pump.pump_number, station_code, order.id if order else None, txn.id, target_litres)
    )

    return PumpStartResponse(pump_number=pump.pump_number, state="DISPENSING", target_litres=target_litres)
