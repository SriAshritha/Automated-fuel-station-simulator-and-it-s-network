"""
Module 2b — User amount entry + live order status (design doc section 6).

The Week 1-2 skeleton had no distinct "user enters an amount" step —
amount_inr was smuggled into the first payment call with zero validation.
This restores it as its own HTTPS endpoint that actually validates the
requested amount against the vehicle's tank capacity (fetched via the
phase-2 gRPC lookup) before payment is ever attempted, and adds the
WebSocket channel the kiosk UI needs for live pump-state feedback instead
of polling.
"""
import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.grpc_vehicle.client import get_vehicle
from app.models import FuelOrder
from app.order_events import subscribe, unsubscribe
from app.schemas import OrderAmountRequest, OrderAmountResponse

logger = logging.getLogger("orders")

router = APIRouter(prefix="/orders", tags=["Orders"])


@router.post("/{order_id}/amount", response_model=OrderAmountResponse)
async def set_order_amount(order_id: str, payload: OrderAmountRequest, db: Session = Depends(get_db)):
    order = db.query(FuelOrder).filter(FuelOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.fuel_type.value != payload.fuel_req:
        raise HTTPException(
            status_code=422,
            detail=f"Order was assigned fuel type {order.fuel_type.value}, not {payload.fuel_req}",
        )

    price_per_l = settings.fuel_prices[payload.fuel_req]
    requested_litres = payload.amount_inr / price_per_l

    try:
        vehicle = get_vehicle(order.plate_number)
        tank_capacity_l = vehicle.tank_capacity_l if vehicle.found else None
    except Exception:
        logger.warning("Vehicle Registry unreachable during amount validation — skipping capacity check")
        tank_capacity_l = None

    if tank_capacity_l is not None and requested_litres > tank_capacity_l:
        max_amount = round(tank_capacity_l * price_per_l, 2)
        raise HTTPException(
            status_code=422,
            detail=(
                f"Requested amount implies {requested_litres:.1f}L, exceeding this vehicle's "
                f"{tank_capacity_l:.1f}L tank capacity. Maximum amount is roughly INR {max_amount}."
            ),
        )

    order.amount_inr = payload.amount_inr
    db.commit()

    remaining_capacity_l = (tank_capacity_l - requested_litres) if tank_capacity_l is not None else 0.0

    return OrderAmountResponse(
        order_id=order.id,
        amount_inr=payload.amount_inr,
        fuel_req=payload.fuel_req,
        estimated_litres=round(requested_litres, 2),
        remaining_capacity_l=round(max(remaining_capacity_l, 0.0), 2),
    )


@router.websocket("/{order_id}/stream")
async def order_stream(websocket: WebSocket, order_id: str):
    """
    Live pump-state push for the kiosk UI (WAITING -> AUTHORIZED ->
    DISPENSING -> COMPLETE), fed by app/order_events — see that module's
    docstring for how this maps onto the MQTT status/telemetry topics in
    a real deployment.
    """
    await websocket.accept()
    queue = subscribe(order_id)
    try:
        while True:
            event = await queue.get()
            await websocket.send_json(event)
    except WebSocketDisconnect:
        pass
    finally:
        unsubscribe(order_id, queue)
