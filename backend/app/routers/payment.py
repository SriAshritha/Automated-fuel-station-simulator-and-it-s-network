"""
Module 3 — Payment simulator.

Week 1-2 baseline had per-request idempotency only (a repeated identical
request returns the cached result). That does NOT catch the real-world
case this module now handles: the SAME fill-up gets paid twice through
TWO DIFFERENT methods, because the driver's client showed "FASTag failed"
when it actually succeeded, so they retried with UPI.

Fix, in order of preference:

1. PREVENT the second charge outright. Every payment attempt is anchored
   to a FuelOrder (created at queue/assign). Before charging anything, we
   check whether that order already has a confirmed successful payment.
   If it does, and this is a *different* method, we block the new charge
   with a 409 and point the client at /payment/reconcile/{order_id} —
   the correct way to resolve "I think it failed" is to check the ledger,
   not to just try another payment method. No money moves twice.

2. If a genuine RACE happens — two payment requests for the same order
   pass the check above within milliseconds of each other, before either
   has committed — the database's own unique constraint on
   (order_id, is_active_payment) catches it at commit time. Whichever
   commits first wins; the other is caught via IntegrityError and is
   auto-refunded immediately, with an operator alert logged. This is a
   last-resort safety net for a race the application-level check can't
   fully prevent, not the primary path — but it means no duplicate charge
   can ever silently survive.

3. Orders that are already fueled/cancelled reject ALL new payment
   attempts, regardless of method — you can't pay for a fill-up that's
   already happened or been abandoned.
"""
import random
from typing import Callable

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.event_log import log_event
from app.models import FuelOrder, OrderStatus, Transaction, TransactionState
from app.schemas import (
    FastagPaymentRequest,
    PaymentResponse,
    ReconcileResponse,
    RefundRequest,
    RefundResponse,
    UpiPaymentRequest,
)

router = APIRouter(prefix="/payment", tags=["Payment"])

_FASTAG_SUCCESS_RATE = 0.95

# Orders in these states are done with payment, one way or another — no new
# charge should ever be accepted against them.
_ORDER_CLOSED_TO_PAYMENT = {OrderStatus.DISPENSING, OrderStatus.COMPLETED, OrderStatus.CANCELLED}


def _get_order_or_404(db: Session, order_id: str) -> FuelOrder:
    order = db.query(FuelOrder).filter(FuelOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail=f"No fuel order {order_id}")
    return order


def _existing_by_idempotency_key(db: Session, key: str | None) -> Transaction | None:
    if not key:
        return None
    return db.query(Transaction).filter(Transaction.idempotency_key == key).first()


def _active_transaction_for_order(db: Session, order_id: str) -> Transaction | None:
    return (
        db.query(Transaction)
        .filter(Transaction.order_id == order_id, Transaction.is_active_payment.is_(True))
        .first()
    )


def _attempt_payment(
    db: Session,
    order_id: str,
    payment_method: str,
    amount_inr: float,
    idempotency_key: str | None,
    simulate_success: Callable[[], bool],
) -> PaymentResponse:
    order = _get_order_or_404(db, order_id)

    # --- Exact same request retried (network retry safety) ---
    existing = _existing_by_idempotency_key(db, idempotency_key)
    if existing:
        return PaymentResponse(
            transaction_id=existing.id,
            order_id=existing.order_id,
            status="AUTHORIZED" if existing.state != TransactionState.FAILED else "FAILED",
            amount_inr=existing.amount_inr,
            payment_method=existing.payment_method,
            message="Duplicate request — returning original result (idempotent).",
        )

    # --- Order already moved past payment entirely ---
    if order.status in _ORDER_CLOSED_TO_PAYMENT:
        raise HTTPException(
            status_code=409,
            detail=f"Order {order_id} is already {order.status.value} — payments are closed for it.",
        )

    # --- Lock in the order's amount on first attempt; catch mismatches after ---
    if order.amount_inr is None:
        order.amount_inr = amount_inr
    elif order.amount_inr != amount_inr:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Order {order_id} was opened for ₹{order.amount_inr:.0f}, not "
                f"₹{amount_inr:.0f}. Amount can't change mid-order."
            ),
        )

    # --- THE KEY CHECK: does this order already have a confirmed payment? ---
    active = _active_transaction_for_order(db, order_id)
    if active:
        if active.payment_method == payment_method:
            # Same-method retry (e.g. double-tapped "Pay") — not a new charge.
            return PaymentResponse(
                transaction_id=active.id,
                order_id=order_id,
                status="AUTHORIZED",
                amount_inr=active.amount_inr,
                payment_method=active.payment_method,
                message=f"Already paid via {active.payment_method} for this order — not charging again.",
            )

        # Cross-method duplicate — exactly the "FASTag succeeded but showed
        # failed, so driver retried with UPI" scenario. Block it outright.
        log_event(
            "PAYMENT_BLOCKED_DUPLICATE",
            (
                f"Blocked {payment_method} payment attempt for order {order_id} — "
                f"already paid ₹{active.amount_inr:.0f} via {active.payment_method} "
                f"(txn {active.id})."
            ),
        )
        raise HTTPException(
            status_code=409,
            detail=(
                f"Order {order_id} is already paid — ₹{active.amount_inr:.0f} via "
                f"{active.payment_method} (transaction {active.id}). Do not charge "
                f"{payment_method} for it. If the driver believes the "
                f"{active.payment_method} payment failed, call "
                f"GET /payment/reconcile/{order_id} first to check the real status "
                f"before trying another method."
            ),
        )

    # --- No active payment yet — actually attempt the charge ---
    success = simulate_success()
    txn = Transaction(
        idempotency_key=idempotency_key,
        order_id=order_id,
        plate_number=order.plate_number,
        fuel_type=order.fuel_type,
        amount_inr=amount_inr,
        payment_method=payment_method,
        state=TransactionState.AUTHORIZED if success else TransactionState.FAILED,
        is_active_payment=True if success else None,
    )
    db.add(txn)

    if not success:
        db.commit()
        db.refresh(txn)
        return PaymentResponse(
            transaction_id=txn.id,
            order_id=order_id,
            status="FAILED",
            amount_inr=amount_inr,
            payment_method=payment_method,
            message=f"{payment_method} debit failed — please retry or use another method.",
        )

    order.status = OrderStatus.PAID
    try:
        db.commit()
    except IntegrityError:
        # RACE CONDITION: another payment for this same order committed as
        # the active one a moment before us, even though we both passed the
        # "no active payment yet" check above (both requests read the DB
        # before either had written). The unique constraint on
        # (order_id, is_active_payment) is what actually caught this — not
        # application logic, which can't fully close this window on its own.
        # We already "succeeded" at the (mock) gateway, so we can't just
        # pretend the charge didn't happen — we auto-refund it immediately.
        db.rollback()
        txn.is_active_payment = None
        txn.state = TransactionState.REFUNDED
        db.add(txn)
        db.commit()
        db.refresh(txn)

        winner = _active_transaction_for_order(db, order_id)
        winner_method = winner.payment_method if winner else "another payment"
        log_event(
            "PAYMENT_RACE_AUTO_REFUNDED",
            (
                f"{payment_method} payment {txn.id} for order {order_id} lost a "
                f"payment race against {winner_method} — auto-refunded ₹{amount_inr:.0f}."
            ),
        )
        return PaymentResponse(
            transaction_id=txn.id,
            order_id=order_id,
            status="BLOCKED_DUPLICATE",
            amount_inr=amount_inr,
            payment_method=payment_method,
            message=(
                f"₹{amount_inr:.0f} was charged via {payment_method}, but {winner_method} "
                f"completed for this order milliseconds earlier — this charge has been "
                f"automatically refunded."
            ),
        )

    db.refresh(txn)
    return PaymentResponse(
        transaction_id=txn.id,
        order_id=order_id,
        status="AUTHORIZED",
        amount_inr=txn.amount_inr,
        payment_method=payment_method,
        message=f"₹{amount_inr:.0f} deducted from {payment_method} — {order.plate_number}",
    )


