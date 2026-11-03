"""
Module 5 — Receipt generator.

Phase 7 per the design doc: POST /receipt/generate still creates the
receipt record and closes out the order, but now actually renders a PDF
(ReportLab) to disk (`settings.receipts_dir` — standing in for object
storage) and persists a `Receipt` row pointing at it, so the new
GET /receipt/{receipt_id}/pdf below has something real to stream back —
the old `pdf_url` pointed at a path nothing ever served.
"""
import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from reportlab.lib.pagesizes import A5
from reportlab.pdfgen import canvas
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import FuelOrder, OrderStatus, Pump, PumpState, Receipt, Transaction
from app.schemas import ReceiptGenerateRequest, ReceiptGenerateResponse

router = APIRouter(prefix="/receipt", tags=["Receipt"])

os.makedirs(settings.receipts_dir, exist_ok=True)


def _render_pdf(path: str, *, receipt_id: str, txn: Transaction, station_name: str) -> None:
    c = canvas.Canvas(path, pagesize=A5)
    width, height = A5
    y = height - 40

    c.setFont("Helvetica-Bold", 14)
    c.drawString(30, y, station_name)
    y -= 20
    c.setFont("Helvetica", 9)
    c.drawString(30, y, "Fuel Receipt")
    y -= 25

    lines = [
        f"Receipt ID: {receipt_id}",
        f"Transaction ID: {txn.id}",
        f"Vehicle Plate: {txn.plate_number}",
        f"Fuel Type: {txn.fuel_type.value}",
        f"Litres Dispensed: {txn.litres or 0.0:.2f} L",
        f"Amount Paid: INR {txn.amount_inr:.2f}",
        f"Payment Method: {txn.payment_method or 'N/A'}",
        f"Timestamp: {datetime.now(timezone.utc).isoformat()}",
    ]
    for line in lines:
        c.drawString(30, y, line)
        y -= 16

    c.showPage()
    c.save()


@router.post("/generate", response_model=ReceiptGenerateResponse)
async def generate_receipt(payload: ReceiptGenerateRequest, db: Session = Depends(get_db)):
    txn = db.query(Transaction).filter(Transaction.id == payload.transaction_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Transaction not found")

    # Closes the order lifecycle — after this, payment.py's closed-order
    # guard rejects any further payment attempts against it outright,
    # and frees the pump back to IDLE so the next vehicle can fuel.
    if txn.order_id:
        order = db.query(FuelOrder).filter(FuelOrder.id == txn.order_id).first()
        if order:
            if order.status != OrderStatus.COMPLETED:
                order.status = OrderStatus.COMPLETED
            if order.pump_id:
                pump = db.query(Pump).filter(Pump.id == order.pump_id).first()
                if pump:
                    pump.state = PumpState.IDLE
                    pump.current_vehicle_plate = None
            db.commit()

    receipt_id = str(uuid.uuid4())
    pdf_path = os.path.join(settings.receipts_dir, f"{receipt_id}.pdf")
    _render_pdf(pdf_path, receipt_id=receipt_id, txn=txn, station_name=settings.station_name)

    db.add(Receipt(id=receipt_id, transaction_id=txn.id, pdf_object_key=pdf_path))
    db.commit()

    # Mock SMS — kept console-log-only per spec (no real SMS integration needed)
    print(f"[MOCK SMS] Sent to +91XXXXXX — Receipt {receipt_id} for {txn.plate_number}")

    return ReceiptGenerateResponse(
        receipt_id=receipt_id,
        transaction_id=txn.id,
        plate_number=txn.plate_number,
        fuel_type=txn.fuel_type.value,
        litres=txn.litres or 0.0,
        amount_inr=txn.amount_inr,
        timestamp=datetime.now(timezone.utc),
        pdf_url=f"/receipt/{receipt_id}/pdf",
    )


@router.get("/{receipt_id}/pdf")
async def download_receipt_pdf(receipt_id: str, db: Session = Depends(get_db)):
    """
    Phase 7 — HTTPS GET, binary PDF stream. `FileResponse` sets
    Content-Length/ETag/Last-Modified and honors Range requests out of
    the box, which is what makes a receipt download resumable over a
    flaky forecourt Wi-Fi connection instead of restarting from zero.
    """
    receipt = db.query(Receipt).filter(Receipt.id == receipt_id).first()
    if not receipt or not os.path.exists(receipt.pdf_object_key):
        raise HTTPException(status_code=404, detail="Receipt not found")

    return FileResponse(
        receipt.pdf_object_key,
        media_type="application/pdf",
        filename=f"receipt-{receipt_id}.pdf",
    )