@router.post("/fastag", response_model=PaymentResponse)
async def pay_fastag(payload: FastagPaymentRequest, db: Session = Depends(get_db)):
    return _attempt_payment(
        db,
        payload.order_id,
        "FASTAG",
        payload.amount_inr,
        payload.idempotency_key,
        simulate_success=lambda: random.random() < _FASTAG_SUCCESS_RATE,
    )


@router.post("/upi", response_model=PaymentResponse)
async def pay_upi(payload: UpiPaymentRequest, db: Session = Depends(get_db)):
    # UPI simulator: Week 7-8 adds real QR code generation + 5s auto-confirm delay.
    return _attempt_payment(
        db,
        payload.order_id,
        "UPI",
        payload.amount_inr,
        payload.idempotency_key,
        simulate_success=lambda: True,
    )


@router.get("/reconcile/{order_id}", response_model=ReconcileResponse)
async def reconcile(order_id: str, db: Session = Depends(get_db)):
    """
    The correct way to resolve "I think my payment failed": check the actual
    ledger state for this order instead of trusting a possibly-wrong local
    error message, before ever attempting a second payment method.

    In production this would also re-query the real gateway (NPCI/bank) for
    any transaction still PENDING here, in case their async confirmation
    hasn't reached us yet. This mock resolves payments synchronously, so
    there's nothing left in-flight to poll for — but the endpoint is real
    and returns the true current state, which is the pattern that matters.
    """
    order = _get_order_or_404(db, order_id)
    active = _active_transaction_for_order(db, order_id)
    all_txns = db.query(Transaction).filter(Transaction.order_id == order_id).all()

    return ReconcileResponse(
        order_id=order.id,
        order_status=order.status.value,
        amount_inr=order.amount_inr,
        active_transaction_id=active.id if active else None,
        active_payment_method=active.payment_method if active else None,
        all_transaction_ids=[t.id for t in all_txns],
    )


@router.post("/refund", response_model=RefundResponse)
async def refund(payload: RefundRequest, db: Session = Depends(get_db)):
    txn = db.query(Transaction).filter(Transaction.id == payload.transaction_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if txn.state == TransactionState.REFUNDED:
        raise HTTPException(status_code=409, detail="Transaction already refunded")

    txn.state = TransactionState.REFUNDED
    txn.is_active_payment = None

    # If this was the order's active payment, reopen the order for payment —
    # a legitimate refund (e.g. operator-issued) shouldn't leave the order
    # permanently stuck in PAID with no way to pay again.
    if txn.order_id:
        order = db.query(FuelOrder).filter(FuelOrder.id == txn.order_id).first()
        if order and order.status == OrderStatus.PAID:
            order.status = OrderStatus.AWAITING_PAYMENT

    db.commit()
    log_event("REFUND_ISSUED", f"Refunded ₹{txn.amount_inr:.0f} — transaction {txn.id}")

    return RefundResponse(
        transaction_id=txn.id,
        status="REFUNDED",
        amount_inr=txn.amount_inr,
    )
